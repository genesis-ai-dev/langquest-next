// What a download's list shows (docs/offline-content-plan.md section 2): for
// the passages asked for, the items of reference material the language is
// offered, under the five types, each with what is still to fetch. Pure: the
// documents come through `get`, the sizes are given.
import {
  choiceIncludes, CONTENT_TYPES, dictionaryBookFor, documentSizeOf, entriesOnPassage, helpBooksFor, libraryItems, libraryItemView, partsOf, passageVerseRange,
  recommendedFor, sizeByType, testamentOf, type ContentChoice, type ContentFile, type ContentTypeId, type DictionaryDoc, type DocumentSize, type HelpsDoc,
  type LanguageState, type LibraryDoc, type OrgState, type SourceDoc, type TemplateDoc, type TypeSize, type VerseRange, type VersificationDoc
} from '@langquest-next/core';
import { picturesByChapter, picturesFor } from '../helps/helpPicturesModel';
import { t } from '../i18n';
import { formatBytes } from '../i18n/format';
import { wordFilesByChapter, wordFilesFor } from '../keyTerms/wordFilesModel';
import { chaptersOf, unitCoordinates } from '../sources/model';
import { isStoredFormat } from '../storage/storedFormat';

type Get = (hash: string | null | undefined) => LibraryDoc | null;

/** A book and the chapters of it the passages are in. */
export interface PassagePlace { book: string; chapters: number[] }

/**
 * A document an item needs for the request; a source book's recordings count only for `chapters`, and a key-word
 * list's recordings or a book's pictures only for the words and rows on `passages`' chapters (`passageFiles`).
 */
export interface AskedDoc { hash: string; chapters?: number[]; passages?: PassagePlace[] }

/** The two types a Bible is in. */
export type BibleType = 'bible-text' | 'bible-audio';

/**
 * A chapter of a Bible from Bible Brain: what a phone keeps of its text or its recordings (`textKept`, `bbKey`), with
 * its verses where the template's numbering is read (for its text's size, `bibleBrainSizes`).
 */
export interface BibleBrainChapter { fileset: string; book: string; chapter: number; verses?: number }

/** Is this chapter of a Bible Brain Bible's text, or of its recordings, on this phone? */
export type BibleBrainKept = (type: BibleType, c: BibleBrainChapter) => boolean;

/** Bible Brain's filesets of one kind, by testament. */
type Testaments = { OT?: string; NT?: string };

/**
 * One item of reference material, with the documents the request needs of it.
 * `fixed`: it has no switch, and why: a licence lets it play only online, or
 * (from a teammate, later) the other phone has none of it. `unsized`: its
 * recordings' size cannot be known before they come (Bible Brain's).
 * `chapters`: a Bible from Bible Brain whose filesets are known, by type, the
 * chapters the passages are in where it has their testament and book; a type
 * it has none of is not listed.
 */
export interface AskedItem {
  itemId: string;
  name: string;
  kind: 'source' | 'guide' | 'helps';
  docs: AskedDoc[];
  fixed?: 'onlineOnly';
  unsized?: boolean;
  chapters?: Partial<Record<BibleType, BibleBrainChapter[]>>;
}

/** A Bible a person chose for themself, or one the language is recommended: enough to list it. */
export interface ListedBible {
  itemId: string;
  name: string;
  hash?: string;
  /** Bible Brain: whether FCBH lets phones keep it. */
  keep?: boolean;
  biblebrain?: boolean;
  /** Bible Brain, when this phone has seen the Bible: its text and recordings by testament, and its books (none: every book). */
  text?: Testaments;
  audio?: Testaments;
  books?: readonly string[];
}

/** The guide chosen for a passage (study/useStudyGuides.ts): its own document, and the item it is from. */
export interface ChosenGuide { hash: string; item: string; name: string }

