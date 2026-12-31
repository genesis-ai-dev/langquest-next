// Recordings that belong to a draft on this phone (JournalPlace) and never
// got into it: the save failed or the app closed first (LAN-611). The screen
// of that draft takes them back when it opens, through the same delivery as a
// new recording, so what fails again is said there and can be tried again.
import { useCallback } from 'react';
import { cutWav, deleteRecorderFile } from '../audio/wavCut';
import { recorderFaultCode } from '../diagnostics/recorderFaultModel';
import { noteExpected } from '../diagnostics/report';
import { getBlobStore } from '../sync/blobs';
import { forgetTakes, getRecordingJournal, heldTakes, liveParts, recorderFileExists } from './recordingJournal';
import { waitingAt, type JournalEntry } from './recordingJournalModel';
import type { useTakeDelivery } from './useTakeDelivery';

/** Not one a recorder on screen is saving, offers to retry or still records. */
const free = (e: JournalEntry) => !liveParts.has(e.id) && !heldTakes.has(e.id);

/**
 * `takeWaiting` takes back what waits for the draft under `key` (with
 * `takeId`, only what was said about that version); one whose sound is gone
 * stays in the journal. `letGo` is for a place that holds one voice note:
 * what was said there before the one just kept is not needed any more.
 */
export function useWaitingTakes({ fail, work, deliver, dropFailed }: Pick<ReturnType<typeof useTakeDelivery>, 'fail' | 'work' | 'deliver' | 'dropFailed'>) {
  const letGo = useCallback((key: string, takeId?: string): Promise<void> => {
    dropFailed();
    return forgetTakes((entries) => waitingAt(entries, key, takeId).filter(free));
  }, [dropFailed]);
  const takeWaiting = useCallback(async (key: string, takeId?: string): Promise<void> => {
    const journal = getRecordingJournal();
    const all = await journal.all().catch((e: unknown) => { noteExpected('recording recovery', e); return []; });
    const waiting = waitingAt(all, key, takeId).filter(free);
    if (waiting.length === 0) return;
    /** Not handed to the delivery: let go at the end, for the next time the draft opens. */
    const left = new Set(waiting.map((e) => e.id));
    for (const id of left) heldTakes.add(id);
    work(1);
    try {
      const store = await getBlobStore();
      for (const { range, ...entry } of waiting) {
        try {
          const stored = !!entry.hash && store.exists({ hash: entry.hash, format: entry.format });
          if (!stored && !recorderFileExists(entry.uri)) {
            noteExpected('recording recovery entry', new Error('recovery failed'), 'missing');
            continue;
          }
          // A session's part never cut from its chunk: its box as it last stood.
          if (range && !stored) {
            entry.uri = await cutWav(entry.uri, range.fromMs, range.toMs);
            await journal.put(entry);
          }
          left.delete(entry.id);
          void deliver({ id: entry.id, uri: entry.uri, format: entry.format, durationMs: entry.durationMs, place: entry.place });
        } catch (e) { fail('save', e); }
      }
      const chunks = new Set(waiting.flatMap((e) => (e.range ? [e.uri] : [])));
      for (const uri of await journal.finishedChunks(chunks)) {
        try { deleteRecorderFile(uri); } catch (e) { noteExpected('recorder: delete chunk', e, recorderFaultCode(e)); }
      }
    } catch (e) {
      fail('save', e);
    } finally {
      for (const id of left) heldTakes.delete(id);
      work(-1);
    }
  }, [deliver, fail, work]);
  return { takeWaiting, letGo };
}
