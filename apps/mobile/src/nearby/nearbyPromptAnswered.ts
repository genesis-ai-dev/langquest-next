/**
 * A nearby permission prompt was answered (2026-12-08): each phone's ask says so as it returns
 * (nearbyPermissions.android.ts, nearbyPermissions.ios.ts), and the one sharing room reads the
 * permissions again (useNearbyWhileOpen.native.ts). Share nearby's page asks, but holds no radios on
 * a phone with no cover, and the room took neither Android's question (the background, which is not
 * leaving) nor an iPhone's (`inactive`) for a reason to read: an Android turned on offline showed
 * "Starting…" for good once it allowed nearby devices. A count, so a hook can follow it.
 */

let answered = 0;
const listeners = new Set<() => void>();

/** How many nearby prompts were answered this run. */
export function promptsAnswered(): number {
  return answered;
}

/** Be told when a nearby prompt is answered. Returns the unsubscribe. */
export function onPromptAnswered(hear: () => void): () => void {
  listeners.add(hear);
  return () => { listeners.delete(hear); };
}

/** A nearby prompt was answered, or failed: what is granted may have changed. */
export function promptAnswered(): void {
  answered += 1;
  for (const hear of [...listeners]) hear();
}
