/**
 * Notes, questions and pictures placed on verses, as library documents
 * (docs/decisions/2026-12-02-notes-on-verses-are-a-set-of-books.md,
 * docs/reference-material.md): study notes, translation notes, a book's
 * introduction, the United Bible Societies' pictures
 * (docs/decisions/2026-12-03-ubs-pictures-are-a-set-on-verses.md). A set
 * is one library item whose version is a `helps@1` listing its books, the
 * way a `source@1` lists its `sourceBook@1`s, and each
 * book is a `helpBook@1` of rows placed by verse. A phone reads the set, then
 * fetches only the book (or the part of a big book) that a passage needs, by
 * its hash: English study notes are 16,923 notes in 66 books.
 *
 * Places inside a book (`ref`): `"3:16"`, `"3:16-18"`, `"3:1-4:2"`, a whole
 * chapter `"3"`, a chapter's introduction `"3:intro"`, the book's
 * introduction `"front:intro"`. En dashes read as hyphens.
 *
 * Pure: shapes, validation and placement, like libraryDocs.ts.
 */
import { mapRange, type VerseRange, type VersificationDoc } from './versification';
import type { LanguoidRef } from './libraryDocs';

/** A discussion, never Scripture or a recording of the team's work. */
export interface DiscussionAudio {
  hash: string;
  format: 'm4a';
  bytes: number;
  seconds: number;
}

export function isDiscussionAudio(value: unknown): value is DiscussionAudio {
  return isObj(value) && isHash(value['hash']) && value['format'] === 'm4a'
    && count(value['bytes']) && (value['bytes'] as number) > 0 && (value['bytes'] as number) <= 50_000_000
    && count(value['seconds']) && (value['seconds'] as number) > 0;
}

/** One note, question or picture, on one place in a book. */
export interface HelpRow {
  /** The publisher's id for it (stable across their versions), else one made from its place. */
  id: string;
  ref: string;
  /** Its heading as the publisher wrote it ("John 1:1–18", "Introduction"). */
  title?: string;
  /** The words it is about, as the publisher quoted them. */
  quote?: string;
  /** A note's text, a question, or a picture's title. Markdown, as a guide step's text is (`# heading`, `**bold**`, `- item`). */
  text: string;
  /** A question's answer: what someone who understood the passage would say. */
  answer?: string;
  /** A picture's web address (`https://`): a set of pictures has a row for each run of verses a picture shows, its title the row's text. */
  picture?: string;
  /**
   * LangQuest's copy of the picture, by SHA-256, as the importer kept it in LangQuest's files
   * (`langquest/_org/<hash>.<format>`; docs/offline-content-plan.md section 8, 2026-12-11): a phone keeps it with
   * the passages it is on and passes it to a teammate's phone. Absent in sets imported before, which show the
   * picture from its address alone.
   */
  pictureFile?: { hash: string; format: string; bytes?: number };
  /**
   * The picture's own credit and licence, as its publisher gives it for this picture ("© H. Zell, CC BY-SA 3.0, via
   * Wikimedia Commons"; UBS's ubs-release.xml): a set of pictures gathered from many places has one for each (LAN-2,
   * 2026-12-15). Absent where the publisher gives none, and in sets imported before: the set's credit covers them.
   */
  pictureCredit?: string;
  /** A recording that explains this passage. Older readers still show the text. */
  audio?: DiscussionAudio;
}

/** One book of a set, or one part of a big book (a run of its chapters). */
export interface HelpBookDoc {
  format: 'helpBook@1';
  /** USFM code. */
  book: string;
  rows: HelpRow[];
  deps: string[];
}

type HelpsKind = 'notes' | 'questions' | 'pictures';
const HELPS_KINDS: readonly HelpsKind[] = ['notes', 'questions', 'pictures'];

/**
 * A set of notes, questions or pictures, book by book, placed in `versification`. Each
 * book lists its document and how many rows it holds; a big book comes in
 * parts by chapter (`chapters`, first and last; the book's introduction is in
 * its first part), so a phone fetches only the chapters a passage is in.
 */
export interface HelpsDoc {
  format: 'helps@1';
  kind: HelpsKind;
  title: string;
  description?: string;
  /** ISO 639-3 language its words are in. */
  language: string;
  /** The languoid its words are in (`LanguoidRef`). */
  languoid?: LanguoidRef;
  /** The work it is, the same in every language ("AOSN"): one set chosen with its language, as FIA's guides are (decision 84). */
  pattern?: string;
  /** Who it is from and its licence, as readers see it. */
  source: string;
  versification: string;
  books: { book: string; doc: string; rows: number; chapters?: [number, number] }[];
  /** A set of pictures: how many pictures it has, since a picture on verses far apart has a row for each. */
  pictures?: number;
  deps: string[];
}

