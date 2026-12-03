import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { argsProblem, seedBehindMain } from './seed-guards';

describe('library seed guards', () => {
  it('knows every option the seed reads', () => {
    expect(argsProblem([
      '--dry-run', '--hosted', '--fia-dir', 'a', '--fia-dir', 'b', '--fia-terms', 't.json', '--fia-files', 'files', '--only', 'langquest.fia.eng',
      '--keep-from', 'a'.repeat(64), '--compare', '--check-files', '--allow-missing-files', '--with-examples', '--sources', '--timings', 'd', '--bsb-text', 'x',
      '--bsb-audio', 'y'
    ])).toBeNull();
    expect(argsProblem([])).toBeNull();
  });

  it('names an option it does not know, so a misspelt one never publishes something else (2026-12-03)', () => {
    // A seed from before --fia-files ignored it and published English's guides naming FIA's addresses alone.
    expect(argsProblem(['--hosted', '--fia-file', 'files'])).toMatch(/--fia-file\b.*files/);
    expect(argsProblem(['--fia-files=files'])).toMatch(/--fia-files=files/);
    expect(argsProblem(['--hosted', 'langquest.fia.eng'])).toMatch(/langquest\.fia\.eng/);
  });

  it('names an option left without its value', () => {
    expect(argsProblem(['--hosted', '--only'])).toMatch(/--only needs a value/);
    expect(argsProblem(['--only', '--hosted'])).toMatch(/--only needs a value/);
  });

  describe('a checkout behind main', () => {
    const root = mkdtempSync(join(tmpdir(), 'seed-guards-'));
    afterAll(() => rmSync(root, { recursive: true, force: true }));
    const at = (dir: string) => (args: readonly string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const commit = (dir: string, file: string, message: string) => {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), `${message}\n`);
      at(dir)(['add', '-A']);
      at(dir)(['-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-qm', message]);
    };
    const origin = join(root, 'origin');
    const checkout = join(root, 'checkout');
    mkdirSync(origin);
    at(origin)(['init', '-q', '-b', 'main']);
    commit(origin, 'scripts/library-seed.ts', 'first seed');
    at(root)(['clone', '-q', origin, checkout]);

    it('is not behind when main changed nothing the seed builds or publishes with', () => {
      commit(origin, 'apps/mobile/src/screen.tsx', 'a screen');
      commit(origin, 'scripts/fia-adapter.test.ts', 'a test');
      commit(origin, 'library/README.md', 'notes');
      expect(seedBehindMain(at(checkout))).toEqual([]);
    });

    it('names each change to the seed, its sources or core that the checkout lacks', () => {
      commit(origin, 'scripts/library-seed.ts', 'the seed keeps files');
      commit(origin, 'packages/core/src/validate.ts', 'core checks more');
      commit(origin, 'library/flows/spoken_oral.json', 'a flow changes');
      const behind = seedBehindMain(at(checkout));
      expect(behind.map((l) => l.replace(/^\w+ /, ''))).toEqual(['a flow changes', 'core checks more', 'the seed keeps files']);
      at(checkout)(['merge', '-q', '--ff-only', 'origin/main']);
      expect(seedBehindMain(at(checkout))).toEqual([]);
    });
  });
});
