// Android's Back on a sheet with the keyboard up (kit's Sheet, keyboardBack.ts): on Android 16
// a Back that comes as a key (TalkBack's Back, Maestro's hideKeyboard) hid the keyboard and
// closed the sheet, and what was typed in it was lost.
import { describe, expect, it } from 'vitest';
import { backPutsKeyboardAway, KEYBOARD_BACK_GRACE_MS } from '../src/ui/keyboardBackModel';

describe("Android's Back on a sheet, keyboard first", () => {
  const NOW = 10_000;

  it('only puts the keyboard away while it is up', () => {
    expect(backPutsKeyboardAway({ visible: true, hidAt: null }, NOW)).toBe(true);
  });

  it('only puts the keyboard away when it went just before the Back reached the sheet', () => {
    expect(backPutsKeyboardAway({ visible: false, hidAt: NOW - 50 }, NOW)).toBe(true);
    expect(backPutsKeyboardAway({ visible: false, hidAt: NOW - KEYBOARD_BACK_GRACE_MS + 1 }, NOW)).toBe(true);
  });

  it('goes back once the keyboard has been gone a while, or never showed', () => {
    expect(backPutsKeyboardAway({ visible: false, hidAt: NOW - KEYBOARD_BACK_GRACE_MS }, NOW)).toBe(false);
    expect(backPutsKeyboardAway({ visible: false, hidAt: null }, NOW)).toBe(false);
  });
});