export interface ListAsk {
  org: Pick<OrgState, 'library' | 'recommendations'> | null | undefined;
  state: LanguageState;
  unitIds: readonly string[];
  bibles: readonly ListedBible[];
  guides: ReadonlyMap<string, ChosenGuide>;
  get: Get;
}

/** The passages' verses, in the numbering their template names where it is read. */
function rangesOf(state: LanguageState, unitIds: readonly string[], get: Get): { range: VerseRange; v11n: VersificationDoc | null }[] {
  const template = get(state.template?.value?.docHash) as TemplateDoc | null;
  const v11n = template?.bible ? (get(template.bible.versification) as VersificationDoc | null) : null;
  const out: { range: VerseRange; v11n: VersificationDoc | null }[] = [];
  for (const unitId of unitIds) {
    const placed = passageVerseRange(state, unitId, v11n);
    const range = placed?.range ?? unitCoordinates(unitId);
    if (range) out.push({ range, v11n: placed?.versification ?? null });
  }
  return out;
}

/**
 * The books and chapters the passages are in, by their own coordinates: what a download reads to take a key-word
 * list's recordings and a book's pictures along (keyTerms/useWordFilesAhead.ts, helps/helpPicturesPass.ts).
 */
function placesOf(unitIds: readonly string[]): PassagePlace[] {
  const byBook = new Map<string, Set<number>>();
  for (const unitId of unitIds) {
    const range = unitCoordinates(unitId);
    if (!range) continue;
    const chapters = byBook.get(range.book) ?? new Set<number>();
    for (const c of chaptersOf(range)) chapters.add(c);
    byBook.set(range.book, chapters);
  }
  return [...byBook].map(([book, chapters]) => ({ book, chapters: [...chapters].sort((a, b) => a - b) }));
}

/**
 * The items the request has, and the documents still to read before the
 * answer is whole (`toRead`: an item's own document, a dictionary's index of
 * a book, a set of pictures' book). Called again once they are read; an item
 * whose document cannot be read is left out.
 */
