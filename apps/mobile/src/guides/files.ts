// Files the guide editor adds: pictures, maps, films and audio picked in the
// browser, kept in the blob store by SHA-256 like recordings (blobs.ts), so
// a draft's media survive a reload and the published guide names them by
// hash. Pictures get a low-resolution copy made here (canvas, about 500px on
// the longest side, JPEG) for phones. Films are kept as they are: making a
// small copy in the browser would mean re-encoding in real time or a heavy
// library, so a film has no phone copy yet and the editor says so.
//
// Web only: a phone records step audio with the recorder and leaves big
// uploads to the web app. Uploading goes to the organization's guide files
// (`<org>/_org/<hash>.<ext>`), where study/media.ts fetches them.
import { ORG_STREAM, type MediaRef } from '@langquest-next/core';
import { getBlobStore, type BlobStore } from '../sync/blobs';
import { isStoredFormat, type StoredFile, type StoredFormat } from '../storage/storedFile';
import { audioSeconds, bytesOf, formatOfFile, lowCopy, MAX_PICKED_BYTES as MAX_BYTES } from '../storage/pickedFile';
export { canPickFiles, pickFile, type PickKind } from '../storage/pickedFile';
import type { PickKind } from '../storage/pickedFile';
import { uploadBlob } from '../server/blobTransport';
import { timedTransfer } from '../diagnostics/diagnostics';
import { formatNumber } from '../i18n/format';
import { t } from '../i18n';
import type { StudyMediaKind } from '../study/guides';
import type { GuideDraft } from './draftModel';
import { draftFiles } from './draftModel';
import { noteLibraryFiles } from '../library/libraryOrigins';

export class FileProblem extends Error {}

/**
 * Keep a picked file in the blob store and say how the guide names it: a
 * picture with its phone copy (`lowHash`), a film or an audio file as it is.
 */
export async function keepPicked(file: File, kind: PickKind): Promise<MediaRef> {
  if (file.size > MAX_BYTES) {
    throw new FileProblem(t('guides.files.tooBig', { size: formatNumber(Math.round(file.size / 1024 / 1024)), max: formatNumber(MAX_BYTES / 1024 / 1024) }));
  }
  const format = formatOfFile(file.type, file.name);
  if (!format) throw new FileProblem(t('guides.files.cannotKeep', { name: file.name }));
  const store = await getBlobStore();
  const original = await store.ingestBytes(await bytesOf(file), format);
  if (kind === 'image') {
    // A picture already small and JPEG is its own phone copy.
    const low = format === 'jpg' && file.size < 120_000 ? original : await store.ingestBytes(await lowCopy(file), 'jpg');
    // The size of the copy a phone keeps, so a download can say how large the guide's files are (core contentSizes.ts).
    return { hash: original.hash, lowHash: low.hash, format, ...sized(store.sizeOf(low.hash)) };
  }
  if (kind === 'audio') {
    const seconds = await audioSeconds(file);
    return { hash: original.hash, format, ...(seconds !== undefined ? { seconds: Math.round(seconds) } : {}), ...sized(file.size) };
  }
  return { hash: original.hash, format, ...sized(file.size) };
}

/** A file's size as the document names it: a whole number of bytes above none, or nothing. */
const sized = (bytes: number | undefined): { bytes?: number } => (bytes !== undefined && Number.isInteger(bytes) && bytes > 0 ? { bytes } : {});

/** The media kind a picked picture becomes in the guide: a map in the map panel, else a photo. */
export function mediaKindFor(kind: PickKind, panel: 'media' | 'map'): StudyMediaKind {
  if (kind === 'video') return 'video';
  return panel === 'map' ? 'map' : 'photo';
}

// ---- for any library material with audio or pictures (notes for translators, later) ----

/** Send one file to the organization's guide files, tallied as a `guide` upload of the organization. */
function uploadGuideFile(orgId: string, f: StoredFile, store: BlobStore): Promise<number> {
  return timedTransfer('up', { orgId, streamId: ORG_STREAM, src: 'guide' }, async (timings) => {
    await uploadBlob(orgId, ORG_STREAM, f, store, timings);
    // Now one of the organization's guide files: a teammate may be given it as a library file.
    noteLibraryFiles([f.hash]);
    return store.sizeOf(f.hash) ?? 0;
  });
}

/** The stored name of each file the draft's document names (phone copies are always JPEG pictures or MP4 films). */
function storedFilesOf(d: GuideDraft): StoredFile[] {
  const out = new Map<string, StoredFile>();
  for (const f of draftFiles(d)) {
    const fallback: StoredFormat = f.kind === 'audio' ? 'm4a' : f.kind === 'video' ? 'mp4' : 'jpg';
    const format = !f.low && isStoredFormat(f.format) ? f.format : fallback;
    out.set(f.hash, { hash: f.hash, format });
  }
  return [...out.values()];
}

/**
 * Upload every file of the draft that is on this device to the
 * organization's guide files. Content-addressed and upserted, so uploading
 * again is harmless; a file not on this device was uploaded by whoever added
 * it. Returns how many were sent.
 */
export async function uploadDraftFiles(orgId: string, d: GuideDraft, onProgress?: (done: number, total: number) => void): Promise<number> {
  const store = await getBlobStore();
  const here = storedFilesOf(d).filter((f) => store.has(f.hash));
  let done = 0;
  for (const f of here) {
    onProgress?.(done, here.length);
    await uploadGuideFile(orgId, f, store);
    done++;
  }
  onProgress?.(done, here.length);
  return done;
}
