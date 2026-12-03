/**
 * Aquifer Open Study Notes as Bible Aquifer publishes them, into library
 * documents (docs/publisher-imports.md, importer `aquifer-notes`). Mission
 * Mutual keeps four repositories under Aquifer's GitHub owner, one folder per
 * language and one JSON file per book (`json/43.content.json` is John) or
 * per run of the alphabet (`json/001.content.json`):
 *
 * - `AquiferOpenStudyNotes`: notes on verses, each an HTML article placed on
 *   a verse range;
 * - `AquiferOpenStudyNotesBookIntros` and `...BookIntroSummaries`: one
 *   introduction and one summary a book;
 * - `AquiferOpenStudyNotesProfiles`: articles on people, each linked to the
 *   verses it cites.
 *
 * Notes, introductions and summaries become one set of notes a language
 * (`helps@1`, a `helpBook@1` a book: core helpDocs.ts); the people become a
 * key-word list (`material@1` of kind `key_terms`, decision 172), shown where
 * a passage's verses are linked to a person or a Bible says the name. Pure:
 * JSON in, documents out.
 */
import { bookOrder, parseRef, withDeps, type HelpBookDoc, type HelpRow, type HelpsDoc, type KeyWordDoc, type MaterialDoc } from '@langquest-next/core';
import { BOOKS, htmlToMarkdown, type AquiferArticle } from './fiaAquifer';

/** The repositories, by what each holds. */
export const AOSN_REPOS = {
  notes: 'AquiferOpenStudyNotes',
  intros: 'AquiferOpenStudyNotesBookIntros',
  summaries: 'AquiferOpenStudyNotesBookIntroSummaries',
  profiles: 'AquiferOpenStudyNotesProfiles'
} as const;

/** The work, the same in every language: its notes and its people are each one set chosen with a language (decision 84). */
export const AOSN_PATTERN = 'AOSN';

/** The licence and holders, as Aquifer's notice gives them (resource_metadata.license_info and adaptation_notice). */
export const AOSN_CREDIT = 'Aquifer Open Study Notes © 2026 Mission Mutual, CC BY-SA 4.0, adapted from Tyndale Open Study Notes © 2023 Tyndale House Publishers';

/**
 * The languages Aquifer publishes the notes in (its catalog, 2026-12-02), by
 * Aquifer's own codes, with their names in English. Hindi has 1,023 of the
 * 16,923 notes so far; the rest are whole or nearly.
 */
export const AOSN_LANGUAGES: Readonly<Record<string, string>> = {
  eng: 'English', arb: 'Arabic', fra: 'French', hin: 'Hindi', ind: 'Indonesian', por: 'Portuguese', rus: 'Russian', spa: 'Spanish',
  swh: 'Swahili', zht: 'Chinese (Traditional)'
};

/** The JSON file of one book in a repository that keeps books in canonical order ("43" for John). */
export const bookFile = (book: string): string | null => {
  const i = BOOKS.indexOf(book);
  return i < 0 ? null : `json/${String(i + 1).padStart(2, '0')}.content.json`;
};

/** Aquifer's eight digits ("43003016") as a book, chapter and verse; chapter or verse 0 marks an introduction. */
function verseOf(digits: string | undefined): { book: string; chapter: number; verse: number } | null {
  const m = /^(\d{2})(\d{3})(\d{3})$/.exec(digits ?? '');
  const book = m ? BOOKS[Number(m[1]) - 1] : undefined;
  return m && book ? { book, chapter: Number(m[2]), verse: Number(m[3]) } : null;
}

/**
 * Where an article sits in its book, as a help row's place: `"3:16"`,
 * `"3:16-18"`, `"3:36-4:2"`, `"front:intro"` for a book's introduction
 * ("43000000", by its index). From its passage, else its index. A range that runs into the
 * next book stops at the end of its first verse's book: it is placed on where
 * it starts.
 */
