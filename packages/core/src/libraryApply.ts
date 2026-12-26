import type { EventPayloads } from './events';
import type { EventSpec } from './commands';
import { unitPrefixOf } from './indexes';
import { templateBooks, type CollectionDoc, type FlowDoc, type LibraryDoc, type MaterialDoc, type NamesDoc, type TemplateDoc } from './libraryDocs';
import { templateLabel, unitLabelVerses, unitOrder, unitParent } from './unitPlace';
import { flowStepPrefix } from './record';
import type { LanguageState } from './state';
import {
  bookOrder, chaptersInBook, libraryUnitRange, orgVerses, parseRef, refId, usfmOf, versesInChapter, type VerseRange, type VersificationDoc
} from './versification';

/**
 * Using library versions in a language (docs/decisions.md 36). Everything
 * here turns a document into the ordinary events that already carry a
 * language's structure and flow, with ids decided by the item, so two
 * admins applying the same version offline agree and the fold keeps one of
 * each. Other devices never need the document to read the result.
 */

const pad = (n: number, w: number) => String(n).padStart(w, '0');

/** Unit ids of a library template start with this, the same for every version of the item. */
export function unitPrefixFor(itemId: string): string {
  return itemId;
}

/** "1:1–2:3", "2:4–25", "3:1", for labels. */
function refLabel(r: VerseRange): string {
  const { start, end } = r;
  if (start.chapter === end.chapter && start.verse === end.verse) return `${start.chapter}:${start.verse}`;
  if (start.chapter === end.chapter) return `${start.chapter}:${start.verse}–${end.verse}`;
  return `${start.chapter}:${start.verse}–${end.chapter}:${end.verse}`;
}

/**
 * Every unit a template version holds. Bible units are the book (`GEN`),
 * the chapter (`GEN.1`) or the passage (`GEN.1.1-2.3`), named in the
 * language's words; outline units are the outline's own ids.
 */
export function templateUnits(doc: TemplateDoc, unitPrefix: string, versification: VersificationDoc | null): EventPayloads['v1.UnitAdded'][] {
  const id = (node: string) => `${unitPrefix}/${node}`;
  const out: EventPayloads['v1.UnitAdded'][] = [];
  if (doc.structure === 'outline') {
    const walk = (nodes: TemplateDoc['outline'], parent: string | null, order: string) => {
      (nodes ?? []).forEach((n, i) => {
        const o = `${order}o${pad(i, 4)}`;
        const kids = n.children ?? [];
        // A node with children is a folder even while empty, as the template editor has it: a folder just made on the map.
        out.push({ unitId: id(n.id), parentUnitId: parent, kind: n.children ? 'folder' : 'item', label: n.title, order: o });
        walk(kids, id(n.id), o);
      });
    };
    walk(doc.outline, null, '');
    return out;
  }
  if (doc.format === 'template@2') return bookByBookUnits(doc, id, versification);
  const bible = doc.bible!;
  const names = new Map(bible.books.map((b) => [b.book, b.name]));
  const books = [...bible.books].sort((a, b) => bookOrder(a.book) - bookOrder(b.book));
  const bookUnit = (book: string, leaf: boolean) =>
    out.push({ unitId: id(book), parentUnitId: null, kind: leaf ? 'book_unit' : 'book', label: names.get(book) ?? book, order: `b${pad(bookOrder(book), 4)}` });
  if (bible.divide === 'books') {
    for (const b of books) bookUnit(b.book, true);
    return out;
  }
  if (bible.divide === 'chapters') {
    for (const b of books) {
      const chapters = versification ? chaptersInBook(versification, b.book) : 0;
      if (chapters === 0) continue;
      bookUnit(b.book, false);
      for (let c = 1; c <= chapters; c++) {
        out.push({ unitId: id(`${b.book}.${c}`), parentUnitId: id(b.book), kind: 'chapter', label: `${b.name} ${c}`, order: `b${pad(bookOrder(b.book), 4)}c${pad(c, 3)}` });
      }
    }
    return out;
  }
  const seen = new Set<string>();
  (bible.passages ?? []).forEach((p, i) => {
    const r = parseRef(p.ref, versification ? (bk, c) => versesInChapter(versification, bk, c) : undefined);
    if (!r || !names.has(r.book)) return;
    if (!seen.has(r.book)) {
      seen.add(r.book);
      bookUnit(r.book, false);
    }
    const node = refId(r);
    out.push({
      unitId: id(node),
      parentUnitId: id(r.book),
      kind: 'passage',
      label: p.name ?? `${names.get(r.book)} ${refLabel(r)}`,
      order: `b${pad(bookOrder(r.book), 4)}p${pad(i, 5)}`
    });
  });
  // Books first in canon order, each followed by its passages in the template's order.
  return out.sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
}

