import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/**
 * ProgressBar takes a percent, 0 to 100 (kitMarks.tsx). Three bars were given a fraction, 0 to 1,
 * so a backup being saved, uploaded or restored, and an import being built, never filled past
 * a hundredth and looked stopped (2026-12-18). A value that is a bare division is refused.
 */
const SRC = join(__dirname, '../src');

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? tsxFiles(path) : path.endsWith('.tsx') ? [path] : [];
  });
}

/** Each ProgressBar whose value is, or may be, `a / b` and so at most 1, as `file:line`. */
export function fractions(path: string, source: string): string[] {
  const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const bare = (e: ts.Expression): boolean => {
    while (ts.isParenthesizedExpression(e)) e = e.expression;
    if (ts.isConditionalExpression(e)) return bare(e.whenTrue) || bare(e.whenFalse);
    return ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.SlashToken;
  };
  const visit = (n: ts.Node) => {
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && n.tagName.getText(sf) === 'ProgressBar') {
      for (const a of n.attributes.properties) {
        if (ts.isJsxAttribute(a) && a.name.getText(sf) === 'value' && a.initializer && ts.isJsxExpression(a.initializer) && a.initializer.expression && bare(a.initializer.expression)) {
          found.push(`${path}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`);
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

describe('a progress bar fills to a percent', () => {
  it('no ProgressBar is given a bare fraction', () => {
    const found = tsxFiles(SRC).flatMap((f) => fractions(f.slice(SRC.length + 1), readFileSync(f, 'utf8')));
    expect(found, 'ProgressBar takes 0 to 100: multiply by 100').toEqual([]);
  });

  it('finds a fraction, in a branch too, and lets a percent by', () => {
    expect(fractions('a.tsx', 'const a = <ProgressBar value={total ? done / total : 0} />;')).toEqual(['a.tsx:1']);
    expect(fractions('a.tsx', 'const a = <ProgressBar value={(done / total)} />;')).toEqual(['a.tsx:1']);
    expect(fractions('a.tsx', 'const a = <ProgressBar value={total ? (done / total) * 100 : 0} />;')).toEqual([]);
    expect(fractions('a.tsx', 'const a = <ProgressBar value={f * 100} />;')).toEqual([]);
  });
});
