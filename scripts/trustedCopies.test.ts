import { readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The steps after Claude, which hold the keys, run copies of their scripts made before Claude ran
 * (.github/workflows/user-issues.yml and the others): Claude can write in the checkout. A copied script
 * whose module was not copied beside it fails only there, in the step that tells Linear or the Worker.
 */

const root = new URL('../', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), 'utf8');
const COPY = /cp ((?:(?:scripts|server)\/[\w.-]+ )+)"\$RUNNER_TEMP\/([\w/]+?)\/?"/g;
/** The modules a file imports at its top, by a relative path (a dynamic import is the caller's to copy). */
const importsOf = (code: string) => [...code.matchAll(/^import (?!type )[^;]*? from '(\.{1,2}\/[^']+)';$/gm)].map((m) => m[1]!);

function copies() {
  const out: { where: string; files: Map<string, string> }[] = [];
  for (const wf of readdirSync(new URL('.github/workflows/', root))) {
    read(`.github/workflows/${wf}`).split('\n').forEach((line, i) => {
      const files = new Map<string, string>();
      for (const m of line.matchAll(COPY)) for (const f of m[1]!.trim().split(/\s+/)) files.set(posix.join(m[2]!, posix.basename(f)), f);
      if (files.size) out.push({ where: `${wf}:${i + 1}`, files });
    });
  }
  return out;
}

describe('the scripts a workflow copies before Claude', () => {
  it('are copied with every module they import', () => {
    const all = copies();
    expect(all.length).toBeGreaterThan(8);
    expect(all.some((c) => [...c.files.values()].includes('scripts/user-issues-fix.mjs'))).toBe(true);
    for (const { where, files } of all) {
      for (const [to, from] of files) {
        for (const spec of importsOf(read(from))) {
          expect(files.has(posix.normalize(posix.join(posix.dirname(to), spec))), `${where}: ${from} imports ${spec}`).toBe(true);
        }
      }
    }
  });
});
