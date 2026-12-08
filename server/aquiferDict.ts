/**
 * Bible Aquifer's dictionaries, into library documents (docs/publisher-imports.md,
 * importer `aquifer-dict`,
 * docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md):
 * the Aquifer Open Bible Dictionary (`AquiferOpenBibleDictionary`, 13
 * languages, 6,130 articles in English) and Martin Manser's Dictionary of
 * Bible Themes (`DictionaryBibleThemes`, English, 2,530 themes). Each
 * repository has a folder a language, its articles in JSON files listed by
 * the folder's `metadata.json`; an article is HTML, with the passages it is
 * about (`associations.passage`) and links to other articles of the same
 * dictionary (`<data class="resource-ref">`).
 *
 * Each dictionary in each language becomes a `dictionary@1`: its articles in
 * the order of their headwords, in parts of about PART_BYTES, and an index a
 * book of the passages each is about. Pure: JSON in, documents out.
 */
import { bookIndexes, canonicalJson, searchForm, withDeps, type DictionaryBookDoc, type DictionaryDoc, type DictionaryEntry, type DictionaryPartDoc } from '@langquest-next/core';
import { linkOf } from './aquiferNotes';
import { htmlToMarkdown, type AquiferArticle } from './fiaAquifer';

/** The dictionaries: each one item a language, a set of its own (its own pattern), with its credit as its licence asks. */
export const AQUIFER_DICTIONARIES = {
  aobd: {
    repo: 'AquiferOpenBibleDictionary', pattern: 'AOBD', prefix: 'aobd', title: 'Aquifer Open Bible Dictionary',
    credit: 'Aquifer Open Bible Dictionary © 2026 Mission Mutual, CC BY-SA 4.0, adapted from Tyndale Open Bible Dictionary © 2023 Tyndale House Publishers',
    about: 'People, places, things and ideas of the Bible'
  },
  themes: {
    repo: 'DictionaryBibleThemes', pattern: 'DBT', prefix: 'dbt', title: 'Dictionary of Bible Themes',
    credit: 'Dictionary of Bible Themes © 1999 Martin H. Manser, CC BY-SA 4.0 (through Biblica and Clear Bible)',
    about: 'The themes of the Bible, each with what Scripture says of it'
  }
} as const;
export type AquiferDictionary = keyof typeof AQUIFER_DICTIONARIES;
export const DICT_REPOS: readonly string[] = Object.values(AQUIFER_DICTIONARIES).map((d) => d.repo);

/** The languages Aquifer has a dictionary in (its catalog, 2026-12-07), by Aquifer's codes, with their names in English. */
export const DICT_LANGUAGES: Readonly<Record<string, string>> = {
  apd: 'Sudanese Arabic', arb: 'Arabic', eng: 'English', fra: 'French', hin: 'Hindi', ind: 'Indonesian', nep: 'Nepali', nld: 'Dutch',
  por: 'Portuguese', rus: 'Russian', spa: 'Spanish', swh: 'Swahili', tpi: 'Tok Pisin', zht: 'Chinese (Traditional)'
};
const languageNameOf = (lang: string) => DICT_LANGUAGES[lang] ?? lang;

/** About this many bytes of articles a part: a phone fetches the part an article is in, so parts stay small. */
export const PART_BYTES = 300_000;

/**
 * One article as a dictionary keeps it; null for one with no words. Its
 * headword is its title without the theme number a theme starts with ("1015:
 * God" is God); its text loses a first heading that only repeats the
 * headword ("AARON"); a link to another article of the same dictionary
 * becomes a link to it (`[glory](#1190)`), and the passages it is about are
 * its verses.
 */
export function dictEntry(key: AquiferDictionary, a: AquiferArticle): DictionaryEntry | null {
  const repo = AQUIFER_DICTIONARIES[key].repo;
  const headword = (a.title ?? '').replace(/^\d+:\s*/, '').replace(/\s+/g, ' ').trim();
  if (!headword) return null;
  const html = (a.content ?? '').replace(/<style[\s\S]*?<\/style>/gi, '');
  let body = htmlToMarkdown(html, (code, id) => (code === repo && id ? id : null), { headings: true, emphasis: true });
  const first = /^#+\s+(.*)\n*/.exec(body);
  if (first && searchForm(first[1]!) === searchForm(headword)) body = body.slice(first[0].length);
  body = body.trim();
  if (!body) return null;
  const refs = [...new Set((a.associations?.passage ?? []).map(linkOf).filter((l): l is { ref: string } => !!l).map((l) => l.ref))];
  return { id: String(a.content_id), headword, body, ...(refs.length ? { refs } : {}) };
}

