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
 * book of the passages each is about. The lexicons of the original words
 * (UBS's Greek and Hebrew, Abbott-Smith, Brown-Driver-Briggs) are
 * dictionaries too, of kind `lexicon`, whose index comes from Aquifer's
 * alignments of the Greek and Hebrew texts to them (`lexiconVerses`). Pure:
 * JSON in, documents out.
 */
import { bookIndexes, canonicalJson, searchForm, withDeps, type DictionaryBookDoc, type DictionaryDoc, type DictionaryEntry, type DictionaryPartDoc, type MaterialDoc } from '@langquest-next/core';
import { keyWordTerms, linkOf } from './aquiferNotes';
import { BOOKS, htmlToMarkdown, type AquiferArticle } from './fiaAquifer';

const encoder = new TextEncoder();
/** A document's size as the server keeps it: its canonical JSON in UTF-8. */
const utf8Bytes = (s: string) => encoder.encode(s).length;

/** The dictionaries: each one item a language, a set of its own (its own pattern), with its credit as its licence asks. */
export const AQUIFER_DICTIONARIES = {
  aobd: {
    kind: 'articles', repo: 'AquiferOpenBibleDictionary', pattern: 'AOBD', prefix: 'aobd', title: 'Aquifer Open Bible Dictionary',
    credit: 'Aquifer Open Bible Dictionary © 2026 Mission Mutual, CC BY-SA 4.0, adapted from Tyndale Open Bible Dictionary © 2023 Tyndale House Publishers',
    about: 'People, places, things and ideas of the Bible'
  },
  themes: {
    kind: 'articles', repo: 'DictionaryBibleThemes', pattern: 'DBT', prefix: 'dbt', title: 'Dictionary of Bible Themes',
    credit: 'Dictionary of Bible Themes © 1999 Martin H. Manser, CC BY-SA 4.0 (through Biblica and Clear Bible)',
    about: 'The themes of the Bible, each with what Scripture says of it'
  },
  // The lexicons of the original words (decision 2026-12-07, amended 2026-12-08): each verse's words are found by Aquifer's
  // alignments of the Greek (SBLGNT) or Hebrew (WLC) text to the lexicon, so they are numbered as the original text is ('org').
  ubsGreek: {
    kind: 'lexicon', repo: 'UBSGreekNTDictionary', pattern: 'UBSDGNT', prefix: 'ubsdgnt', title: 'UBS Dictionary of the Greek New Testament',
    credit: 'UBS Dictionary of the Greek New Testament © 2023 United Bible Societies, CC BY-SA 4.0, adapted from Semantic Dictionary of Biblical Greek © 2018–2023 United Bible Societies, adapted from Louw and Nida, Greek-English Lexicon of the New Testament: Based on Semantic Domains © 1988, 1989 United Bible Societies',
    about: 'The Greek words of the New Testament, by their meanings'
  },
  ubsHebrew: {
    kind: 'lexicon', repo: 'UBSHebrewDictionary', pattern: 'UBSDBH', prefix: 'ubsdbh', title: 'UBS Dictionary of Biblical Hebrew',
    credit: 'UBS Dictionary of Biblical Hebrew © 2023 United Bible Societies, CC BY-SA 4.0, adapted from Semantic Dictionary of Biblical Hebrew © 2000–2023 United Bible Societies',
    about: 'The Hebrew and Aramaic words of the Old Testament, by their meanings'
  },
  abbottSmith: {
    kind: 'lexicon', repo: 'AbbottSmithGreekLexicon', pattern: 'ASL', prefix: 'asl', title: 'Abbott-Smith Manual Greek Lexicon of the New Testament',
    credit: 'G. Abbott-Smith, A Manual Greek Lexicon of the New Testament (1922), public domain (CC0)',
    about: 'The Greek words of the New Testament'
  },
  bdbHebrew: {
    kind: 'lexicon', repo: 'BDBHebrewLexicon', pattern: 'BDB', prefix: 'bdb', title: 'Brown-Driver-Briggs Hebrew Lexicon',
    credit: 'Brown, Driver and Briggs, A Hebrew and English Lexicon of the Old Testament (1906), public domain (CC0)',
    about: 'The Hebrew words of the Old Testament'
  },
  bdbAramaic: {
    kind: 'lexicon', repo: 'BDBAramaicLexicon', pattern: 'BDBA', prefix: 'bdba', title: 'Brown-Driver-Briggs Aramaic Lexicon',
    credit: 'Brown, Driver and Briggs, A Hebrew and English Lexicon of the Old Testament (1906), its Aramaic part, public domain (CC0)',
    about: 'The Aramaic words of the Old Testament'
  },
  // FIA's short films of the things, places and customs of the Bible (decision 2026-12-07, amended 2026-12-08): the same films
  // in every language, each language its own titles. A phone plays LangQuest's small copy (`VideoCopies`).
  videos: {
    kind: 'videos', repo: 'VideoBibleDictionary', pattern: 'VBD', prefix: 'vbd', title: 'Video Bible Dictionary',
    credit: 'Video Bible Dictionary © 2025 Word Collective, CC BY-SA 4.0, its titles in other languages by Mission Mutual',
    about: 'Short videos of the things, places and customs of the Bible'
  }
} as const;
export type AquiferDictionary = keyof typeof AQUIFER_DICTIONARIES;
/**
 * Biblica's key terms: 551 short meanings of the Bible's words, names and
 * places in 14 languages. A small list, so it is a key-word list (`material@1`
 * of kind `key_terms`, decision 172), not a dictionary: a passage shows a word
 * when a Bible the team reads says it (Biblica links no verses).
 */
export const BIBLICA_KEY_TERMS = {
  repo: 'BiblicaStudyNotesKeyTerms', pattern: 'Biblica', prefix: 'bkt', title: 'Biblica Key Terms',
  credit: 'Biblica Study Notes (Key Terms) © 2023 Biblica, Inc., CC BY-SA 4.0, adapted in other languages by Mission Mutual',
  about: 'Short meanings of the words, names and places of the Bible'
} as const;
/** The fewest words a language's Biblica Key Terms list is offered with. */
export const BIBLICA_KEY_TERMS_LEAST = 50;
export const DICT_REPOS: readonly string[] = [...Object.values(AQUIFER_DICTIONARIES).map((d) => d.repo), BIBLICA_KEY_TERMS.repo];

/**
 * One language's Biblica Key Terms as a key-word list ("Biblica Key Terms
 * (English)"): each article a word, its first sentence the short meaning and
 * the article its meaning, by Biblica's id (`reference_id`). Null when the
 * language has none.
 */
export function biblicaKeyTerms(lang: string, versification: string, articles: readonly AquiferArticle[]) {
  const k = BIBLICA_KEY_TERMS;
  const languageName = languageNameOf(lang);
  const terms = keyWordTerms(articles, (a) => String(a.reference_id ?? a.content_id));
  // Tok Pisin has 2 words and Simplified Chinese 1 (Aquifer's catalog, 2026-12-14): a list only once a language has begun in earnest.
  if (terms.length < BIBLICA_KEY_TERMS_LEAST) return null;
  const name = `${k.title} (${languageName})`;
  const description = `${k.about}, in ${languageName}. ${k.credit}.`;
  const doc = withDeps<MaterialDoc>({
    format: 'material@1', kind: 'key_terms', title: name, language: lang, pattern: k.pattern,
    source: `${k.title} · ${languageName} · ${k.credit}`, versification, terms, deps: []
  });
  return { itemId: `${k.prefix}.${lang}`, name, description, doc };
}

/** The languages Aquifer has a dictionary in (its catalog, 2026-12-07), by Aquifer's codes, with their names in English. */
export const DICT_LANGUAGES: Readonly<Record<string, string>> = {
  apd: 'Sudanese Arabic', arb: 'Arabic', bis: 'Bislama', eng: 'English', fra: 'French', hau: 'Hausa', hin: 'Hindi', ibo: 'Igbo',
  ind: 'Indonesian', nep: 'Nepali', nld: 'Dutch', por: 'Portuguese', rus: 'Russian', spa: 'Spanish', swh: 'Swahili', tpi: 'Tok Pisin',
  vie: 'Vietnamese', zhs: 'Chinese (Simplified)', zht: 'Chinese (Traditional)', zlm: 'Malay'
};
const languageNameOf = (lang: string) => DICT_LANGUAGES[lang] ?? lang;

/** About this many bytes of articles a part: a phone fetches the part an article is in, so parts stay small. */
const PART_BYTES = 300_000;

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

/** A film an article of the video dictionary shows: its address, how long it is, and its still picture's address. */
interface VideoSource { url: string; seconds?: number; still?: string }

/**
 * The film of a video dictionary's article: the first link to an MP4 in it
 * ("https://s3.amazonaws.com/cbbt-er.public/media/videos/a183/720p.mp4"),
 * the seconds it says ("(67 seconds)"), and its picture, made a whole
 * address when it is one of the folder's own ("thumbnails/a183_720p_thumbnail.jpg").
 */
export function videoSource(a: Pick<AquiferArticle, 'content'>, folderUrl?: string): VideoSource | null {
  const html = a.content ?? '';
  const url = /href=['"](https:\/\/[^'"\s]+\.mp4)['"]/i.exec(html)?.[1];
  if (!url) return null;
  const seconds = Number(/\((\d+) seconds?\)/.exec(html)?.[1]);
  const img = /<img[^>]+src=['"]([^'"\s]+)['"]/i.exec(html)?.[1];
  const still = img && /^https:\/\//.test(img) ? img : img && folderUrl ? `${folderUrl.replace(/\/$/, '')}/${img.replace(/^\.?\//, '')}` : undefined;
  return { url, ...(seconds > 0 ? { seconds } : {}), ...(still ? { still } : {}) };
}

/**
 * LangQuest's small copies of the films it offers (`scripts/video-copies.ts`,
 * the `video-copies` workflow): a phone keeps and plays these, at 360 lines,
 * about 3 MB a minute, where FIA's own are 26. By the film's address, each
 * copy and its still picture as the release names them, by SHA-256.
 */
export interface VideoCopies {
  format: 'videoCopies@1';
  videos: Record<string, VideoCopy>;
}
export interface VideoCopy {
  /** The copy: a file of the release named `<hash>.mp4`. */
  mp4: { hash: string; bytes: number };
  /** Its still picture, a JPEG, `<hash>.jpg`. */
  jpg?: { hash: string; bytes: number };
  seconds?: number;
}

/** Where the copies are: the repository's `video-copies` release, which is public. */
export const VIDEO_COPIES_RELEASE = 'https://github.com/genesis-ai-dev/langquest-next/releases/download/video-copies';

const HASH = /^[0-9a-f]{64}$/;
/** The copies list as read, with every entry that is not whole left out; null when it is not one. */
export function videoCopiesOf(json: unknown): VideoCopies | null {
  const j = json as { format?: unknown; videos?: unknown } | null;
  if (!j || j.format !== 'videoCopies@1' || !j.videos || typeof j.videos !== 'object') return null;
  const file = (f: unknown) => { const x = f as { hash?: unknown; bytes?: unknown } | undefined; return !!x && typeof x.hash === 'string' && HASH.test(x.hash) && typeof x.bytes === 'number' && x.bytes > 0; };
  const videos: Record<string, VideoCopy> = {};
  for (const [url, c] of Object.entries(j.videos as Record<string, VideoCopy>)) if (/^https:\/\//.test(url) && file(c?.mp4)) videos[url] = { mp4: c.mp4, ...(file(c.jpg) ? { jpg: c.jpg } : {}), ...(typeof c.seconds === 'number' ? { seconds: c.seconds } : {}) };
  return { format: 'videoCopies@1', videos };
}

/**
 * One article of the video dictionary: its title, its film (by address, and
 * by the hash of LangQuest's copy when `copy` is one kept in the file store),
 * the verses it is about. No words of its own: the film is the article.
 */
export function videoEntry(a: AquiferArticle, folderUrl: string, copy?: VideoCopy): DictionaryEntry | null {
  const headword = (a.title ?? '').replace(/\s+/g, ' ').trim();
  const src = videoSource(a, folderUrl);
  if (!headword || !src) return null;
  const seconds = src.seconds ?? copy?.seconds;
  const refs = [...new Set((a.associations?.passage ?? []).map(linkOf).filter((l): l is { ref: string } => !!l).map((l) => l.ref))];
  return {
    id: String(a.content_id), headword, body: '',
    video: {
      url: src.url, format: 'mp4', ...(seconds ? { seconds: Math.round(seconds) } : {}),
      ...(copy ? { lowHash: copy.mp4.hash, lowBytes: copy.mp4.bytes } : {}),
      ...(copy?.jpg ? { poster: copy.jpg.hash } : src.still ? { poster: src.still } : {})
    },
    ...(refs.length ? { refs } : {})
  };
}

/**
 * A lexicon's id made short, as its words, parts and verse index name it:
 * UBS's "003480000000000" is "3480", Abbott-Smith's "ASL00006" is "6" and
 * BDB's "BDB02375" is "2375". The index names each word of every verse, so
 * the short ids halve it (the Greek New Testament's 2.1 MB is 1 MB).
 */
export function shortId(id: string): string {
  const ubs = /^0*(\d+)0{9}$/.exec(id);
  if (ubs) return ubs[1]!;
  const named = /^[A-Z]+0*(\d+)$/.exec(id);
  return named ? named[1]! : id;
}

/** Text of the first element with this class, without its markup: a lexicon's first meaning or Strong's number. */
function firstOfClass(html: string, cls: string): string | undefined {
  const m = new RegExp(`class="${cls}"[^>]*>([\\s\\S]*?)</`).exec(html);
  const text = m ? htmlToMarkdown(m[1]!).replace(/\*\*|__|\*|_/g, '').replace(/\s+/g, ' ').trim() : '';
  return text || undefined;
}

/**
 * One article of a lexicon; null for one with no words. Its headword is the
 * original word ("ξαίνω"); it keeps its Strong's number when it names one
 * (UBS's do: "G3581"), and its first meaning as its short meaning ("to comb
 * wool"). Its verses are not kept on it but in the verse index
 * (`lexiconVerses`): a common word is in thousands of verses.
 */
export function lexiconEntry(a: AquiferArticle): DictionaryEntry | null {
  const headword = (a.title ?? '').replace(/\s+/g, ' ').trim();
  if (!headword) return null;
  const html = (a.content ?? '').replace(/<style[\s\S]*?<\/style>/gi, '');
  const strong = firstOfClass(html, 'lex-strong');
  const gloss = firstOfClass(html, 'lex-gloss') ?? firstOfClass(html, 'as-gloss');
  // A meaning reads in bold before its definition, and a footnote's mark as [1], as the notes at the end number them.
  const shown = html
    .replace(/<span class="lex-gloss">([^<]*)<\/span>/g, '<b>$1</b>')
    .replace(/<sup class="fn-ref"[^>]*>(\d+)<\/sup>/g, ' [$1]');
  let body = htmlToMarkdown(shown, () => null, { headings: true, emphasis: true });
  // UBS's article opens with its headword twice: as a heading and as a line of its own.
  for (let i = 0; i < 2; i++) {
    const first = /^(?:#+\s+)?(.*)\n*/.exec(body);
    if (first && searchForm(first[1]!) === searchForm(headword)) body = body.slice(first[0].length).trimStart();
  }
  body = body.trim();
  if (!body) return null;
  return {
    id: shortId(String(a.content_id)), headword, body,
    ...(strong && /^[GHA]\d+[a-z]?$/i.test(strong) ? { strong } : {}),
    ...(gloss ? { gloss: gloss.length > 80 ? `${gloss.slice(0, 79).trimEnd()}…` : gloss } : {})
  };
}

/**
 * One alignment file's verses, by book: Aquifer aligns the original text
 * (SBLGNT, WLC) to the lexicon, a book a file, and each record names a word
 * of a verse ("42001005022|Ἀαρών": Luke 1:5, its 22nd word) and the articles
 * it is. A row is a verse ("1:5", numbered as the original text is) and its
 * articles in the order of their words.
 */
export function alignedRows(json: unknown): Map<string, { ref: string; ids: string[] }[]> {
  // Book, then chapter × 1000 + verse, then each article and the place of its first word in the verse.
  const books = new Map<string, Map<number, Map<string, number>>>();
  const groups = (json as { groups?: { records?: { references?: string[][] }[] }[] } | null)?.groups ?? [];
  for (const g of groups) {
    for (const r of g.records ?? []) {
      const [words, ids] = r.references ?? [];
      const m = /^(\d{2})(\d{3})(\d{3})(\d{3})/.exec(words?.[0] ?? '');
      const book = m ? BOOKS[Number(m[1]) - 1] : undefined;
      if (!m || !book || !ids?.length || !Number(m[2]) || !Number(m[3])) continue;
      const verses = books.get(book) ?? new Map<number, Map<string, number>>();
      books.set(book, verses);
      const at = Number(m[2]) * 1000 + Number(m[3]);
      const row = verses.get(at) ?? new Map<string, number>();
      verses.set(at, row);
      const place = Number(m[4]);
      for (const id of ids) {
        const short = shortId(id);
        if (!row.has(short) || row.get(short)! > place) row.set(short, place);
      }
    }
  }
  return new Map([...books].map(([book, verses]) => [book, [...verses].sort(([x], [y]) => x - y)
    .map(([at, row]) => ({ ref: `${Math.floor(at / 1000)}:${at % 1000}`, ids: [...row].sort((x, y) => x[1] - y[1]).map(([id]) => id) }))]));
}

/** A lexicon's verse index, kept a book at a time: its books, their size, and in how many verses each article's word is. */
interface LexiconVerses { books: DictionaryDoc['books']; bytes: number; counts: Map<string, number> }

/**
 * A lexicon's verse index from its alignment files, each made into its
 * books' index documents and handed to `keep` before the next is read: the
 * Hebrew Bible's index held whole is 40 MB of a Worker's 128.
 */
export async function lexiconVerses(files: AsyncIterable<unknown>, keep: (doc: DictionaryBookDoc) => Promise<string>): Promise<LexiconVerses> {
  const out: LexiconVerses = { books: [], bytes: 0, counts: new Map() };
  for await (const json of files) {
    for (const [book, rows] of alignedRows(json)) {
      const doc = withDeps<DictionaryBookDoc>({ format: 'dictionaryBook@1', book, rows, deps: [] });
      out.bytes += utf8Bytes(canonicalJson(doc));
      const ids = new Set<string>();
      for (const r of rows) for (const id of r.ids) { ids.add(id); out.counts.set(id, (out.counts.get(id) ?? 0) + 1); }
      out.books.push({ book, doc: await keep(doc), entries: ids.size });
    }
  }
  out.books.sort((x, y) => x.book.localeCompare(y.book));
  return out;
}

const bytesOf = (e: DictionaryEntry) => new TextEncoder().encode(JSON.stringify(e)).length;

/** Articles in the order of their headwords, then their ids: the order of the dictionary's words and parts. */
function inOrder(entries: readonly DictionaryEntry[], lang: string): DictionaryEntry[] {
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
export async function dictionaryDocs(key: AquiferDictionary, lang: string, versification: string, articles: DictionaryEntry[], keep: (doc: DictionaryPartDoc | DictionaryBookDoc) => Promise<string>, verses?: LexiconVerses) {
  if (!articles.length) return null;
  const d = AQUIFER_DICTIONARIES[key];
  const have = new Set(articles.map((e) => e.id));
  if (have.size !== articles.length) throw new Error(`${d.repo} (${lang}) names two articles by one id`);
  const counts = verses?.counts;
  for (const e of articles) e.body = e.body.replace(/\[([^\]]+)\]\(#([^)]+)\)/g, (m, words: string, id: string) => (have.has(id) ? m : words));
  const ordered = inOrder(articles, lang);
  articles.length = 0;
  // What a phone downloads for the whole dictionary, counted as each document is kept.
  let bytes = verses?.bytes ?? 0;
  const kept = async (doc: DictionaryPartDoc | DictionaryBookDoc) => { bytes += utf8Bytes(canonicalJson(doc)); return keep(doc); };
  // A lexicon's verse index is kept already, a book at a time (`lexiconVerses`).
  const books: DictionaryDoc['books'] = verses ? [...verses.books] : [];
  if (!verses) {
    for (const [book, rows] of [...bookIndexes(ordered)].sort(([a], [b]) => a.localeCompare(b))) {
      const doc = withDeps<DictionaryBookDoc>({ format: 'dictionaryBook@1', book, rows, deps: [] });
      books.push({ book, doc: await kept(doc), entries: new Set(rows.flatMap((r) => r.ids)).size });
    }
  }
  const parts: DictionaryDoc['parts'] = [];
  const words: DictionaryDoc['words'] = [];
  for (const run of inParts(ordered)) {
    for (const e of run) {
      const n = counts?.get(e.id);
      words.push({ id: e.id, w: e.headword, p: parts.length, ...(e.strong ? { s: e.strong } : {}), ...(e.gloss ? { g: e.gloss } : {}), ...(n ? { n } : {}) });
    }
    parts.push({ doc: await kept(withDeps<DictionaryPartDoc>({ format: 'dictionaryPart@1', entries: run, deps: [] })), entries: run.length });
    run.length = 0;
  }
  ordered.length = 0;
  const languageName = languageNameOf(lang);
  const name = `${d.title} (${languageName})`;
  const description = `${d.about}, in ${languageName}. ${d.credit}.`;
  const base = withDeps<DictionaryDoc>({
    format: 'dictionary@1', kind: d.kind, title: name, description, language: lang, pattern: d.pattern,
    source: `${d.title} · ${languageName} · ${d.credit}`, versification, words, parts, books, deps: []
  });
  // The count holds the dictionary's own document too, give or take the digits of the count itself.
  const dict: DictionaryDoc = { ...base, bytes: bytes + utf8Bytes(canonicalJson(base)) + 20 };
  return { itemId: `${d.prefix}.${lang}`, name, description, dict };
}
