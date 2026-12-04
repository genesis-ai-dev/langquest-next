// The organization's shared key words as the screens show them
// (docs/decisions/2026-11-30-shared-key-words.md): grouped by language,
// found by what is typed, the languages a new one can be in, and what a
// word's links and suggestions are. What a shared word, a link and a note
// are is core's (sharedKeyTerms.ts). Pure: no React, so it is tested
// (test/sharedWordsModel.test.ts).
import {
  languageLinksOf, sharedKeyTerms, sharedLinksOf, suggestedSharedLinks,
  type KeyTermLinkView, type LanguageState, type OrgState, type SharedKeyTerm
} from '@langquest-next/core';
import { sameLanguage } from '../reference/languageCodesModel';

/** The shared words in one language, for a section of the list. */
export interface SharedSection {
  language: string;
  words: SharedKeyTerm[];
}

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** Does a shared word match what was typed, in its word or its meaning? */
export function sharedMatches(word: Pick<SharedKeyTerm, 'term' | 'gloss'>, query: string): boolean {
  const q = fold(query.trim());
  return !q || fold(word.term).includes(q) || fold(word.gloss).includes(q);
}

/**
 * The shared words that are not put away, one section per language, the
 * languages in `first` order first (the organization's main list), then by
 * code; each section's words by `compare` (the reader's alphabet).
 */
export function sharedSections(words: readonly SharedKeyTerm[], query: string, first: readonly string[], compare: (a: string, b: string) => number): SharedSection[] {
  const by = new Map<string, SharedKeyTerm[]>();
  for (const w of words) {
    if (w.archived || !sharedMatches(w, query)) continue;
    const list = by.get(w.language) ?? [];
    list.push(w);
    by.set(w.language, list);
  }
  const rank = (code: string) => {
    const i = first.findIndex((f) => sameLanguage(f, code));
    return i < 0 ? first.length : i;
  };
  return [...by.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : 1))
    .map(([language, list]) => ({ language, words: list.sort((x, y) => compare(x.term, y.term)) }));
}

/**
 * The languages a new shared word can be in, as codes: those the shared
 * words already use, then the team languages' own codes and the reader's,
 * each once.
 */
export function sharedLanguageChoices(words: readonly Pick<SharedKeyTerm, 'language'>[], more: readonly (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const code of [...words.map((w) => w.language), ...more]) {
    if (code && /^[a-z0-9-]{2,40}$/.test(code) && !out.some((c) => sameLanguage(c, code))) out.push(code);
  }
  return out;
}

/** One link as the screens show it: the word at its other end, and who linked it when. */
export interface LinkRow extends KeyTermLinkView {
  word: SharedKeyTerm;
}

/** The suggestion of a link: a shared word, and the words of the chain that lead to it. */
export interface SuggestionRow {
  word: SharedKeyTerm;
  via: SharedKeyTerm[];
}

const known = (words: ReadonlyMap<string, SharedKeyTerm>) => <T extends { termId: string }>(x: T): (T & { word: SharedKeyTerm })[] => {
  const word = words.get(x.termId);
  return word ? [{ ...x, word }] : [];
};

/**
 * A language's word's links to shared words and the links a chain suggests
 * (Caleb, 2026-11-28: a chain only suggests; a person accepts). A word put
 * away is not suggested.
 */
export function wordLinks(org: OrgState | null | undefined, language: LanguageState | null | undefined, termId: string): { links: LinkRow[]; suggestions: SuggestionRow[] } {
  const all = new Map(sharedKeyTerms(org?.sharedKeyTerms).map((w) => [w.termId, w]));
  const links = languageLinksOf(language?.sharedLinks, termId).flatMap(known(all));
  const linked = links.map((l) => l.termId);
  const suggestions = suggestedSharedLinks(org?.sharedKeyTerms, linked, [termId], (id) => all.get(id)?.archived !== false)
    .flatMap((s) => {
      const word = all.get(s.termId);
      return word ? [{ word, via: s.via.flatMap((v) => (all.get(v) ? [all.get(v)!] : [])) }] : [];
    });
  return { links, suggestions };
}

/**
 * A shared word's links to other shared words, and those a chain suggests,
 * never in its own language (a link joins two languages).
 */
export function sharedWordLinks(org: OrgState | null | undefined, termId: string): { links: LinkRow[]; suggestions: SuggestionRow[] } {
  const all = new Map(sharedKeyTerms(org?.sharedKeyTerms).map((w) => [w.termId, w]));
  const self = all.get(termId);
  const links = sharedLinksOf(org?.sharedKeyTerms, termId).flatMap(known(all));
  const linked = links.map((l) => l.termId);
  const skip = (id: string) => {
    const w = all.get(id);
    return !w || w.archived || (self ? sameLanguage(w.language, self.language) : false);
  };
  const suggestions = suggestedSharedLinks(org?.sharedKeyTerms, linked, [termId], skip)
    .flatMap((s) => (all.get(s.termId) ? [{ word: all.get(s.termId)!, via: s.via.flatMap((v) => (all.get(v) ? [all.get(v)!] : [])) }] : []));
  return { links, suggestions };
}

/**
 * The shared words a word may be linked to from the picker: not put away,
 * not already linked, not itself, and (for a shared word) not in its own
 * language; those matching what was typed, by language then word.
 */
export function linkChoices(words: readonly SharedKeyTerm[], c: { except: readonly string[]; notLanguage?: string; query: string }): SharedKeyTerm[] {
  return words.filter((w) => !w.archived && !c.except.includes(w.termId) && !(c.notLanguage && sameLanguage(w.language, c.notLanguage)) && sharedMatches(w, c.query));
}

// ---- a shared words' language from the whole language list, or typed in ----
// (docs/decisions/2026-12-03-shared-words-in-any-language.md)

/** Folded for comparing names: no accents, no case, one space between words. */
const nameKey = (s: string) => fold(s).replace(/\s+/g, ' ').trim();

/** Does a language's name hold what was typed? Nothing typed matches all. */
export function languageNameMatches(name: string, query: string): boolean {
  const q = nameKey(query);
  return !q || nameKey(name).includes(q);
}

/** The language in `choices` whose name is what was typed, once accents and case are set aside. */
export function sameNamedLanguage(choices: readonly string[], name: (code: string) => string, typed: string): string | null {
  const key = nameKey(typed);
  return key ? choices.find((c) => nameKey(name(c)) === key) ?? null : null;
}

/**
 * The code of a language someone typed in, not in the language list: "x-"
 * and its name in Latin letters ("x-rasuwa-tamang"), else a number from its
 * name ("x-1k2j3h"). One name gives one code on every phone, so two people
 * who type the same name offline add words to one language.
 */
export function typedLanguageCode(name: string): string {
  const key = nameKey(name);
  const slug = key.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 38).replace(/-+$/, '');
  if (slug.length >= 2) return `x-${slug}`;
  // FNV-1a over the name's UTF-16 units: short, and the same on every phone.
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `x-${h.toString(36)}`;
}
