// The key words list in columns (Caleb, 2026-12-01: "as it's shown in the
// first two images", the 11-30 mockups; 2026-12-04: a third column and more,
// docs/decisions/2026-12-07-key-words-in-rows.md): a language in each
// column, and one table row for each row of words that mean the same thing,
// its words in their languages' columns. A column is one of the
// organization's shared languages (by code) or the open language's own words
// (TEAM), at most once each; two team languages never face each other
// (docs/decisions/2026-11-30-shared-key-words.md). A word in no row shows
// alone, when it is in the first column. Pure: no React, so it is tested
// (test/columnsModel.test.ts).
import { type KeyTermRow, type KeyTermView, type LanguageSharedLinks, type OrgSharedKeyTerms, type SharedKeyTerm, type SharedKeyTermRecording, keyTermRows } from '@langquest-next/core';
import { sameLanguage } from '../reference/languageCodesModel';
import { ourWord } from './model';

/** The open language's own words, as a column. */
export const TEAM = '@team';

/** A shared language's code ("eng"), or TEAM. */
export type ColumnKey = string;

/** One word in a cell: a shared word or one of the open language's words. */
export interface ColumnWord {
  termId: string;
  /** What the pill says: a shared word's word; the team's word for a team word, else its key term. */
  label: string;
  gloss: string;
  team: boolean;
  /** A team word's status (keyTermFields.ts): 'preferred', 'inUse', 'doNotUse', or ''. */
  status: string;
  /** A shared word said aloud (docs/decisions/2026-12-03-shared-key-words-are-recorded.md). */
  recording?: SharedKeyTermRecording;
}

/** A table row: a row of words (null for a first-column word in no row yet), and its words in each column. */
export interface ColumnRow {
  rowId: string | null;
  cells: ColumnWord[][];
}

export type ColumnFilter = 'all' | 'noLink';

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const has = (w: ColumnWord, q: string) => fold(w.label).includes(q) || fold(w.gloss).includes(q);

/**
 * The languages a column can show: the shared words' languages and `more`
 * (English, the reader's, the teams' own codes), each once, ranked by
 * `first` then code; then TEAM when a language is open.
 */
export function columnChoices(words: readonly Pick<SharedKeyTerm, 'language' | 'archived'>[], more: readonly (string | null | undefined)[], first: readonly string[], team: boolean): ColumnKey[] {
  const out: string[] = [];
  for (const code of [...words.filter((w) => !w.archived).map((w) => w.language), ...more]) {
    if (code && /^[a-z0-9-]{2,40}$/.test(code) && !out.some((c) => sameLanguage(c, code))) out.push(code);
  }
  const rank = (code: string) => {
    const i = first.findIndex((f) => sameLanguage(f, code));
    return i < 0 ? first.length : i;
  };
  out.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
  return team ? [...out, TEAM] : out;
}

/**
 * The columns a list opens on. With a language open: the shared languages
 * its words share rows with most (at most two), then its own words. Else the
 * shared languages with the most words (at most three), in `choices` order.
 * Never fewer than two columns while there are two to show.
 */
export function defaultColumns(words: readonly SharedKeyTerm[], rows: readonly KeyTermRow[], team: readonly string[] | null, choices: readonly ColumnKey[]): ColumnKey[] {
  const shared = choices.filter((c) => c !== TEAM);
  const byId = new Map(words.filter((w) => !w.archived).map((w) => [w.termId, w]));
  const count = new Map<string, number>();
  for (const w of byId.values()) count.set(w.language, (count.get(w.language) ?? 0) + 1);
  const withWords = shared.filter((c) => count.has(c));
  const order = (a: string, b: string) => shared.indexOf(a) - shared.indexOf(b);
  if (team) {
    const own = new Set(team);
    const beside = new Map<string, number>();
    for (const r of rows) {
      if (!r.termIds.some((id) => own.has(id))) continue;
      for (const lang of new Set(r.termIds.flatMap((id) => (byId.get(id) ? [byId.get(id)!.language] : [])))) beside.set(lang, (beside.get(lang) ?? 0) + 1);
    }
    const most = [...beside.entries()].sort((a, b) => b[1] - a[1] || order(a[0], b[0])).map(([c]) => c).filter((c) => shared.includes(c)).slice(0, 2);
    const left = most.length ? most.sort(order) : [withWords[0] ?? shared[0]].filter((c): c is string => !!c);
    return [...left, TEAM];
  }
  const top = [...withWords].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0) || order(a, b)).slice(0, 3).sort(order);
  for (const c of shared) if (top.length < 2 && !top.includes(c)) top.push(c);
  return top.length ? top : [''];
}

/** A new language in one column; the language of another column swaps with it, as the two columns did. */
export function pickColumn(columns: readonly ColumnKey[], at: number, key: ColumnKey): ColumnKey[] {
  const next = [...columns];
  const other = next.indexOf(key);
  if (other >= 0 && other !== at) next[other] = next[at]!;
  next[at] = key;
  return next;
}