const bytesOf = (e: DictionaryEntry) => new TextEncoder().encode(JSON.stringify(e)).length;

/** Articles in the order of their headwords, then their ids: the order of the dictionary's words and parts. */
export function inOrder(entries: readonly DictionaryEntry[], lang: string): DictionaryEntry[] {
  const collator = new Intl.Collator(lang === 'eng' ? 'en' : undefined, { sensitivity: 'base', numeric: true });
  return [...entries].sort((x, y) => collator.compare(x.headword, y.headword) || x.id.localeCompare(y.id));
}

/** Articles in runs of about PART_BYTES each, in order; an article bigger than that is a run alone. */
export function inParts(entries: readonly DictionaryEntry[], partBytes = PART_BYTES): DictionaryEntry[][] {
  const out: DictionaryEntry[][] = [];
  let run: DictionaryEntry[] = [];
  let bytes = 0;
  for (const e of entries) {
    const b = bytesOf(e);
    if (run.length && bytes + b > partBytes) { out.push(run); run = []; bytes = 0; }
    run.push(e);
    bytes += b;
  }
  if (run.length) out.push(run);
  return out;
}

/**
 * A dictionary's documents: its book indexes and its parts, each handed to
 * `keep` (which keeps it and answers its hash) before the dictionary, which
 * names them. A link to an article the dictionary does not have reads as its
 * words. Null when it has no article. The articles are changed and sorted in
 * place, and each part's articles let go once kept: English's 6,130 articles
 * are 10 MB of markdown, and a Worker has 128 MB.
 */
const encoder = new TextEncoder();
/** A document's size as the server keeps it: its canonical JSON in UTF-8. */
const utf8Bytes = (s: string) => encoder.encode(s).length;

export async function dictionaryDocs(key: AquiferDictionary, lang: string, versification: string, articles: DictionaryEntry[], keep: (doc: DictionaryPartDoc | DictionaryBookDoc) => Promise<string>) {
  if (!articles.length) return null;
  const d = AQUIFER_DICTIONARIES[key];
  const have = new Set(articles.map((e) => e.id));
  for (const e of articles) e.body = e.body.replace(/\[([^\]]+)\]\(#([^)]+)\)/g, (m, words: string, id: string) => (have.has(id) ? m : words));
  const ordered = inOrder(articles, lang);
  articles.length = 0;
  // What a phone downloads for the whole dictionary, counted as each document is kept.
  let bytes = 0;
  const kept = async (doc: DictionaryPartDoc | DictionaryBookDoc) => { bytes += utf8Bytes(canonicalJson(doc)); return keep(doc); };
  const books: DictionaryDoc['books'] = [];
  for (const [book, rows] of [...bookIndexes(ordered)].sort(([a], [b]) => a.localeCompare(b))) {
    const doc = withDeps<DictionaryBookDoc>({ format: 'dictionaryBook@1', book, rows, deps: [] });
    books.push({ book, doc: await kept(doc), entries: new Set(rows.flatMap((r) => r.ids)).size });
  }
  const parts: DictionaryDoc['parts'] = [];
  const words: DictionaryDoc['words'] = [];
  for (const run of inParts(ordered)) {
    for (const e of run) words.push({ id: e.id, w: e.headword, p: parts.length });
    parts.push({ doc: await kept(withDeps<DictionaryPartDoc>({ format: 'dictionaryPart@1', entries: run, deps: [] })), entries: run.length });
    run.length = 0;
  }
  ordered.length = 0;
  const languageName = languageNameOf(lang);
  const name = `${d.title} (${languageName})`;
  const description = `${d.about}, in ${languageName}. ${d.credit}.`;
  const base = withDeps<DictionaryDoc>({
    format: 'dictionary@1', kind: 'articles', title: name, description, language: lang, pattern: d.pattern,
    source: `${d.title} · ${languageName} · ${d.credit}`, versification, words, parts, books, deps: []
  });
  // The count holds the dictionary's own document too, give or take the digits of the count itself.
  const dict: DictionaryDoc = { ...base, bytes: bytes + utf8Bytes(canonicalJson(base)) + 20 };
  return { itemId: `${d.prefix}.${lang}`, name, description, dict };
}