export function notePlace(a: AquiferArticle): { book: string; ref: string } | null {
  const p = a.associations?.passage?.[0];
  const [idxStart, idxEnd] = (a.index_reference ?? '').split('-');
  // An introduction's index says so ("43000000"), though its passage names the book's first verse.
  const index = verseOf(idxStart);
  if (index && index.chapter === 0) return { book: index.book, ref: 'front:intro' };
  if (index && index.verse === 0) return { book: index.book, ref: `${index.chapter}:intro` };
  const start = verseOf(p?.start_ref) ?? index;
  if (!start || !start.chapter || !start.verse) return null;
  const endRaw = verseOf(p?.end_ref) ?? verseOf(idxEnd) ?? start;
  const end = endRaw.book === start.book && (endRaw.chapter > start.chapter || (endRaw.chapter === start.chapter && endRaw.verse >= start.verse)) ? endRaw : start;
  const ref = end.chapter !== start.chapter ? `${start.chapter}:${start.verse}-${end.chapter}:${end.verse}`
    : end.verse !== start.verse ? `${start.chapter}:${start.verse}-${end.verse}` : `${start.chapter}:${start.verse}`;
  return { book: start.book, ref };
}

/** An article's HTML as the markdown notes are written in: headings kept, emphasis bold, Bible references as their words. */
export const noteText = (html: string): string => htmlToMarkdown(html, () => null, { headings: true, emphasis: true });

/** "3:16-4:2" -> numbers to sort by: where it starts, then the wider note first. */
function placeKey(ref: string): [number, number, number] {
  if (ref === 'front:intro') return [-1, 0, 0];
  const intro = /^(\d+):intro$/.exec(ref);
  if (intro) return [Number(intro[1]), -1, 0];
  const m = /^(\d+):(\d+)(?:-(?:(\d+):)?(\d+))?$/.exec(ref)!;
  const c = Number(m[1]), v = Number(m[2]);
  const ec = m[3] ? Number(m[3]) : c, ev = m[4] ? Number(m[4]) : v;
  return [c, v, -(ec * 1000 + ev)];
}

/**
 * One book's notes as a `helpBook@1`: its summary and introduction first
 * (both at `front:intro`), then its notes, where each starts, the wider first.
 * Only text articles with words are kept; null when none are.
 */
export function studyNotesBook(book: string, notes: readonly AquiferArticle[], intros: readonly AquiferArticle[] = [], summaries: readonly AquiferArticle[] = []): HelpBookDoc | null {
  const rows: HelpRow[] = [];
  const seen = new Set<string>();
  const add = (a: AquiferArticle, id: string, withTitle: boolean) => {
    if (a.media_type !== 'Text' || seen.has(id)) return;
    const place = notePlace(a);
    const text = noteText(a.content);
    if (!place || place.book !== book || !text) return;
    seen.add(id);
    rows.push({ id, ref: place.ref, ...(withTitle && a.title.trim() ? { title: a.title.trim() } : {}), text });
  };
  for (const a of summaries) add(a, `summary.${a.content_id}`, false);
  for (const a of intros) add(a, `intro.${a.content_id}`, false);
  const front = rows.length;
  for (const a of notes) add(a, String(a.content_id), true);
  const all = [...rows.slice(0, front), ...byPlace(rows.slice(front))];
  return all.length ? { format: 'helpBook@1', book, rows: all, deps: [] } : null;
}

/** Rows in their book's order: where each starts, the wider first, else as they came. */
export function byPlace<T extends { ref: string }>(rows: readonly T[]): T[] {
  return rows.map((row, i) => ({ row, i, key: placeKey(row.ref) }))
    .sort((x, y) => x.key[0] - y.key[0] || x.key[1] - y.key[1] || x.key[2] - y.key[2] || x.i - y.i).map((x) => x.row);
}

const languageNameOf = (lang: string) => AOSN_LANGUAGES[lang] ?? lang;

/** One language's notes as the item the library offers ("Aquifer Open Study Notes (English)"), its books in Bible order. */
export function studyNotesSet(lang: string, versification: string, books: readonly { book: string; doc: string; rows: number }[]) {
  const languageName = languageNameOf(lang);
  const name = `Aquifer Open Study Notes (${languageName})`;
  const description = `Study notes on the verses of every book, with each book's introduction, in ${languageName}. ${AOSN_CREDIT}.`;
  const doc = withDeps<HelpsDoc>({
    format: 'helps@1', kind: 'notes', title: name, description, language: lang, pattern: AOSN_PATTERN,
    source: `Aquifer Open Study Notes · ${languageName} · ${AOSN_CREDIT}`, versification,
    books: [...books].sort((a, b) => bookOrder(a.book) - bookOrder(b.book)).map((b) => ({ book: b.book, doc: b.doc, rows: b.rows })),
    deps: []
  });
  return { itemId: `aosn.${lang}`, name, description, doc };
}