export function askedItems(o: ListAsk): { items: AskedItem[]; toRead: string[] } {
  const toRead = new Set<string>();
  const read = (hash: string | null | undefined): LibraryDoc | null => {
    const doc = o.get(hash);
    if (!doc && hash) toRead.add(hash);
    return doc;
  };
  const template = read(o.state.template?.value?.docHash) as TemplateDoc | null;
  if (template?.bible) read(template.bible.versification);
  const ranges = rangesOf(o.state, o.unitIds, o.get);
  const numbering = template?.bible ? (o.get(template.bible.versification) as VersificationDoc | null) : null;
  const items: AskedItem[] = [];

  // A Bible from Bible Brain: of its text and of its recordings, the chapters the passages are in, where it has their
  // testament and book (the Bible pass and the text read ahead take the same, sources/model.ts `filesetsFor`).
  const bibleBrainChapters = (sets: { text?: Testaments | undefined; audio?: Testaments | undefined }, books: readonly string[] | undefined) => {
    const out: Partial<Record<BibleType, BibleBrainChapter[]>> = {};
    for (const [type, set] of [['bible-text', sets.text], ['bible-audio', sets.audio]] as const) {
      const seen = new Set<string>();
      for (const { range, v11n } of ranges) {
        const fileset = set?.[testamentOf(range.book)];
        if (!fileset || (books?.length && !books.includes(range.book))) continue;
        for (const chapter of chaptersOf(range)) {
          if (seen.has(`${range.book}.${chapter}`)) continue;
          seen.add(`${range.book}.${chapter}`);
          const verses = (v11n ?? numbering)?.maxVerses[range.book]?.[chapter - 1];
          (out[type] ??= []).push({ fileset, book: range.book, chapter, ...(verses ? { verses } : {}) });
        }
      }
    }
    return out;
  };
  // A Bible Brain Bible: it comes where FCBH lets phones keep it. One whose filesets are known lists only the types it
  // has for these passages, and none at all when it has nothing of them; where the passages' verses cannot be placed,
  // or its filesets are not known, it is listed as it is, both types and no chapters.
  const bibleBrainItem = (b: ListedBible, name: string, keep: boolean, chapters: AskedItem['chapters']): void => {
    if (chapters && Object.keys(chapters).length === 0) return;
    items.push({ itemId: b.itemId, name, kind: 'source', docs: [], ...(chapters ? { chapters } : {}), ...(keep ? { unsized: true } : { fixed: 'onlineOnly' as const }) });
  };

  // Bibles: each book the passages are in, and of its recordings the passages' chapters.
  for (const b of o.bibles) {
    if (b.biblebrain) {
      bibleBrainItem(b, b.name, !!b.keep, ranges.length > 0 && (b.text || b.audio) ? bibleBrainChapters(b, b.books) : undefined);
      continue;
    }
    const doc = read(b.hash) as SourceDoc | null;
    if (!doc || doc.format !== 'source@1') continue;
    // One of LangQuest's editions from Bible Brain: phones keep it where its document says FCBH allows (the seed asked),
    // its recordings by the Bible pass and its text read ahead, as a person's own pick.
    if (doc.provider.kind === 'biblebrain') {
      bibleBrainItem(b, doc.name || b.name, doc.offline === 'allowed', ranges.length > 0 ? bibleBrainChapters(doc.provider, doc.books.map((x) => x.book)) : undefined);
      continue;
    }
    if (doc.offline !== 'allowed') {
      items.push({ itemId: b.itemId, name: doc.name || b.name, kind: 'source', docs: [], fixed: 'onlineOnly' });
      continue;
    }
    const byBook = new Map<string, Set<number>>();
    for (const { range } of ranges) {
      const hash = doc.books.find((x) => x.book === range.book)?.doc;
      if (!hash) continue;
      const chapters = byBook.get(hash) ?? new Set<number>();
      for (const c of chaptersOf(range)) chapters.add(c);
      byBook.set(hash, chapters);
    }
    items.push({ itemId: b.itemId, name: doc.name || b.name, kind: 'source', docs: [...byBook].map(([hash, chapters]) => ({ hash, chapters: [...chapters].sort((x, y) => x - y) })) });
  }

  // Guides: the document chosen for each passage, by the item it is from.
  const guides = new Map<string, AskedItem>();
  for (const unitId of o.unitIds) {
    const g = o.guides.get(unitId);
    if (!g) continue;
    let item = guides.get(g.item);
    if (!item) guides.set(g.item, (item = { itemId: g.item, name: g.name, kind: 'guide', docs: [] }));
    if (!item.docs.some((d) => d.hash === g.hash)) item.docs.push({ hash: g.hash });
  }
  items.push(...guides.values());

  // Notes, questions, pictures, dictionaries and key-word lists the language is recommended. A key-word list's
  // recordings and a book's pictures count as a download takes them: those on the passages' chapters (`passageFiles`).
  const offered = recommendedFor(o.org?.recommendations, o.state);
  const passages = placesOf(o.unitIds);
  for (const it of libraryItems(o.org?.library ?? {}, 'material')) {
    if (!it.current || it.archived || !offered.has(it.itemId)) continue;
    const doc = read(it.current);
    if (!doc) continue;
    const docs = new Map<string, AskedDoc>();
    if (doc.format === 'helps@1') {
      const set = doc as HelpsDoc;
      const setV11n = read(set.versification) as VersificationDoc | null;
      for (const { range, v11n } of ranges) {
        for (const h of helpBooksFor(set, range, v11n, setV11n)) {
          docs.set(h, { hash: h, passages });
          // A set of pictures' book is small and is mostly its pictures: read, so they count by chapter. A book of
          // notes is read when a passage reads it.
          if (set.kind === 'pictures') read(h);
        }
      }
    } else if (doc.format === 'dictionary@1') {
      const dict = doc as DictionaryDoc;
      const dictV11n = read(dict.versification) as VersificationDoc | null;
      for (const { range, v11n } of ranges) {
        const index = dictionaryBookFor(dict, range, v11n, dictV11n);
        if (!index) continue;
        docs.set(index, { hash: index });
        const book = read(index);
        if (book?.format === 'dictionaryBook@1') for (const part of partsOf(dict, entriesOnPassage(book, range, v11n, dictV11n))) docs.set(part, { hash: part });
      }
    } else if (doc.format === 'material@1' && doc.terms?.length) {
      // A list of key words: its recordings are named in the list itself.
      docs.set(it.current, { hash: it.current, passages });
    } else continue;
    if (docs.size) items.push({ itemId: it.itemId, name: it.name, kind: 'helps', docs: [...docs.values()] });
  }
  return { items, toRead: [...toRead] };
}

