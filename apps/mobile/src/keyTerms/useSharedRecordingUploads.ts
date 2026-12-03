// Sends the shared words' recordings made on this phone to the
// organization's files (`<org>/_org/<hash>.<ext>`), where every phone fetches
// them (docs/decisions/2026-12-03-shared-key-words-are-recorded.md). A
// language's files go up with its sync (packages/sync); the organization
// stream moves no files, so this does it for the one kind of file a phone
// makes there. It tries again when the organization's log changes and when
// the app or the network comes back, until the server says it keeps the file
// (`v1.BlobStored` on the organization stream). Uploads are tallied as the
// organization's own files, as guide files are.
import { ORG_STREAM, sharedRecordingsToSend, type OrgState } from '@langquest-next/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import { timedTransfer } from '../diagnostics/diagnostics';
import { uploadBlob } from '../server/blobTransport';
import { getBlobStore } from '../sync/blobs';
import { onWake } from '../sync/wake';

export function useSharedRecordingUploads(orgId: string, org: OrgState | null, pulled: boolean): void {
  const [wake, setWake] = useState(0);
  useEffect(() => onWake(() => setWake((n) => n + 1)), []);
  const [here, setHere] = useState<((hash: string) => boolean) | null>(null);
  useEffect(() => {
    let live = true;
    void getBlobStore().then((s) => { if (live) setHere(() => (h: string) => s.has(h)); });
    return () => { live = false; };
  }, []);
  const waiting = useMemo(() => (here ? sharedRecordingsToSend(org?.sharedKeyTerms, org?.files, here) : []), [org, here]);
  const busy = useRef(false);
  // Sent this wake: not sent again before the server's BlobStored arrives, unless the app or network wakes.
  const sent = useRef(new Set<string>());
  useEffect(() => { sent.current.clear(); }, [wake]);
  useEffect(() => {
    if (!orgId || !pulled || busy.current) return;
    const todo = waiting.filter((f) => !sent.current.has(f.hash));
    if (!todo.length) return;
    busy.current = true;
    void (async () => {
      const store = await getBlobStore();
      for (const f of todo) {
        if (!store.has(f.hash)) continue;
        await timedTransfer('up', { orgId, streamId: ORG_STREAM, src: 'guide' }, async (timings) => {
          await uploadBlob(orgId, ORG_STREAM, f, store, timings);
          return store.sizeOf(f.hash) ?? 0;
        });
        sent.current.add(f.hash);
      }
    })().catch((e: unknown) => {
      // Offline, or refused: tried again on the next change or wake.
      noteExpected('shared word recording upload', e);
    }).finally(() => { busy.current = false; });
  }, [orgId, pulled, waiting, wake]);
}
