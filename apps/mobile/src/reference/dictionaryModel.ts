// What a dictionary shows (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md):
// on a passage, the articles whose verses meet it, from the book's index
// alone; one article, from the part that holds it; a word typed, from the
// dictionary's list of words; and a key word's articles, by the article it
// was taken from, its spelling or its Strong's number. Pure: no React, so it
// is tested (test/dictionaryModel.test.ts).
import {
  dictionaryBookFor, entriesOnPassage, findWords, lookUp, parseRef, partsOf, searchForm,
  type DictionaryDoc, type DictionaryEntry, type DictionaryWord, type LibraryDoc, type VerseRange, type VersificationDoc
} from '@langquest-next/core';

type Get = (hash: string | null | undefined) => LibraryDoc | null | undefined;

/** A dictionary the team can open, with its library item. */
export interface DictionaryHere { itemId: string; name: string; dict: DictionaryDoc }

/** The dictionaries among these items, in the order given. */
export function dictionariesOf(rows: readonly { it: { itemId: string; name: string }; doc: LibraryDoc | null }[]): DictionaryHere[] {
  return rows.flatMap((r) => (r.doc?.format === 'dictionary@1' ? [{ itemId: r.it.itemId, name: r.it.name, dict: r.doc }] : []));
}

/** The book index each dictionary needs for this passage, by item id: one document a dictionary, fetched only for it. */
export function dictionaryBooks(dicts: readonly DictionaryHere[], range: VerseRange | null, passageV11n: VersificationDoc | null, get: Get): Map<string, string> {
  const out = new Map<string, string>();
  if (!range) return out;
  for (const d of dicts) {
    const hash = dictionaryBookFor(d.dict, range, passageV11n, (get(d.dict.versification) as VersificationDoc | null) ?? null);
    if (hash) out.set(d.itemId, hash);
  }
  return out;
}

/** A dictionary's articles on the passage, most verses first (a lexicon's, its rarest words first); [] for a book it has no index of; null while the index loads. */
export function articlesHere(d: DictionaryHere, book: string | undefined, range: VerseRange | null, passageV11n: VersificationDoc | null, get: Get): DictionaryWord[] | null {
  if (!range || !book) return [];
  const doc = get(book);
  if (!doc) return null;
  if (doc.format !== 'dictionaryBook@1') return [];
  const ids = entriesOnPassage(doc, range, passageV11n, (get(d.dict.versification) as VersificationDoc | null) ?? null);
  const byId = new Map(d.dict.words.map((w) => [w.id, w]));
  const words = ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  // A lexicon names every word of the passage: its rarest words first, as "and" and "the" help no one.
  return d.dict.kind === 'lexicon' ? words.map((w, i) => ({ w, i })).sort((a, b) => (a.w.n ?? Infinity) - (b.w.n ?? Infinity) || a.i - b.i).map(({ w }) => w) : words;
}

/** A word as a list shows it: a lexicon's original word with its short meaning ("ξαίνω · to comb wool"). */
export const wordLabel = (w: Pick<DictionaryWord, 'w' | 'g'>, kind?: DictionaryDoc['kind']): string => (kind === 'videos' ? `▶ ${w.w}` : w.g ? `${w.w} · ${w.g}` : w.w);

/** The part document that holds an article. */
export const partFor = (dict: DictionaryDoc, id: string): string | null => partsOf(dict, [id])[0] ?? null;

/** One article, once its part is loaded; null while it loads or when the part does not hold it. */
export function articleIn(part: LibraryDoc | null | undefined, id: string): DictionaryEntry | null {
  if (part?.format !== 'dictionaryPart@1') return null;
  return part.entries.find((e) => e.id === id) ?? null;
}

/** An article as a search result: its dictionary and its word. */
export interface Found { itemId: string; name: string; word: DictionaryWord }

/** The words typed, in every dictionary: those that are exactly what was typed (as a word or its meaning) first, then each dictionary's best, then the next. */
export function searchAll(dicts: readonly DictionaryHere[], typed: string, max = 40): Found[] {
  if (!typed.trim()) return [];
  const per = dicts.map((d) => findWords(d.dict, typed, max).map((word) => ({ itemId: d.itemId, name: d.name, word })));
  const out: Found[] = [];
  for (let i = 0; out.length < max && per.some((list) => i < list.length); i++) for (const list of per) if (list[i] && out.length < max) out.push(list[i]!);
  const q = searchForm(typed);
  const exact = (f: Found) => [f.word.w, ...(f.word.f ?? []), ...(f.word.g ? [f.word.g] : [])].some((x) => searchForm(x) === q);
  return [...out.filter(exact), ...out.filter((f) => !exact(f))];
}

/**
 * The id a key word gets when the team takes it from an article, as a list's
 * word does (keyTerms/listsModel.ts `ownTermId`): it names the dictionary's
 * method and the article, so the word and the article stay linked.
 * `aobd-dict:8680`.
 */
export const articleTermId = (dict: Pick<DictionaryDoc, 'pattern'>, entryId: string, itemId: string): string =>
  `${(dict.pattern ?? itemId).toLowerCase()}-dict:${entryId}`;

/** The dictionary method (lower case) and article a key word was taken from, when it was. */
export function articleOfTerm(termId: string): { pattern: string; entry: string } | null {
  const m = /^(.+)-dict:(.+)$/.exec(termId);
  return m ? { pattern: m[1]!, entry: m[2]! } : null;
}

/** A key word's articles in every dictionary: the one it was taken from first, then by spelling, other forms or Strong's number. */
export function articlesForTerm(dicts: readonly DictionaryHere[], word: { termId: string; term: string; match?: readonly string[]; strong?: string }): Found[] {
  const from = articleOfTerm(word.termId);
  return dicts.flatMap((d) => {
    const entry = from && from.pattern === (d.dict.pattern ?? d.itemId).toLowerCase() ? from.entry : undefined;
    return lookUp(d.dict, { term: word.term, ...(word.match ? { match: word.match } : {}), ...(word.strong ? { strong: word.strong } : {}), ...(entry ? { entry } : {}) })
      .map((w) => ({ itemId: d.itemId, name: d.name, word: w }));
  });
}

/** An article's first sentence, as a key word's meaning: no markdown, at most 200 characters. */
export function firstSentence(body: string): string {
  const para = body.split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && !p.startsWith('#')) ?? '';
  const plain = para.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|__|\*|_/g, '').replace(/\s+/g, ' ').trim();
  const end = /[.!?](\s|$)/.exec(plain);
  const s = end ? plain.slice(0, end.index + 1) : plain;
  return s.length > 200 ? `${s.slice(0, 199).trimEnd()}…` : s;
}

/** The verses an article speaks of, as the app writes them: those it can read, in the article's order. */
export function articleRefs(entry: Pick<DictionaryEntry, 'refs'>): string[] {
  return (entry.refs ?? []).filter((r) => !!parseRef(r));
}
