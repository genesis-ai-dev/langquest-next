// Recordings that belong to a draft on this phone (JournalPlace) and never
// got into it: the save failed or the app closed first (LAN-611). The screen
// of that draft takes them back when it opens, through the same delivery as a
// new recording, so what fails again is said there and can be tried again.
import { useCallback } from 'react';
import { cutWav, deleteRecorderFile } from '../audio/wavCut';
import { recorderFaultCode } from '../diagnostics/recorderFaultModel';
import { noteExpected } from '../diagnostics/report';
import { getBlobStore } from '../sync/blobs';
import { getRecordingJournal, heldTakes, liveParts, recorderFileExists } from './recordingJournal';
import { waitingAt } from './recordingJournalModel';
import type { useTakeDelivery } from './useTakeDelivery';

/** Takes back what waits for the draft under `key`; one whose sound is gone stays in the journal. */
export function useWaitingTakes({ fail, work, deliver }: Pick<ReturnType<typeof useTakeDelivery>, 'fail' | 'work' | 'deliver'>) {
  return useCallback(async (key: string): Promise<void> => {
    const journal = getRecordingJournal();
    const all = await journal.all().catch((e: unknown) => { noteExpected('recording recovery', e); return []; });
    const waiting = waitingAt(all, key).filter((e) => !liveParts.has(e.id) && !heldTakes.has(e.id));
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
}