/**
 * A `template@2` Bible's units: every book it lists, broken up or not (a
 * book not broken up yet is a book with nothing in it, decision 74), then
 * its chapters or passages with the same ids `template@1` gives them.
 */
function bookByBookUnits(doc: TemplateDoc, id: (node: string) => string, versification: VersificationDoc | null): EventPayloads['v1.UnitAdded'][] {
  const out: EventPayloads['v1.UnitAdded'][] = [];
  const books = [...templateBooks(doc)].sort((a, b) => bookOrder(a.book) - bookOrder(b.book));
  const numbering = doc.format === 'template@2' ? doc.bible?.numbering : undefined;
  for (const b of books) {
    const at = `b${pad(bookOrder(b.book), 4)}`;
    // Parts whose verses changed with the numbering get ids of their own (decision 80).
    const renumbered = new Set(numbering ? b.renumbered ?? [] : []);
    const part = (node: string) => id(renumbered.has(node) ? `${node}~${numbering}` : node);
    if (b.divide === 'book') {
      out.push({ unitId: id(b.book), parentUnitId: null, kind: 'book_unit', label: b.name, order: at });
      continue;
    }
    out.push({ unitId: id(b.book), parentUnitId: null, kind: 'book', label: b.name, order: at });
    if (b.divide === 'chapters') {
      const chapters = versification ? chaptersInBook(versification, b.book) : 0;
      for (let c = 1; c <= chapters; c++) {
        out.push({ unitId: part(`${b.book}.${c}`), parentUnitId: id(b.book), kind: 'chapter', label: `${b.name} ${c}`, order: `${at}c${pad(c, 3)}` });
      }
    } else if (b.divide === 'passages') {
      const seen = new Set<string>();
      (b.passages ?? []).forEach((p, i) => {
        const r = parseRef(p.ref, versification ? (bk, c) => versesInChapter(versification, bk, c) : undefined);
        if (!r || r.book !== b.book) return;
        const node = refId(r);
        if (seen.has(node)) return;
        seen.add(node);
        out.push({ unitId: part(node), parentUnitId: id(b.book), kind: 'passage', label: p.name ?? `${b.name} ${refLabel(r)}`, order: `${at}p${pad(i, 5)}` });
      });
    }
  }
  return out;
}

/**
 * Whether an outline's parts already show as the version has them: each in
 * its folder and in order, with the new ones among them. A part taken out
 * leaves a gap that moves nothing, so most changes place no part again.
 */
function sitsRight(state: LanguageState, units: readonly EventPayloads['v1.UnitAdded'][]): boolean {
  let last = '';
  for (const u of units) {
    const here = !!state.units[u.unitId];
    if (here && unitParent(state, u.unitId) !== u.parentUnitId) return false;
    const order = here ? unitOrder(state, u.unitId)! : u.order;
    if (order <= last) return false;
    last = order;
  }
  return true;
}

/**
 * Use a template version for a language: the selection, the units it adds,
 * and the parts it no longer has hidden (never deleted, TPL-7). Parts it has
 * again come back. Units already in the log are not repeated.
 */
