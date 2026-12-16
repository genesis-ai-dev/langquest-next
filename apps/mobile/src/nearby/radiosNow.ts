/**
 * Whether this phone's nearby radios are finding now, for the header's Share nearby button
 * (docs/decisions/2026-11-30-share-nearby-in-every-header.md): filled while they find, pale while they rest. Whichever
 * room holds the radios says it (`NearbyRoom`'s `radios` event): the quiet one while LangQuest is open, or Share
 * nearby's own while its screen is open. Only one holds them at a time (`nearbyOwner`), and each says off as it stops,
 * so the last word is the radios' state.
 */

let on = false;
const listeners = new Set<() => void>();

/** A room's `radios` event. */
export function radiosReported(next: boolean): void {
  if (on === next) return;
  on = next;
  for (const hear of [...listeners]) hear();
}

export function radiosOnNow(): boolean {
  return on;
}

/** Be told each change. Returns the unsubscribe. */
export function onRadios(hear: () => void): () => void {
  listeners.add(hear);
  return () => { listeners.delete(hear); };
}
