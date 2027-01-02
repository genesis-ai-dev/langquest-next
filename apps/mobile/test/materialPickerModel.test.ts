// Reference material as one row for each kind (src/reference/kindFoldModel.ts, src/org/materialPickerModel.ts,
// decision 146 amended 2026-11-30 and 2026-12-22): the order of the rows, what a closed row says, its languages,
// and the search inside a long one.
import { describe, expect, it } from 'vitest';
import type { MaterialChoice } from '../src/org/newLanguage';
import { materialGroups, type TickedChoice } from '../src/org/materialPickerModel';
import { FIND_FROM, findRows, foldSummary, languageParts, onCount } from '../src/reference/kindFoldModel';

const choice = (key: string, kind: MaterialChoice['kind'], label: string, sub = ''): MaterialChoice =>
  ({ key, kind, label, sub, itemId: null, shared: null, name: label });

/** Offers as rows with none ticked but `ticked`. */
const off = (items: readonly MaterialChoice[], ...ticked: string[]): TickedChoice[] => items.map((x) => ({ ...x, on: ticked.includes(x.key) }));

const BIBLES = ['World English Bible', 'King James Version', 'Reina-Valera', 'New Living Translation', 'Good News Translation',
  'The Message', 'Free Bible Version', 'Berean Standard Bible', 'Open English Bible'].map((n, i) => choice(`b${i}`, 'source', n, 'English · Bible Brain'));
const GUIDES = [choice('g0', 'guide', "FIA's study guides in English"), choice('g1', 'guide', "Example's study guides in English")];
const WORDS = [choice('w0', 'words', 'FIA key words in English')];

describe('the rows of New language\'s Reference material', () => {
  it('shows Bibles, study guides, key words and notes in that order, and no row for a kind with nothing offered', () => {
    // The offers come Bibles last here; the rows keep their own order.
    const groups = materialGroups([...WORDS, ...GUIDES, ...BIBLES], () => false);
    expect(groups.map((g) => g.kind)).toEqual(['source', 'guide', 'words']);
    expect(groups[0]!.rows).toHaveLength(BIBLES.length);
  });

  it('says how many of how many are ticked, with the names when one or two are', () => {
    const ticked = new Set(['g0', 'w0', 'b0', 'b1', 'b2']);
    const [bibles, guides, words] = materialGroups([...BIBLES, ...GUIDES, ...WORDS], (k) => ticked.has(k));
    expect(foldSummary(guides!.rows)).toBe("FIA's study guides in English · 1\u00a0of\u00a02");
    expect(foldSummary(words!.rows)).toBe('FIA key words in English · 1\u00a0of\u00a01');
    // Three or more names would fill the row: the count alone.
    expect(foldSummary(bibles!.rows)).toBe('3\u00a0of\u00a09');
    expect(foldSummary(materialGroups(BIBLES, () => false)[0]!.rows)).toBe('0\u00a0of\u00a09');
    expect(foldSummary(materialGroups(GUIDES, () => true)[0]!.rows)).toBe("FIA's study guides in English and Example's study guides in English · 2\u00a0of\u00a02");
  });

  it('gives a long list a search that finds every word typed, in the name or its line, ignoring case and accents', () => {
    const rows = off(BIBLES);
    expect(rows.length).toBeGreaterThanOrEqual(FIND_FROM);
    expect(findRows(rows, 'king').map((x) => x.label)).toEqual(['King James Version']);
    expect(findRows(rows, 'translation good').map((x) => x.label)).toEqual(['Good News Translation']);
    expect(findRows(rows, 'standard nope')).toEqual([]);
    expect(findRows(rows, 'réina').map((x) => x.label)).toEqual(['Reina-Valera']);
    expect(findRows(rows, 'bible brain')).toHaveLength(BIBLES.length);
    expect(findRows(rows, '')).toHaveLength(BIBLES.length);
  });
});

describe('a kind\'s rows by language, when the team reads more than one', () => {
  const inLang = (key: string, label: string, languages: string[]): TickedChoice => ({ ...choice(key, 'source', label), languages, on: false });
  const english = off(BIBLES, 'b0').map((b) => ({ ...b, languages: ['eng'] }));
  const korean = inLang('k0', 'Korean Revised Version', ['kor']);

  it('puts the one Korean Bible in a part of its own, after English, in the order the team lists its languages', () => {
    const parts = languageParts([...english.slice(0, 4), korean, ...english.slice(4)], ['eng', 'kor']);
    expect(parts.map((p) => p.language)).toEqual(['eng', 'kor']);
    expect(parts[0]!.rows.map((x) => x.key)).toEqual(english.map((x) => x.key));
    expect(parts[1]!.rows).toEqual([korean]);
    expect(onCount(parts[0]!.rows)).toBe('1\u00a0of\u00a09');
    expect(onCount(parts[1]!.rows)).toBe('0\u00a0of\u00a01');
    expect(languageParts([korean, ...english], ['kor', 'eng']).map((p) => p.language)).toEqual(['kor', 'eng']);
  });

  it('shows one list, as before, when every row is in one language', () => {
    expect(languageParts(english, ['eng', 'kor'])).toEqual([]);
    expect(languageParts([korean], ['eng', 'kor'])).toEqual([]);
  });

  it('matches a row by its languoid\'s code too; one that gives none goes under English, one in another language after the team\'s', () => {
    const parts = languageParts([inLang('m', 'By languoid', ['xyz', 'kor']), inLang('n', 'No language', []), inLang('s', 'Swahili', ['swh'])], ['kor', 'eng']);
    expect(parts.map((p) => [p.language, p.rows.map((x) => x.key)])).toEqual([['kor', ['m']], ['eng', ['n']], ['swh', ['s']]]);
  });
});
