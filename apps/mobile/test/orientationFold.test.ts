/**
 * A folding Android phone and the portrait lock (orientation.ts, decision 55): a phone is held to
 * portrait while its screen is a phone's (short side under 600dp), and turns as a tablet when it opens
 * to a tablet's screen. Google Play's adaptive quality rules (from April 2027) want the open screen
 * filled and free to turn; on Android 15 and older a lock asked for while folded stays after unfolding.
 *
 * The app's own start code runs here; only React Native's screen and the native lock are stand-ins
 * (the lock is handed in, as vi.mock does not reach the `require` that loads it on a phone).
 * No foldable runs in the phone flows, so this is the only check of a fold.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({
  screen: { width: 360, height: 800 },
  listeners: [] as ((e: { screen: { width: number; height: number } }) => void)[],
  calls: [] as string[]
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: { currentState: 'active' },
  Dimensions: {
    get: () => phone.screen,
    addEventListener: (type: string, listener: (e: { screen: { width: number; height: number } }) => void) => {
      if (type === 'change') phone.listeners.push(listener);
      return { remove: () => { phone.listeners = phone.listeners.filter((l) => l !== listener); } };
    }
  }
}));

/** The native lock, as expo-screen-orientation's Android module answers. */
const screenOrientation = {
  OrientationLock: { PORTRAIT_UP: 'PORTRAIT_UP' },
  lockAsync: (lock: string) => { phone.calls.push(`lock ${lock}`); return Promise.resolve(); },
  unlockAsync: () => { phone.calls.push('unlock'); return Promise.resolve(); }
};

vi.mock('../src/diagnostics/report', () => ({ reportError: (where: string) => { phone.calls.push(`error ${where}`); } }));

/** The phone folds, unfolds or turns: the screen takes the new size, and React Native says so. */
function screenBecomes(width: number, height: number): void {
  phone.screen = { width, height };
  for (const listener of [...phone.listeners]) listener({ screen: phone.screen });
}

async function start(): Promise<void> {
  vi.resetModules();
  const { lockPhonesToPortrait } = await import('../src/shell/orientation');
  lockPhonesToPortrait(() => screenOrientation as never);
}

beforeEach(() => {
  phone.screen = { width: 360, height: 800 };
  phone.listeners = [];
  phone.calls = [];
});

describe('a folding phone (Google Play adaptive quality)', () => {
  it('holds the folded phone to portrait, and frees the open screen to turn', async () => {
    phone.screen = { width: 374, height: 884 }; // folded: the cover screen, a phone's
    await start();
    expect(phone.calls).toEqual(['lock PORTRAIT_UP']);

    screenBecomes(884, 820); // unfolded: the inner screen, a tablet's
    expect(phone.calls).toEqual(['lock PORTRAIT_UP', 'unlock']);
  });

  it('holds the phone to portrait again when it folds', async () => {
    phone.screen = { width: 374, height: 884 };
    await start();
    screenBecomes(884, 820);
    screenBecomes(374, 884);
    expect(phone.calls).toEqual(['lock PORTRAIT_UP', 'unlock', 'lock PORTRAIT_UP']);
  });

  it('holds a phone opened unfolded to portrait when it folds', async () => {
    phone.screen = { width: 884, height: 820 };
    await start();
    expect(phone.calls).toEqual([]);
    screenBecomes(374, 884);
    expect(phone.calls).toEqual(['lock PORTRAIT_UP']);
  });

  it('asks nothing again when a screen turns but stays a phone or a tablet', async () => {
    await start();
    screenBecomes(800, 360);
    screenBecomes(360, 800);
    expect(phone.calls).toEqual(['lock PORTRAIT_UP']);

    phone.calls = [];
    phone.listeners = []; // a new install, on a tablet
    phone.screen = { width: 800, height: 1280 };
    await start();
    screenBecomes(1280, 800);
    screenBecomes(800, 1280);
    expect(phone.calls).toEqual([]);
  });
});
