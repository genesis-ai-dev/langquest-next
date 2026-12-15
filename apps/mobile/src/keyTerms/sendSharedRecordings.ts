// Sends shared words' recordings to the organization's files
// (`<org>/_org/<hash>.<ext>`). Loaded only when a phone has one to send
// (useSharedRecordingUploads.ts), so the web app's first visit does not carry it.
import { ORG_STREAM } from '@langquest-next/core';
import { timedTransfer } from '../diagnostics/diagnostics';
import { noteLibraryFiles } from '../library/libraryOrigins';
import { uploadBlob } from '../server/blobTransport';
import { getBlobStore } from '../sync/blobs';

/** Send each file that is on this phone; `onSent` names each one the server took. Uploads are tallied as the organization's own files, as guide files are. */
export async function sendSharedRecordings(orgId: string, files: readonly { hash: string; format: 'm4a' | 'wav' }[], onSent: (hash: string) => void): Promise<void> {
  const store = await getBlobStore();
  for (const f of files) {
    if (!store.has(f.hash)) continue;
    await timedTransfer('up', { orgId, streamId: ORG_STREAM, src: 'guide' }, async (timings) => {
      await uploadBlob(orgId, ORG_STREAM, f, store, timings);
      return store.sizeOf(f.hash) ?? 0;
    });
    // The organization keeps it now: it is a library file, which this phone may pass to a teammate (docs/offline-content-plan.md section 8).
    noteLibraryFiles([f.hash]);
    onSent(f.hash);
  }
}
