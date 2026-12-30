// What a download's list shows (docs/offline-content-plan.md section 2): for
// the passages asked for, the items of reference material the language is
// offered, under the five types, each with what is still to fetch. Pure: the
// documents come through `get`, the sizes are given.
import {
  choiceIncludes, CONTENT_TYPES, dictionaryBookFor, entriesOnPassage, helpBooksFor, libraryItemView, partsOf, passageVerseRange,
  recommendedFor, sizeByType, testamentOf, type ContentChoice, type ContentTypeId, type DictionaryDoc, type DocumentSize, type HelpsDoc,
  type LanguageState, type LibraryDoc, type OrgState, type SourceDoc, type TemplateDoc, type TypeSize, type VerseRange, type VersificationDoc
} from '@langquest-next/core';
import { mediaShelf, official, type MediaRow } from '../reference/openMediaModel';
import { t } from '../i18n';
import { formatBytes } from '../i18n/format';
import { chaptersOf, unitCoordinates } from '../sources/model';

type Get = (hash: string | null | undefined) => LibraryDoc | null;

/** A book and the chapters of it the passages are in. */
export interface PassagePlace { book: string; chapters: number[] }

/**
 * A document an item needs for the request; a source book's recordings count only for `chapters`, and a key-word
 * list's recordings or a book's pictures only for the words and rows on `passages`' chapters (heldSizeModel.ts `passageFiles`).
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
  org: Pick<OrgState, 'library' | 'recommendations' | 'contentTypes'> | null | undefined;
  media?: readonly MediaRow[] | undefined;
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
  // recordings and a book's pictures count as a download takes them: those on the passages' chapters (heldSizeModel.ts `passageFiles`).
  const shelf = mediaShelf(o.org, o.media);
  const offered = recommendedFor(shelf.recommendations, o.state);
  const chosen = recommendedFor(o.org?.recommendations, o.state);
  const passages = placesOf(o.unitIds);
  for (const it of shelf.items) {
    // Recorded discussions and topics include audio. They open on demand.
    // An explicit subscription can still put them on the download list.
    const kind = official(it)?.kind;
    if ((kind === 'speech' || kind === 'topics') && !chosen.has(it.itemId)) continue;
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

/**
 * Each document once, with the passages its files count for: only where every ask of it says which (a key-word list's,
 * a set of pictures'); null, every file of it (`passageFiles`).
 */
export function docPassages(asked: readonly AskedDoc[]): Map<string, PassagePlace[] | null> {
  const passages = new Map<string, PassagePlace[] | null>();
  for (const d of asked) {
    const was = passages.get(d.hash);
    if (!d.passages || was === null) passages.set(d.hash, null);
    else passages.set(d.hash, [...(was ?? []), ...d.passages]);
  }
  return passages;
}

/** One item's share of one type. `size` null: not known (a document's size could not be had, or Bible Brain's recordings). */
export interface ListPart {
  type: ContentTypeId; itemId: string; name: string; size: TypeSize | null; fixed?: 'onlineOnly';
  /** `size` is about what it comes to, not exact: a Bible Brain Bible's text, worked out from its verses. */
  about?: true;
  /** In a list from a teammate's phone (`fromTeammate`): the bytes of `size` that phone holds; null when it never said. */
  there?: number | null;
  /**
   * That phone holds a file of it whose size nothing here says (FIA's guides and key words name none): it has some of
   * it, whatever `there` says (Carl, 2026-12-16; before, such a part read as one it has none of).
   */
  thereAtLeast?: true;
  /** In the list of the teammate in range who brings most (`bestTeammateVia`): that teammate's install key. */
  from?: string;
  /** Fixed only in a list from a teammate's phone: a Bible Brain Bible a phone may keep, which still comes from Bible Brain alone. */
  later?: true;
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
 * lacks that the teammate's phone was never asked about, over Bluetooth alone, or a teammate this phone keeps no
 * list of) holds null: it keeps its switch, and the session brings what that phone has. A part that phone holds files
 * of whose size nothing here says has some of it (`thereAtLeast`), never none.
 */
