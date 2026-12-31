// A tap shows at once and its write lands a moment later, behind the other
// writes to the phone's database (a sync's page, a sweep of old rows), which
// can take seconds on a big language (packages/sync `SyncClient.saved`). The
// app's own restarts (the update line, a new app language) wait for those
// writes first, or the tap is gone after the restart (LAN-458).

/** What a restart waits for: a stream's client, whose `saved` ends once the writes queued so far have. */
export interface SavesWriter {
  saved(): Promise<void>;
}

/** How long a restart waits for the writes at most: a store that never answers must not hold the restart for good. */
export const SAVE_WAIT_MS = 5_000;

const writers = new Set<SavesWriter>();

/**
 * Wait for this stream's writes before a restart, while it is open. The returned stop keeps the stream in the list
 * until the writes it queued before it closed have landed: a language left just before the restart still keeps its tap.
 */
export function keepSaves(writer: SavesWriter): () => void {
  writers.add(writer);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    void writer.saved().catch(() => undefined).finally(() => writers.delete(writer));
  };
}

/** Wait until every open stream's writes queued so far have landed, or `limitMs`. Says which came first; never throws. */
export async function waitForSaves(limitMs: number = SAVE_WAIT_MS): Promise<'saved' | 'timeout'> {
  if (writers.size === 0) return 'saved';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), limitMs); });
  const all = Promise.all([...writers].map((w) => w.saved().catch(() => undefined))).then(() => 'saved' as const);
  try {
    return await Promise.race([all, late]);
  } finally {
    clearTimeout(timer);
  }
}

let tapsSaving = 0;

/**
 * Count a tap's write until it has landed or failed. Only the person's own writes: a stream's queue (`SyncClient.saving`)
 * also holds a sync's pages, and a tab with only those waiting closes with no question (LAN-681).
 */
export async function countTap<T>(write: Promise<T> | undefined): Promise<T | undefined> {
  tapsSaving += 1;
  try {
    return await write;
  } finally {
    tapsSaving -= 1;
  }
}

/** A tap the screen already shows is not on disk yet: closing the page now loses it. */
export function tapsAreSaving(): boolean {
  return tapsSaving > 0;
}