// ---- places -------------------------------------------------------------------------

/** A row's place, read: a verse range, a whole chapter, or an introduction. */
type HelpPlace =
  | { kind: 'verses'; chapter: number; verse: number; endChapter: number; endVerse: number }
  | { kind: 'chapter'; chapter: number }
  | { kind: 'intro'; chapter: number | 'front' };

const PLACE = /^(?:(front):intro|(\d+):intro|(\d+)|(\d+):(\d+)(?:-(?:(\d+):)?(\d+))?)$/;

/** Where a row's `ref` points, or null when it does not read. */
export function helpPlace(ref: string): HelpPlace | null {
  const m = PLACE.exec(ref.trim().replace(/[–—]/g, '-'));
  if (!m) return null;
  if (m[1]) return { kind: 'intro', chapter: 'front' };
  if (m[2]) return Number(m[2]) > 0 ? { kind: 'intro', chapter: Number(m[2]) } : null;
  if (m[3]) return Number(m[3]) > 0 ? { kind: 'chapter', chapter: Number(m[3]) } : null;
  const chapter = Number(m[4]);
  const verse = Number(m[5]);
  const endChapter = m[6] ? Number(m[6]) : chapter;
  const endVerse = m[7] ? Number(m[7]) : verse;
  if (chapter < 1 || verse < 1 || endChapter < chapter || (endChapter === chapter && endVerse < verse)) return null;
  return { kind: 'verses', chapter, verse, endChapter, endVerse };
}

const atOrBefore = (a: { chapter: number; verse: number }, b: { chapter: number; verse: number }) =>
  a.chapter < b.chapter || (a.chapter === b.chapter && a.verse <= b.verse);

/** The passage's verses in the set's numbering: the same range when either numbering is unknown. */
function inSetNumbering(range: VerseRange, passageV11n: VersificationDoc | null, setV11n: VersificationDoc | null): VerseRange | null {
  return passageV11n && setV11n ? mapRange(passageV11n, setV11n, range) : range;
}

/**
 * The parts of a set a passage needs: the documents of its book whose
 * chapters meet the passage's, in the set's numbering. Empty when the set has
 * nothing for that book.
 */
export function helpBooksFor(set: HelpsDoc, range: VerseRange, passageV11n: VersificationDoc | null, setV11n: VersificationDoc | null): string[] {
  const r = inSetNumbering(range, passageV11n, setV11n);
  if (!r) return [];
  return set.books
    .filter((b) => b.book === r.book && (!b.chapters || (b.chapters[0] <= r.end.chapter && b.chapters[1] >= r.start.chapter)))
    .map((b) => b.doc);
}

/** A row on the passage, with where it sits there: the first verse it is on (`"3:16"`), or none for an introduction or a whole chapter. */
export interface PlacedRow {
  row: HelpRow;
  at?: string;
  intro?: boolean;
}

/**
 * The rows of one book (or part) that sit on the passage, in the book's
 * order: those whose verses meet it; a whole chapter's when the passage is in
 * it; a chapter's introduction when the passage starts that chapter, and the
 * book's when it starts the book.
 */
export function rowsOnPassage(book: HelpBookDoc, range: VerseRange, passageV11n: VersificationDoc | null, setV11n: VersificationDoc | null): PlacedRow[] {
  const r = inSetNumbering(range, passageV11n, setV11n);
  if (!r || book.book !== r.book) return [];
  const out: PlacedRow[] = [];
  for (const row of book.rows) {
    const p = helpPlace(row.ref);
    if (!p) continue;
    if (p.kind === 'verses') {
      const start = { chapter: p.chapter, verse: p.verse };
      if (atOrBefore(start, r.end) && atOrBefore(r.start, { chapter: p.endChapter, verse: p.endVerse })) {
        const first = atOrBefore(r.start, start) ? start : r.start;
        out.push({ row, at: `${first.chapter}:${first.verse}` });
      }
    } else if (p.kind === 'chapter') {
      if (p.chapter >= r.start.chapter && p.chapter <= r.end.chapter) out.push({ row });
    } else if (p.chapter === 'front') {
      if (r.start.chapter === 1 && r.start.verse <= 1) out.push({ row, intro: true });
    } else if (p.chapter >= r.start.chapter && p.chapter <= r.end.chapter && (p.chapter > r.start.chapter || r.start.verse <= 1)) {
      out.push({ row, intro: true });
    }
  }
  return out;
}