/** Every document the items name, each once. */
export function askedDocs(items: readonly AskedItem[]): string[] {
  return [...new Set(items.flatMap((i) => i.docs.map((d) => d.hash)))];
}

/** One item's share of one type. `size` null: not known (a document's size could not be had, or Bible Brain's recordings). */
export interface ListPart {
  type: ContentTypeId; itemId: string; name: string; size: TypeSize | null; fixed?: 'onlineOnly';
  /** `size` is about what it comes to, not exact: a Bible Brain Bible's text, worked out from its verses. */
  about?: true;
  /** In a list from a teammate's phone (`fromTeammate`): the bytes of `size` that phone holds; null when it never said. */
  there?: number | null;
}

/**
 * What the Worker says of a book of a Bible Brain Bible before it comes (`/api/bible/sizes`, docs/reference-material.md
 * "Bible Brain's sizes"): its recordings' sizes by chapter as FCBH lists its files, or a chapter of its text measured as
 * a phone keeps it.
 */
export type BibleBrainBook =
  | { type: 'bible-audio'; fileset: string; book: string; chapters: readonly { chapter: number; bytes: number }[] }
  | { type: 'bible-text'; fileset: string; book: string; sample: { chapter: number; verses: number; bytes: number } };

/** A Bible Brain chapter's size before it comes, `about` when worked out rather than listed; undefined when not known. */
export type BibleBrainSize = (type: BibleType, c: BibleBrainChapter) => { bytes: number; about?: true } | undefined;

/** What the list knows of Bible Brain's chapters: which are on this phone, and how large the rest are. */
export interface BibleBrainSide { kept?: BibleBrainKept | undefined; size?: BibleBrainSize | undefined }

/** The books of Bible Brain Bibles whose sizes the list asks the Worker, each once: those with a chapter not on this phone. */
export function bibleBrainBooks(items: readonly AskedItem[], kept?: BibleBrainKept): { type: BibleType; fileset: string; book: string }[] {
  const out = new Map<string, { type: BibleType; fileset: string; book: string }>();
  for (const item of items) {
    if (!item.unsized || !item.chapters) continue;
    for (const type of TYPES_OF.source as readonly BibleType[]) {
      for (const c of item.chapters[type] ?? []) {
        if (kept?.(type, c)) continue;
        out.set(`${type}/${c.fileset}/${c.book}`, { type, fileset: c.fileset, book: c.book });
      }
    }
  }
  return [...out.values()];
}

/**
 * A chapter's size from what the Worker said: a recording's as FCBH lists it; a text's about, as large as the chapter
 * measured, verse for verse where the template's numbering says how many verses it has.
 */
