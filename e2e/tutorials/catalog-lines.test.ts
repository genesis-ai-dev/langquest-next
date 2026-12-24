import { readFileSync } from 'node:fs';
import { GROUPS } from './all';

// A video finds the app's words by their catalog line (ui.ts uiText, uiPattern, a step's help). A line the
// app no longer has stops the film at that step in every language: "Then ask for the peer check" went on
// 2026-12-18, and Record a passage failed each night after (LAN-295).

type Catalog = { [key: string]: string | Catalog };
const en = JSON.parse(readFileSync('apps/mobile/src/i18n/en.json', 'utf8')) as Catalog;
const hasLine = (key: string) => typeof key.split('.').reduce<string | Catalog | undefined>((at, k) => (typeof at === 'object' ? at[k] : undefined), en) === 'string';

describe('the catalog lines a video names', () => {
  it('are each in the app', () => {
    const missing: string[] = [];
    for (const t of GROUPS.flatMap((g) => g.videos)) {
      for (const [i, s] of t.steps.entries()) {
        // A step's locators are code: their source names the catalog lines they find.
        const code = [s.part, s.press, s.until, s.first, s.offCamera].map((f) => (f ? String(f) : '')).join('\n');
        const keys = [...code.matchAll(/ui(?:Text|Pattern)\)?\(\s*['"`]([\w.]+)['"`]/g)].map((m) => m[1]!);
        for (const key of [...keys, ...(s.help ? [s.help] : [])]) if (!hasLine(key)) missing.push(`${t.id} step ${i + 1}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
