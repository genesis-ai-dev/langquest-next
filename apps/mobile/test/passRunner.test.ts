import type { PassLeft } from '../src/sources/offline';
import { passRunner, RETRY_AFTER_MS } from '../src/sources/passRunner';

/**
 * How the sources' pass is run (src/sources/passRunner.ts, for useSourceOffline.ts): one at a time, again at once
 * while it leaves files for the next, and again a little later when a dropped connection cut it short. On
 * 2026-12-02 a pass cut short on a quiet language waited for a change that never came, and a book's download stood
 * at "18 of 28 reference audio" with nothing moving.
 */

/** A pass answering each of `results` in turn, then `done`; each waits for `gate` when one is given. */
function passes(results: PassLeft[], gate?: () => Promise<void>) {
  let n = 0;
  const pass = vi.fn(async (): Promise<PassLeft> => {
    if (gate) await gate();
    return results[n++] ?? 'done';
  });
  return pass;
}

afterEach(() => vi.useRealTimers());

describe('the sources pass runner', () => {
  it('runs again at once while a pass leaves files for the next, then stops', async () => {
    const pass = passes(['more', 'more', 'done']);
    passRunner(pass).run();
    await vi.waitFor(() => expect(pass).toHaveBeenCalledTimes(3));
    await new Promise((r) => setTimeout(r, 0));
    expect(pass).toHaveBeenCalledTimes(3);
  });

  it('a pass a dropped connection cut short runs again a little later by itself, with nothing else changing', async () => {
    vi.useFakeTimers();
    const pass = passes(['later', 'later', 'done']);
    passRunner(pass).run();
    await vi.advanceTimersByTimeAsync(0);
    expect(pass).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS - 1);
    expect(pass).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(pass).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
    expect(pass).toHaveBeenCalledTimes(3);
    // Done: nothing more is asked.
    await vi.advanceTimersByTimeAsync(10 * RETRY_AFTER_MS);
    expect(pass).toHaveBeenCalledTimes(3);
  });

  it('runs asked for while a pass is under way make one pass after it, never two at once', async () => {
    let open = () => {};
    let running = 0;
    let most = 0;
    const pass = passes([], async () => {
      running++;
      most = Math.max(most, running);
      await new Promise<void>((r) => { open = r; });
      running--;
    });
    const runner = passRunner(pass);
    runner.run();
    runner.run();
    runner.run();
    expect(pass).toHaveBeenCalledTimes(1);
    open();
    await vi.waitFor(() => expect(pass).toHaveBeenCalledTimes(2));
    open();
    await new Promise((r) => setTimeout(r, 0));
    expect(pass).toHaveBeenCalledTimes(2);
    expect(most).toBe(1);
  });

  it('stop forgets a pass waiting to run later', async () => {
    vi.useFakeTimers();
    const pass = passes(['later']);
    const runner = passRunner(pass);
    runner.run();
    await vi.advanceTimersByTimeAsync(0);
    runner.stop();
    await vi.advanceTimersByTimeAsync(10 * RETRY_AFTER_MS);
    expect(pass).toHaveBeenCalledTimes(1);
  });
});
