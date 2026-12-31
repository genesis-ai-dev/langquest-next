import { runAfter, runEndsOnline, runOver, runStarted, runUntil, type ShareCardKind, type ShareRun, type ShareRunHeard } from './shareRunModel';

/**
 * The share a person tapped for on this phone now (`shareRunModel`), or null: started by a card's button on Share nearby,
 * and off by itself once it is over (`runOver`), checked at its time, as the shared room ticks and as LangQuest comes
 * back to the front (useNearbyWhileOpen). In memory only, for the whole app: closing LangQuest ends it, and so does a
 * cover, another person signing in or the switch turned off (shell/NearbyWhileOpen.native.tsx). Its room runs only where
 * the organization has `nearby` and the switch is on (docs/decisions/2026-12-08-share-nearby-is-one-switch.md).
 */

let run: ShareRun | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: ShareRun | null): void {
  if (next === run) return;
  run = next;
  if (timer) clearTimeout(timer);
  timer = null;
  // Checked again at its time; a session under way is checked as it ends.
  if (next && !next.sharing) timer = setTimeout(() => checkShareRun(), Math.max(0, runUntil(next) - Date.now()) + 50);
  for (const hear of [...listeners]) hear();
}

/** The share under way now, or null. The same object until it changes. */
export function shareRunNow(): ShareRun | null {
  return run;
}

/** Be told each change. Returns the unsubscribe. */
export function onShareRun(hear: () => void): () => void {
  listeners.add(hear);
  return () => { listeners.delete(hear); };
}

/**
 * A card's button: a share for these teammates from now. One under way takes them in too, and starts its time again, so a
 * second card never cuts the first.
 */
export function startShareRun(card: ShareCardKind, keys: readonly string[], now = Date.now()): void {
  set(run ? { ...runStarted(card, [...run.keys, ...keys], now), sharing: run.sharing, done: run.done.filter((k) => !keys.includes(k)) } : runStarted(card, keys, now));
}

/** Ends the share under way: the switch turned off, a cover, another person. */
export function endShareRun(): void {
  set(null);
}

/** Ends the share once the phone has internet and no session is under way (`runEndsOnline`). */
export function shareRunOnline(offline: boolean): void {
  if (runEndsOnline(run, { offline })) set(null);
}

/** What the room says: a session begun or ended, "Up to date", or the room stopped. Nothing without a share. */
export function shareRunHeard(e: ShareRunHeard, now = Date.now()): void {
  if (run) set(runAfter(run, e, now));
  checkShareRun(now);
}

/** Ends a share that is over now. */
export function checkShareRun(now = Date.now()): void {
  if (runOver(run, now)) set(null);
}
