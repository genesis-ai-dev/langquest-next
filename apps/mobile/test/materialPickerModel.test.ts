// New language's Reference material, one row for each kind (src/org/materialPickerModel.ts,
// decision 146 amended 2026-11-30): the order of the rows, what a closed row says, and the search inside a long one.
import { describe, expect, it } from 'vitest';
import type { MaterialChoice } from '../src/org/newLanguage';
import { FIND_FROM, findRows, groupSummary, materialGroups } from '../src/org/materialPickerModel';

const choice = (key: string, kind: MaterialChoice['kind'], label: string, sub = ''): MaterialChoice =>
  ({ key, kind, label, sub, itemId: null, shared: null, name: label });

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
    expect(groupSummary(guides!)).toBe("FIA's study guides in English · 1 of 2");
    expect(groupSummary(words!)).toBe('FIA key words in English · 1 of 1');
    // Three or more names would fill the row: the count alone.
    expect(groupSummary(bibles!)).toBe('3 of 9');
    expect(groupSummary(materialGroups(BIBLES, () => false)[0]!)).toBe('0 of 9');
    expect(groupSummary(materialGroups(GUIDES, () => true)[0]!)).toBe("FIA's study guides in English and Example's study guides in English · 2 of 2");
  });

  it('gives a long list a search that finds every word typed, in the name or its line, ignoring case and accents', () => {
    expect(BIBLES.length).toBeGreaterThanOrEqual(FIND_FROM);
    expect(findRows(BIBLES, 'king').map((x) => x.label)).toEqual(['King James Version']);
    expect(findRows(BIBLES, 'translation good').map((x) => x.label)).toEqual(['Good News Translation']);
    expect(findRows(BIBLES, 'standard nope')).toEqual([]);
    expect(findRows(BIBLES, 'réina').map((x) => x.label)).toEqual(['Reina-Valera']);
    expect(findRows(BIBLES, 'bible brain')).toHaveLength(BIBLES.length);
    expect(findRows(BIBLES, '')).toHaveLength(BIBLES.length);
  });
});
