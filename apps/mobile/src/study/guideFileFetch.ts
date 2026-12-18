// Fetching a team's guide file into the blob store (study@2): from the organization's guide files
// (`<org>/_org/<hash>.<ext>`, where the guide editor puts them). Shared by a guide's screen
// (useStudyFileUri.ts) and the download ahead for kept passages (guideFilesAhead.ts).
import { ORG_STREAM } from '@langquest-next/core';
import { classifyTransferFailure } from '@langquest-next/sync';
import type { BlobStore } from '../sync/blobs';
import type { StoredFile } from '../storage/storedFile';
import { downloadBlob } from '../server/blobTransport';
import { timedTransfer } from '../diagnostics/diagnostics';
import { noteLibraryFiles } from '../library/libraryOrigins';
import { failsEveryFile } from './studyFilesModel';

/** Downloads under way, by hash, so two screens asking for one file fetch it once. */
const inflight = new Map<string, Promise<void>>();
/**
 * Hashes that could not be fetched for a reason of their own, and when: tried again after a minute. One that
 * failed for want of a connection or a sign-in is not held back (`failsEveryFile`): the download ahead waits
 * for that itself, half a minute first, and found such files still held back.
 */
const failedAt = new Map<string, number>();
const RETRY_MS = 60_000;

/**
 * A file held back after it failed less than a minute ago: refused without a request. Its failure was
 * noted when it happened; each screen that asks again meanwhile notes nothing (useStudyFileUri.ts).
 */
export class GuideFileHeld extends Error {
  override name = 'GuideFileHeld';
}

/** Whether this file failed for a reason of its own less than a minute ago: asked for now, it is refused without a request. */
export function guideFileWaiting(hash: string): boolean {
  const last = failedAt.get(hash);
  return last !== undefined && Date.now() - last < RETRY_MS;
}

/**
 * Fetch a guide file into the blob store from the organization's guide files, tallied as a `guide` download of the
 * organization. `streamId` a language: a file of the language's own (a key word's picture, keyTerms/PictureParts.tsx),
 * tallied as a download of the language.
 */
export function fetchGuideFile(orgId: string, ref: StoredFile, store: BlobStore, streamId: string = ORG_STREAM): Promise<void> {
  if (guideFileWaiting(ref.hash)) return Promise.reject(new GuideFileHeld('Not available yet.')); // i18n-ignore: an internal error's message, never shown
  let p = inflight.get(ref.hash);
  if (!p) {
    const own = streamId === ORG_STREAM;
    p = timedTransfer('down', { orgId, streamId, src: own ? 'guide' : 'lang' }, async (timings) => {
      await downloadBlob(orgId, streamId, ref, store, timings);
      // From the organization's guide files: a teammate may be given it as a library file.
      if (own) noteLibraryFiles([ref.hash]);
      return store.sizeOf(ref.hash) ?? 0;
    })
      .then(() => undefined)
      .catch((e: unknown) => { if (!failsEveryFile(classifyTransferFailure(e))) failedAt.set(ref.hash, Date.now()); throw e; })
      .finally(() => inflight.delete(ref.hash));
    inflight.set(ref.hash, p);
  }
  return p;
}
