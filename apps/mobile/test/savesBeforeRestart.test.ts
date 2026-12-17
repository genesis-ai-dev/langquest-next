import { keepSaves, waitForSaves } from '../src/storage/savesBeforeRestart';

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
