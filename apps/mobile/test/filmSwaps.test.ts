// The filming build's swaps (film/README.md): each names a module the web export has and one that offers the same, so a
// renamed or grown module fails here and not as a film that shows a browser's screen, or none, at night.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const APP = path.join(import.meta.dirname, '..');
const swaps = createRequire(import.meta.url)('../film/swaps.cjs') as Record<string, string>;

/** The values a module exports, read from its text: functions, constants and lists of names, without its types. */
function exportsOf(file: string): string[] {
  const text = readFileSync(path.join(APP, file), 'utf8');
  return [...text.matchAll(/^export (?:async )?(?:function|const|class) (\w+)/gm)].map((m) => m[1]!).sort();
}

describe('the filming build', () => {
  it.each(Object.entries(swaps))('swaps %s for %s, which is there', (app, film) => {
    expect(existsSync(path.join(APP, app)), app).toBe(true);
    expect(existsSync(path.join(APP, film)), film).toBe(true);
  });

  it('offers every name the app takes from a module it swaps', () => {
    for (const [app, film] of Object.entries(swaps)) {
      const has = exportsOf(film);
      const missing = exportsOf(app).filter((name) => !has.includes(name));
      expect(missing, `${film} lacks what ${app} has`).toEqual([]);
    }
  });

  it('is asked for by no build people get', () => {
    const repo = path.join(APP, '..', '..');
    const FILMS = ['tutorials.yml', 'film-steps.yml'];
    const workflows = readdirSync(path.join(repo, '.github/workflows')).filter((f) => !FILMS.includes(f)).map((f) => `.github/workflows/${f}`);
    for (const file of ['apps/mobile/eas.json', 'apps/mobile/package.json', 'apps/web/wrangler.jsonc', 'package.json', 'scripts/guardrails.sh', 'e2e/export-web.sh', ...workflows]) {
      expect(readFileSync(path.join(repo, file), 'utf8'), file).not.toContain('FILM_PHONE');
    }
    for (const f of FILMS) expect(readFileSync(path.join(repo, '.github/workflows', f), 'utf8'), f).toContain('FILM_PHONE=1');
    expect(readFileSync(path.join(APP, 'scripts/export-web.mjs'), 'utf8')).toMatch(/FILM_PHONE === '1' && env === 'production'/);
  });

  it('keeps the app free of it: nothing in src/ imports film/', () => {
    const { globSync } = createRequire(import.meta.url)('node:fs') as { globSync: (p: string, o: { cwd: string }) => string[] };
    const named = globSync('src/**/*.{ts,tsx}', { cwd: APP }).filter((f) => /from '[^']*\/film\//.test(readFileSync(path.join(APP, f), 'utf8')));
    expect(named).toEqual([]);
  });
});
