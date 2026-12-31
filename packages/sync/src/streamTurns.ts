import type { EventStore } from './types';

/** Per store and stream, the sync, push, pull, refold or signing running now; the next waits for it. */
const TURNS = new WeakMap<EventStore, Map<string, Promise<unknown>>>();

/**
 * One stream's work on one store, one at a time, whoever asks: every `SyncClient` of the stream, and a
 * backup signing its work with no client open (`backupSign.ts`). Two at once would each write over what
 * the other read.
 */
export function inTurn<T>(store: EventStore, orgId: string, streamId: string, work: () => Promise<T>): Promise<T> {
  let byStream = TURNS.get(store);
  if (!byStream) TURNS.set(store, (byStream = new Map()));
  const key = `${orgId}/${streamId}`;
  const run = (byStream.get(key) ?? Promise.resolve()).then(work, work);
  byStream.set(key, run.catch(() => undefined));
  return run;
}