export function selectTemplateSpecs(
  state: LanguageState,
  c: { commandId: string; itemId: string; docHash: string; doc: TemplateDoc; versification: VersificationDoc | null; books?: string[]; unitPrefix?: string }
): EventSpec[] {
  // A newer version of the same item, or a copy split off from the one in
  // use (decision 74), keeps the language's prefix, so its parts keep their ids.
  const sel = state.template?.value;
  const prefix = c.unitPrefix ?? (sel && sel.itemId === c.itemId ? sel.unitPrefix : unitPrefixFor(c.itemId));
  const covered = c.books ? new Set(c.books) : null;
  const units = templateUnits(c.doc, prefix, c.versification)
    .filter((u) => covered === null || covered.has(u.unitId.slice(prefix.length + 1, prefix.length + 4)));
  const inVersion = new Set(units.map((u) => u.unitId));
  let n = 0;
  const next = () => `${c.commandId}:${n++}`;
  const specs: EventSpec[] = [
    {
      id: next(), type: 'v1.TemplateSelected',
      payload: { itemId: c.itemId, docHash: c.docHash, unitPrefix: prefix, ...(c.books ? { books: [...c.books].sort() } : {}) }
    } as EventSpec
  ];
  const move = c.doc.structure === 'outline' && !sitsRight(state, units);
  for (const u of units) {
    if (!state.units[u.unitId]) specs.push({ id: next(), type: 'v1.UnitAdded', payload: u } as EventSpec);
    // A folder or story the version names another way: the first UnitAdded keeps its label, so the new name is a register of its own.
    else if (c.doc.structure === 'outline' && templateLabel(state, u.unitId) !== u.label) {
      specs.push({ id: next(), type: 'v1.UnitRenamed', payload: { unitId: u.unitId, label: u.label } } as EventSpec);
    }
    // One the version puts elsewhere: where it was added stands in its UnitAdded too.
    if (move && state.units[u.unitId] && (unitParent(state, u.unitId) !== u.parentUnitId || unitOrder(state, u.unitId) !== u.order)) {
      specs.push({ id: next(), type: 'v1.UnitPlaced', payload: { unitId: u.unitId, parentUnitId: u.parentUnitId, order: u.order } } as EventSpec);
    }
  }
  const hidden = state.hiddenUnits;
  for (const unitId of Object.keys(state.units).sort()) {
    if (unitPrefixOf(unitId) !== prefix) continue;
    // Books outside the language's cover are left out by `books`, not hidden one by one.
    if (covered !== null && !covered.has(unitId.slice(prefix.length + 1, prefix.length + 4))) continue;
    const isHidden = hidden[unitId]?.value === true;
    if (!inVersion.has(unitId) && !isHidden) specs.push({ id: next(), type: 'v1.UnitHidden', payload: { unitId, hidden: true } } as EventSpec);
    if (inVersion.has(unitId) && isHidden) specs.push({ id: next(), type: 'v1.UnitHidden', payload: { unitId, hidden: false } } as EventSpec);
  }
  return specs;
}

/**
 * Use a version of a library book-names item for a language (decision 193):
 * one event that carries every name, so nothing that reads the language
 * needs the document.
 */
export function selectBookNamesSpec(c: { commandId: string; itemId: string; docHash: string; doc: NamesDoc }): EventSpec {
  return {
    id: `${c.commandId}:0`, type: 'v1.BookNamesSelected',
    payload: { itemId: c.itemId, docHash: c.docHash, language: c.doc.language, names: Object.fromEntries(c.doc.books.map((b) => [b.book, b.name])) }
  } as EventSpec;
}

/** The step prefix of one version of a library flow: `${itemId}~${first 12 of the hash}`. */
export function libraryFlowId(itemId: string, docHash: string): string {
  return `${itemId}~${docHash.slice(0, 12)}`;
}

/**
 * Use a flow version for a language: the kinds it brings that the
 * organization does not have yet, its steps under the version's own prefix
 * (never removed, decision 32), and the selection.
 */
