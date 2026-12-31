// A draft's files to the organization's guide files, before its guide is
// published. Apart from files.ts, which the web's own-content page uses with
// no draft: a module that two lazy screens share loads on a first visit.
import { getBlobStore } from '../sync/blobs';
import { isStoredFormat, type StoredFile, type StoredFormat } from '../storage/storedFile';
import { draftFiles, type GuideDraft } from './draftModel';
import { uploadGuideFile } from './files';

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
