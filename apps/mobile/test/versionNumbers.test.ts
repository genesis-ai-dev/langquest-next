import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addCatalog, showLanguage, t } from '../src/i18n';
import { formatNumber } from '../src/i18n/format';
import { UI_LANGUAGES, type UiLanguage } from '../src/i18n/languages';
import { versionTitle } from '../src/passage/passageView';
import { lastCheckLine } from '../src/passage/recordModel';
import { appFiles } from './uiText';

// A version's number in the digits of the language showing (LAN-594): the
// recorder's header said "সংস্করণ 2 রেকর্ড হচ্ছে" in Bangla, where the rest of
// the screen says ২. The catalog formats the number ("{{n, number}}") and the
// code hands it over plain, so a line cannot miss it or have it twice.

type Tree = { [k: string]: string | Tree };
const catalog = (code: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../src/i18n', `${code}.json`), 'utf8')) as Tree;
const leaves = (tree: Tree, prefix = ''): [string, string][] =>
  Object.entries(tree).flatMap(([k, v]) => (typeof v === 'string' ? [[prefix + k, v] as [string, string]] : leaves(v, `${prefix}${k}.`)));

/** The values that are numbers in a line that names a version by its number: the version's, and a part's beside it. */
const NUMBERS = new Set(['n', 'number', 'version', 'from', 'now', 'answer', 'part']);
/** English's lines with a number right after "version" (or "v"), and the numbers each holds. */
const lines = leaves(catalog('en'))
  .filter(([, text]) => [...text.matchAll(/\bv(?:ersion )?\{\{(\w+)/gi)].some((m) => NUMBERS.has(m[1]!)))
  .map(([key, text]) => {
    const names = [...text.matchAll(/\{\{(\w+)/g)].map((m) => m[1]!);
    return { key, numbers: names.filter((n) => NUMBERS.has(n)), words: names.filter((n) => !NUMBERS.has(n)) };
  });

const say = (key: string, values: Record<string, unknown>) => (t as unknown as (k: string, v: Record<string, unknown>) => string)(key, values);
function show(code: UiLanguage) {
  if (code !== 'en') addCatalog(code, catalog(code));
  showLanguage(code);
}

afterEach(() => showLanguage('en'));

describe('a version’s number, in the digits of the language showing (LAN-594)', () => {
  it('finds the lines that name a version by its number, those the code used to format too', () => {
    expect(lines.map((l) => l.key)).toEqual(expect.arrayContaining([
      'translate.recordingVersion', 'passage.view.version', 'review.parts.madeFromOlder',
      'library.sourceLine.version', 'library.sourceLine.versionCopied', 'org.newLanguage.version',
      'passage.ask.last.good', 'passage.ask.last.changes', 'passage.ask.last.answered', 'passage.ask.last.kept', 'passage.ask.last.recorded'
    ]));
  });

  for (const lang of UI_LANGUAGES) {
    it(`formats each of them in ${lang.english}`, () => {
      show(lang.code);
      const wrong: string[] = [];
      for (const { key, numbers, words } of lines) {
        // Five digits, a different number for each value: every language groups them or has digits of its own.
        const values = numbers.map((name, i) => [name, 12_345 + i] as const);
        const said = say(key, Object.fromEntries([...values, ...words.map((w) => [w, 'X'] as const)]));
        if (values.some(([, n]) => !said.includes(formatNumber(n)))) wrong.push(`${key}: ${said}`);
      }
      expect(wrong).toEqual([]);
    });
  }

  it('says the version being recorded as the rest of the screen says numbers', () => {
    const said = (code: UiLanguage) => { show(code); return t('translate.recordingVersion', { n: 2 }); };
    expect(said('en')).toBe('Recording Version 2');
    expect(said('bn')).toBe('সংস্করণ ২ রেকর্ড হচ্ছে');
    expect(said('ne')).toContain('२');
    expect(said('my')).toContain('၂');
    show('bn');
    expect(versionTitle(2)).toBe('সংস্করণ ২');
  });

  it('says the last check of a passage with the numbers of its versions', () => {
    show('bn');
    const line = (review: object) => lastCheckLine({
      reviews: [{ kindId: 'peer', versionN: 1, by: 'rita', ...review }], versions: [{ takeId: 'second', n: 2 }]
    } as unknown as Parameters<typeof lastCheckLine>[0], 'peer', () => 'Rita');
    for (const review of [{ outcome: 'looks_good' }, { outcome: 'recorded' }, { outcome: 'needs_changes' }, { outcome: 'needs_changes', response: { decision: 'kept' } }]) {
      expect(line(review)).toMatch(/^[^0-9]*সংস্করণ ১[^0-9]*$/);
    }
    expect(line({ outcome: 'needs_changes', response: { decision: 'revised', revisedTakeId: 'second' } })).toMatch(/^[^0-9]*সংস্করণ ১[^0-9]*সংস্করণ ২[^0-9]*$/);
  });

  it('gets each number plain from the code: one formatted twice is not a number', () => {
    const keys = new Set(lines.map((l) => l.key));
    const twice = appFiles(join(import.meta.dirname, '..')).flatMap((path) => [...readFileSync(path, 'utf8').matchAll(/\bt\('([\w.]+)',\s*\{[^}]*\bformatNumber\(/g)]
      .filter((m) => keys.has(m[1]!)).map((m) => `${path}: ${m[1]}`));
    expect(twice).toEqual([]);
  });
});
