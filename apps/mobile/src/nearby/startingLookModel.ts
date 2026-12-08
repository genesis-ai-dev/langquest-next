import type { OpenHeld } from './openWaitModel';

/**
 * What Share nearby's "Starting…" says (docs/decisions/2026-12-08-a-spinner-is-for-a-wait-that-ends.md). A spinner
 * says the wait will end soon, so one that turns for minutes reads as a phone that hung: Carl's Android showed
 * "Starting…" for good while the sharing room waited for a permission it had missed (2026-12-08). A start gives up
 * after `NEARBY_START_MS`, and a room that failed rests `NEARBY_OPEN_REST_MS` before it tries again: "Starting…" still
 * up after `NEARBY_SLOW_START_MS` says it is slow, or that the room rests and tries again where it does (`OpenHeld`
 * `rest`, as the room's wait record names it).
 */

/**
 * A whole start (`NEARBY_START_MS`, 20 s) and five seconds more: past it, "Starting…" says it is slow. A number of its
 * own, since importing nearbyRunModel.ts put all of it in the web's Share nearby chunk (10 KB); its test holds it
 * between a start and a start and a rest.
 */
export const NEARBY_SLOW_START_MS = 25_000;

export type StartingLook = 'starting' | 'slow' | 'retrying';

export const STARTING_WORDS = {
  starting: 'nearby.starting',
  slow: 'nearby.startingSlow',
  retrying: 'nearby.startingRetry'
} as const satisfies Record<StartingLook, string>;

export interface StartingFacts {
  /** When the page began to say "Starting…"; null where it does not. */
  since: number | null;
  now: number;
  /** What holds the sharing room, as it says (`openHeldOf`); null where it says nothing. */
  held: readonly OpenHeld[] | null;
}

export function startingLookOf(f: StartingFacts): StartingLook {
  if (f.since === null || f.now - f.since < NEARBY_SLOW_START_MS) return 'starting';
  return f.held?.includes('rest') ? 'retrying' : 'slow';
}