export function selectFlowSpecs(
  state: LanguageState,
  c: { commandId: string; itemId: string; docHash: string; doc: FlowDoc }
): EventSpec[] {
  let n = 0;
  const next = () => `${c.commandId}:${n++}`;
  const flowId = libraryFlowId(c.itemId, c.docHash);
  const prefix = flowStepPrefix(flowId);
  const specs: EventSpec[] = [];
  for (const k of c.doc.kinds) {
    if (state.reviewKinds[k.id]) continue;
    specs.push({
      id: next(), type: 'v1.ReviewKindDefined',
      payload: {
        kindId: k.id, name: k.name, description: k.description, usualReviewer: k.usualReviewer,
        ...(k.withholdsContext ? { withholdsContext: true } : {}), ...(k.produces ? { produces: k.produces } : {})
      }
    } as EventSpec);
  }
  c.doc.steps.forEach((s, i) => {
    specs.push({
      id: next(), type: 'v1.FlowStepSet',
      payload: { stepId: `${prefix}${s.stepId}`, order: `s${pad(i, 2)}`, kindIds: [...s.kindIds], checkpoint: !!s.checkpoint }
    } as EventSpec);
  });
  specs.push({
    id: next(), type: 'v1.FlowSelected',
    payload: { flowId, itemId: c.itemId, docHash: c.docHash, name: c.doc.name }
  } as EventSpec);
  return specs;
}

// ---- study material that lines up with a passage --------------------------------------------

/**
 * A passage's verses and the numbering they are in: a library unit's from
 * its id, in its template's `versification`; an older unit's from its
 * label (`unitLabelVerses`), in no numbering, since it was typed before
 * templates had one. Null for a whole book, an outline part, or a label
 * that names no verses.
 */
export function passageVerseRange(state: LanguageState, unitId: string, versification: VersificationDoc | null): { range: VerseRange; versification: VersificationDoc | null } | null {
  const fromId = libraryUnitRange(unitId, versification ? (b, c) => versesInChapter(versification, b, c) : undefined);
  if (fromId) return { range: fromId, versification };
  const old = unitLabelVerses(state, unitId);
  if (!old) return null;
  const { start, end } = old.span;
  return { range: { book: usfmOf(old.bookId), start, end: { chapter: end.chapter, verse: end.verse ?? 999 } }, versification: null };
}

/**
 * Collection entries that share verses with a passage, most shared first.
 * The passage and the collection may be numbered differently; both are
 * read through org (versification.ts).
 */
export function studyEntriesFor(
  passage: { range: VerseRange; versification: VersificationDoc },
  collection: { doc: CollectionDoc; versification: VersificationDoc }
): { entry: CollectionDoc['entries'][number]; shared: number }[] {
  const byBook = entriesByBook(collection);
  // The passage's verses, once, in the numbering both sides are read through.
  const verses = orgVerses(passage.versification, passage.range);
  // The passage's own book, and any a versification may move its verses into.
  const near = booksNear(passage.range.book);
  const shared = new Map<CollectionDoc['entries'][number], number>();
  for (const book of near) {
    const entries = byBook.get(book);
    if (!entries) continue;
    const byVerse = (entries.byVerse ??= versesOfEntries(entries.list, collection.versification));
    for (const verse of verses) for (const entry of byVerse.get(verse) ?? []) shared.set(entry, (shared.get(entry) ?? 0) + 1);
  }
  return [...shared].map(([entry, n]) => ({ entry, shared: n })).sort((a, b) => b.shared - a.shared || (a.entry.ref < b.entry.ref ? -1 : 1));
}

type Entry = CollectionDoc['entries'][number];
/** One book's entries, and, once a passage of that book has been asked about, which of them hold each verse. */
interface BookEntries { list: { entry: Entry; range: VerseRange }[]; byVerse: Map<string, Entry[]> | null }

/**
 * A collection's entries with their references read once, by book, and each
 * book's entries by the verses they hold, in the numbering every side is
 * read through (`orgVerses`). A collection can hold every passage of the
 * Bible (FIA has 2,376), and the app asks for each passage a person keeps,
 * in each language the collection comes in. Reading every reference and
 * listing every entry's verses again for each passage took half a second
 * for one book's 97 passages, after every change to the language
 * (apps/mobile/src/study/StudyPrefetch.tsx). With the verses kept, a passage
 * meets only the entries that share one with it. A book's verses are listed
 * the first time a passage of it is asked about, so a person's few books
 * cost what they hold and no more. Documents are never changed once made,
 * so all of it is kept with the document, for the versification it was read
 * in.
 */
const ENTRIES = new WeakMap<CollectionDoc, { versification: VersificationDoc; byBook: Map<string, BookEntries> }>();

