// A map of the code for the research team's topics Test coverage and Separation of concerns and dead code
// (docs/research-team.md). Plain Node, no packages, no AI. Hints, not proof: the topic teams check each one.
//
//   - the biggest source files, by lines;
//   - source files that no test names (a test can still reach one through another file);
//   - source files that no other file imports (an entry point, a script a workflow runs or a dynamic import
//     can be the only use).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The code the topics look at: the apps, the packages, the server, the Worker and the edge functions. */
export const SOURCE = /^(apps\/[^/]+\/src|apps\/web\/worker|packages\/[^/]+\/src|server|supabase\/functions)\/.+\.(ts|tsx|mjs|js)$/;
export const TEST = /(\.test\.(ts|tsx|mjs|js)$|^e2e\/|\/test\/)/;
const CODE = /\.(ts|tsx|mjs|js|cjs|json|ya?ml|sql)$/;

/** The name an import uses for a file: its name without the extension, or its folder's for an index file. */
export function stemOf(file) {
  const parts = file.split('/');
  const name = parts.at(-1).replace(/\.(d\.)?(ts|tsx|mjs|js)$/, '').replace(/\.(android|ios|native|web)$/, '');
  return name === 'index' && parts.length > 1 ? parts.at(-2) : name;
}

/** The last part of each quoted path in a text ('./blobs', "../sync/blobs.ts", '@x/blobs'), without its extension. */
export function quotedStems(text) {
  const out = new Set();
  for (const m of String(text).matchAll(/['"`]([^'"`\s]{1,300})['"`]/g)) {
    const last = m[1].split('/').at(-1).replace(/\.(ts|tsx|mjs|js)$/, '');
    if (last) out.add(last);
  }
  return out;
}

/**
 * The map, from a list of the repository's files and a way to read each. Pure: a test gives its own files.
 * @param {string[]} files
 * @param {(file: string) => string} read
 */
export function codeMap(files, read, limits = { biggest: 25, untested: 80, unimported: 60 }) {
  const sources = files.filter((f) => SOURCE.test(f) && !TEST.test(f) && !f.endsWith('.d.ts'));
  const tests = new Set(files.filter((f) => TEST.test(f) && /\.(ts|tsx|mjs|js)$/.test(f)));
  const safe = (f) => {
    try {
      return read(f);
    } catch {
      return '';
    }
  };
  const lines = new Map();
  // Each stem, and the files that name it: code, configs, workflows, migrations.
  const namedBy = new Map();
  const testNames = new Set();
  for (const f of files.filter((x) => CODE.test(x))) {
    const text = safe(f);
    if (sources.includes(f)) lines.set(f, text.split('\n').length);
    for (const stem of quotedStems(text)) {
      if (!namedBy.has(stem)) namedBy.set(stem, new Set());
      namedBy.get(stem).add(f);
      if (tests.has(f)) testNames.add(stem);
    }
  }
  const bySize = (a, b) => (lines.get(b) ?? 0) - (lines.get(a) ?? 0);
  const untested = sources.filter((f) => !testNames.has(stemOf(f))).sort(bySize);
  const unimported = sources.filter((f) => ![...(namedBy.get(stemOf(f)) ?? [])].some((o) => o !== f)).sort(bySize);
  const row = (f) => ({ file: f, lines: lines.get(f) ?? 0 });
  return {
    sources: sources.length,
    tests: tests.size,
    biggest: [...sources].sort(bySize).slice(0, limits.biggest).map(row),
    untested: { count: untested.length, files: untested.slice(0, limits.untested).map(row) },
    unimported: { count: unimported.length, files: unimported.slice(0, limits.unimported).map(row) }
  };
}

/** The map of the checked-out repository (`git ls-files` through `run`). */
export function repoCodeMap(root, run) {
  const files = run('git', ['ls-files']).split('\n').filter(Boolean);
  return codeMap(files, (f) => readFileSync(join(root, f), 'utf8'));
}

/** The map as the agents read it, in facts.md. */
export function codeMapMarkdown(m) {
  if (!m) return [];
  const row = (x) => `- ${x.file} (${x.lines} lines)`;
  return [
    `## Biggest source files (of ${m.sources})`, '', ...m.biggest.map(row), '',
    `## Source files that no test names (${m.untested.count} of ${m.sources}; ${m.tests} test files; biggest first, a hint only)`, '',
    ...(m.untested.files.length ? m.untested.files.map(row) : ['None.']), '',
    `## Source files that no other file imports (${m.unimported.count}; biggest first, a hint only: entry points and dynamic imports show here too)`, '',
    ...(m.unimported.files.length ? m.unimported.files.map(row) : ['None.']), ''
  ];
}