/** Another column at the end: the first language not shown yet, else none. */
export function addColumn(columns: readonly ColumnKey[], choices: readonly ColumnKey[]): ColumnKey[] {
  const next = choices.find((c) => !columns.includes(c));
  return next === undefined ? [...columns] : [...columns, next];
}

/** One column fewer; never fewer than two. */
export function removeColumn(columns: readonly ColumnKey[], at: number): ColumnKey[] {
  return columns.length <= 2 ? [...columns] : columns.filter((_, i) => i !== at);
}

/** The words of one column, in the reader's alphabet. */
export function columnWords(key: ColumnKey, words: readonly SharedKeyTerm[], team: readonly KeyTermView[], compare: (a: string, b: string) => number): ColumnWord[] {
  const out: ColumnWord[] = key === TEAM
    ? team.map(teamWord)
    : words.filter((w) => !w.archived && sameLanguage(w.language, key)).map(sharedWord);
  return out.sort((a, b) => compare(a.label, b.label));
}

export const sharedWord = (w: SharedKeyTerm): ColumnWord => ({ termId: w.termId, label: w.term, gloss: w.gloss, team: false, status: '', ...(w.recording ? { recording: w.recording } : {}) });

export function teamWord(term: KeyTermView): ColumnWord {
  const word = ourWord(term);
  return { termId: term.termId, label: word.kind === 'text' ? word.text : term.term, gloss: term.gloss, team: true, status: term.fields?.values['status']?.value ?? '' };
}

/** Every row, and the rows each word is in. */
export interface RowIndex {
  rows: readonly KeyTermRow[];
  of: (termId: string) => readonly KeyTermRow[];
}

/** The rows as the open language sees them (else as the organization does), indexed by word. */
export function rowIndex(org: OrgSharedKeyTerms | undefined, team: LanguageSharedLinks | null | undefined): RowIndex {
  const rows = keyTermRows(org, team);
  const by = new Map<string, KeyTermRow[]>();
  for (const r of rows) for (const id of r.termIds) by.set(id, [...(by.get(id) ?? []), r]);
  return { rows, of: (termId) => by.get(termId) ?? [] };
}

/**
 * The table rows, and how many there are in all and with an empty cell.
 * Each row with a word in a column shown is a table row; a first-column word
 * in no row is one too. A row shows when one of its words matches what was
 * typed; `filter` 'noLink' keeps the rows with an empty cell. Rows by their
 * first column's word, then by the next column's.
 */
export function columnRows(columns: readonly (readonly ColumnWord[])[], index: RowIndex, query: string, filter: ColumnFilter): { rows: ColumnRow[]; all: number; noLink: number } {
  const where = new Map<string, { at: number; word: ColumnWord; rank: number }>();
  columns.forEach((list, at) => list.forEach((word, rank) => { if (!where.has(word.termId)) where.set(word.termId, { at, word, rank }); }));
  const out: (ColumnRow & { key: number[] })[] = [];
  for (const r of index.rows) {
    const cells: ColumnWord[][] = columns.map(() => []);
    for (const id of r.termIds) {
      const w = where.get(id);
      if (w) cells[w.at]!.push(w.word);
    }
    if (cells.every((c) => c.length === 0)) continue;
    for (const c of cells) c.sort((a, b) => where.get(a.termId)!.rank - where.get(b.termId)!.rank);
    out.push({ rowId: r.rowId, cells, key: cells.map((c) => (c.length ? where.get(c[0]!.termId)!.rank : Infinity)) });
  }
  (columns[0] ?? []).forEach((word, rank) => {
    if (index.of(word.termId).length === 0) out.push({ rowId: null, cells: columns.map((_, at) => (at === 0 ? [word] : [])), key: columns.map((_, at) => (at === 0 ? rank : Infinity)) });
  });
  out.sort((a, b) => {
    for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return a.key[i]! < b.key[i]! ? -1 : 1;
    return 0;
  });
  const q = fold(query.trim());
  const found = (q ? out.filter((r) => r.cells.some((c) => c.some((w) => has(w, q)))) : out).map(({ rowId, cells }) => ({ rowId, cells }));
  const noLink = found.filter((r) => r.cells.some((c) => c.length === 0));
  return { rows: filter === 'noLink' ? noLink : found, all: found.length, noLink: noLink.length };
}

/** A row's key: its id, or the id of its only word when it is in no row yet. */
export const rowKey = (row: ColumnRow): string => row.rowId ?? `word:${row.cells.flat()[0]?.termId ?? ''}`;

/** The word a row is named by: its first word, column by column. */
export const rowName = (row: ColumnRow): ColumnWord | undefined => row.cells.flat()[0];

/** A word + offers for a cell: in this row or not, and the words of the other rows it is in. */
export interface PickOption {
  word: ColumnWord;
  linked: boolean;
  /** For each other row the word is in, that row's other words in the columns shown. */
  elsewhere: ColumnWord[][];
}

