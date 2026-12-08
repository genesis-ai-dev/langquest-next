// Key Words in rows (docs/decisions/2026-12-07-key-words-in-rows.md):
// Caleb (2026-12-04) wants a third column and more, from the partner's
// Kabwa Key Terms sheet: the words on one line all name the same thing, so
// a row joins them all, not two at a time. One word may be in two rows
// (Emuuma is vow and oath). A link made before rows (two words) reads as a
// row of its own.
import { describe, expect, it } from 'vitest';
import {
  applyLanguageSharedLinkEvent, emptyLanguageSharedLinks, emptyOrgState, foldOrg, type AnyEvent, type EventPayloads, type EventType, type KeyTermView
} from '@langquest-next/core';
import {
  addColumn, alreadyThere, columnChoices, columnRows, columnWords, defaultColumns, linkTarget, pickColumn, pickOptions, placedWords, removeColumn,
  rowIndex, rowKey, rowsMatching, rowsTable, sharedWord, TEAM, teamWord, type ColumnWord
} from '../src/keyTerms/columnsModel';

let n = 0;
const org = <T extends EventType>(type: T, payload: EventPayloads[T]): AnyEvent =>
  ({ id: `e${n}`, type, payload, orgId: 'o', streamId: '_org', actorId: 'lead', deviceId: 'dA', hlc: `${900000000000000 + n++}:000000:dA` }) as AnyEvent;
const abc = (a: string, b: string) => a.localeCompare(b);

const shared = foldOrg([
  org('v1.OrgKeyTermDefined', { termId: 'eng-vow', language: 'eng', term: 'vow', gloss: 'A promise made to God' }),
  org('v1.OrgKeyTermDefined', { termId: 'eng-oath', language: 'eng', term: 'oath', gloss: '' }),
  org('v1.OrgKeyTermDefined', { termId: 'eng-spirit', language: 'eng', term: 'spirit', gloss: '' }),
  org('v1.OrgKeyTermDefined', { termId: 'eng-ark', language: 'eng', term: 'ark', gloss: '' }),
  org('v1.OrgKeyTermDefined', { termId: 'eng-old', language: 'eng', term: 'old', gloss: '' }),
  org('v1.OrgKeyTermDefined', { termId: 'swh-nadhiri', language: 'swh', term: 'nadhiri', gloss: '' }),
  org('v1.OrgKeyTermDefined', { termId: 'swh-kiapo', language: 'swh', term: 'kiapo', gloss: '' }),
  org('v1.OrgKeyTermDefined', { termId: 'npi-atma', language: 'npi', term: 'आत्मा', gloss: '' }),
  org('v1.OrgKeyTermArchived', { termId: 'eng-old', archived: true }),
  org('v1.OrgKeyTermRowJoined', { rowId: 'r-vow', termId: 'eng-vow', joined: true }),
  org('v1.OrgKeyTermRowJoined', { rowId: 'r-vow', termId: 'swh-nadhiri', joined: true }),
  org('v1.OrgKeyTermRowJoined', { rowId: 'r-oath', termId: 'eng-oath', joined: true }),
  org('v1.OrgKeyTermRowJoined', { rowId: 'r-oath', termId: 'swh-kiapo', joined: true }),
  // A link from before rows: a row of its own.
  org('v1.OrgKeyTermLinked', { termId: 'eng-spirit', otherTermId: 'npi-atma', linked: true })
], emptyOrgState()).sharedKeyTerms!;
const words = Object.keys(shared.terms).map((termId) => {
  const t = shared.terms[termId]!;
  return { termId, language: t.language.value, term: t.term.value, gloss: t.gloss.value, archived: !!t.archived?.value };
});

const term = (termId: string, word: string, rendering: string): KeyTermView => ({
  termId, term: word, gloss: '', unitScope: [], adjustments: [], audioRenderings: [],
  renderings: rendering ? [{ renderingId: `r-${termId}`, rendering, context: '' }] : [],
  fields: { values: {}, items: {}, history: [] }
});
const team = [term('ras-emuuma', 'vow', 'Emuuma'), term('ras-none', 'ruach', '')];
const links = emptyLanguageSharedLinks();
let k = 0;
const join = (rowId: string, termId: string) => applyLanguageSharedLinkEvent(links, {
  id: `l${k}`, type: 'v1.KeyTermRowJoined', payload: { rowId, termId, joined: true }, orgId: 'o', streamId: 'L1', actorId: 't1', deviceId: 'dB', hlc: `${900000000000100 + k++}:000000:dB`
} as AnyEvent);
// Emuuma is vow and oath.
join('r-vow', 'ras-emuuma');
join('r-oath', 'ras-emuuma');

const index = rowIndex(shared, links);
const labels = (ws: readonly ColumnWord[]) => ws.map((w) => w.label);
const three = ['eng', 'swh', TEAM].map((key) => columnWords(key, words, team, abc));