/** A passage's rows grouped by the verse they start on there, introductions and whole chapters first (`""`), in verse order. */
export function rowsByVerse(rows: readonly PlacedRow[]): [string, HelpRow[]][] {
  const out = new Map<string, HelpRow[]>();
  for (const r of rows) {
    const k = r.at ?? '';
    out.set(k, [...(out.get(k) ?? []), r.row]);
  }
  const order = (k: string) => (k === '' ? -1 : Number(k.split(':')[0]) * 10000 + Number(k.split(':')[1]));
  return [...out].sort(([a], [b]) => order(a) - order(b));
}

/** How many rows the set holds in all. */
export const helpRowCount = (set: Pick<HelpsDoc, 'books'>): number => set.books.reduce((n, b) => n + b.rows, 0);

/** How many notes, questions or pictures the set holds: a picture on verses far apart has a row for each, so a set of pictures says how many. */
export const helpsSize = (set: Pick<HelpsDoc, 'books' | 'kind' | 'pictures'>): number =>
  (set.kind === 'pictures' && set.pictures !== undefined ? set.pictures : helpRowCount(set));

// ---- validation ----------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => typeof v === 'string' && v !== '';
const optStr = (v: unknown) => v === undefined || typeof v === 'string';
const isHash = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const BOOK = /^[A-Z0-9]{3}$/;
const count = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** Why a `helps@1` or `helpBook@1` is not valid, or null (libraryDocs.ts `validateDoc` asks). */
export function helpDocError(d: Record<string, unknown>): string | null {
  if (d['format'] === 'helpBook@1') {
    if (!str(d['book']) || !BOOK.test(d['book'] as string)) return 'a help book names its book by USFM code';
    if (!Array.isArray(d['rows'])) return 'a help book lists its rows';
    const ids = new Set<string>();
    for (const r of d['rows'] as unknown[]) {
      if (!isObj(r) || !str(r['id']) || !str(r['ref']) || typeof r['text'] !== 'string') return 'each row needs an id, a place and its text';
      if (!helpPlace(r['ref'] as string)) return `row ${String(r['id'])} has a place that does not read: ${String(r['ref'])}`;
      if (!optStr(r['title']) || !optStr(r['quote']) || !optStr(r['answer'])) return 'a row\'s title, quote and answer are text';
      if (r['picture'] !== undefined && !(typeof r['picture'] === 'string' && /^https:\/\/\S+$/.test(r['picture']))) return `row ${String(r['id'])} names its picture by an https address`;
      const file = r['pictureFile'];
      if (file !== undefined && !(isObj(file) && isHash(file['hash']) && str(file['format']) && (file['bytes'] === undefined || count(file['bytes'])))) {
        return `row ${String(r['id'])} names its picture's copy by a hash and a format`;
      }
      if (file !== undefined && r['picture'] === undefined) return `row ${String(r['id'])} has a copy of a picture it does not name`;
      if (!optStr(r['pictureCredit']) || (r['pictureCredit'] !== undefined && r['picture'] === undefined)) return `row ${String(r['id'])} credits a picture it does not name`;
      if (r['audio'] !== undefined && (r['picture'] !== undefined || !isDiscussionAudio(r['audio']))) return 'a recorded note needs its audio file and duration';
      if (ids.has(r['id'] as string)) return `row ${String(r['id'])} is repeated`;
      ids.add(r['id'] as string);
    }
    return null;
  }
  if (!(HELPS_KINDS as readonly unknown[]).includes(d['kind'])) return `a set of helps is of kind ${HELPS_KINDS.join(' or ')}`;
  if (!str(d['title'])) return 'a set of helps needs a title';
  if (!str(d['language'])) return 'a set of helps names its language';
  if (!str(d['source'])) return 'a set of helps says who it is from';
  if (!optStr(d['description']) || !optStr(d['pattern'])) return 'description and pattern are text';
  if (d['pictures'] !== undefined && !count(d['pictures'])) return 'a set of pictures counts its pictures';
  if (!isHash(d['versification'])) return 'a set of helps names its versification';
  if (!Array.isArray(d['books'])) return 'a set of helps lists its books';
  for (const b of d['books'] as unknown[]) {
    if (!isObj(b) || !str(b['book']) || !BOOK.test(b['book'] as string) || !isHash(b['doc']) || !count(b['rows'])) {
      return 'each book needs a USFM code, its document and how many rows it holds';
    }
    const ch = b['chapters'];
    if (ch !== undefined && !(Array.isArray(ch) && ch.length === 2 && ch.every((c) => Number.isInteger(c) && (c as number) >= 1) && (ch[0] as number) <= (ch[1] as number))) {
      return 'a part of a book names its first and last chapter';
    }
  }
  return null;
}