/**
 * What + offers for one cell: every word of that column matching what was
 * typed, the ones in the row ticked, each with the other rows it is in.
 * A word in another row is offered too, as one word may be in two rows
 * ("Emuuma" is vow and oath).
 */
export function pickOptions(row: ColumnRow, column: readonly ColumnWord[], shown: ReadonlyMap<string, ColumnWord>, index: RowIndex, query: string): PickOption[] {
  const q = fold(query.trim());
  const inRow = new Set(row.rowId ? (index.rows.find((r) => r.rowId === row.rowId)?.termIds ?? []) : row.cells.flat().map((w) => w.termId));
  return column.filter((w) => !q || has(w, q)).map((word) => ({
    word,
    linked: !!row.rowId && inRow.has(word.termId),
    elsewhere: index.of(word.termId).filter((r) => r.rowId !== row.rowId)
      .map((r) => r.termIds.filter((id) => id !== word.termId).flatMap((id) => (shown.get(id) ? [shown.get(id)!] : [])))
      .filter((ws) => ws.length > 0)
  }));
}

/** Is a typed word already in the column, so that "Add" is not offered? */
export function alreadyThere(column: readonly ColumnWord[], typed: string): boolean {
  const q = fold(typed.trim());
  return !q || column.some((w) => fold(w.label) === q);
}

// ---- rows outside the list: a word's page, its sheet, Add a key word ----

/** A word and the column it goes in: its shared language's code, or TEAM. */
export interface PlacedWord {
  word: ColumnWord;
  key: ColumnKey;
}

/** Every word that a row can show, by id: the shared words not put away, and the open language's words. */
export function placedWords(shared: readonly SharedKeyTerm[], team: readonly KeyTermView[]): Map<string, PlacedWord> {
  const out = new Map<string, PlacedWord>();
  for (const w of shared) if (!w.archived) out.set(w.termId, { word: sharedWord(w), key: w.language });
  for (const x of team) out.set(x.termId, { word: teamWord(x), key: TEAM });
  return out;
}

/** Some rows as a small table (RowTable.tsx). */
export interface RowsTable {
  columns: ColumnKey[];
  rows: ColumnRow[];
}

/**
 * Rows as a small table: a column for each language their words are in,
 * those in `first` first, then by code, and the open language's own words
 * last, always with `withTeam` (Add a key word, where the new word goes
 * there). A word that cannot show (put away, or another language's) is left
 * out.
 */
export function rowsTable(rows: readonly KeyTermRow[], words: ReadonlyMap<string, PlacedWord>, first: readonly ColumnKey[], withTeam = false): RowsTable {
  const keys: ColumnKey[] = withTeam ? [TEAM] : [];
  for (const r of rows) for (const id of r.termIds) {
    const w = words.get(id);
    if (w && !keys.some((k) => k === w.key || (k !== TEAM && w.key !== TEAM && sameLanguage(k, w.key)))) keys.push(w.key);
  }
  const rank = (k: ColumnKey) => {
    if (k === TEAM) return Infinity;
    const i = first.findIndex((f) => f !== TEAM && sameLanguage(f, k));
    return i < 0 ? first.length : i;
  };
  keys.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
  const at = (key: ColumnKey) => keys.findIndex((k) => k === key || (k !== TEAM && key !== TEAM && sameLanguage(k, key)));
  return {
    columns: keys,
    rows: rows.map((r) => {
      const cells: ColumnWord[][] = keys.map(() => []);
      for (const id of r.termIds) {
        const w = words.get(id);
        if (w) cells[at(w.key)]!.push(w.word);
      }
      return { rowId: r.rowId, cells };
    }).filter((r) => r.cells.some((c) => c.length > 0))
  };
}

/** The rows with a word that matches what was typed, in its word or its meaning (Add a key word); none for nothing typed. */
export function rowsMatching(index: RowIndex, words: ReadonlyMap<string, PlacedWord>, query: string, max = 5): KeyTermRow[] {
  const q = fold(query.trim());
  if (!q) return [];
  return index.rows.filter((r) => r.termIds.some((id) => {
    const w = words.get(id);
    return !!w && has(w.word, q);
  })).slice(0, max);
}

/**
 * Where "Link" puts two words (a word's page, Link to a shared word): in
 * the picked word's first row, else in the word's own first row, else in a
 * new row with both. `row` null means a new row.
 */
export function linkTarget(index: RowIndex, termId: string, picked: string): { row: string | null; words: string[] } {
  const theirs = index.of(picked)[0];
  if (theirs) return { row: theirs.rowId, words: theirs.termIds.includes(termId) ? [] : [termId] };
  const ours = index.of(termId)[0];
  if (ours) return { row: ours.rowId, words: [picked] };
  return { row: null, words: [termId, picked] };
}