export function bibleBrainSizes(books: readonly BibleBrainBook[]): BibleBrainSize {
  const audio = new Map<string, number>();
  const text = new Map<string, { verses: number; bytes: number }>();
  for (const b of books) {
    if (b.type === 'bible-audio') for (const c of b.chapters) audio.set(`${b.fileset}/${b.book}/${c.chapter}`, c.bytes);
    else text.set(`${b.fileset}/${b.book}`, b.sample);
  }
  return (type, c) => {
    if (type === 'bible-audio') {
      const bytes = audio.get(`${c.fileset}/${c.book}/${c.chapter}`);
      return bytes === undefined ? undefined : { bytes };
    }
    const s = text.get(`${c.fileset}/${c.book}`);
    if (!s || s.bytes <= 0) return undefined;
    return { bytes: c.verses && s.verses > 0 ? Math.round((c.verses * s.bytes) / s.verses) : s.bytes, about: true };
  };
}

/**
 * A list from a teammate's phone (docs/offline-content-plan.md section 6): each part of what is still to fetch, with
 * what of it that phone holds. `there` is the same items summed over only what the teammate's phone has (`listParts`
 * with those sizes); a part it has nothing of holds 0. A part whose size nothing here can say (a document this phone
 * lacks that the teammate's phone was never asked about, over Bluetooth alone) holds null: it keeps its switch, and
 * the session brings what that phone has.
 */
export function fromTeammate(need: readonly ListPart[], there: readonly ListPart[]): ListPart[] {
  const held = new Map(there.map((p) => [`${p.type}/${p.itemId}`, p.size ? p.size.bytes : null]));
  return need.map((p) => {
    const theirs = held.get(`${p.type}/${p.itemId}`);
    return { ...p, there: !p.size || theirs === null ? null : Math.min(theirs ?? 0, p.size.bytes) };
  });
}

const TYPES_OF: Record<AskedItem['kind'], readonly ContentTypeId[]> = { source: ['bible-text', 'bible-audio'], guide: ['guides', 'videos'], helps: ['helps', 'videos'] };

/**
 * The files of a document that the passages take (`passages`, their books and chapters), as a download takes them: of
 * a key-word list, LangQuest's copies of the recordings of the words linked to their chapters; of a book of notes or
 * pictures, LangQuest's copies of the pictures on them (keyTerms/wordFilesModel.ts, helps/helpPicturesModel.ts). By
 * hash. Null for another document, whose files all count.
 */
export function passageFiles(doc: LibraryDoc, passages: readonly PassagePlace[]): Set<string> | null {
  let files: { hash: string; format: string }[];
  if (doc.format === 'material@1') {
    const index = wordFilesByChapter(doc.terms ?? []);
    files = passages.flatMap((p) => wordFilesFor(index, p.book, p.chapters));
  } else if (doc.format === 'helpBook@1') {
    const index = picturesByChapter(doc);
    files = passages.flatMap((p) => picturesFor(index, p.book, p.chapters));
  } else return null;
  return new Set(files.filter((f) => isStoredFormat(f.format)).map((f) => f.hash));
}

/** A part of a document's size: its type, and its chapter where it has one. */
const partKey = (p: { type: string; chapter?: number | undefined }) => `${p.type}:${p.chapter ?? ''}`;

/**
 * What is still to fetch of a document this phone holds: none of its text, and of its files those the passages take
 * (`only`, from `passageFiles`; null: every one) that the phone lacks (`have`), each as large as the document says.
 * Where it says no size, a copy LangQuest keeps (a file with a hash) is as large as the average of what the server
 * sized of the same part of the document (`server`, from `library_sizes`), and that part's type is in `about`; a
 * file named only by its address keeps no size. Where this phone counts every file of a part the server counted (none
 * is here and none left out), the server's size of the part is taken as it is.
 */
