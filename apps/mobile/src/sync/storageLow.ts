// Is this device almost out of room? The sync cloud, Ready for offline and the list of what takes the space all show the
// same mark then, so a person can follow it to what to remove
// (docs/decisions/2026-12-31-a-person-removes-offline-content-by-hand.md).
import { isTestBuild } from '../build/testBuild';
import { getBlobStore, type BlobStore } from './blobs';
import { LOW_STORAGE_BYTES } from './blobsModel';
import { onWake } from './wake';

/** How often the room is asked for while the app is open: other apps fill it too, and nothing says when. */
const ASK_MS = 60_000;

let free: number | null = null;
let store: BlobStore | null = null;
const listeners = new Set<() => void>();
let stop: (() => void) | null = null;

/** Free space, all of it; null where the device cannot say (a browser). A local test build may give one before the page loads. */
function freeNow(): number | null {
  const given = isTestBuild() ? (globalThis as { __langquestFreeBytes?: number }).__langquestFreeBytes : undefined;
  return given ?? store?.freeBytes() ?? null;
}

function ask(): void {
  const now = freeNow();
  // Told only when the mark comes or goes, or the size said beside it moves by a tenth of the limit.
  const said = (n: number | null) => (n === null || n >= LOW_STORAGE_BYTES ? null : Math.round(n / (LOW_STORAGE_BYTES / 10)));
  const moved = said(now) !== said(free);
  if (!moved) return;
  free = now;
  for (const l of [...listeners]) l();
}

/** Told when `storageLow` changes; the room is asked for while anyone listens. */
export function onStorageLow(l: () => void): () => void {
  listeners.add(l);
  if (!stop) {
    const timer = setInterval(ask, ASK_MS);
    const awake = onWake(ask);
    stop = () => { clearInterval(timer); awake(); };
    void getBlobStore().then((s) => { store = s; ask(); }).catch(() => undefined);
  }
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) { stop?.(); stop = null; }
  };
}

/** The free space when it is low, else null, as last asked. */
export function storageLow(): number | null {
  return free !== null && free < LOW_STORAGE_BYTES ? free : null;
}

/** Ask again now: offline content was just removed. */
export function askStorage(): void {
  ask();
}
