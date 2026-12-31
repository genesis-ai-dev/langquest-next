import { contentFilesOf, documentSizeOf, type ContentFile, type DocumentSize } from '@langquest-next/core';
import { nearbyLibraryKeyOf } from '@langquest-next/sync/nearby';
import { cachedDoc, heldDoc } from '../library/docStore';
import { readAskedItems } from '../study/contentList';
import { docPassages, fromTeammate, listParts, type BibleBrainKept, type ListAsk, type ListPart } from '../study/contentListModel';
import { passageFiles } from '../study/heldSizeModel';
import type { ListVia } from '../study/useContentList';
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
 * Bible Brain's text and recordings never pass between phones, so their rows say they need a connection, unless every
 * chapter the passages are in is on this phone (`kept`). Phones only.
 */
export async function teammateListParts(ask: Omit<ListAsk, 'get'>, o: { orgId: string; languageId: string; key: string }, kept?: BibleBrainKept): Promise<ListPart[]> {
  const items = await readAskedItems(ask, { orgId: o.orgId, online: false });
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
  // A Bible Brain Bible a phone may keep still comes only from Bible Brain: what of it is not here needs a connection.
  const bibleBrain = new Set(items.filter((i) => i.unsized).map((i) => i.itemId));
  const parts = listParts(items, need, { kept }, new Map(), named)
    .map((p): ListPart => (bibleBrain.has(p.itemId) && !p.size ? { ...p, fixed: 'onlineOnly', later: true } : p));
  return fromTeammate(parts, listParts(items, there, { kept }));
}

/** A list worked out from what this phone keeps of a teammate's phone, by its install key (`useListChoice`'s `via`). */
export const teammateVia = (o: { orgId: string; languageId: string; key: string }): ListVia => ({
  key: `teammate:${o.key}`, parts: (ask, kept) => teammateListParts(ask, o, kept)
});

/**
 * What a teammate's phone brings of a list that a phone takes only for passages it keeps: guides' files, videos and a
 * library Bible's recordings, in bytes, and whether any at all, since a file may have no known size. Null for none. Not
 * key words' recordings, which every phone takes in its spare room and which every book shares
 * (docs/decisions/2026-12-09-guide-files-go-only-to-phones-that-keep-the-book.md), nor text, which comes by itself.
 */
function teammateBrings(parts: readonly ListPart[]): { bytes: number } | null {
  const some = parts.filter((p) => !p.fixed && p.type !== 'helps' && p.type !== 'bible-text' && ((p.there ?? 0) > 0 || p.thereAtLeast));
  return some.length === 0 ? null : { bytes: some.reduce((n, p) => n + (p.there ?? 0), 0) };
}

/** At most this many teammates' phones are looked at for a book: each reads the book's guides. */
const PHONES_LOOKED_AT = 3;

/**
 * The list from the teammate, of these in order, whose phone brings most of what these passages lack (`teammateBrings`),
 * each part naming them (`from`); empty where none brings any. For a book not downloaded here: its recordings may all be
 * here as backups, and nothing else on this phone says what its guides' files are, so no teammate read as holding any of
 * it and the book lost its "Download from Sam's phone" (Carl's test of three phones, 2026-12-23).
 */
export const bestTeammateVia = (o: { orgId: string; languageId: string; keys: readonly string[] }): ListVia => ({
  key: 'teammates',
  parts: async (ask, kept) => {
    let best: { bytes: number; parts: ListPart[] } | null = null;
    // One after another: each reads documents from the disk, and the first holds the most.
    for (const key of o.keys.slice(0, PHONES_LOOKED_AT)) {
      const parts = await teammateListParts(ask, { orgId: o.orgId, languageId: o.languageId, key }, kept);
      const brings = teammateBrings(parts);
      if (brings && (!best || brings.bytes > best.bytes)) best = { bytes: brings.bytes, parts: parts.map((p) => ({ ...p, from: key })) };
    }
    return best?.parts ?? [];
  }
});
