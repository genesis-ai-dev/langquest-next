// What a download's list shows (docs/offline-content-plan.md section 2): for
// the passages asked for, the items of reference material the language is
// offered, under the five types, each with what is still to fetch. Pure: the
// documents come through `get`, the sizes are given.
import {
  choiceIncludes, CONTENT_TYPES, dictionaryBookFor, entriesOnPassage, helpBooksFor, libraryItems, libraryItemView, partsOf, passageVerseRange, recommendedFor,
  sizeByType, type ContentChoice, type ContentTypeId, type DictionaryDoc, type DocumentSize, type HelpsDoc, type LanguageState, type LibraryDoc, type OrgState,
  type SourceDoc, type TemplateDoc, type TypeSize, type VerseRange, type VersificationDoc
} from '@langquest-next/core';
import { t } from '../i18n';
import { formatBytes } from '../i18n/format';
import { chaptersOf, unitCoordinates } from '../sources/model';

type Get = (hash: string | null | undefined) => LibraryDoc | null;

/** A document an item needs for the request; a source book's recordings count only for `chapters`. */
export interface AskedDoc { hash: string; chapters?: number[] }

/**
 * One item of reference material, with the documents the request needs of it.
 * `fixed`: it has no switch, and why: a licence lets it play only online, or
 * (from a teammate, later) the other phone has none of it. `unsized`: its
 * recordings' size cannot be known before they come (Bible Brain's).
 */
export interface AskedItem {
  itemId: string;
  name: string;
  kind: 'source' | 'guide' | 'helps';
  docs: AskedDoc[];
  fixed?: 'onlineOnly';
  unsized?: boolean;
}