function entriesByBook(collection: { doc: CollectionDoc; versification: VersificationDoc }): Map<string, BookEntries> {
  const held = ENTRIES.get(collection.doc);
  if (held && held.versification === collection.versification) return held.byBook;
  const byBook = new Map<string, BookEntries>();
  for (const entry of collection.doc.entries) {
    const range = parseRef(entry.ref, (b, c) => versesInChapter(collection.versification, b, c));
    if (!range) continue;
    const book = byBook.get(range.book);
    if (book) book.list.push({ entry, range });
    else byBook.set(range.book, { list: [{ entry, range }], byVerse: null });
  }
  ENTRIES.set(collection.doc, { versification: collection.versification, byBook });
  return byBook;
}

function versesOfEntries(list: BookEntries['list'], versification: VersificationDoc): Map<string, Entry[]> {
  const byVerse = new Map<string, Entry[]>();
  for (const { entry, range } of list) {
    for (const verse of orgVerses(versification, range)) {
      const holders = byVerse.get(verse);
      if (holders) holders.push(entry);
      else byVerse.set(verse, [entry]);
    }
  }
  return byVerse;
}

/**
 * Books whose verses a numbering may move into each other: Daniel and its
 * Greek parts, Esther's, the Prayer of Manasseh at the end of 2 Chronicles,
 * the Letter of Jeremiah as Baruch 6, Psalm 151, and the Esdras books. Every
 * cross-book line of the library's numberings is within one group
 * (`libraryApplyLaws.test.ts` holds it); a check of verses looks only here.
 */
export const BOOKS_ACROSS: readonly (readonly string[])[] = [
  ['DAN', 'DAG', 'SUS', 'BEL', 'S3Y'], ['EST', 'ESG'], ['2CH', 'MAN'], ['BAR', 'LJE'], ['PSA', 'PS2'], ['EZR', 'NEH'], ['2ES', 'EZA']
];

/** A book and the books a numbering may move its verses into. */
export function booksNear(book: string): readonly string[] {
  const group = BOOKS_ACROSS.find((g) => g.includes(book));
  return group ? [book, ...group.filter((b) => b !== book)] : [book];
}

/** May verses of these two books line up: the same book, or two a numbering moves verses between? */
export function booksMeet(a: string, b: string): boolean {
  return a === b || BOOKS_ACROSS.some((g) => g.includes(a) && g.includes(b));
}

const at = (p: { chapter: number; verse: number }) => p.chapter * 1000 + p.verse;

/**
 * Each numbering's org verse sets, by range: a coverage pass asks for the
 * same passage once per item offered. Held for the last few thousand
 * ranges of each numbering, so a long session does not keep every one.
 */
const ORG_SETS = new WeakMap<VersificationDoc, Map<string, Set<string>>>();
const ORG_SETS_HELD = 4096;
function orgSet(v11n: VersificationDoc, r: VerseRange): Set<string> {
  let byRange = ORG_SETS.get(v11n);
  if (!byRange) ORG_SETS.set(v11n, (byRange = new Map()));
  const k = `${r.book} ${r.start.chapter}:${r.start.verse}-${r.end.chapter}:${r.end.verse}`;
  let set = byRange.get(k);
  if (!set) {
    if (byRange.size >= ORG_SETS_HELD) byRange.clear();
    byRange.set(k, (set = orgVerses(v11n, r)));
  }
  return set;
}

/**
 * How a passage's verses meet a material's: the verses they share, each
 * side read in its own numbering, or in the other's when it names none
 * (docs/reference-material.md). When neither names one they meet by plain
 * overlap, and share no verses that can be counted.
 */
export function versesMeet(
  passage: { range: VerseRange; versification: VersificationDoc | null },
  target: { range: VerseRange; versification: VersificationDoc | null }
): { meets: boolean; shared: number } {
  if (!booksMeet(passage.range.book, target.range.book)) return { meets: false, shared: 0 };
  const pv = passage.versification ?? target.versification;
  const tv = target.versification ?? passage.versification;
  if (!pv || !tv) {
    const a = passage.range, b = target.range;
    return { meets: a.book === b.book && at(a.start) <= at(b.end) && at(b.start) <= at(a.end), shared: 0 };
  }
  const left = orgSet(pv, passage.range);
  let shared = 0;
  for (const k of orgSet(tv, target.range)) if (left.has(k)) shared++;
  return { meets: shared > 0, shared };
}