export function fromTeammate(need: readonly ListPart[], there: readonly ListPart[]): ListPart[] {
  const held = new Map(there.map((p) => [`${p.type}/${p.itemId}`, p.size]));
  return need.map((p) => {
    const theirs = held.get(`${p.type}/${p.itemId}`);
    if (!p.size || theirs === null) return { ...p, there: null };
    const unsized = Math.min(theirs?.unsized ?? 0, p.size.unsized);
    return { ...p, there: Math.min(theirs?.bytes ?? 0, p.size.bytes), ...(unsized > 0 ? { thereAtLeast: true as const } : {}) };
  });
}

const TYPES_OF: Record<AskedItem['kind'], readonly ContentTypeId[]> = { source: ['bible-text', 'bible-audio'], guide: ['guides', 'videos'], helps: ['helps', 'videos'] };

/**
 * Each item's share of each type it can hold, from its documents' sizes. A
 * type an item has nothing of is left out, except the type an item is
 * (a Bible is Bible text even while nothing of it is left to fetch). `about`:
 * by document, the types whose size is the server's average (heldSizeModel.ts).
 * `named`: by document on this phone, every file the passages take, here or
 * not (`sizesToFetch`): a type whose files are all here is still one the item
 * has, so its row says it is on this device and can be turned off. Before, a
 * kept book's "What it includes" dropped Bible audio and Videos once they had
 * come, and listed less than its download had (Carl, 2026-12-16).
 */
