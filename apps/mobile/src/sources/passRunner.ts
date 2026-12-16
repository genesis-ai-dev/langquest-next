// Runs the sources' pass (offline.ts `pass`) for useSourceOffline.ts: one at a time, again at once while a pass
// leaves files for the next, and again a little later when a dropped connection cut one short.
import type { PassLeft } from './offline';

/**
 * How long after a pass that a dropped connection cut short the next one runs. A pass also runs when the record,
 * the kept passages or the connection change, but on a quiet language, with the phone still called online, nothing
 * may change: a book's download then waited with nothing moving (Acts, 2026-12-02). Soon enough that the download
 * goes on by itself, seldom enough that a dead link is not asked every few seconds.
 */
export const RETRY_AFTER_MS = 30_000;

export interface PassRunner {
  /** Run a pass now, or once the one under way ends. */
  run(): void;
  /** Forget a pass waiting to run later, as when the app's root goes. */
  stop(): void;
}

/** `pass` should not throw: its caller notes what went wrong and answers `done`. One that throws ends the run. */
export function passRunner(pass: () => Promise<PassLeft>): PassRunner {
  let running = false;
  let again = false;
  let later: ReturnType<typeof setTimeout> | null = null;
  const run = (): void => {
    if (running) { again = true; return; }
    running = true;
    void (async () => {
      let left: PassLeft = 'done';
      try {
        do {
          again = false;
          left = await pass();
          if (left === 'more') again = true;
        } while (again);
      } finally {
        // In the same turn as the last look at `again`, so a run asked for meanwhile is never lost.
        running = false;
      }
      if (left === 'later' && !later) later = setTimeout(() => { later = null; run(); }, RETRY_AFTER_MS);
    })();
  };
  return {
    run,
    stop: () => {
      if (later) clearTimeout(later);
      later = null;
    }
  };
}
