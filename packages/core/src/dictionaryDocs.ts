/**
 * Dictionaries as library documents
 * (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md):
 * a Bible dictionary, a lexicon of the Greek, Hebrew or Aramaic words, or a
 * dictionary of videos. A dictionary is one library item whose version is a
 * `dictionary@1`: its words (for search), its articles in parts from A to Z
 * (`dictionaryPart@1`), and an index a book (`dictionaryBook@1`) of the
 * verses each article names. A phone reads the dictionary, then fetches only
 * the index of the passage's book and the parts that hold the articles it
 * names, by their hashes: English's Bible dictionary is 6,130 articles.
 *
 * A dictionary is not a key-word list (decision 172): a key word is a word a
 * team says in its language and checks; a dictionary is a publisher's, read
 * only. They meet in two places: a team adds an article to its key words
 * (the key word keeps the article's id), and a key word looks itself up
 * (`lookUp`).
 *
 * Pure: shapes, validation, search and placement, like helpDocs.ts.
 */
import { mapRange, parseRef, type VerseRange, type VersificationDoc } from './versification';
import type { LanguoidRef, MediaRef } from './libraryDocs';
import { isDiscussionAudio, type DiscussionAudio } from './helpDocs';

/** What a dictionary holds: articles on things and names, the original words, or videos. */
type DictionaryKind = 'articles' | 'lexicon' | 'videos';
const DICTIONARY_KINDS: readonly DictionaryKind[] = ['articles', 'lexicon', 'videos'];

/** A video an article shows: its file (or address), a still picture to show before it plays, and how long it is. */
interface DictionaryVideo extends MediaRef {
  /** The still picture's address (`https://`) or hash. */
  poster?: string;
  /** The size of the phone's copy (`lowHash`) in bytes: what a phone downloads to keep it, said before it does. */
  lowBytes?: number;
}

/** One article. */
export interface DictionaryEntry {
  /** The publisher's id for it, stable across their versions. */
  id: string;
  /** What it is found by and shown as ("Synagogue", "συναγωγή"). */
  headword: string;
  /** Other spellings to find it by ("synagogues"). */
  forms?: string[];
  /** A lexicon's Strong's number ("G4864", "H0001"): a key word that names the same number finds it. */
  strong?: string;
  /** The short meaning ("a place where Jews met to worship"). */
  gloss?: string;
  /** The article, markdown, as a guide step's text is. */
  body: string;
  /** The video it is about (a dictionary of videos). */
  video?: DictionaryVideo;
  /** A discussion of the article's subject. */
  audio?: DiscussionAudio;
  /** The verses it names, in the dictionary's versification ("LUK 13:10-17"). */
  refs?: string[];
}

/** One run of a dictionary's articles, in the order of its words. */
export interface DictionaryPartDoc {
  format: 'dictionaryPart@1';
  entries: DictionaryEntry[];
  deps: string[];
}

/** One book's index: each run of verses and the articles that name it. */
export interface DictionaryBookDoc {
  format: 'dictionaryBook@1';
  /** USFM code. */
  book: string;
  /** `ref` is a place in the book ("13:10-17", "13:10"), as a help row's is; `ids` the articles that name it. */
  rows: { ref: string; ids: string[] }[];
  deps: string[];
}

/** One word of the dictionary, for search and to find its article's part. */
export interface DictionaryWord {
  id: string;
  /** The headword. */
  w: string;
  /** Index into `parts`. */
  p: number;
  /** Other spellings. */
  f?: string[];
  /** Strong's number. */
  s?: string;
  /** A lexicon's short meaning ("to comb wool"), shown with the word. */
  g?: string;
  /** In how many verses of the Bible a lexicon's word is: a passage shows its rarest words first. */
  n?: number;
}

/** A dictionary in one language: its words, its articles in parts, and its index of verses, a book a document. */
export interface DictionaryDoc {
  format: 'dictionary@1';
  kind: DictionaryKind;
  title: string;
  description?: string;
  /** ISO 639-3 language its articles are written in. */
  language: string;
  /** The languoid its words are in (`LanguoidRef`). */
  languoid?: LanguoidRef;
  /** The work it is, the same in every language ("AOBD"): one set chosen with its language (decision 84). */
  pattern?: string;
  /** Who it is from and its licence, as readers see it. */
  source: string;
  versification: string;
  words: DictionaryWord[];
  parts: { doc: string; entries: number }[];
  books: { book: string; doc: string; entries: number }[];
  /**
   * What a phone downloads to keep the whole dictionary, in bytes: this
   * document, its parts and its indexes. An admin sees it before choosing
   * its languages. Absent on dictionaries made before it was counted.
   */
  bytes?: number;
  deps: string[];
}

