/**
 * When the copy on the memory card follows work just saved (docs/backups.md): once nothing more was
 * saved for a while, or after the longest it waits while work goes on; never with the microphone open.
 * It used to follow only as the app left the screen, and an app swiped away at once was closed before
 * the copy was written. Pure but for its timer.
 */

/** Quiet after a save: long enough for a passage's parts to go together, since each update writes the card. */
export const COPY_QUIET_MS = 15_000;
/** The longest saved work waits while more is saved. */
export const COPY_MOST_MS = 60_000;
/** How soon a recorder is asked again whether it is done. */
const BUSY_MS = 5_000;

export interface CopySoon {
  /** Work was saved on this phone. */
  saved(): void;
  stop(): void;
}

export function copySoon(o: { update: () => void; away: () => boolean; busy: () => boolean }): CopySoon {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let since: number | null = null;
  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const run = () => {
    stop();
    if (!o.away() && o.busy()) { timer = setTimeout(run, BUSY_MS); return; }
    since = null;
    o.update();
  };
  return {
    saved() {
      // Android stops timers once the app has left the screen, and a recording may still be saving then: at once.
      if (o.away()) { run(); return; }
      const now = Date.now();
      since ??= now;
      stop();
      timer = setTimeout(run, Math.max(0, Math.min(COPY_QUIET_MS, since + COPY_MOST_MS - now)));
    },
    stop
  };
}
