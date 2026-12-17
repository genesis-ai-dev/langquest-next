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

describe('a control sits beside a row that is tapped, never inside it (LAN-158, LAN-423, LAN-495, LAN-496)', () => {
  // A Row with onPress draws its `right` and `below` inside its own button, and an ItemCard that opens draws its
  // `trailing` inside its open button: a control there is read by a screen reader as part of the row, and the person
  // never reaches it alone (axe: nested-interactive). Row's `action` and `belowAction`, and ItemCard's `action`, put it beside.
  const BUTTONS = new Set(['PrimaryBtn', 'GhostBtn', 'SmallBtn', 'LinkBtn', 'IconBtn', 'Chip', 'Toggle', 'DownloadButton', 'PassageSaveButton', 'SectionDownload', 'ReportFlag']);
  /** Each kit part that can be a button: the prop that makes it one, and its slots drawn inside that button then. */
  const TAPPED: Record<string, { tap: string; inside: string[] }> = {
    Row: { tap: 'onPress', inside: ['right', 'below'] },
    ItemCard: { tap: 'onOpen', inside: ['trailing'] }
  };
  /** Names set on a JSX element: its own attributes, and the properties of an object it spreads (`{...(x ? { onPress } : {})}`). */
  function props(el: ts.JsxOpeningLikeElement): Map<string, ts.Node> {
    const out = new Map<string, ts.Node>();
    for (const a of el.attributes.properties) {
      if (ts.isJsxAttribute(a) && a.initializer) out.set(a.name.getText(), a.initializer);
      if (!ts.isJsxSpreadAttribute(a)) continue;
      const walk = (n: ts.Node): void => {
        if (ts.isPropertyAssignment(n) && ts.isObjectLiteralExpression(n.parent)) out.set(n.name.getText(), n.initializer);
        else if (ts.isShorthandPropertyAssignment(n) && ts.isObjectLiteralExpression(n.parent)) out.set(n.name.getText(), n.name);
        else ts.forEachChild(n, walk);
      };
      walk(a.expression);
    }
    return out;
  }
  /** What each name of a file is set to: `const x = …` and `x = …`, so a control kept in a name is still found. */
  function valuesOf(src: ts.SourceFile): Map<string, ts.Node[]> {
    const out = new Map<string, ts.Node[]>();
    const add = (name: string, v: ts.Node) => out.set(name, [...(out.get(name) ?? []), v]);
    const walk = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) add(n.name.text, n.initializer);
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left)) add(n.left.text, n.right);
      ts.forEachChild(n, walk);
    };
    walk(src);
    return out;
  }
  /**
   * The control a slot draws, if any: a kit button (a Toggle only drawn, as a switch row has, is not one), one kept in
   * a name, or what the caller hands in (`props.x`) and the slot draws as it is, which may be one.
   */
  function control(n: ts.Node, values: Map<string, ts.Node[]>, drawn: boolean, seen = new Set<string>()): string | null {
    const go = (c: ts.Node | undefined, d: boolean) => (c ? control(c, values, d, seen) : null);
    const first = (ns: readonly ts.Node[], d: boolean) => ns.reduce<string | null>((hit, c) => hit ?? go(c, d), null);
    if (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) {
      const tag = n.tagName.getText();
      const onlyDrawn = n.attributes.properties.some((a) => ts.isJsxAttribute(a) && a.name.getText() === 'drawnOnly');
      // An attribute is not drawn as it is (`ctx={props.ctx}`), but a button given in one is still found.
      return BUTTONS.has(tag) && !onlyDrawn ? tag : first(n.attributes.properties, false);
    }
    if (ts.isJsxElement(n)) return go(n.openingElement, false) ?? first(n.children, true);
    if (ts.isJsxFragment(n)) return first(n.children, true);
    if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'props') return drawn ? n.getText() : null;
    if (ts.isIdentifier(n)) {
      if (seen.has(n.text) || !values.has(n.text)) return null;
      seen.add(n.text);
      return first(values.get(n.text)!, drawn);
    }
    if (ts.isJsxExpression(n) || ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) return go(n.expression, drawn);
    if (ts.isConditionalExpression(n)) return go(n.condition, false) ?? go(n.whenTrue, drawn) ?? go(n.whenFalse, drawn);
    if (ts.isBinaryExpression(n)) return go(n.left, drawn && n.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) ?? go(n.right, drawn);
    if (ts.isArrayLiteralExpression(n)) return first(n.elements, drawn);
    return ts.forEachChild(n, (c) => go(c, false) ?? undefined) ?? null;
  }
  it('no Row with onPress, nor ItemCard that opens, draws a control inside its own button', () => {
    const inside = files(SRC).filter((f) => f.endsWith('.tsx')).flatMap((f) => {
      const src = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const values = valuesOf(src);
      const found: string[] = [];
      const visit = (n: ts.Node): void => {
        if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && TAPPED[n.tagName.getText()]) {
          const part = TAPPED[n.tagName.getText()]!;
          const p = props(n);
          for (const slot of p.has(part.tap) ? part.inside : []) {
            const what = p.has(slot) ? control(p.get(slot)!, values, true) : null;
            if (what) found.push(`${relative(SRC, f)}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${slot}: ${what}`);
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(src);
      return found;
    });
    expect(inside).toEqual([]);
  });
});
