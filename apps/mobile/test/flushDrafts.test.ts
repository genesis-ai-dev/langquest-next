// Why: before the app restarts for an update (UpdateBanner.tsx, UpdateBanner.web.tsx) and when it goes to the
// background (shell/useKeepOpenPage.ts), every draft still waiting its moment is written at once (useDraft.ts,
// useKeptForm.ts). Nothing tested that step, so one that stopped early, or one draft that could not be written,
// would lose a reviewer's last words at the restart and no check would see it (LAN-505). The UI test REV-074 does
// the same through the review screen and the update line.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushDrafts, onFlush } from '../src/drafts/flushDrafts';

const noted: [string, string | undefined][] = [];
vi.mock('../src/diagnostics/report', () => ({
  reportError: () => 'E-TEST01',
  noteExpected: (where: string, _e: unknown, code?: string) => { noted.push([where, code]); }
}));

const stops: (() => void)[] = [];
/** A writer registered for this test only. */
function writer(write: () => Promise<void>): () => void {
  const stop = onFlush(write);
  stops.push(stop);
  return stop;
}

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  noted.length = 0;
});

describe('writing every draft that waits', () => {
  it('resolves at once when nothing waits', async () => {
    await expect(flushDrafts()).resolves.toBeUndefined();
    expect(noted).toEqual([]);
  });

  it('writes each draft that waits, and resolves only once each is written', async () => {
    const written: string[] = [];
    let finish: () => void = () => {};
    writer(async () => { written.push('note'); });
    writer(() => new Promise<void>((done) => { finish = () => { written.push('review'); done(); }; }));
    let over = false;
    const flushed = flushDrafts().then(() => { over = true; });
    await Promise.resolve();
    expect(written).toEqual(['note']);
    expect(over).toBe(false);
    finish();
    await flushed;
    expect(written).toEqual(['note', 'review']);
  });

  it('writes the others when one cannot be written, notes that one, and never throws', async () => {
    const written: string[] = [];
    writer(async () => { written.push('before'); });
    writer(async () => { throw new Error('disk full'); });
    writer(async () => { written.push('after'); });
    await expect(flushDrafts()).resolves.toBeUndefined();
    expect(written.sort()).toEqual(['after', 'before']);
    expect(noted).toEqual([['draft: flush', 'write']]);
  });

  it('writes again what is still open at a second restart, and nothing of a screen that was left', async () => {
    const written: string[] = [];
    writer(async () => { written.push('open'); });
    const leave = writer(async () => { written.push('left'); });
    leave();
    await flushDrafts();
    await flushDrafts();
    expect(written).toEqual(['open', 'open']);
  });
});