export function heldDocSize(
  doc: LibraryDoc, have: (file: ContentFile) => boolean, only: ReadonlySet<string> | null, server?: DocumentSize | null
): { size: DocumentSize; about: Set<string> } {
  const average = new Map<string, number>();
  const theirs = new Map<string, DocumentSize['files'][number]>();
  for (const p of server?.files ?? []) {
    theirs.set(partKey(p), p);
    const sized = p.files - p.unsized;
    if (sized > 0 && p.bytes > 0) average.set(partKey(p), Math.max(1, Math.round(p.bytes / sized)));
  }
  const estimated = new Set<string>();
  const sizeOf = (f: ContentFile) => {
    const a = f.hash ? average.get(partKey(f)) : undefined;
    if (a !== undefined) estimated.add(partKey(f));
    return a;
  };
  const skip = (f: ContentFile) => have(f) || (only !== null && !(f.hash !== undefined && only.has(f.hash)));
  const size = documentSizeOf(doc, 0, sizeOf, skip);
  const files = size.files.map((p) => {
    const s = theirs.get(partKey(p));
    if (only !== null || !s || s.files !== p.files) return p;
    estimated.delete(partKey(p));
    return { ...p, bytes: s.bytes, unsized: s.unsized };
  });
  return { size: { ...size, files }, about: new Set(files.filter((p) => estimated.has(partKey(p))).map((p) => p.type)) };
}

/**
 * Each item's share of each type it can hold, from its documents' sizes. A
 * type an item has nothing of is left out, except the type an item is
 * (a Bible is Bible text even while nothing of it is left to fetch). `about`:
 * by document, the types whose size is the server's average (`heldDocSize`).
 */
export function listParts(
  items: readonly AskedItem[], sizes: ReadonlyMap<string, DocumentSize | null>, bibleBrain: BibleBrainSide = {}, about: ReadonlyMap<string, ReadonlySet<string>> = new Map()
): ListPart[] {
  const out: ListPart[] = [];
  for (const item of items) {
    const [own] = TYPES_OF[item.kind];
    // A Bible from Bible Brain whose filesets are known is in the types it has chapters of; another source in both.
    const types = item.chapters ? (TYPES_OF.source as readonly BibleType[]).filter((type) => item.chapters![type]?.length) : item.kind === 'source' ? TYPES_OF.source : [own!];
    if (item.fixed) {
      for (const type of types) out.push({ type, itemId: item.itemId, name: item.name, size: null, fixed: item.fixed });
      continue;
    }
    if (item.unsized) {
      // A Bible from Bible Brain: of the chapters the passages are in, those not on this phone, as large as the Worker
      // says (`bibleBrainSizes`); the part it cannot say is left out, as a document's file with no size is.
      for (const type of TYPES_OF.source as readonly BibleType[]) {
        if (!types.includes(type)) continue;
        const chapters = item.chapters?.[type] ?? [];
        const missing = chapters.filter((c) => !bibleBrain.kept?.(type, c));
        let bytes = 0;
        let known = 0;
        let about = false;
        for (const c of missing) {
          const s = bibleBrain.size?.(type, c);
          if (!s) continue;
          bytes += s.bytes;
          known += 1;
          about ||= !!s.about;
        }
        const here = chapters.length > 0 && missing.length === 0;
        const size = here ? { bytes: 0, files: 0, unsized: 0 } : known > 0 ? { bytes, files: known, unsized: missing.length - known } : null;
        out.push({ type, itemId: item.itemId, name: item.name, size, ...(about && !here ? { about: true as const } : {}) });
      }
      continue;
    }
    const known = item.docs.every((d) => sizes.get(d.hash));
    const total = Object.fromEntries(CONTENT_TYPES.map((t) => [t.id, { bytes: 0, files: 0, unsized: 0 }])) as Record<ContentTypeId, TypeSize>;
    for (const d of item.docs) {
      const size = sizes.get(d.hash);
      if (!size) continue;
      const part = sizeByType([size], d.chapters ? new Set(d.chapters) : undefined);
      for (const t of CONTENT_TYPES) {
        total[t.id].bytes += part[t.id].bytes;
        total[t.id].files += part[t.id].files;
        total[t.id].unsized += part[t.id].unsized;
      }
    }
    for (const type of TYPES_OF[item.kind]) {
      const size = total[type];
      const has = size.bytes > 0 || size.files > 0;
      // A file of a document on this phone that the document gives no size: the server's average (`heldDocSize`).
      const estimated = size.bytes > 0 && item.docs.some((d) => about.get(d.hash)?.has(type));
      if (type === own || has) {
        out.push({ type, itemId: item.itemId, name: item.name, size: known ? size : has ? { ...size, unsized: size.unsized + 1 } : null, ...(estimated ? { about: true as const } : {}) });
      }
    }
  }
  return out;
}

