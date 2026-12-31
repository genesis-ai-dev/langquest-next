import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { addCatalog, showLanguage } from '../src/i18n';
import { formatNumber } from '../src/i18n/format';
import { storedAnswerText } from '../src/reviewing/capture';
import { appFiles } from './uiText';

// Counts and places in a list, in the digits of the language showing (LAN-600): Reference material said "9টির মধ্যে
// 9টি" on its Key word fields row in Bangla, where the row above says ৯. These lines take their number as it is
// given ("{{shown}}"), so the code hands it over through formatNumber (docs/localization.md, "Dates, numbers, sizes").

/** The lines whose number the catalogs do not format, and the names of the numbers in each. */
const LINES: Record<string, string[]> = {
  'keyWordFields.row.sub': ['shown', 'all'],
  'keyWordFields.add.choicePlaceholder': ['n'],
  'orgExport.audio': ['done', 'total'],
  'shell.kit.chipCount': ['number'],
  'shell.pattern.label': ['n'], 'shell.pattern.help': ['n'], 'shell.pattern.dot': ['n'], 'shell.pattern.picture': ['n'],
  'account.lock.tooShort': ['n'],
  'recording.parts.part': ['n'],
  'review.screen.part': ['n'], 'review.screen.removePart': ['n'],
  'review.capture.saidAloud': ['n'], 'review.capture.typedAndSaidAloud': ['n'],
  'review.checkSteps.cardA11y': ['n'], 'checks.cardA11y': ['n'], 'checks.cardIntoA11y': ['n'],
  'content.block.cardLabel': ['n'], 'content.block.cardLabelRecorded': ['n'],
  'backTranslation.part': ['n'], 'backTranslation.partDeleted': ['n'], 'backTranslation.partNotHere': ['n'], 'backTranslation.partNotUploaded': ['n'],
  'backTranslation.recordHelp': ['n'], 'backTranslation.recordPart': ['n'], 'backTranslation.playYourPart': ['n'], 'backTranslation.deletePart': ['n'],
  'backTranslation.noteAtPart': ['part']
};

const root = join(import.meta.dirname, '..');
type Tree = { [k: string]: string | Tree };
const catalog = (code: string) => JSON.parse(readFileSync(join(root, 'src/i18n', `${code}.json`), 'utf8')) as Tree;

/** Every string a t() call's first argument can be: 'a', or both sides of `x ? 'a' : 'b'`. */
function keysOf(e: ts.Expression): string[] {
  if (ts.isStringLiteral(e)) return [e.text];
  return ts.isConditionalExpression(e) ? [...keysOf(e.whenTrue), ...keysOf(e.whenFalse)] : [];
}

/** Each t() call of one of LINES, and the numbers it does not hand to formatNumber. */
function calls(): { key: string; at: string; plain: string[] }[] {
  const found: { key: string; at: string; plain: string[] }[] = [];
  for (const path of appFiles(root)) {
    const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node: ts.Node): void => {
      const [first, values] = ts.isCallExpression(node) && node.expression.getText(file) === 't' ? node.arguments : [];
      if (first && values && ts.isObjectLiteralExpression(values)) {
        for (const key of keysOf(first).filter((k) => LINES[k])) {
          const formatted = values.properties.filter((p) => ts.isPropertyAssignment(p) && ts.isCallExpression(p.initializer) && p.initializer.expression.getText(file) === 'formatNumber')
            .map((p) => p.name!.getText(file));
          found.push({
            key, at: `${relative(root, path)}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}`,
            plain: LINES[key]!.filter((n) => !formatted.includes(n))
          });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return found;
}

afterEach(() => showLanguage('en'));

describe('counts and places in a list, in the digits of the language showing (LAN-600)', () => {
  it('hands each number to its line through formatNumber', () => {
    const all = calls();
    expect(Object.keys(LINES).filter((k) => !all.some((c) => c.key === k)), 'lines no code says any more: take them off LINES').toEqual([]);
    expect(all.filter((c) => c.plain.length).map((c) => `${c.at} ${c.key}: ${c.plain.join(', ')}`)).toEqual([]);
  });

  it('is for lines that do not format the number themselves: one formatted twice is not a number', () => {
    const english = catalog('en');
    const line = (key: string) => key.split('.').reduce<string | Tree>((at, k) => (at as Tree)[k]!, english) as string;
    for (const [key, names] of Object.entries(LINES)) for (const n of names) expect(line(key), key).toContain(`{{${n}}}`);
  });

  it('says a stored answer’s recording as Bangla writes numbers', () => {
    addCatalog('bn', catalog('bn'));
    showLanguage('bn');
    expect(formatNumber(2)).toBe('২');
    for (const stored of ['Said aloud · 0:14 · recording 2', 'হ্যাঁ (said aloud · 0:14 · recording 2)']) {
      expect(storedAnswerText(stored)).toContain('২');
      expect(storedAnswerText(stored)).not.toMatch(/[0-9]/);
    }
  });
});
