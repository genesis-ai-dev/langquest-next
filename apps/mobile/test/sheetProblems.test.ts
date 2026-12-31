import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/**
 * A sheet's problem line (a save or send that failed, a name already taken) goes in Sheet's
 * `problem`, drawn just above the footer, outside the part that scrolls (kitSheets.tsx). Under
 * the fields, the keyboard made the sheet small and the line went out of sight behind the
 * footer's button: Backup's "That is not your password" could not be read (2026-12-18). A line
 * that belongs where it is, such as a search's own answer under its search field, says why in a
 * `sheet-problem-ignore:` comment on the line before.
 */
const SRC = join(__dirname, '../src');
const PROBLEM = new Set(['error', 'problem', 'warning']);

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? tsxFiles(path) : path.endsWith('.tsx') ? [path] : [];
  });
}

/** Each `{problem ? <…> : …}` or `{error && <…>}` among a Sheet's children, as `file:line`. */
export function misplaced(path: string, source: string): string[] {
  const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines = source.split('\n');
  const found: string[] = [];
  const shown = (e: ts.Expression): ts.Expression | null =>
    ts.isConditionalExpression(e) ? e.condition
      : ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? e.left : null;
  const inChildren = (n: ts.Node) => {
    if (ts.isJsxExpression(n) && n.expression) {
      const condition = shown(n.expression);
      if (condition && ts.isIdentifier(condition) && PROBLEM.has(condition.text)) {
        const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
        if (!(lines[line - 1] ?? '').includes('sheet-problem-ignore:')) found.push(`${path}:${line + 1}`);
      }
    }
    ts.forEachChild(n, inChildren);
  };
  const visit = (n: ts.Node) => {
    if (ts.isJsxElement(n) && n.openingElement.tagName.getText(sf) === 'Sheet') n.children.forEach(inChildren);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

describe('a sheet\'s problem line is in sight with the keyboard up', () => {
  it('no sheet keeps its problem line among what scrolls', () => {
    const found = tsxFiles(SRC).flatMap((f) => misplaced(f.slice(SRC.length + 1), readFileSync(f, 'utf8')));
    expect(found, 'Pass it as the Sheet\'s problem, drawn above the footer (kitSheets.tsx)').toEqual([]);
  });

  it('finds one there, and lets one with a reason stay', () => {
    const sheet = (before: string) => `const x = <Sheet visible title="t" onClose={close} footer={<Btn />}>
  <Field value={v} />
${before}  {error ? <Text>{error}</Text> : null}
  {problem && <Banner title={problem} />}
</Sheet>;`;
    expect(misplaced('a.tsx', sheet(''))).toEqual(['a.tsx:3', 'a.tsx:4']);
    expect(misplaced('a.tsx', sheet('  {/* sheet-problem-ignore: the search\'s own answer */}\n'))).toEqual(['a.tsx:5']);
    expect(misplaced('a.tsx', '<Sheet visible title="t" onClose={c} problem={error ? <Text>{error}</Text> : undefined}><Field /></Sheet>')).toEqual([]);
  });
});