/**
 * A row of the list: a type, or under a type with several items, one of them.
 * `bytes` is what is still to fetch; `atLeast` when some file's size is not
 * known; `unknown` when none of it is. `fixed` rows have no switch.
 */
export interface ListRow {
  key: string;
  type: ContentTypeId;
  /** An item's own row, under its type's. */
  itemId?: string;
  /** An item's name; a type's row is named by the catalogs. */
  name?: string;
  /** A type with one item says which. */
  sub?: string;
  bytes: number;
  atLeast: boolean;
  unknown: boolean;
  on: boolean;
  /** No switch: a licence keeps it online, or (from a teammate's phone) that phone has none of it. */
  fixed?: 'onlineOnly' | 'notThere';
  /** Nothing of it is left to fetch: it is on this phone already. */
  here: boolean;
  /** Its size is about what it comes to, not exact (a Bible Brain Bible's text): it says "About". */
  about?: boolean;
  /** In a list from a teammate's phone: the bytes of `bytes` that phone holds, which is what the download brings. */
  there?: number;
}

/**
 * The list's rows: the types the admins offer that the request has something
 * of, in the table's order. A type with one item is one row; with several, a
 * row for the type and one for each item. Videos are one row whatever shows
 * them.
 */
export function listRows(parts: readonly ListPart[], choice: ContentChoice | null | undefined, offered: (type: ContentTypeId) => boolean): ListRow[] {
  const rows: ListRow[] = [];
  const teammate = parts.some((p) => p.there !== undefined);
  const hereAlready = (p: ListPart) => !!p.size && p.size.bytes === 0 && p.size.unsized === 0;
  // Why a part has no switch: a licence, or a teammate's phone with none of what this phone still lacks.
  const fixedOf = (p: ListPart): ListRow['fixed'] => p.fixed ?? (teammate && !hereAlready(p) && p.there === 0 ? 'notThere' : undefined);
  const sum = (ps: readonly ListPart[]) => {
    const sized = ps.filter((p) => p.size);
    return {
      bytes: sized.reduce((n, p) => n + p.size!.bytes, 0),
      atLeast: sized.some((p) => p.size!.unsized > 0) || (sized.length > 0 && sized.length < ps.length),
      unknown: sized.length === 0,
      here: ps.length > 0 && sized.length === ps.length && sized.every(hereAlready),
      ...(sized.some((p) => p.about) ? { about: true } : {}),
      ...(teammate ? { there: ps.reduce((n, p) => n + (p.there ?? 0), 0) } : {})
    };
  };
  for (const t of CONTENT_TYPES) {
    if (!offered(t.id)) continue;
    const mine = parts.filter((p) => p.type === t.id);
    if (mine.length === 0) continue;
    const open = mine.filter((p) => !fixedOf(p));
    const one = (p: ListPart, key: string, withName: boolean): ListRow => {
      const fixed = fixedOf(p);
      return {
        key, type: t.id, ...(withName ? { itemId: p.itemId, name: p.name } : { sub: p.name }), ...sum([p]),
        on: !fixed && choiceIncludes(choice, t.id, p.itemId), ...(fixed ? { fixed } : {})
      };
    };
    if (t.id === 'videos') {
      // From a teammate's phone with none of them, the row says so and has no switch.
      const none = teammate && open.length === 0;
      rows.push({ key: t.id, type: t.id, ...sum(none ? mine : open), on: !none && choiceIncludes(choice, t.id), ...(none ? { fixed: 'notThere' as const } : {}) });
    } else if (mine.length === 1) {
      rows.push(one(mine[0]!, t.id, false));
    } else {
      // The type's own row is on while any of its items is: its switch turns them all. It says what its items on come
      // to, and with none on, what turning it on adds; the items fold under it (ContentRows.tsx).
      const chosen = open.filter((p) => choiceIncludes(choice, t.id, p.itemId));
      rows.push({ key: t.id, type: t.id, ...sum(chosen.length ? chosen : open), on: chosen.length > 0, ...(open.length ? {} : { fixed: mine.every((p) => fixedOf(p) === 'notThere') ? 'notThere' as const : 'onlineOnly' as const }) });
      for (const p of mine) rows.push(one(p, `${t.id}/${p.itemId}`, true));
    }
  }
  return rows;
}

