import type { ContentFile } from '@langquest-next/core';
import { parseDocSizes, type DocOffer, type NearbySizes } from '@langquest-next/sync/nearby';
import { noteExpected } from '../diagnostics/report';
import { getStore } from '../storage/store';
import { hasStudyFile } from '../study/studyFiles';
import { getBlobStore } from '../sync/blobs';
import { offersTextAfter, readOffers, readSizesIndex, sizesIndexAfter, sizesWantedOf } from './nearbySizesModel';

/**
 * Sizes between phones (`doc-sizes`, docs/offline-content-plan.md section 6): this phone says what it holds of the
 * files a document names, and keeps what teammates' phones said of the documents it lacks, for the list on "Download
 * from Sam's phone" (nearbySizesModel.ts says how it is kept). In the phone's own store, cleared at sign-out with the
 * other lists of what teammates hold (`nearbySignOut.ts`). Phones only.
 */

const indexKey = (orgId: string, languageId: string) => `nearbySizes:${orgId}/${languageId}`;
const offersKey = (orgId: string, languageId: string, key: string) => `${indexKey(orgId, languageId)}/${key}`;

/** The file store, once it is open: `holds` answers at once, and before then says a file named by hash is not here. */
let files: Awaited<ReturnType<typeof getBlobStore>> | null = null;
function openFiles(): void {
  if (!files) void getBlobStore().then((s) => { files = s; }).catch((e: unknown) => noteExpected('nearby sizes: files', e));
}

/** Is this file a document names on this phone: by hash in the file store, or by address in the study folder? */
export function holdsContentFile(file: ContentFile): boolean {
  // LangQuest's copy of a publisher's file is named by hash and by address: a phone may hold it under either.
  return (!!file.hash && !!files?.has(file.hash)) || (!!file.url && hasStudyFile(file.url));
}

/** How many answers were kept this run: what is worked out from them is worked out again. */
let noted = 0;
export const sizesNoted = (): number => noted;

/** This phone's side of `doc-sizes` for a language. */
export function phoneSizesFor(orgId: string, languageId: string): NearbySizes {
  openFiles();
  return {
    holds: holdsContentFile,
    wanted: async (key, heads) => sizesWantedOf(readSizesIndex(await (await getStore()).meta(indexKey(orgId, languageId))), key, heads, Date.now()),
    note: async (key, head, docs) => {
      const store = await getStore();
      const { index, dropped } = sizesIndexAfter(readSizesIndex(await store.meta(indexKey(orgId, languageId))), key, head, Date.now());
      await store.setMeta(offersKey(orgId, languageId, key), offersTextAfter(await store.meta(offersKey(orgId, languageId, key)), head, docs, index[key]?.heads ?? {}));
      await store.setMeta(indexKey(orgId, languageId), JSON.stringify(index));
      // A teammate no longer kept: its answers go, the index's own key staying (`clearMeta` takes a prefix).
      for (const gone of dropped) await store.clearMeta(offersKey(orgId, languageId, gone));
      noted += 1;
    }
  };
}

/** What a teammate's phone said of the documents this phone lacked, by document: empty where it was never asked. */
export async function teammateOffers(orgId: string, languageId: string, key: string): Promise<ReadonlyMap<string, DocOffer>> {
  return readOffers(await (await getStore()).meta(offersKey(orgId, languageId, key)), parseDocSizes);
}

/** The documents each teammate said its phone holds, of those this phone lacked when it asked, by install key. */
export async function offersByTeammate(orgId: string, languageId: string): Promise<{ key: string; units: readonly string[] }[]> {
  const index = readSizesIndex(await (await getStore()).meta(indexKey(orgId, languageId)));
  return Promise.all(Object.keys(index).map(async (key) => ({ key, units: [...(await teammateOffers(orgId, languageId, key)).keys()] })));
}
