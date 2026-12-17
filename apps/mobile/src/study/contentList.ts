// Works out a download's list (docs/offline-content-plan.md sections 2 and
// 5): the items the passages asked for have, and what is still to fetch of
// each. A document on this phone is counted from the document itself, less
// the files already here and those the passages do not take; one that is not,
// and one whose files the document gives no size, are asked of the server's
// size table in one call (`library_sizes`), so no document is fetched to say
// a size.
// A Bible Brain Bible's chapters are asked of the Worker, a book at a time.
// The rows themselves are contentListModel.ts's.
import { isDocumentSize, type ContentFile, type DocumentSize, type LibraryDoc } from '@langquest-next/core';
import { noteExpected } from '../diagnostics/report';
import { cachedDoc, heldDoc, loadDocs } from '../library/docStore';
import { BibleError } from '../sources/bibleBrain';
import {
  askedItems, bibleBrainBooks, bibleBrainSizes, docPassages, listParts, type AskedDoc, type AskedItem, type BibleBrainBook, type BibleBrainKept, type BibleBrainSize,
  type ListAsk, type ListPart
} from './contentListModel';

/** What is still to fetch of a document this phone holds: loaded when a list first counts one, not with the app. */
const loadHeldSize = () => import('./heldSizeModel');

/** Rounds of reading before the items are taken as they are: an item's document, then a dictionary's index of a book. */
const ROUNDS = 4;
/** The most hashes `library_sizes` takes in a call. */
const SIZES_PAGE = 2000;

export interface ListDeps {
  orgId: string;
  /** May the server be asked now? Offline, only what this phone holds is counted, and the rest has no size. */
  online: boolean;
  /** Is this file on the phone: by hash in the file store, or by address in the study folder? */
  have: (file: ContentFile) => boolean;
  /** `server/library.ts` `documentSizes`, passed in so this file asks no server itself. */
  sizes: (orgId: string, hashes: string[]) => PromiseLike<{ data: unknown; error: unknown }>;
  /** Is a chapter of a Bible Brain Bible's text or recordings on this phone? Without it, none is known to be. */
  kept?: BibleBrainKept;
  /** What the Worker says of a Bible Brain book's size (`sources/bibleBrain.ts`); without it, none is known. */
  bibleBrain?: BibleBrainSizesSource | null;
}

/** The Worker's sizes of a Bible Brain book before it comes: null when this phone has none kept and may not ask. */
export interface BibleBrainSizesSource {
  audioSizes(filesetId: string, book: string, online?: boolean): Promise<{ chapter: number; bytes: number }[] | null>;
  textSample(filesetId: string, book: string, online?: boolean): Promise<{ chapter: number; verses: number; bytes: number } | null>;
}

/** The request's items, reading the documents that say what they hold: from the server while it may be asked, else from this phone. */
export async function readAskedItems(ask: Omit<ListAsk, 'get'>, deps: Pick<ListDeps, 'orgId' | 'online'>): Promise<AskedItem[]> {
  const read = new Map<string, LibraryDoc>();
  const get = (hash: string | null | undefined) => (hash ? read.get(hash) ?? cachedDoc(hash) : null);
  let items: AskedItem[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    const found = askedItems({ ...ask, get });
    items = found.items;
    const missing = found.toRead.filter((h) => !read.has(h));
    if (missing.length === 0) break;
    let got = 0;
    if (deps.online) {
      try {
        for (const [h, d] of await loadDocs(deps.orgId, missing, { deps: false })) { read.set(h, d); got++; }
      } catch (e) { noteExpected('content list: read', e); }
    }
    for (const h of missing) {
      if (read.has(h)) continue;
      const d = await heldDoc(h).catch(() => null);
      if (d) { read.set(h, d); got++; }
    }
    if (got === 0) break;
  }
  return items;
}

/**
 * What is still to fetch of each of these documents; null for one whose size cannot be had now. `about`: by document,
 * the types whose size is the server's average of a file the document on this phone gives no size (`heldDocSize`).
 * `named`: by document on this phone, every file the passages take, here or not, so a type whose files have all come
 * keeps its row (`listParts`).
 */