export function listParts(
  items: readonly AskedItem[], sizes: ReadonlyMap<string, DocumentSize | null>, bibleBrain: BibleBrainSide = {}, about: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
  named: ReadonlyMap<string, DocumentSize> = new Map()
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
    // The types the item has files of on this phone or still to fetch, whichever.
    const holds = new Set<ContentTypeId>();
    for (const d of item.docs) {
      const whole = named.get(d.hash);
      if (!whole) continue;
      const part = sizeByType([whole], d.chapters ? new Set(d.chapters) : undefined);
      for (const t of CONTENT_TYPES) if (part[t.id].files > 0) holds.add(t.id);
    }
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
      // A file of a document on this phone that the document gives no size: the server's average (heldSizeModel.ts).
      const estimated = size.bytes > 0 && item.docs.some((d) => about.get(d.hash)?.has(type));
      if (type === own || has || holds.has(type)) {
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
  /**
   * In a list from a teammate's phone: the bytes of `bytes` that phone holds, which is what the download brings. None
   * where it never said what it holds of some part: the row then says what is still to fetch, as the server's list does.
   */
  there?: number;
  /** That phone holds a file of it of no known size: `there` is then at least what it holds. */
  thereAtLeast?: true;
  /** From a teammate's phone: all of it that is not here comes from Bible Brain alone, once online. */
  later?: true;
}

/**
 * The list's rows: the types the admins offer that the request has something
 * of, in the table's order. A type with one item is one row; with several, a
 * row for the type and one for each item. Videos are one row whatever shows
 * them. `before`: the choice a kept book's list opened with, whose parts keep
 * their switch in a list from a teammate's phone.
 */
export function listRows(
  parts: readonly ListPart[], choice: ContentChoice | null | undefined, offered: (type: ContentTypeId) => boolean, before?: ContentChoice
): ListRow[] {
  const rows: ListRow[] = [];
  const teammate = parts.some((p) => p.there !== undefined);
  const hereAlready = (p: ListPart) => !!p.size && p.size.bytes === 0 && p.size.unsized === 0;
  // Why a part has no switch: a licence, or a teammate's phone with none of what this phone still lacks.
  // Never of what the book takes already (`before`): it can be turned off whatever that phone has.
  const taken = (p: ListPart) => before !== undefined && choiceIncludes(before, p.type, p.itemId);
  const fixedOf = (p: ListPart): ListRow['fixed'] => {
    if (p.fixed) return p.later && taken(p) ? undefined : p.fixed;
    return teammate && !hereAlready(p) && p.there === 0 && !p.thereAtLeast && !taken(p) ? 'notThere' : undefined;
  };
  const sum = (all: readonly ListPart[]) => {
    // What only Bible Brain brings says nothing of what that phone has of the rest.
    const from = all.filter((p) => !p.later);
    const ps = from.length > 0 ? from : all;
    const sized = ps.filter((p) => p.size);
    return {
      bytes: sized.reduce((n, p) => n + p.size!.bytes, 0),
      atLeast: sized.some((p) => p.size!.unsized > 0) || (sized.length > 0 && sized.length < ps.length),
      unknown: sized.length === 0,
      here: ps.length > 0 && sized.length === ps.length && sized.every(hereAlready),
      ...(sized.some((p) => p.about) ? { about: true } : {}),
      ...(all.length > 0 && from.length === 0 ? { later: true as const } : {}),
      // A part whose holdings that phone never said leaves the row saying what is still to fetch.
      ...(teammate && !ps.some((p) => p.there === null)
        ? { there: ps.reduce((n, p) => n + (p.there ?? 0), 0), ...(ps.some((p) => p.thereAtLeast) ? { thereAtLeast: true as const } : {}) }
        : {})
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
  let bytes = 0;
  let atLeast = false;
  for (const r of leaves(rows)) {
    if (!r.on || r.fixed || r.later) continue;
    // From a teammate's phone, what that phone holds is what comes.
    bytes += r.there ?? r.bytes;
    atLeast ||= r.unknown || (r.there === undefined ? r.atLeast : !!r.thereAtLeast);
  }
  return { bytes, atLeast };
}

/** The rows a choice is made in, each part once: a type with item rows is its items. */
function leaves(rows: readonly ListRow[]): ListRow[] {
  const withItems = new Set(rows.filter((r) => r.itemId !== undefined).map((r) => r.type));
  return rows.filter((r) => r.itemId !== undefined || !withItems.has(r.type));
}

/**
 * In a kept book's list from a teammate's phone: would that phone bring something now? A part that is on, is not all here,
 * and that phone has some of or never said (Carl, 2026-12-22: the list's button then downloads from it, else it saves).
 */
export function listBrings(rows: readonly ListRow[]): boolean {
  return leaves(rows).some((r) => r.on && !r.fixed && !r.here && !r.later && (r.there === undefined || r.there > 0 || !!r.thereAtLeast));
}

/** Does a kept book's list turn on something the book did not take (`before`) that is not on this phone yet? */
export function listAdds(rows: readonly ListRow[], before: ContentChoice): boolean {
  return leaves(rows).some((r) => r.on && !r.fixed && !r.here && !choiceIncludes(before, r.type, r.itemId));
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
export function rowSizeWords(row: Pick<ListRow, 'bytes' | 'atLeast' | 'unknown' | 'here' | 'fixed' | 'there' | 'thereAtLeast' | 'about' | 'later'>, teammate?: string): string {
  if (row.fixed === 'notThere') return t('contentList.notThere', { name: teammate ?? '' });
  if (row.fixed) return teammate === undefined ? t('contentList.onlineOnly') : t('contentList.needsConnection');
  if (row.here) return t('contentList.here');
  if (row.later) return t('contentList.needsConnection');
  if (row.unknown || (row.atLeast && row.bytes === 0)) return t('contentList.unknown');
  if (row.there !== undefined) {
    // What that phone holds is all of no known size: it has some, and how much is not known.
    if (row.there === 0) return row.thereAtLeast ? t('contentList.unknown') : t('contentList.notThere', { name: teammate ?? '' });
    return row.there < row.bytes ? t('contentList.partThere', { name: teammate ?? '', there: sizeWords(row.there), size: sizeWords(row.bytes) }) : sizeWords(row.bytes);
  }
  return row.about ? t('contentList.about', { size: sizeWords(row.bytes) }) : sizeWords(row.bytes);
}
