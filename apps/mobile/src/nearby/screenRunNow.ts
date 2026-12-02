import { NEARBY_RUN_START, type NearbyRunState } from './nearbyRunModel';

/**
 * What Share nearby's own room sees while its screen is open (useNearby), for the header's Share nearby button and the
 * switch's line (docs/decisions/2026-11-30-share-nearby-in-every-header.md): a green dot while it shares with a
 * teammate. The quiet room keeps its own (`useQuietRun`), and the one that runs is shown (`runShownOf`). The start
 * state while the screen is closed.
 */

let run: NearbyRunState = NEARBY_RUN_START;
const listeners = new Set<() => void>();

/** The screen's run, as each change makes it; `NEARBY_RUN_START` as the screen closes. */
export function screenRunReported(next: NearbyRunState): void {
  if (run === next) return;
  run = next;
  for (const hear of [...listeners]) hear();
}

export function screenRunNow(): NearbyRunState {
  return run;
}

/** Be told each change. Returns the unsubscribe. */
export function onScreenRun(hear: () => void): () => void {
  listeners.add(hear);
  return () => { listeners.delete(hear); };
}