/** "EXO 4:10" to "EXO 4:10", "LEV 16:1"–"LEV 16:34" to "LEV 16:1-34": a profile's verses as links. */
export function linkOf(p: { start_ref?: string; end_ref?: string }): { ref: string } | null {
  const s = verseOf(p.start_ref);
  if (!s || !s.chapter || !s.verse) return null;
  const e0 = verseOf(p.end_ref) ?? s;
  const e = e0.book === s.book && (e0.chapter > s.chapter || (e0.chapter === s.chapter && e0.verse >= s.verse)) ? e0 : s;
  const ref = e.chapter !== s.chapter ? `${s.book} ${s.chapter}:${s.verse}-${e.chapter}:${e.verse}`
    : e.verse !== s.verse ? `${s.book} ${s.chapter}:${s.verse}-${e.verse}` : `${s.book} ${s.chapter}:${s.verse}`;
  return parseRef(ref) ? { ref } : null;
}

/** The first sentence of a text, as a word's short meaning: at most about 200 characters, cut at a word. */
export function firstSentence(markdown: string): string {
  const plain = markdown.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^#+\s+.*$/gm, '').replace(/\s+/g, ' ').trim();
  // Chinese and Japanese end a sentence with "。" and no space after it.
  const m = /^(.+?(?:[.!?।](?=\s|$)|[。！？]))/u.exec(plain);
  const first = (m ? m[1]! : plain).trim();
  if (first.length <= 200) return first;
  const cut = first.slice(0, 199);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 120)).trimEnd()}…`;
}

/** A profile's id: its index name ("aaron"), the same in every language, else its content id. */
const profileId = (a: AquiferArticle) => (/^[a-z0-9][a-z0-9-]{0,60}$/.test(a.index_reference ?? '') ? a.index_reference! : String(a.content_id));

/**
 * Articles as key words, one an article with a title and words: its first
 * sentence the short meaning, the article (`bodyOf`) its meaning, and the
 * verses it is linked to its links; by term. Aquifer's people and
 * unfoldingWord's Translation Words are made so.
 */
export function keyWordTerms(articles: readonly AquiferArticle[], idOf: (a: AquiferArticle) => string, bodyOf: (a: AquiferArticle) => string = (a) => noteText(a.content)): KeyWordDoc[] {
  const seen = new Set<string>();
  const terms: KeyWordDoc[] = [];
  for (const a of articles) {
    const id = idOf(a);
    const body = a.media_type === 'Text' ? bodyOf(a) : '';
    if (seen.has(id) || !body || !a.title.trim()) continue;
    seen.add(id);
    const links = (a.associations?.passage ?? []).map(linkOf).filter((l): l is { ref: string } => !!l);
    const unique = [...new Map(links.map((l) => [l.ref, l])).values()];
    terms.push({ id, term: a.title.trim(), gloss: firstSentence(body), body, ...(unique.length ? { links: unique } : {}) });
  }
  return terms.sort((a, b) => a.term.localeCompare(b.term, 'en') || (a.id < b.id ? -1 : 1));
}

/**
 * One language's people as a key-word list ("Aquifer Open Study Notes: People
 * (English)"): each profile a word, its first sentence the short meaning, the
 * whole article its meaning, and the verses it cites its links. Null when the
 * language has none.
 */
export function peopleList(lang: string, versification: string, profiles: readonly AquiferArticle[]) {
  const languageName = languageNameOf(lang);
  const terms = keyWordTerms(profiles, profileId);
  if (!terms.length) return null;
  const name = `Aquifer Open Study Notes: People (${languageName})`;
  const description = `The people of the Bible, each with the verses that speak of them, in ${languageName}. ${AOSN_CREDIT}.`;
  const doc = withDeps<MaterialDoc>({
    format: 'material@1', kind: 'key_terms', title: name, language: lang, pattern: AOSN_PATTERN,
    source: `Aquifer Open Study Notes · ${languageName} · ${AOSN_CREDIT}`, versification, terms, deps: []
  });
  return { itemId: `aosn-people.${lang}`, name, description, doc };
}
