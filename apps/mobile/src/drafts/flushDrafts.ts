// Drafts write a moment after each change (useDraft.ts, useKeptAnswers.ts).
// Before the app restarts itself for an update, every draft still waiting to
// be written is written now, so a change made just before the tap is kept.
import { noteExpected } from '../diagnostics/report';

const pending = new Set<() => Promise<void>>();

/** Register how to write what is waiting; returns how to stop. */
export function onFlush(write: () => Promise<void>): () => void {
  pending.add(write);
  return () => { pending.delete(write); };
}

/** Write every draft still waiting. Never throws: a draft that cannot be written is noted, and the restart goes on. */
export async function flushDrafts(): Promise<void> {
  await Promise.all([...pending].map((write) => write().catch((e: unknown) => noteExpected('draft: flush', e, 'write'))));
}
