import { NEARBY_RUN_START, nearbyRunReducer, type NearbyRunAction, type NearbyRunState } from './nearbyRunModel';

/**
 * What the one sharing room sees (useNearbyWhileOpen.native.ts), for everything that shows it: Share nearby's page, the
 * header's Share nearby button and Sync's row (docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md,
 * docs/decisions/2026-12-08-share-nearby-is-one-switch.md).
 * On a phone with no cover Share nearby runs no room of its own: its page shows this, and its Connect reaches the room
 * here (`sharingTap`). Who is in range and the session under way go as the room stops; what came across stays until
 * another language or person (`forgetSharingRun`), so the page does not empty each time the screen goes off. Also a
 * count the page reads again its teammates' lines on (`sharingNoted`): each session the room has finished noting, and
 * "Up to date".
 */

let run: NearbyRunState = NEARBY_RUN_START;
let noted = 0;
let tapper: ((tag: string) => void) | null = null;
const listeners = new Set<() => void>();

function tell(): void {
  for (const hear of [...listeners]) hear();
}

/** The room's reports, through the reducer Share nearby's own room uses; `stopped` as the room stops. */
export function sharingDid(action: NearbyRunAction | 'stopped'): void {
  const next = action === 'stopped'
    ? { ...NEARBY_RUN_START, sessions: run.sessions, farAhead: run.farAhead, clockOff: run.clockOff, newerAppNeeded: run.newerAppNeeded }
    : nearbyRunReducer(run, action);
  if (next === run) return;
  run = next;
  tell();
}

/** Another language or person: nothing of the last one's stays. */
export function forgetSharingRun(): void {
  if (run === NEARBY_RUN_START) return;
  run = NEARBY_RUN_START;
  tell();
}

export function sharingRunNow(): NearbyRunState {
  return run;
}

/** The room finished noting a session (`nearbyLast`), or said "Up to date": the page reads its lines again. */
export function sharingNoted(): void {
  noted += 1;
  tell();
}

export function sharingNotedNow(): number {
  return noted;
}

/** Be told each change. Returns the unsubscribe. */
export function onSharingRun(hear: () => void): () => void {
  listeners.add(hear);
  return () => { listeners.delete(hear); };
}

/** The running room's Connect, or null as it stops. */
export function sharingTapper(tap: ((tag: string) => void) | null): void {
  tapper = tap;
}

/**
 * Connect on "A teammate may be nearby", from Share nearby's page: the room connects to this one, or (`all`, an iPhone)
 * to every one it cannot get an echo from (Carl's answer 26). Its card, Connect, is on Share nearby while the switch is on.
 */
export function sharingTap(tag: string, all: boolean): void {
  tapper?.(tag);
  sharingDid({ t: 'tapped', tag, all });
}
