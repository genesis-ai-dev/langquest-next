/**
 * Whether a screen of this size (dp) is a phone's, held to portrait
 * (orientation.ts, decisions.md 55): its short side is under 600dp,
 * Android's own phone/tablet line. A folding phone's cover screen is; its
 * open screen is not.
 */
export function holdsPortrait(width: number, height: number): boolean {
  return Math.min(width, height) < 600;
}

/**
 * The fixed code a failed portrait lock is reported with (orientation.ts).
 *
 * Expo's Android errors take their code from the exception's class name,
 * and the store build's R8 renames those classes, so the native code is a
 * meaningless one like `ERR_DF1` (LAN-360). This says instead which of the
 * two ways the lock can fail it was, and in which app state:
 *
 * - `no_activity`: the module found no current activity to lock (Expo's
 *   "The current activity is no longer available"), as when the app's
 *   code starts before or after its window is on the screen.
 * - `refused`: the activity was there and Android refused the request.
 *
 * The message is only tested against those fixed words, never recorded.
 * Pure, so it is tested without a phone (test/orientationModel.test.ts).
 */
export function lockFailureCode(error: unknown, appState: string | null | undefined): string {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const how = /activity/i.test(message) ? 'no_activity' : 'refused';
  const state = appState && /^[a-z]{1,12}$/.test(appState) ? appState : 'unknown';
  return `lock_${how}_${state}`;
}
