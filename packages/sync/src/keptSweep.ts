import type { EventStore } from './types';

/**
 * Rows a sweep step deletes in one write. A big language holds 66,000 rows and more, and a write that
 * deleted them all at once held the language's open, and every other save on the phone, for seconds
 * (LAN-385). 500 at a time is a short write that other saves wait behind for a moment only.
 */
export const SWEEP_ROWS = 500;

/** The pause between two steps, so the phone's own saves go first. */
export const SWEEP_PAUSE_MS = 100;

interface Sweep { again: boolean; done: Promise<number> }

/** One sweep per store, whichever language starts it. */
const sweeps = new WeakMap<EventStore, Sweep>();

/**
 * Delete the rows a `clear` or `replaceFrom` hid (`EventStore.sweepKept`), `rows` a write, with a pause
 * between writes, until none are left. Hidden rows stay through a restart, so each language's open
 * starts it again and it goes on where it stopped. A sweep already running takes the call, and runs
 * once more when it would have ended. Answers how many rows it deleted.
 */
export function sweepHiddenRows(store: EventStore, o: { rows?: number; pauseMs?: number } = {}): Promise<number> {
  const running = sweeps.get(store);
  if (running) {
    running.again = true;
    return running.done;
  }
  const sweep: Sweep = { again: false, done: Promise.resolve(0) };
  sweep.done = (async () => {
    let swept = 0;
    try {
      for (;;) {
        sweep.again = false;
        const n = await store.sweepKept(o.rows ?? SWEEP_ROWS);
        swept += n;
        if (n === 0 && !sweep.again) return swept;
        await new Promise((resolve) => setTimeout(resolve, o.pauseMs ?? SWEEP_PAUSE_MS));
      }
    } finally {
      sweeps.delete(store);
    }
  })();
  sweeps.set(store, sweep);
  return sweep.done;
}