export async function sizesToFetch(
  asked: readonly AskedDoc[], deps: ListDeps
): Promise<{ sizes: Map<string, DocumentSize | null>; about: Map<string, ReadonlySet<string>>; named: Map<string, DocumentSize> }> {
  // Each document once: its files count only for the passages where every ask of it says so.
  const passages = docPassages(asked);
  const out = new Map<string, DocumentSize | null>();
  const about = new Map<string, ReadonlySet<string>>();
  const named = new Map<string, DocumentSize>();
  const ask: string[] = [];
  const held = new Map<string, { doc: LibraryDoc; only: Set<string> | null }>();
  let model: Awaited<ReturnType<typeof loadHeldSize>> | undefined;
  for (const [hash, places] of passages) {
    const doc = cachedDoc(hash) ?? (await heldDoc(hash).catch(() => null));
    if (!doc) { out.set(hash, null); ask.push(hash); continue; }
    const { heldDocSize, passageFiles } = (model ??= await loadHeldSize());
    // Here already: its text is not to fetch, and of its files only those the passages take and this phone lacks. A
    // file it gives no size is asked of the server, which may have looked up LangQuest's copy.
    const only = places ? passageFiles(doc, places) : null;
    const { size } = heldDocSize(doc, deps.have, only);
    out.set(hash, size);
    named.set(hash, heldDocSize(doc, () => false, only).size);
    if (size.files.some((p) => p.unsized > 0)) { held.set(hash, { doc, only }); ask.push(hash); }
  }
  if (!deps.online) return { sizes: out, about, named };
  for (let i = 0; i < ask.length; i += SIZES_PAGE) {
    try {
      const { data, error } = await deps.sizes(deps.orgId, ask.slice(i, i + SIZES_PAGE));
      if (error || !Array.isArray(data)) { if (error) noteExpected('content list: sizes', error); continue; }
      for (const row of data as { hash?: unknown; sizes?: unknown }[]) {
        if (typeof row.hash !== 'string' || !isDocumentSize(row.sizes)) continue;
        const here = held.get(row.hash);
        if (!here) { out.set(row.hash, row.sizes); continue; }
        const { size, about: types } = model!.heldDocSize(here.doc, deps.have, here.only, row.sizes);
        out.set(row.hash, size);
        if (types.size) about.set(row.hash, types);
      }
    } catch (e) { noteExpected('content list: sizes', e); }
  }
  return { sizes: out, about, named };
}

/**
 * How large the Bible Brain chapters still to fetch are, from the Worker (docs/reference-material.md, "Bible Brain's
 * sizes"): one ask a book and type, together. Offline, what this phone kept of earlier answers; a book it cannot say
 * has no size.
 */
export async function bibleBrainSizesFor(items: readonly AskedItem[], deps: Pick<ListDeps, 'online' | 'kept' | 'bibleBrain'>): Promise<BibleBrainSize | undefined> {
  const source = deps.bibleBrain;
  if (!source) return undefined;
  const books = await Promise.all(bibleBrainBooks(items, deps.kept).map(async (b): Promise<BibleBrainBook | null> => {
    try {
      if (b.type === 'bible-audio') {
        const chapters = await source.audioSizes(b.fileset, b.book, deps.online);
        return chapters ? { ...b, type: 'bible-audio', chapters } : null;
      }
      const sample = await source.textSample(b.fileset, b.book, deps.online);
      return sample ? { ...b, type: 'bible-text', sample } : null;
    } catch (e) {
      // No connection, a book Bible Brain lacks, or a Bible it lets phones only stream: the row has no size, as before.
      if (!(e instanceof BibleError) || e.kind === 'failed' || e.kind === 'unavailable') noteExpected('content list: bible sizes', e);
      return null;
    }
  }));
  return bibleBrainSizes(books.filter((b): b is BibleBrainBook => !!b));
}

/** The list's parts for a request: each item's share of each type, with what is still to fetch. */
export async function requestParts(ask: Omit<ListAsk, 'get'>, deps: ListDeps): Promise<ListPart[]> {
  const items = await readAskedItems(ask, deps);
  const [{ sizes, about, named }, size] = await Promise.all([sizesToFetch(items.flatMap((i) => i.docs), deps), bibleBrainSizesFor(items, deps)]);
  return listParts(items, sizes, { kept: deps.kept, size }, about, named);
}