/** What the included rows come to: a type with item rows counts through its items. */
export function listTotal(rows: readonly ListRow[]): { bytes: number; atLeast: boolean } {
  const withItems = new Set(rows.filter((r) => r.itemId !== undefined).map((r) => r.type));
  let bytes = 0;
  let atLeast = false;
  for (const r of rows) {
    if (!r.on || r.fixed || (r.itemId === undefined && withItems.has(r.type))) continue;
    // From a teammate's phone, what that phone holds is what comes.
    bytes += r.there ?? r.bytes;
    atLeast ||= r.unknown || (r.there === undefined && r.atLeast);
  }
  return { bytes, atLeast };
}

/**
 * Is every switch the list has off? A download remembers its list's choice, which the next download's list starts from
 * and a person's own passages take along, so with none on the sheet says so (Carl, 2026-12-15). A list with no switch at
 * all (nothing to download, or only what plays online) has nothing to say it of.
 */
export function listAllOff(rows: readonly ListRow[]): boolean {
  const open = rows.filter((r) => !r.fixed);
  return open.length > 0 && open.every((r) => !r.on);
}

/** The guide item's name as people know it, from the library, or what the source calls itself. */
export function guideItemName(library: OrgState['library'] | undefined, key: string, fallback: string): string {
  return libraryItemView(library ?? {}, key)?.name || fallback;
}

/** A size in the list: 1 KB at least while anything is to fetch, so a short key-word list does not say "0 KB". */
const sizeWords = (bytes: number) => formatBytes(bytes > 0 && bytes < 1024 ? 1024 : bytes);

/**
 * What a row says of its size: what is still to fetch, that it is here, or why no size can be said. In a list from a
 * teammate's phone (`teammate`, their name): what that phone has of it, in part or not at all, and that a licence
 * needs a connection.
 *
 * Where some file's size is not known (`atLeast`) the row says the size that is, alone, never "or more" (Carl,
 * 2026-12-14); where none of it is, that it is not known. A size worked out rather than listed (`about`, a Bible Brain
 * Bible's text) says "About" (Carl, 2026-12-15).
 */
export function rowSizeWords(row: Pick<ListRow, 'bytes' | 'atLeast' | 'unknown' | 'here' | 'fixed' | 'there' | 'about'>, teammate?: string): string {
  if (row.fixed === 'notThere') return t('contentList.notThere', { name: teammate ?? '' });
  if (row.fixed) return teammate === undefined ? t('contentList.onlineOnly') : t('contentList.needsConnection');
  if (row.here) return t('contentList.here');
  if (row.unknown || (row.atLeast && row.bytes === 0)) return t('contentList.unknown');
  if (row.there !== undefined) {
    return row.there < row.bytes ? t('contentList.partThere', { name: teammate ?? '', there: sizeWords(row.there), size: sizeWords(row.bytes) }) : sizeWords(row.bytes);
  }
  return row.about ? t('contentList.about', { size: sizeWords(row.bytes) }) : sizeWords(row.bytes);
}
