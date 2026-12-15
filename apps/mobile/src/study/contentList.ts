// Works out a download's list (docs/offline-content-plan.md sections 2 and
// 5): the items the passages asked for have, and what is still to fetch of
// each. A document on this phone is counted from the document itself, less
// the files already here; one that is not is asked of the server's size table
// in one call (`library_sizes`), so no document is fetched to say a size.
// The rows themselves are contentListModel.ts's.
import { documentSizeOf, isDocumentSize, type ContentFile, type DocumentSize, type LibraryDoc } from '@langquest-next/core';
import { noteExpected } from '../diagnostics/report';
import { cachedDoc, heldDoc, loadDocs } from '../library/docStore';
import { askedDocs, askedItems, listParts, type AskedItem, type BibleBrainKept, type ListAsk, type ListPart } from './contentListModel';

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

/** What is still to fetch of each of these documents; null for one whose size cannot be had now. */
export async function sizesToFetch(hashes: readonly string[], deps: ListDeps): Promise<Map<string, DocumentSize | null>> {
  const out = new Map<string, DocumentSize | null>();
  const ask: string[] = [];
  for (const hash of hashes) {
    const doc = cachedDoc(hash) ?? (await heldDoc(hash).catch(() => null));
    // Here already: its text is not to fetch, and of its files only those this phone lacks.
    if (doc) out.set(hash, documentSizeOf(doc, 0, undefined, deps.have));
    else { out.set(hash, null); ask.push(hash); }
  }
  if (!deps.online) return out;
  for (let i = 0; i < ask.length; i += SIZES_PAGE) {
    try {
      const { data, error } = await deps.sizes(deps.orgId, ask.slice(i, i + SIZES_PAGE));
      if (error || !Array.isArray(data)) { if (error) noteExpected('content list: sizes', error); continue; }
      for (const row of data as { hash?: unknown; sizes?: unknown }[]) {
        if (typeof row.hash === 'string' && isDocumentSize(row.sizes)) out.set(row.hash, row.sizes);
      }
    } catch (e) { noteExpected('content list: sizes', e); }
  }
  return out;
}

/** The list's parts for a request: each item's share of each type, with what is still to fetch. */
export async function requestParts(ask: Omit<ListAsk, 'get'>, deps: ListDeps): Promise<ListPart[]> {
  const items = await readAskedItems(ask, deps);
  return listParts(items, await sizesToFetch(askedDocs(items), deps), deps.kept);
}
