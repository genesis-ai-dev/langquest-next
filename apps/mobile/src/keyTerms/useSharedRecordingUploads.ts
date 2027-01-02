// Sends the shared words' recordings made on this phone to the
// organization's files (`<org>/_org/<hash>.<ext>`), where every phone fetches
// them (docs/decisions/2026-12-03-shared-key-words-are-recorded.md). A
// language's files go up with its sync (packages/sync); the organization
// stream moves no files, so this does it for the one kind of file a phone
// makes there. Which wait is the organization's session's to say
// (`OrgSession.unsentFiles`): Sync counts them, and signing out waits for
// them or hands them over, until the server says it keeps the file
// (`v1.BlobStored` on the organization stream). It tries again when the
// organization's log changes, when the app or the network comes back, when
// Sync now asks, and by itself a while after a try that failed.
import { useEffect, useRef, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import type { OrgHandle } from '../sync/useOrg';
import { onWake } from '../sync/wake';

/** How long after a try that failed the next is made, when nothing else asks sooner. */
const RETRY_MS = 60_000;

/** `waiting`: what the organization has not sent (`useSyncStatus().orgPending`), so a new one goes at once. */
export function useSharedRecordingUploads(orgId: string, org: Pick<OrgHandle, 'state' | 'pulled' | 'unsentFiles' | 'sync' | 'uploadAsked'>, waiting: number): void {
  const { state, pulled, unsentFiles, sync, uploadAsked } = org;
  const [wake, setWake] = useState(0);
  useEffect(() => onWake(() => setWake((n) => n + 1)), []);
  const retry = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(retry.current), []);
  const busy = useRef(false);
  // Sent this wake: not sent again before the server's BlobStored arrives, unless the app or network wakes, a try failed, or Sync now asks.
  const sent = useRef(new Set<string>());
  useEffect(() => { sent.current.clear(); }, [wake, uploadAsked]);
  useEffect(() => {
    if (!orgId || !pulled || !waiting || busy.current) return;
    busy.current = true;
    clearTimeout(retry.current);
    void (async () => {
      const todo = (await unsentFiles()).filter((f) => !sent.current.has(f.hash));
      if (!todo.length) return false;
      // The sending code loads only when there is something to send (sendSharedRecordings.ts).
      const { sendSharedRecordings } = await import('./sendSharedRecordings');
      await sendSharedRecordings(orgId, todo, (hash) => sent.current.add(hash));
      return true;
    })().finally(() => { busy.current = false; }).then((any) =>
      // The server wrote that it keeps them before it answered: read that now, so nothing goes on saying that they
      // wait. It changes the log too, so a word said meanwhile goes next.
      any ? sync() : undefined
    ).catch((e: unknown) => {
      // Offline, or refused: tried again on the next change or wake, or after a while.
      noteExpected('shared word recording upload', e);
      retry.current = setTimeout(() => setWake((n) => n + 1), RETRY_MS);
    });
  }, [orgId, state, pulled, unsentFiles, sync, uploadAsked, waiting, wake]);
}
