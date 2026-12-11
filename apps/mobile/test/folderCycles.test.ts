import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

/**
 * apps/mobile/src is by feature (decisions.md 105), and a feature folder may
 * import another, so folders can import each other in a ring. A ring is what
 * makes one feature impossible to change, test or load alone. This test
 * builds the folder graph and holds the rings to the numbers recorded below,
 * which only go down (decision 105, amended 2026-12-10).
 *
 * The graph: a folder under src imports another when one of its files has an
 * `import` or `export … from` of a value from a file in it. Imports of types
 * only (`import type`, or every name `type`) are left out, and so are
 * `import()` and `require()`, which load later. Every pair is counted, the
 * ui <-> helpMode pair that decision 105 allows included.
 */
const MOST = {
  /** Folders in the largest ring: each reaches every other through imports. */
  largestRing: 30,
  /** Pairs of folders that import each other directly. */
  mutualPairs: 40
};

const SRC = join(__dirname, '../src');
const VARIANTS = ['', '.ts', '.tsx', '.native.ts', '.native.tsx', '.ios.ts', '.ios.tsx', '.android.ts', '.android.tsx', '.web.ts', '.web.tsx', '/index.ts', '/index.tsx'];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

const folderOf = (file: string) => relative(SRC, file).split(sep)[0]!;

/** Each file a statement's specifier names: every platform's file, as Metro may pick any of them. */
function targets(from: string, specifier: string): string[] {
  if (!specifier.startsWith('.')) return [];
  const base = resolve(from, '..', specifier);
  return VARIANTS.map((v) => base + v).filter((p) => existsSync(p) && statSync(p).isFile());
}

/** Whether an import or export statement brings in only types. */
function typeOnly(node: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    if (!clause) return false;
    if (clause.isTypeOnly) return true;
    const named = clause.namedBindings;
    return !clause.name && !!named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly);
  }
  if (node.isTypeOnly) return true;
  const named = node.exportClause;
  return !!named && ts.isNamedExports(named) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly);
}

function folderGraph(): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>();
  for (const file of files(SRC)) {
    const from = folderOf(file);
    if (!graph.has(from)) graph.set(from, new Set());
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    for (const node of source.statements) {
      if (!(ts.isImportDeclaration(node) || ts.isExportDeclaration(node))) continue;
      if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier) || typeOnly(node)) continue;
      for (const target of targets(file, node.moduleSpecifier.text)) {
        const to = folderOf(target);
        if (to !== from) graph.get(from)!.add(to);
      }
    }
  }
  return graph;
}

/** The graph's rings (Tarjan's strongly connected components of more than one folder), largest first. */
function rings(graph: Map<string, Set<string>>): string[][] {
  let next = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const found: string[][] = [];
  const visit = (v: string) => {
    index.set(v, next); low.set(v, next); next++;
    stack.push(v); onStack.add(v);
    for (const w of graph.get(v) ?? []) {
      if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v)!, low.get(w)!)); }
      else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
    }
    if (low.get(v) === index.get(v)) {
      const ring: string[] = [];
      let w: string;
      do { w = stack.pop()!; onStack.delete(w); ring.push(w); } while (w !== v);
      if (ring.length > 1) found.push(ring.sort());
    }
  };
  for (const v of [...graph.keys()].sort()) if (!index.has(v)) visit(v);
  return found.sort((a, b) => b.length - a.length);
}

function mutualPairs(graph: Map<string, Set<string>>): string[] {
  const pairs: string[] = [];
  for (const [a, tos] of graph) for (const b of tos) if (a < b && graph.get(b)?.has(a)) pairs.push(`${a} <-> ${b}`);
  return pairs.sort();
}

const HOW = 'Break the ring instead: move the code to the folder that owns it, pass it in as a prop or callback, or move a '
  + 'pure helper down to a base folder (decision 105). When a change makes a number smaller, lower it in MOST in this test; '
  + 'never raise it.';

describe('folders importing each other (decision 105)', () => {
  const graph = folderGraph();

  it('keeps the largest ring of folders no bigger than recorded', () => {
    const largest = rings(graph)[0] ?? [];
    expect(largest.length, `The largest ring is ${largest.length} folders (${largest.join(', ')}), more than ${MOST.largestRing}. ${HOW}`)
      .toBeLessThanOrEqual(MOST.largestRing);
  });

  it('keeps the pairs of folders that import each other no more than recorded', () => {
    const pairs = mutualPairs(graph);
    expect(pairs.length, `${pairs.length} pairs of folders import each other, more than ${MOST.mutualPairs}:\n${pairs.join('\n')}\n${HOW}`)
      .toBeLessThanOrEqual(MOST.mutualPairs);
  });

  it('counts the ring the shell, sync and recording are known to be in, so a broken scan cannot pass', () => {
    // Why: a scan that resolved nothing would find no rings and pass every check above.
    const largest = rings(graph)[0] ?? [];
    expect(largest).toEqual(expect.arrayContaining(['shell', 'sync', 'recording']));
    expect(mutualPairs(graph)).toContain('helpMode <-> ui');
  });
});
