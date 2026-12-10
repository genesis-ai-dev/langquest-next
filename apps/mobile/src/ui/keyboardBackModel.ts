/**
 * How long after the keyboard has gone a Back on a sheet still counts as the
 * one that put it away (sheetBack in keyboardBack.ts). On the Android 16
 * emulator the sheet heard the Back while the keyboard still counted as up,
 * every time (2026-12-09); with animations off, or a Back key held longer
 * than the keyboard takes to go, its "gone" could come first.
 */
export const KEYBOARD_BACK_GRACE_MS = 400;

/**
 * Whether Android's Back on a sheet only puts the keyboard away: while the
 * keyboard is up, or for a moment after it went. Android's own rule is that
 * Back with the keyboard up closes the keyboard and nothing else; on
 * Android 16 a Back that comes as a key (TalkBack's Back, a phone's Back
 * key) closed the keyboard and reached the sheet as well, which closed it
 * and lost what was typed.
 */
export function backPutsKeyboardAway(keyboard: { visible: boolean; hidAt: number | null }, now: number): boolean {
  return keyboard.visible || (keyboard.hidAt !== null && now - keyboard.hidAt < KEYBOARD_BACK_GRACE_MS);
}
