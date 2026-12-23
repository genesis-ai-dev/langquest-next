import { COPY_MOST_MS, COPY_QUIET_MS, copySoon } from '../src/backup/copySoonModel';
import { onSavedHere, tellSaves } from '../src/sync/savedHere';

/** When the copy on the memory card follows work just saved (src/backup/copySoonModel.ts, docs/backups.md). */

describe('the copy soon after a save', () => {
  const phone = { away: false, busy: false };
  let updates = 0;
  let soon: ReturnType<typeof copySoon>;
  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(phone, { away: false, busy: false });
    updates = 0;
    soon = copySoon({ update: () => { updates += 1; }, away: () => phone.away, busy: () => phone.busy });
  });
  afterEach(() => { soon.stop(); vi.useRealTimers(); });

  it('is made once a while has passed with nothing more saved, so a passage\'s parts go together', () => {
    soon.saved();
    vi.advanceTimersByTime(COPY_QUIET_MS - 1);
    soon.saved();
    vi.advanceTimersByTime(COPY_QUIET_MS - 1);
    expect(updates).toBe(0);
    vi.advanceTimersByTime(1);
    expect(updates).toBe(1);
    vi.advanceTimersByTime(COPY_MOST_MS * 2);
    expect(updates).toBe(1);
  });

  it('waits no longer than the most it may while work goes on, each time', () => {
    for (let at = 0; at < COPY_MOST_MS * 2; at += 5_000) { soon.saved(); vi.advanceTimersByTime(5_000); }
    expect(updates).toBe(2);
  });

  it('never runs with the microphone open: it waits until the recording is saved', () => {
    phone.busy = true;
    soon.saved();
    vi.advanceTimersByTime(COPY_MOST_MS * 3);
    expect(updates).toBe(0);
    phone.busy = false;
    vi.advanceTimersByTime(5_000);
    expect(updates).toBe(1);
  });

  it('is made at once when the app has left the screen, where timers stop, though a recording is still being saved', () => {
    Object.assign(phone, { away: true, busy: true });
    soon.saved();
    expect(updates).toBe(1);
  });

  it('is not made once it was stopped, as when the person signs out', () => {
    soon.saved();
    soon.stop();
    vi.advanceTimersByTime(COPY_MOST_MS);
    expect(updates).toBe(0);
  });
});

describe('word that work was saved', () => {
  it('comes as a language opens with work waiting and each time more waits, never as it is sent', () => {
    let pending = 2;
    let look = () => undefined as void;
    let told = 0;
    const off = onSavedHere(() => { told += 1; });
    const stop = tellSaves({ get: () => ({ pending }), subscribe: (heard) => { look = heard; return () => { look = () => undefined; }; } });
    const now = (count: number) => { pending = count; look(); return told; };
    expect(told).toBe(1);
    expect([now(2), now(3), now(0), now(1)]).toEqual([1, 2, 2, 3]);
    off();
    expect(now(5)).toBe(3);
    stop();
  });

  it('does not come from a language opened with nothing waiting', () => {
    let told = 0;
    const off = onSavedHere(() => { told += 1; });
    tellSaves({ get: () => ({ pending: 0 }), subscribe: () => () => undefined })();
    off();
    expect(told).toBe(0);
  });
});