/** Where a document of reference material applies: whole books, verse ranges (a collection's with its guides' titles), and template parts. */
export interface MaterialPlacement {
  books: ReadonlySet<string> | null;
  ranges: { range: VerseRange; versification: VersificationDoc | null; title?: string }[];
  nodes: { template: string; node: string }[];
}

type GetDoc = (hash: string | null | undefined) => LibraryDoc | null;

/** Placements by document, with the numbering they were read in: a document never changes, its numbering may load later. */
const PLACEMENTS = new WeakMap<LibraryDoc, { versification: VersificationDoc | null; placement: MaterialPlacement | null }>();

/**
 * Where a document applies, read once per document and numbering. Null for
 * a document that is not placed on passages (a template, a flow).
 */
export function materialPlacement(doc: LibraryDoc, get: GetDoc): MaterialPlacement | null {
  const hash = 'versification' in doc && typeof doc.versification === 'string' ? doc.versification : undefined;
  const v11n = hash ? (get(hash) as VersificationDoc | null) : null;
  const held = PLACEMENTS.get(doc);
  if (held && held.versification === v11n) return held.placement;
  const placement = placeOf(doc, v11n);
  PLACEMENTS.set(doc, { versification: v11n, placement });
  return placement;
}

function placeOf(doc: LibraryDoc, v11n: VersificationDoc | null): MaterialPlacement | null {
  const p: MaterialPlacement = { books: null, ranges: [], nodes: [] };
  const ref = (text: string, title?: string) => {
    const range = parseRef(text, v11n ? (b, c) => versesInChapter(v11n, b, c) : undefined);
    if (range) p.ranges.push(title !== undefined ? { range, versification: v11n, title } : { range, versification: v11n });
  };
  const links = (list: MaterialDoc['links']) => {
    for (const l of list ?? []) {
      if ('node' in l) p.nodes.push({ template: l.template, node: l.node });
      else ref(l.ref);
    }
  };
  switch (doc.format) {
    // A source, a set of notes or a dictionary reaches every passage in a book it has.
    case 'source@1': case 'helps@1': case 'dictionary@1': p.books = new Set(doc.books.map((b) => b.book)); break;
    case 'study@1': ref(doc.ref); break;
    case 'study@2': if (doc.ref) ref(doc.ref); links(doc.links); break;
    case 'collection@1': for (const e of doc.entries) ref(e.ref, e.title); break;
    case 'material@1': links(doc.links); break;
    default: return null;
  }
  return p;
}

/** A passage as material reaches it: its unit, the parts above it (a link to an outline folder reaches inside), its verses and their numbering. */
export interface ReachPassage {
  unitId?: string;
  parts?: readonly string[];
  range: VerseRange | null;
  versification: VersificationDoc | null;
}

/**
 * How one document of reference material reaches one passage: by a book it
 * has (`book`), by verses they share (`verses`, with how many in `shared`;
 * none counted when neither names a numbering), or by a template part one
 * of its links names (`node`: that part or one inside it). The app's
 * coverage, its choice of study guide and key-word lists rank by this; none
 * of them reads a reference itself.
 */
export function materialReach(passage: ReachPassage, doc: LibraryDoc | null, get: GetDoc): { book: boolean; verses: boolean; shared: number; node: boolean } {
  const out = { book: false, verses: false, shared: 0, node: false };
  const p = doc ? materialPlacement(doc, get) : null;
  if (!p) return out;
  const range = passage.range;
  if (range) {
    out.book = !!p.books?.has(range.book);
    for (const t of p.ranges) {
      const met = versesMeet({ range, versification: passage.versification }, { range: t.range, versification: t.versification });
      if (met.meets) out.verses = true;
      out.shared = Math.max(out.shared, met.shared);
    }
  }
  const parts = [...(passage.unitId ? [passage.unitId] : []), ...(passage.parts ?? [])];
  out.node = p.nodes.some((n) => {
    const node = `${unitPrefixFor(n.template)}/${n.node}`;
    return parts.some((u) => u === node || u.startsWith(`${node}.`));
  });
  return out;
}