// ---- search ---------------------------------------------------------------------

/**
 * A word as search compares it: lower case, accents and other marks dropped
 * in every script (so "συναγωγη" finds "συναγωγή" and Hebrew is found without
 * its vowel points), spaces made single.
 */
export function searchForm(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Words whose headword, another spelling or short meaning starts with what was typed, those that are it first, then by headword; a Strong's number finds its word. */
export function findWords(dict: Pick<DictionaryDoc, 'words'>, typed: string, max = 50): DictionaryWord[] {
  const q = searchForm(typed);
  if (!q) return [];
  const strong = /^[gh]\d+$/i.test(q) ? normalStrong(q) : null;
  const scored: [number, DictionaryWord][] = [];
  for (const w of dict.words) {
    if (strong && w.s && normalStrong(w.s) === strong) { scored.push([0, w]); continue; }
    const forms = [w.w, ...(w.f ?? [])].map(searchForm);
    // A lexicon's word is found by its meaning too, as a whole word: "son" finds υἱός ("son") and βάρ ("son of Jonah"), not "song".
    const gloss = w.g ? searchForm(w.g) : '';
    if (forms.includes(q) || gloss === q) scored.push([1, w]);
    else if (forms.some((f) => f.startsWith(q)) || (gloss && ` ${gloss.replace(/[^\p{L}\p{N}]+/gu, ' ')} `.includes(` ${q} `))) scored.push([2, w]);
    else if (q.length >= 3 && forms.some((f) => f.includes(q))) scored.push([3, w]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].w.localeCompare(b[1].w)).slice(0, max).map(([, w]) => w);
}

/** "G4864", "g04864" and "G04864" are one number. */
function normalStrong(s: string): string {
  const m = /^([gh])0*(\d+)[a-z]?$/i.exec(s.trim());
  return m ? `${m[1]!.toUpperCase()}${m[2]}` : s.trim().toUpperCase();
}

/** The part that holds each article, by its id: the documents a phone fetches to show them. */
export function partsOf(dict: Pick<DictionaryDoc, 'words' | 'parts'>, ids: readonly string[]): string[] {
  const want = new Set(ids);
  const out = new Set<string>();
  for (const w of dict.words) if (want.has(w.id) && dict.parts[w.p]) out.add(dict.parts[w.p]!.doc);
  return [...out];
}

/**
 * The articles a key word looks up (decision 2026-12-07): those spelled as
 * the key word or one of its other forms, and those with its Strong's
 * number. A team's key word added from an article names that article
 * (`entry`) and finds it first.
 */
export function lookUp(dict: Pick<DictionaryDoc, 'words'>, word: { term: string; match?: readonly string[]; strong?: string; entry?: string }): DictionaryWord[] {
  const spellings = new Set([word.term, ...(word.match ?? [])].map(searchForm).filter(Boolean));
  const strong = word.strong ? normalStrong(word.strong) : null;
  const out: DictionaryWord[] = [];
  for (const w of dict.words) {
    const named = word.entry !== undefined && w.id === word.entry;
    const spelled = [w.w, ...(w.f ?? [])].some((f) => spellings.has(searchForm(f)));
    const numbered = strong !== null && w.s !== undefined && normalStrong(w.s) === strong;
    if (named) out.unshift(w);
    else if (spelled || numbered) out.push(w);
  }
  return out;
}

// ---- verses ---------------------------------------------------------------------

const PLACE = /^(\d+):(\d+)(?:-(?:(\d+):)?(\d+))?$/;

/** An index row's place as a range in its book, or null when it does not read. */
/** About how many verses from one place to another, both in: a chapter counts as 200, as no chapter is longer. */
const span = (a: { chapter: number; verse: number }, b: { chapter: number; verse: number }) => (b.chapter - a.chapter) * 200 + b.verse - a.verse + 1;

function placeOf(book: string, ref: string): VerseRange | null {
  const m = PLACE.exec(ref.trim().replace(/[–—]/g, '-'));
  if (!m) return null;
  const start = { chapter: Number(m[1]), verse: Number(m[2]) };
  const end = { chapter: m[3] ? Number(m[3]) : start.chapter, verse: m[4] ? Number(m[4]) : start.verse };
  if (start.chapter < 1 || start.verse < 1 || end.chapter < start.chapter || (end.chapter === start.chapter && end.verse < start.verse)) return null;
  return { book, start, end };
}

const atOrBefore = (a: { chapter: number; verse: number }, b: { chapter: number; verse: number }) =>
  a.chapter < b.chapter || (a.chapter === b.chapter && a.verse <= b.verse);

/** The passage's verses in the dictionary's numbering: the same range when either numbering is unknown. */
function inDictNumbering(range: VerseRange, passageV11n: VersificationDoc | null, dictV11n: VersificationDoc | null): VerseRange | null {
  return passageV11n && dictV11n ? mapRange(passageV11n, dictV11n, range) : range;
}

/** The index a passage needs: its book's, in the dictionary's numbering; none when no article names that book. */
export function dictionaryBookFor(dict: Pick<DictionaryDoc, 'books'>, range: VerseRange, passageV11n: VersificationDoc | null, dictV11n: VersificationDoc | null): string | null {
  const r = inDictNumbering(range, passageV11n, dictV11n);
  return (r && dict.books.find((b) => b.book === r.book)?.doc) ?? null;
}

/** The articles whose verses meet the passage, each once, in the order the index first names them. */
export function entriesOnPassage(book: DictionaryBookDoc, range: VerseRange, passageV11n: VersificationDoc | null, dictV11n: VersificationDoc | null): string[] {
  const r = inDictNumbering(range, passageV11n, dictV11n);
  if (!r || r.book !== book.book) return [];
  // The articles that speak most of this passage come first: a verse in it counts whole, a run of verses by
  // the share of it inside the passage, so "Gospel of Luke" (all of Luke) comes after "Pig" (Luke 15:15-16).
  // Then as the index lists them.
  const hits = new Map<string, number>();
  for (const row of book.rows) {
    const p = placeOf(book.book, row.ref);
    if (!p || !atOrBefore(p.start, r.end) || !atOrBefore(r.start, p.end)) continue;
    const from = atOrBefore(r.start, p.start) ? p.start : r.start;
    const to = atOrBefore(p.end, r.end) ? p.end : r.end;
    const share = span(from, to) / span(p.start, p.end);
    for (const id of row.ids) hits.set(id, (hits.get(id) ?? 0) + share);
  }
  return [...hits].sort((x, y) => y[1] - x[1]).map(([id]) => id);
}

/**
 * Each book's index from the articles' `refs`: a row for each run of verses,
 * naming every article that names it, in book and verse order. What an
 * importer writes; refs that do not read are left out.
 */
export function bookIndexes(entries: readonly Pick<DictionaryEntry, 'id' | 'refs'>[]): Map<string, { ref: string; ids: string[] }[]> {
  const byBook = new Map<string, Map<string, { ref: string; ids: string[]; at: number }>>();
  for (const e of entries) {
    for (const ref of e.refs ?? []) {
      const r = parseRef(ref);
      if (!r) continue;
      const place = r.start.chapter === r.end.chapter && r.start.verse === r.end.verse ? `${r.start.chapter}:${r.start.verse}`
        : r.start.chapter === r.end.chapter ? `${r.start.chapter}:${r.start.verse}-${r.end.verse}`
          : `${r.start.chapter}:${r.start.verse}-${r.end.chapter}:${r.end.verse}`;
      const rows = byBook.get(r.book) ?? new Map();
      const row = rows.get(place) ?? { ref: place, ids: [], at: r.start.chapter * 1000 + r.start.verse };
      if (!row.ids.includes(e.id)) row.ids.push(e.id);
      rows.set(place, row);
      byBook.set(r.book, rows);
    }
  }
  return new Map([...byBook].map(([book, rows]) => [book, [...rows.values()].sort((a, b) => a.at - b.at || a.ref.localeCompare(b.ref)).map(({ ref, ids }) => ({ ref, ids }))]));
}

// ---- validation ----------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string' && v !== '';
const optStr = (v: unknown) => v === undefined || typeof v === 'string';
const isHash = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const BOOK = /^[A-Z0-9]{3}$/;
const count = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const strList = (v: unknown) => v === undefined || (Array.isArray(v) && v.every(str));

function videoError(v: unknown): string | null {
  if (!isObj(v)) return 'a video is an object';
  const url = v['url'];
  if (url !== undefined && !(typeof url === 'string' && /^https:\/\/\S+$/.test(url))) return 'a video names its address by https';
  if (url === undefined && !isHash(v['hash'])) return 'a video needs an address or a hash';
  if (v['hash'] !== undefined && !isHash(v['hash'])) return 'a video\'s hash is a SHA-256';
  if (v['lowHash'] !== undefined && !isHash(v['lowHash'])) return 'a video\'s phone copy is a SHA-256';
  if (v['seconds'] !== undefined && !(typeof v['seconds'] === 'number' && v['seconds'] >= 0)) return 'a video\'s length is seconds';
  if (v['lowBytes'] !== undefined && !(Number.isInteger(v['lowBytes']) && (v['lowBytes'] as number) > 0)) return 'a video\'s phone copy has a size in bytes';
  const poster = v['poster'];
  if (poster !== undefined && !(isHash(poster) || (typeof poster === 'string' && /^https:\/\/\S+$/.test(poster)))) return 'a video\'s still picture is an https address or a hash';
  if (!optStr(v['format'])) return 'a video\'s format is text';
  return null;
}

/** Why a `dictionary@1`, `dictionaryPart@1` or `dictionaryBook@1` is not valid, or null (libraryDocs.ts `validateDoc` asks). */
export function dictionaryDocError(d: Record<string, unknown>): string | null {
  if (d['format'] === 'dictionaryPart@1') {
    if (!Array.isArray(d['entries'])) return 'a part of a dictionary lists its articles';
    const ids = new Set<string>();
    for (const e of d['entries'] as unknown[]) {
      if (!isObj(e) || !str(e['id']) || !str(e['headword']) || typeof e['body'] !== 'string') return 'each article needs an id, a headword and its text';
      if (!strList(e['forms']) || !strList(e['refs'])) return `article ${e['id']} lists its other spellings and verses as text`;
      if (!optStr(e['strong']) || !optStr(e['gloss'])) return `article ${e['id']}'s number and short meaning are text`;
      if (e['audio'] !== undefined && !isDiscussionAudio(e['audio'])) return 'a recorded article needs its audio file and duration';
      if (e['video'] !== undefined) {
        const v = videoError(e['video']);
        if (v) return `article ${e['id']}: ${v}`;
      }
      if (ids.has(e['id'])) return `article ${e['id']} is repeated`;
      ids.add(e['id']);
    }
    return null;
  }
  if (d['format'] === 'dictionaryBook@1') {
    if (!str(d['book']) || !BOOK.test(d['book'])) return 'a dictionary\'s index names its book by USFM code';
    if (!Array.isArray(d['rows'])) return 'a dictionary\'s index lists its rows';
    for (const r of d['rows'] as unknown[]) {
      if (!isObj(r) || !str(r['ref']) || !Array.isArray(r['ids']) || !(r['ids'] as unknown[]).every(str)) return 'each row of the index needs a place and the articles there';
      if (!placeOf(d['book'], r['ref'])) return `a place in the index does not read: ${r['ref']}`;
    }
    return null;
  }
  if (!(DICTIONARY_KINDS as readonly unknown[]).includes(d['kind'])) return `a dictionary is of kind ${DICTIONARY_KINDS.join(' or ')}`;
  if (!str(d['title'])) return 'a dictionary needs a title';
  if (!str(d['language'])) return 'a dictionary names its language';
  if (!str(d['source'])) return 'a dictionary says who it is from';
  if (!optStr(d['description']) || !optStr(d['pattern'])) return 'description and pattern are text';
  if (!isHash(d['versification'])) return 'a dictionary names its versification';
  if (d['bytes'] !== undefined && !count(d['bytes'])) return 'bytes is a whole number';
  if (!Array.isArray(d['parts']) || !(d['parts'] as unknown[]).every((p) => isObj(p) && isHash(p['doc']) && count(p['entries']))) return 'each part needs its document and how many articles it holds';
  const parts = (d['parts'] as unknown[]).length;
  if (!Array.isArray(d['words'])) return 'a dictionary lists its words';
  const ids = new Set<string>();
  for (const w of d['words'] as unknown[]) {
    if (!isObj(w) || !str(w['id']) || !str(w['w']) || !Number.isInteger(w['p']) || (w['p'] as number) < 0 || (w['p'] as number) >= parts) return 'each word needs an id, its headword and its part';
    if (!strList(w['f']) || !optStr(w['s'])) return `word ${w['id']}'s other spellings and number are text`;
    if (!optStr(w['g'])) return `word ${w['id']}'s short meaning is text`;
    if (w['n'] !== undefined && !count(w['n'])) return `word ${w['id']}'s count of verses is a whole number`;
    if (ids.has(w['id'])) return `word ${w['id']} is repeated`;
    ids.add(w['id']);
  }
  if (!Array.isArray(d['books'])) return 'a dictionary lists the books its index has';
  for (const b of d['books'] as unknown[]) {
    if (!isObj(b) || !str(b['book']) || !BOOK.test(b['book']) || !isHash(b['doc']) || !count(b['entries'])) return 'each book needs a USFM code, its index and how many articles name it';
  }
  return null;
}

/** The documents a dictionary names: its versification, its parts and its indexes (libraryDocs.ts `referencedDocs`). */
export function dictionaryRefs(doc: DictionaryDoc): string[] {
  return [doc.versification, ...doc.parts.map((p) => p.doc), ...doc.books.map((b) => b.doc)];
}
