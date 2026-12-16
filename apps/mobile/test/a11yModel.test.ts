import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { a11yState } from '../src/ui/a11yModel';

const SRC = join(__dirname, '..', 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('a control says its state on the web too (UI audit, finding 21)', () => {
  it('says each state as the aria word for its role', () => {
    expect(a11yState({ checked: true, disabled: true }, 'switch')).toEqual({ accessibilityState: { checked: true, disabled: true }, 'aria-checked': true, 'aria-disabled': true });
    expect(a11yState({ selected: false }, 'radio')).toMatchObject({ 'aria-checked': false });
    expect(a11yState({ selected: true }, 'tab')).toMatchObject({ 'aria-selected': true });
    expect(a11yState({ selected: false }, 'button')).toMatchObject({ 'aria-pressed': false });
    expect(a11yState({ selected: true }, 'button', 'current')).toMatchObject({ 'aria-current': true });
    expect(a11yState({ selected: false }, 'button', 'current')).not.toHaveProperty('aria-current');
    expect(a11yState({ expanded: false }, 'button')).toMatchObject({ 'aria-expanded': false });
    expect(a11yState({ busy: true }, 'progressbar')).toMatchObject({ 'aria-busy': true });
    expect(a11yState(undefined, 'button')).toEqual({});
  });

  it('no control sets accessibilityState without its web twin', () => {
    const bare = files(SRC).flatMap((f) => readFileSync(f, 'utf8').split('\n')
      .flatMap((line, i) => (/accessibilityState=/.test(line) ? [`${relative(SRC, f)}:${i + 1}`] : [])));
    expect(bare).toEqual([]);
  });
});

describe('a download button sits beside its row, never inside it (LAN-158, LAN-423)', () => {
  // A Row's `right` is drawn inside the row's own button: a button there is a button in a button,
  // which a screen reader reads as one and axe fails (nested-interactive). `action` puts it beside the row.
  it('no Row gets a download button as its right', () => {
    const inside = files(SRC).flatMap((f) => readFileSync(f, 'utf8').split('\n')
      .flatMap((line, i) => (/\bright(=\{|:\s*)\(?\s*<(DownloadButton|PassageSaveButton|SectionDownload)\b/.test(line) ? [`${relative(SRC, f)}:${i + 1}`] : [])));
    expect(inside).toEqual([]);
  });
});

describe('a button sits beside a row that is tapped, never inside it (LAN-158, LAN-423, LAN-495)', () => {
  // A Row with onPress draws its `right` inside its own button: a button there is read by a screen reader as part
  // of the row, and the person never reaches it alone (axe: nested-interactive). `action` puts it beside the row.
  const BUTTONS = new Set(['PrimaryBtn', 'GhostBtn', 'SmallBtn', 'LinkBtn', 'IconBtn', 'Chip', 'DownloadButton', 'PassageSaveButton', 'SectionDownload', 'ReportFlag']);
  /** Names set on a JSX element: its own attributes, and the properties of an object it spreads (`{...(x ? { onPress } : {})}`). */
  function props(el: ts.JsxOpeningLikeElement): Map<string, ts.Node> {
    const out = new Map<string, ts.Node>();
    for (const a of el.attributes.properties) {
      if (ts.isJsxAttribute(a) && a.initializer) out.set(a.name.getText(), a.initializer);
      if (!ts.isJsxSpreadAttribute(a)) continue;
      const walk = (n: ts.Node): void => {
        if ((ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)) && n.parent && ts.isObjectLiteralExpression(n.parent)) out.set(n.name.getText(), n);
        else ts.forEachChild(n, walk);
      };
      walk(a.expression);
    }
    return out;
  }
  function holdsButton(n: ts.Node): boolean {
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && BUTTONS.has(n.tagName.getText())) return true;
    return ts.forEachChild(n, holdsButton) ?? false;
  }
  it('no Row with onPress gets a button as its right', () => {
    const inside = files(SRC).filter((f) => f.endsWith('.tsx')).flatMap((f) => {
      const src = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const found: string[] = [];
      const visit = (n: ts.Node): void => {
        if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && n.tagName.getText() === 'Row') {
          const p = props(n);
          const right = p.get('right');
          if (p.has('onPress') && right && holdsButton(right)) found.push(`${relative(SRC, f)}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
        }
        ts.forEachChild(n, visit);
      };
      visit(src);
      return found;
    });
    expect(inside).toEqual([]);
  });
});
