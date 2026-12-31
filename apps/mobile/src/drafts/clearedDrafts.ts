// A draft that is finished or thrown away can have more on this phone than
// itself: a voice note whose save failed waits in the recording journal
// (recording/recordingJournal.ts). What keeps it says so here, because
// drafts/ imports none of the folders that use it (decision 105).
import { noteExpected } from '../diagnostics/report';

const listeners = new Set<(key: string) => Promise<void>>();

/** Register what goes with a draft; returns how to stop. */
export function onDraftCleared(forget: (key: string) => Promise<void>): () => void {
  listeners.add(forget);
  return () => { listeners.delete(forget); };
}

/** Let go of everything kept for this draft. Never throws: the draft itself is gone already. */
export async function draftCleared(key: string): Promise<void> {
  await Promise.all([...listeners].map((forget) => forget(key).catch((e: unknown) => noteExpected('draft: clear', e, 'more'))));
}
