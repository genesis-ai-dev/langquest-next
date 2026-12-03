// The key words list in two columns (Caleb, 2026-12-01: "as it's shown in
// the first two images", the 11-30 mockups): a language on each side, one
// row for each word of the left language, and in its right cell the words of
// the right language linked to it. A column is one of the organization's
// shared languages (by code) or the open language's own words (TEAM); two
// team languages never face each other, as a link never joins them
// (docs/decisions/2026-11-30-shared-key-words.md). Pure: no React, so it is
// tested (test/columnsModel.test.ts).
import type { KeyTermView, LanguageSharedLinks, OrgSharedKeyTerms, SharedKeyTerm, SharedKeyTermRecording } from '@langquest-next/core';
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

/** A row: a word of the left language, and the words of the right language linked to it. */
export interface ColumnRow {
  left: ColumnWord;
  right: ColumnWord[];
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
 * The two columns a list opens on. With a language open: on the left the
 * shared language its words link to most (else the first with words), on
 * the right its own words. Else the two shared languages with the most words,
 * in `choices` order.
 */
export function defaultColumns(words: readonly SharedKeyTerm[], links: LanguageSharedLinks | undefined, choices: readonly ColumnKey[], team: boolean): [ColumnKey, ColumnKey] {
  const shared = choices.filter((c) => c !== TEAM);
  const count = new Map<string, number>();
  for (const w of words) if (!w.archived) count.set(w.language, (count.get(w.language) ?? 0) + 1);
  const withWords = shared.filter((c) => count.has(c));
  if (team) {
    const byId = new Map(words.map((w) => [w.termId, w]));
    const linked = new Map<string, number>();
    for (const l of Object.values(links?.links ?? {})) {
      const w = l.value ? byId.get(l.b) : undefined;
      if (w && !w.archived) linked.set(w.language, (linked.get(w.language) ?? 0) + 1);
    }
    const most = [...linked.entries()].sort((a, b) => b[1] - a[1] || shared.indexOf(a[0]) - shared.indexOf(b[0]))[0]?.[0];
    return [most ?? withWords[0] ?? shared[0] ?? TEAM, TEAM];
  }
  const top = [...withWords].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0) || shared.indexOf(a) - shared.indexOf(b)).slice(0, 2)
    .sort((a, b) => shared.indexOf(a) - shared.indexOf(b));
  const left = top[0] ?? shared[0] ?? '';
  const right = top[1] ?? shared.find((c) => c !== left) ?? left;
  return [left, right];
}

/** A new language on one side; the same language on both sides swaps them, as on the Key Words List page. */
export function pickColumn(columns: readonly [ColumnKey, ColumnKey], side: 0 | 1, key: ColumnKey): [ColumnKey, ColumnKey] {
  const next: [ColumnKey, ColumnKey] = [columns[0], columns[1]];
  if (next[1 - side] === key) next[1 - side] = next[side];
  next[side] = key;
  return next;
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

/** Every link, both ways: shared word to shared word, and team word to shared word and back. */
export interface LinkIndex {
  of: (termId: string) => readonly string[];
}

export function linkIndex(org: OrgSharedKeyTerms | undefined, team: LanguageSharedLinks | undefined): LinkIndex {
  const by = new Map<string, string[]>();
  const add = (a: string, b: string) => {
    const list = by.get(a) ?? [];
    if (!list.includes(b)) list.push(b);
    by.set(a, list);
  };
  for (const l of [...Object.values(org?.links ?? {}), ...Object.values(team?.links ?? {})]) {
    if (!l.value) continue;
    add(l.a, l.b);
    add(l.b, l.a);
  }
  return { of: (termId) => by.get(termId) ?? [] };
}

/**
 * The rows, and how many there are in all and with nothing on the right.
 * A row shows when its left word, or a word on its right, matches what was
 * typed; `filter` 'noLink' keeps the rows with nothing on the right.
 */
export function columnRows(left: readonly ColumnWord[], right: readonly ColumnWord[], index: LinkIndex, query: string, filter: ColumnFilter): { rows: ColumnRow[]; all: number; noLink: number } {
  const rightById = new Map(right.map((w) => [w.termId, w]));
  const all = left.map((w) => ({ left: w, right: index.of(w.termId).flatMap((id) => (rightById.has(id) ? [rightById.get(id)!] : [])) }));
  for (const row of all) row.right.sort((a, b) => right.indexOf(a) - right.indexOf(b));
  const q = fold(query.trim());
  const found = q ? all.filter((r) => has(r.left, q) || r.right.some((w) => has(w, q))) : all;
  const noLink = found.filter((r) => r.right.length === 0);
  return { rows: filter === 'noLink' ? noLink : found, all: found.length, noLink: noLink.length };
}

/** A word on the right the picker offers: linked or not, and the words a chain goes through when it is only suggested. */
export interface PickOption {
  word: ColumnWord;
  linked: boolean;
  via: ColumnWord[];
}

/**
 * What + offers for a row: first the suggestions (words of the right
 * language one link past the left word's links, through a shared word),
 * then every word of the right language, the linked ones ticked; those
 * matching what was typed. A chain only suggests (Caleb, 2026-11-28).
 */
export function pickOptions(row: ColumnRow, right: readonly ColumnWord[], all: ReadonlyMap<string, ColumnWord>, index: LinkIndex, query: string): { suggested: PickOption[]; rest: PickOption[] } {
  const q = fold(query.trim());
  const linked = new Set(row.right.map((w) => w.termId));
  const rightIds = new Set(right.map((w) => w.termId));
  const via = new Map<string, ColumnWord[]>();
  for (const mid of index.of(row.left.termId)) {
    const through = all.get(mid);
    // A chain goes through a shared word: two team words never link.
    if (!through || through.team || rightIds.has(mid)) continue;
    for (const end of index.of(mid)) {
      if (end === row.left.termId || linked.has(end) || !rightIds.has(end)) continue;
      const list = via.get(end) ?? [];
      if (!list.includes(through)) list.push(through);
      via.set(end, list);
    }
  }
  const match = (w: ColumnWord) => !q || has(w, q);
  const suggested = right.filter((w) => via.has(w.termId) && match(w)).map((word) => ({ word, linked: false, via: via.get(word.termId)! }));
  const rest = right.filter((w) => !via.has(w.termId) && match(w)).map((word) => ({ word, linked: linked.has(word.termId), via: [] }));
  return { suggested, rest };
}

/** Is a typed word already in the right column, so that "Add" is not offered? */
export function alreadyThere(right: readonly ColumnWord[], typed: string): boolean {
  const q = fold(typed.trim());
  return !q || right.some((w) => fold(w.label) === q);
}