/** A Bible a person chose for themself, or one the language is recommended: enough to list it. */
export interface ListedBible { itemId: string; name: string; hash?: string; /** Bible Brain: whether FCBH lets phones keep it. */ keep?: boolean; biblebrain?: boolean }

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
 * The items the request has, and the documents still to read before the
 * answer is whole (`toRead`: an item's own document, a dictionary's index of
 * a book). Called again once they are read; an item whose document cannot be
 * read is left out.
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
  const items: AskedItem[] = [];

  // Bibles: each book the passages are in, and of its recordings the passages' chapters.
  for (const b of o.bibles) {
    if (b.biblebrain) {
      items.push({ itemId: b.itemId, name: b.name, kind: 'source', docs: [], ...(b.keep ? { unsized: true } : { fixed: 'onlineOnly' as const }) });
      continue;
    }
    const doc = read(b.hash) as SourceDoc | null;
    if (!doc || doc.format !== 'source@1') continue;
    if (doc.offline !== 'allowed' || doc.provider.kind !== 'library') {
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

  // Notes, questions, pictures, dictionaries and key-word lists the language is recommended.
  const offered = recommendedFor(o.org?.recommendations, o.state);
  for (const it of libraryItems(o.org?.library ?? {}, 'material')) {
    if (!it.current || it.archived || !offered.has(it.itemId)) continue;
    const doc = read(it.current);
    if (!doc) continue;
    const docs = new Set<string>();
    if (doc.format === 'helps@1') {
      const setV11n = read((doc as HelpsDoc).versification) as VersificationDoc | null;
      for (const { range, v11n } of ranges) for (const h of helpBooksFor(doc as HelpsDoc, range, v11n, setV11n)) docs.add(h);
    } else if (doc.format === 'dictionary@1') {
      const dict = doc as DictionaryDoc;
      const dictV11n = read(dict.versification) as VersificationDoc | null;
      for (const { range, v11n } of ranges) {
        const index = dictionaryBookFor(dict, range, v11n, dictV11n);
        if (!index) continue;
        docs.add(index);
        const book = read(index);
        if (book?.format === 'dictionaryBook@1') for (const part of partsOf(dict, entriesOnPassage(book, range, v11n, dictV11n))) docs.add(part);
      }
    } else if (doc.format === 'material@1' && doc.terms?.length) {
      // A list of key words: its recordings are named in the list itself.
      docs.add(it.current);
    } else continue;
    if (docs.size) items.push({ itemId: it.itemId, name: it.name, kind: 'helps', docs: [...docs].map((hash) => ({ hash })) });
  }
  return { items, toRead: [...toRead] };
}

/** Every document the items name, each once. */
export function askedDocs(items: readonly AskedItem[]): string[] {
  return [...new Set(items.flatMap((i) => i.docs.map((d) => d.hash)))];
}

/** One item's share of one type. `size` null: not known (a document's size could not be had, or Bible Brain's recordings). */
export interface ListPart { type: ContentTypeId; itemId: string; name: string; size: TypeSize | null; fixed?: 'onlineOnly' }

const TYPES_OF: Record<AskedItem['kind'], readonly ContentTypeId[]> = { source: ['bible-text', 'bible-audio'], guide: ['guides', 'videos'], helps: ['helps', 'videos'] };

/**
 * Each item's share of each type it can hold, from its documents' sizes. A
 * type an item has nothing of is left out, except the type an item is
 * (a Bible is Bible text even while nothing of it is left to fetch).
 */
export function listParts(items: readonly AskedItem[], sizes: ReadonlyMap<string, DocumentSize | null>): ListPart[] {
  const out: ListPart[] = [];
  for (const item of items) {
    const [own] = TYPES_OF[item.kind];
    if (item.fixed) {
      for (const type of item.kind === 'source' ? TYPES_OF.source : [own!]) out.push({ type, itemId: item.itemId, name: item.name, size: null, fixed: item.fixed });
      continue;
    }
    if (item.unsized) {
      for (const type of TYPES_OF.source) out.push({ type, itemId: item.itemId, name: item.name, size: null });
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
      if (type === own || has) out.push({ type, itemId: item.itemId, name: item.name, size: known ? size : has ? { ...size, unsized: size.unsized + 1 } : null });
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
  fixed?: 'onlineOnly';
  /** Nothing of it is left to fetch: it is on this phone already. */
  here: boolean;
}

/**
 * The list's rows: the types the admins offer that the request has something
 * of, in the table's order. A type with one item is one row; with several, a
 * row for the type and one for each item. Videos are one row whatever shows
 * them.
 */
export function listRows(parts: readonly ListPart[], choice: ContentChoice | null | undefined, offered: (type: ContentTypeId) => boolean): ListRow[] {
  const rows: ListRow[] = [];
  const sum = (ps: readonly ListPart[]) => {
    const sized = ps.filter((p) => p.size);
    return {
      bytes: sized.reduce((n, p) => n + p.size!.bytes, 0),
      atLeast: sized.some((p) => p.size!.unsized > 0) || (sized.length > 0 && sized.length < ps.length),
      unknown: sized.length === 0,
      here: ps.length > 0 && sized.length === ps.length && sized.every((p) => p.size!.bytes === 0 && p.size!.unsized === 0)
    };
  };
  for (const t of CONTENT_TYPES) {
    if (!offered(t.id)) continue;
    const mine = parts.filter((p) => p.type === t.id);
    if (mine.length === 0) continue;
    const open = mine.filter((p) => !p.fixed);
    const one = (p: ListPart, key: string, withName: boolean): ListRow => ({
      key, type: t.id, ...(withName ? { itemId: p.itemId, name: p.name } : { sub: p.name }), ...sum([p]),
      on: !p.fixed && choiceIncludes(choice, t.id, p.itemId), ...(p.fixed ? { fixed: p.fixed } : {})
    });
    if (t.id === 'videos') {
      rows.push({ key: t.id, type: t.id, ...sum(open), on: choiceIncludes(choice, t.id) });
    } else if (mine.length === 1) {
      rows.push(one(mine[0]!, t.id, false));
    } else {
      // The type's own row is on while any of its items is: its switch turns them all.
      rows.push({ key: t.id, type: t.id, ...sum(open.filter((p) => choiceIncludes(choice, t.id, p.itemId))), on: open.some((p) => choiceIncludes(choice, t.id, p.itemId)), ...(open.length ? {} : { fixed: 'onlineOnly' as const }) });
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
    bytes += r.bytes;
    atLeast ||= r.atLeast || r.unknown;
  }
  return { bytes, atLeast };
}

/** The guide item's name as people know it, from the library, or what the source calls itself. */
export function guideItemName(library: OrgState['library'] | undefined, key: string, fallback: string): string {
  return libraryItemView(library ?? {}, key)?.name || fallback;
}

/** What a row says of its size: what is still to fetch, that it is here, or why no size can be said. */
export function rowSizeWords(row: Pick<ListRow, 'bytes' | 'atLeast' | 'unknown' | 'here' | 'fixed'>): string {
  if (row.fixed) return t('contentList.onlineOnly');
  if (row.here) return t('contentList.here');
  if (row.unknown) return t('contentList.unknown');
  return row.atLeast ? t('contentList.atLeast', { size: formatBytes(row.bytes) }) : formatBytes(row.bytes);
}
