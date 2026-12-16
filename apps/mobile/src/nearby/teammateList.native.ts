import { contentFilesOf, documentSizeOf, type ContentFile, type DocumentSize } from '@langquest-next/core';
import { nearbyLibraryKeyOf } from '@langquest-next/sync/nearby';
import { cachedDoc, heldDoc } from '../library/docStore';
import { readAskedItems } from '../study/contentList';
import { askedDocs, fromTeammate, listParts, type ListAsk, type ListPart } from '../study/contentListModel';
import { linkKeyOf } from './nearbyLibraryNeeds.native';
import { nearbySaveState } from './nearbySave.native';
import { holdsContentFile, teammateOffers } from './nearbySizes.native';

/**
 * A download's list from a teammate's phone (docs/offline-content-plan.md section 6): the same items as the server's
 * list, each with what this phone still lacks and what of that the teammate's phone holds. Nothing is asked of the
 * teammate now: both come from what this phone already keeps.
 *
 * - A document this phone holds names its files: those not here are still to fetch, and the teammate has the ones
 *   its last `lib-held` named (`nearbyLibHeld`, by the start of a file's hash, or of the SHA-256 of its address).
 * - A document this phone does not hold (its person left the item out, or it joined offline) is known only by what
 *   the teammate's phone said of it (`doc-sizes`, nearbySizes.native.ts): its size, and the files that phone holds.
 *   One no teammate described has no size, and the row says the teammate's phone has none of it.
 *
 * Bible Brain's recordings never pass between phones, so the row says it needs a connection. Phones only.
 */
export async function teammateListParts(ask: Omit<ListAsk, 'get'>, o: { orgId: string; languageId: string; key: string }): Promise<ListPart[]> {
  const read = await readAskedItems(ask, { orgId: o.orgId, online: false });
  // A Bible Brain recording a phone may keep still comes only from Bible Brain.
  const items = read.map((i) => (i.unsized
    ? { itemId: i.itemId, name: i.name, kind: i.kind, docs: i.docs, ...(i.chapters ? { chapters: i.chapters } : {}), fixed: 'onlineOnly' as const }
    : i));
  const offers = await teammateOffers(o.orgId, o.languageId, o.key);
  const held = nearbySaveState().libLists.get(o.key) ?? new Set<string>();
  const need = new Map<string, DocumentSize | null>();
  const there = new Map<string, DocumentSize | null>();
  for (const hash of askedDocs(items)) {
    const doc = cachedDoc(hash) ?? (await heldDoc(hash).catch(() => null));
    if (!doc) {
      const offer = offers.get(hash);
      need.set(hash, offer ? offer.size : null);
      there.set(hash, offer ? { ...offer.size, files: offer.here } : null);
      continue;
    }
    // The keys the teammate's list names this document's missing files by, worked out before the sizes are summed.
    const keys = new Map<string, string>();
    for (const file of contentFilesOf(doc)) {
      if (holdsContentFile(file)) continue;
      if (file.url) keys.set(file.url, nearbyLibraryKeyOf(await linkKeyOf(file.url)));
    }
    const theirs = (file: ContentFile) => (!!file.hash && held.has(nearbyLibraryKeyOf(file.hash))) || (!!file.url && held.has(keys.get(file.url) ?? ''));
    need.set(hash, documentSizeOf(doc, 0, undefined, holdsContentFile));
    there.set(hash, documentSizeOf(doc, 0, undefined, (file) => holdsContentFile(file) || !theirs(file)));
  }
  return fromTeammate(listParts(items, need), listParts(items, there));
}
