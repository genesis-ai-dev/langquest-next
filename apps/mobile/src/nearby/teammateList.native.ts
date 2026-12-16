import { contentFilesOf, documentSizeOf, type ContentFile, type DocumentSize } from '@langquest-next/core';
import { nearbyLibraryKeyOf } from '@langquest-next/sync/nearby';
import { cachedDoc, heldDoc } from '../library/docStore';
import { readAskedItems } from '../study/contentList';
import { docPassages, fromTeammate, listParts, type ListAsk, type ListPart } from '../study/contentListModel';
import { passageFiles } from '../study/heldSizeModel';
import { linkKeyOf } from './nearbyLibraryNeeds.native';
import { nearbySaveState } from './nearbySave.native';
import { holdsContentFile, teammateOffers } from './nearbySizes.native';

/**
 * A download's list from a teammate's phone (docs/offline-content-plan.md section 6): the same items as the server's
 * list, each with what this phone still lacks and what of that the teammate's phone holds. Nothing is asked of the
 * teammate now: both come from what this phone already keeps.
 *
 * - A document this phone holds names its files, of a key-word list or a set of pictures only those of the passages'
 *   chapters, as the server's list counts them (`passageFiles`): those not here are still to fetch, and the teammate
 *   has the ones its last `lib-held` named (`nearbyLibHeld`, by the start of a file's hash, or of the SHA-256 of its
 *   address). A teammate this phone keeps no such list of (none met since a join, whose list names only the
 *   newcomer's work) has not said: the row keeps its switch and says what is still to fetch (Carl, 2026-12-16). A
 *   file its document names without a size (FIA's guides and key words) takes the size that list said it is on the
 *   teammate's phone (`lib-held-sizes`): after a join offline nothing else here could size it (Carl, 2026-12-16).
 * - A document this phone does not hold (its person left the item out, or it joined offline) is known only by what
 *   the teammate's phone said of it (`doc-sizes`, nearbySizes.native.ts): its size, and the files that phone holds.
 *   One no teammate described has no size, and the row says its size is not known yet.
 *
 * Bible Brain's text and recordings never pass between phones, so their rows say they need a connection. Phones only.
 */
export async function teammateListParts(ask: Omit<ListAsk, 'get'>, o: { orgId: string; languageId: string; key: string }): Promise<ListPart[]> {
  const read = await readAskedItems(ask, { orgId: o.orgId, online: false });
  // A Bible Brain Bible a phone may keep still comes only from Bible Brain.
  const items = read.map((i) => (i.unsized
    ? { itemId: i.itemId, name: i.name, kind: i.kind, docs: i.docs, ...(i.chapters ? { chapters: i.chapters } : {}), fixed: 'onlineOnly' as const }
    : i));
  const offers = await teammateOffers(o.orgId, o.languageId, o.key);
  const held = nearbySaveState().libLists.get(o.key);
  const heldSizes = nearbySaveState().libSizes.get(o.key);
  const need = new Map<string, DocumentSize | null>();
  const there = new Map<string, DocumentSize | null>();
  // Every file the passages take, here or not: a type whose files have all come keeps its row (`listParts`).
  const named = new Map<string, DocumentSize>();
  for (const [hash, places] of docPassages(items.flatMap((i) => i.docs))) {
    const doc = cachedDoc(hash) ?? (await heldDoc(hash).catch(() => null));
    if (!doc) {
      const offer = offers.get(hash);
      need.set(hash, offer ? offer.size : null);
      there.set(hash, offer ? { ...offer.size, files: offer.here } : null);
      continue;
    }
    // Of a key-word list or a set of pictures, only the files of the passages' chapters; of another document, all.
    const only = places ? passageFiles(doc, places) : null;
    const skip = (file: ContentFile) => holdsContentFile(file) || (only !== null && !(file.hash !== undefined && only.has(file.hash)));
    named.set(hash, documentSizeOf(doc, 0, undefined, (file) => only !== null && !(file.hash !== undefined && only.has(file.hash))));
    if (!held) { need.set(hash, documentSizeOf(doc, 0, undefined, skip)); there.set(hash, null); continue; }
    // The keys the teammate's list names this document's missing files by, worked out before the sizes are summed.
    const keys = new Map<string, string>();
    for (const file of contentFilesOf(doc)) {
      if (skip(file)) continue;
      if (file.url) keys.set(file.url, nearbyLibraryKeyOf(await linkKeyOf(file.url)));
    }
    // A file is named by its hash, or by the SHA-256 of its address, or both.
    const keysOf = (file: ContentFile) => [...(file.hash ? [nearbyLibraryKeyOf(file.hash)] : []), ...(file.url ? [keys.get(file.url) ?? ''] : [])];
    const theirs = (file: ContentFile) => keysOf(file).some((k) => held.has(k));
    // A file its document names without a size: the size the teammate's phone said it is there.
    const theirSize = (file: ContentFile) => keysOf(file).map((k) => heldSizes?.get(k)).find((n) => n !== undefined);
    need.set(hash, documentSizeOf(doc, 0, theirSize, skip));
    there.set(hash, documentSizeOf(doc, 0, theirSize, (file) => skip(file) || !theirs(file)));
  }
  return fromTeammate(listParts(items, need, {}, new Map(), named), listParts(items, there));
}