describe('Key Words in rows', () => {
  it('offers the shared languages, English first, then the language open', () => {
    expect(columnChoices(words, ['eng', null, 'Not a code'], ['eng'], false)).toEqual(['eng', 'npi', 'swh']);
    expect(columnChoices(words, [], ['eng'], true)).toEqual(['eng', 'npi', 'swh', TEAM]);
  });

  it('opens a language on the shared languages its words share rows with, and its own words last; the organization on its three biggest', () => {
    expect(defaultColumns(words, index.rows, team.map((x) => x.termId), columnChoices(words, [], ['eng'], true))).toEqual(['eng', 'swh', TEAM]);
    expect(defaultColumns(words, index.rows, null, columnChoices(words, [], ['eng'], false))).toEqual(['eng', 'npi', 'swh']);
  });

  it('a language picked in another column swaps with it; + adds a column; never fewer than two', () => {
    expect(pickColumn(['eng', 'swh', TEAM], 0, TEAM)).toEqual([TEAM, 'swh', 'eng']);
    expect(pickColumn(['eng', 'swh'], 1, 'npi')).toEqual(['eng', 'npi']);
    expect(addColumn(['eng', 'swh'], ['eng', 'npi', 'swh'])).toEqual(['eng', 'swh', 'npi']);
    expect(removeColumn(['eng', 'swh', TEAM], 1)).toEqual(['eng', TEAM]);
    expect(removeColumn(['eng', 'swh'], 1)).toEqual(['eng', 'swh']);
  });

  it('one table row for each row, its words in their columns; a first-column word in no row shows alone', () => {
    const { rows, all, noLink } = columnRows(three, index, '', 'all');
    expect(rows.map((r) => r.cells.map(labels))).toEqual([
      [['ark'], [], []],
      [['oath'], ['kiapo'], ['Emuuma']],
      [['spirit'], [], []],
      [['vow'], ['nadhiri'], ['Emuuma']]
    ]);
    expect(rows[0]!.rowId).toBeNull();
    expect(rowKey(rows[0]!)).toBe('word:eng-ark');
    expect([all, noLink]).toEqual([4, 2]);
    // Emuuma is in two rows, so its pill shows 2.
    expect(index.of('ras-emuuma')).toHaveLength(2);
    expect(teamWord(team[1]!).label).toBe('ruach');
  });

  it('No link keeps the rows with an empty cell; search finds a word in any column', () => {
    expect(columnRows(three, index, '', 'noLink').rows.map((r) => labels(r.cells[0]!))).toEqual([['ark'], ['spirit']]);
    expect(columnRows(three, index, 'KIAPO', 'all').rows.map((r) => labels(r.cells[0]!))).toEqual([['oath']]);
    expect(columnRows(three, index, 'promise made', 'all').rows.map((r) => labels(r.cells[0]!))).toEqual([['vow']]);
  });

  it('+ offers every word of the column, the ones in the row ticked, each with the other rows it is in', () => {
    const shown = new Map(three.flat().map((w) => [w.termId, w]));
    const rows = columnRows(three, index, '', 'all').rows;
    const spirit = rows.find((r) => r.rowId === 'pair:eng-spirit|npi-atma')!;
    expect(pickOptions(spirit, three[2]!, shown, index, '').map((o) => [o.word.label, o.linked, o.elsewhere.map(labels)]))
      .toEqual([['Emuuma', false, [['vow', 'nadhiri'], ['oath', 'kiapo']]], ['ruach', false, []]]);
    const vow = rows.find((r) => r.rowId === 'r-vow')!;
    expect(pickOptions(vow, three[2]!, shown, index, 'emu').map((o) => [o.word.label, o.linked, o.elsewhere.map(labels)]))
      .toEqual([['Emuuma', true, [['oath', 'kiapo']]]]);
  });

  it('Add shows only for a typed word the column does not have', () => {
    expect(alreadyThere(three[1]!, ' Kiapo ')).toBe(true);
    expect(alreadyThere(three[1]!, 'ahadi')).toBe(false);
    expect(alreadyThere(three[1]!, '  ')).toBe(true);
  });

  it("a word's rows as a small table: a column for each language they use, English first, the open language last", () => {
    const placed = placedWords(words, team);
    const table = rowsTable(index.of('ras-emuuma'), placed, ['eng']);
    expect(table.columns).toEqual(['eng', 'swh', TEAM]);
    expect(table.rows.map((r) => r.cells.map(labels))).toEqual([[['vow'], ['nadhiri'], ['Emuuma']], [['oath'], ['kiapo'], ['Emuuma']]]);
    // A word put away does not show.
    expect(placed.has('eng-old')).toBe(false);
    expect(sharedWord(words.find((w) => w.termId === 'eng-vow')!).gloss).toBe('A promise made to God');
  });

  it('Add a key word finds the rows a typed word is in', () => {
    const placed = placedWords(words, team);
    expect(rowsMatching(index, placed, 'oath').map((r) => r.rowId)).toEqual(['r-oath']);
    expect(rowsMatching(index, placed, 'emuuma').map((r) => r.rowId)).toEqual(['r-vow', 'r-oath']);
    expect(rowsMatching(index, placed, ' ')).toEqual([]);
  });

  it("Link puts a word in the picked word's row, else the picked word in the word's row, else both in a new row", () => {
    expect(linkTarget(index, 'eng-spirit', 'swh-nadhiri')).toEqual({ row: 'r-vow', words: ['eng-spirit'] });
    expect(linkTarget(index, 'eng-ark', 'npi-atma')).toEqual({ row: 'pair:eng-spirit|npi-atma', words: ['eng-ark'] });
    expect(linkTarget(index, 'eng-vow', 'ras-none')).toEqual({ row: 'r-vow', words: ['ras-none'] });
    expect(linkTarget(index, 'eng-ark', 'ras-none')).toEqual({ row: null, words: ['eng-ark', 'ras-none'] });
    expect(linkTarget(index, 'eng-vow', 'swh-nadhiri')).toEqual({ row: 'r-vow', words: [] });
  });
});
