import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { SCRIPTS } from './all';
import { appWords, type Catalog } from './words';

// A video finds the app's words by their catalog line (ui.ts uiText, uiPattern, a step's help). A line the
// app no longer has stops the film at that step in every language: "Then ask for the peer check" went on
// 2026-12-18, and Record a passage failed each night after (LAN-295).

const en = appWords('en');
const hasLine = (key: string) => typeof key.split('.').reduce<string | Catalog | undefined>((at, k) => (typeof at === 'object' ? at[k] : undefined), en) === 'string';

describe('the catalog lines a video names', () => {
  it('are each in the app', () => {
    const missing: string[] = [];
    for (const t of Object.values(SCRIPTS)) {
      for (const [i, s] of t.steps.entries()) {
        // A step's locators are code: their source names the catalog lines they find.
        const code = [s.part, s.press, s.until, s.first, s.offCamera].map((f) => (f ? String(f) : '')).join('\n');
        const keys = [...code.matchAll(/ui(?:Text|Pattern)\)?\(\s*['"`]([\w.]+)['"`]/g)].map((m) => m[1]!);
        for (const m of code.matchAll(/uiCounted\)?\(\s*['"`]([\w.]+)['"`]/g)) keys.push(`${m[1]!}_other`);
        for (const key of [...keys, ...(s.help ? [s.help] : [])]) if (!hasLine(key)) missing.push(`${t.id} step ${i + 1}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

// "Tap Import." said "Gusa Ingiza" in Swahili while the button said "Leta lugha 1": a person looks for a word that is
// not on the screen. Bengali, Hindi, Nepali and Spanish had the same fault (2026-12-28).
describe('a line that says "Tap" and a button', () => {
  const words = (c: string | Catalog, at = ''): [string, string][] => Object.entries(c).flatMap(([k, v]) => (typeof v === 'string' ? [[`${at}${k}`, v] as [string, string]] : words(v, `${at}${k}.`)));
  const lineOf = (c: Catalog, key: string) => key.split('.').reduce<string | Catalog | undefined>((at, k) => (typeof at === 'object' ? at[k] : undefined), c);
  const plain = (s: string) => s.normalize('NFC').toLowerCase();
  const dir = path.join(import.meta.dirname, 'lines');
  const english = words(en);

  it.each(readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)))('says a word of that button as the app shows it: %s', (language) => {
    const catalog = appWords(language as Parameters<typeof appWords>[0]);
    const wrong: string[] = [];
    for (const [line, said] of Object.entries(JSON.parse(readFileSync(path.join(dir, `${language}.json`), 'utf8')) as Record<string, string>)) {
      const button = /^(?:Tap|then|and) ([A-Z][^.,]*)[.,]$/.exec(line)?.[1];
      if (!button) continue;
      // The button's own line, else the one that goes on with a number ("Import 2 languages").
      const same = english.filter(([, v]) => v === button);
      const keys = (same.length ? same : english.filter(([, v]) => v.startsWith(`${button} {{count`))).map(([k]) => k);
      const shown = keys.flatMap((k) => { const v = lineOf(catalog, k); return typeof v === 'string' ? [v] : []; });
      const has = shown.some((v) => plain(v).replace(/\{\{.*?\}\}/g, ' ').split(/[\s:]+/).some((w) => /\p{L}/u.test(w) && (w.length > 1 || shown.includes(w)) && plain(said).includes(w)));
      if (shown.length && !has) wrong.push(`"${line}" is said "${said}", and the button says "${shown[0]}"`);
    }
    expect(wrong).toEqual([]);
  });
});
