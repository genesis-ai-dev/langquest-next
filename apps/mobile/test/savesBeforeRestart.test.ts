import { countTap, keepSaves, tapsAreSaving, waitForSaves } from '../src/storage/savesBeforeRestart';

/**
 * The app's own restarts wait for the writes of taps the screens already show (LAN-458). Why these tests: the wait
 * must end when the writes land, and never hold a restart for good when the store does not answer.
 */
describe('waitForSaves: a restart waits for the writes queued before it', () => {
  it('answers at once with no open stream', async () => {
    expect(await waitForSaves(10)).toBe('saved');
  });

  it('waits for each open stream, and gives up at the limit', async () => {
    let release!: () => void;
    const landed = new Promise<void>((r) => { release = r; });
    const slow = { saved: () => landed };
    const stop = keepSaves(slow);
    expect(await waitForSaves(20)).toBe('timeout');
    const again = waitForSaves(60_000);
    release();
    expect(await again).toBe('saved');
    stop();
  });

  it('a write that failed does not hold the restart', async () => {
    const stop = keepSaves({ saved: () => Promise.reject(new Error('disk full')) });
    expect(await waitForSaves(60_000)).toBe('saved');
    stop();
    await new Promise((r) => setTimeout(r, 0));
    expect(await waitForSaves(0)).toBe('saved');
  });
});

/** Closing a browser tab asks first while a tap is not on disk yet (LAN-681): it is counted until its write ends either way. */
describe('tapsAreSaving: closing the page now would lose a tap', () => {
  it('says so until every tap has landed or failed', async () => {
    expect(tapsAreSaving()).toBe(false);
    let land!: () => void;
    let fail!: (e: Error) => void;
    const first = countTap(new Promise<void>((r) => { land = r; }));
    const second = countTap(new Promise<void>((_, r) => { fail = r; }));
    expect(tapsAreSaving()).toBe(true);
    land();
    await first;
    expect(tapsAreSaving()).toBe(true);
    fail(new Error('disk full'));
    await expect(second).rejects.toThrow('disk full');
    expect(tapsAreSaving()).toBe(false);
  });
});
