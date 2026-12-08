import { cardsAfterEnded, cardsAfterHeard, NO_CARDS_STATE, type CardsState, type TapNeed } from './nearbyCardsModel';
import type { SessionReportLike } from './nearbyRunModel';
import type { QuietLine } from './quietUntilModel';

/**
 * What Share nearby's cards are worked out from (`nearbyCardsModel`, docs/decisions/2026-12-08-share-nearby-is-one-switch.md),
 * as the one sharing room hears it (useNearbyWhileOpen.native.ts): what each session left waiting with whom and when each
 * teammate was last in range, the window's line for each teammate, and an iPhone's answer to Local Network. In memory
 * only, for the open language; another language or person forgets it (`forgetCards`), as what the room saw is.
 */

/** An iPhone's answer to Local Network, as its short browse heard it when the switch was turned on (`askLocalNetwork`). */
export type LocalNet = 'granted' | 'denied' | 'unknown';

export interface CardsNow {
  state: CardsState;
  quiet: ReadonlyMap<string, QuietLine> | null;
  localNet: LocalNet | null;
}

let now: CardsNow = { state: NO_CARDS_STATE, quiet: null, localNet: null };
const listeners = new Set<() => void>();

function set(next: CardsNow): void {
  if (next.state === now.state && next.quiet === now.quiet && next.localNet === now.localNet) return;
  now = next;
  for (const hear of [...listeners]) hear();
}

export function cardsNow(): CardsNow {
  return now;
}

export function onCards(hear: () => void): () => void {
  listeners.add(hear);
  return () => { listeners.delete(hear); };
}

/** A session ended: what it left waiting. */
export function cardsSessionEnded(r: Pick<SessionReportLike, 'peer' | 'workDone'> & { files: { waiting?: { mine: number; theirs: number; tap: TapNeed } } }, at = Date.now()): void {
  set({ ...now, state: cardsAfterEnded(now.state, r, at) });
}

/** Who the room hears in range now, by install key. */
export function cardsHeard(keys: readonly string[], at = Date.now()): void {
  set({ ...now, state: cardsAfterHeard(now.state, keys, at) });
}

/** The window's line for each teammate, read again after each session and as the room starts. */
export function cardsQuiet(lines: ReadonlyMap<string, QuietLine> | null): void {
  set({ ...now, quiet: lines });
}

/** An iPhone's answer to Local Network, as last heard. */
export function cardsLocalNet(answer: LocalNet | null): void {
  set({ ...now, localNet: answer });
}

/** Another language or person: nothing of the last one's stays, but the phone's own answer to Local Network. */
export function forgetCards(): void {
  set({ state: NO_CARDS_STATE, quiet: null, localNet: now.localNet });
}
