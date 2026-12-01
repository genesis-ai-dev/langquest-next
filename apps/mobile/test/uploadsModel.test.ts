import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addCatalog, showLanguage } from '../src/i18n';
import { barState, dayKind, sentDays, waitingCounts, waitingRowWords, waitingRows, waitingWords } from '../src/sync/uploadsModel';

const uploads = new Map([['u2', { waiting: 2, of: 9 }], ['u1', { waiting: 1, of: 1 }]]);

describe('what waits to upload', () => {
  it('counts recordings by passage and changes from both streams', () => {
    expect(waitingCounts({ uploads, pending: 3, orgPending: 1 })).toEqual({ recordings: 3, changes: 4 });
  });

  it('shows the bar while anything waits, "all uploaded" just after, then nothing', () => {
    expect(barState({ recordings: 0, changes: 2 }, true, false)).toEqual({ kind: 'waiting', counts: { recordings: 0, changes: 2 }, offline: true });
    expect(barState({ recordings: 0, changes: 0 }, false, true)).toEqual({ kind: 'done' });
    expect(barState({ recordings: 0, changes: 0 }, false, false)).toBeNull();
  });

  it('names recordings and changes both when both wait, so the words add up to the sync icon\'s number', () => {
    expect(waitingWords({ recordings: 1, changes: 0 })).toBe('1 recording waiting to upload');
    expect(waitingWords({ recordings: 0, changes: 6 })).toBe('6 changes waiting to upload');
    // The field case: one recording made offline, and the six changes recording and publishing it made (icon: 7).
    expect(waitingWords({ recordings: 1, changes: 6 })).toBe('1 recording and 6 changes waiting to upload');
    expect(waitingWords({ recordings: 3, changes: 1 })).toBe('3 recordings and 1 change waiting to upload');
    expect(waitingWords({ recordings: 1200, changes: 2 })).toBe('1,200 recordings and 2 changes waiting to upload');
  });

  it('says both in another language with each count in its own plural form', () => {
    addCatalog('ar', JSON.parse(readFileSync(join(__dirname, '../src/i18n/ar.json'), 'utf8')) as Record<string, unknown>);
    showLanguage('ar');
    try {
      // Arabic's dual for the changes, and its own form for the recording.
      expect(waitingWords({ recordings: 1, changes: 2 })).toBe('تسجيل واحد وتغييران بانتظار الرفع');
    } finally {
      showLanguage('en');
    }
  });

  it('gives a passage\'s row its recordings and its changes, both when both wait', () => {
    expect(waitingRowWords({ unitId: 'u1', recordings: { waiting: 1, of: 1 }, changes: 6 })).toBe('0 of 1 recording uploaded · 6 changes waiting');
    expect(waitingRowWords({ unitId: 'u1', recordings: { waiting: 2, of: 9 }, changes: 0 })).toBe('7 of 9 recordings uploaded');
    expect(waitingRowWords({ unitId: null, recordings: null, changes: 1 })).toBe('1 change waiting');
  });

  it('lists passages in the language order, with changes about no passage last', () => {
    const order = (id: string) => ({ u1: 'a', u2: 'b', u3: 'c' })[id] ?? id;
    const rows = waitingRows(uploads, ['u3', null, 'u2', 'u2'], order);
    expect(rows.map((r) => [r.unitId, r.recordings?.waiting ?? 0, r.changes])).toEqual([['u1', 1, 0], ['u2', 2, 2], ['u3', 0, 1], [null, 0, 1]]);
  });
});

describe('what went up', () => {
  it('groups the log by day, newest first, and names today and yesterday', () => {
    const now = new Date(2026, 9, 25, 15, 0).getTime();
    const at = (d: number, h: number) => new Date(2026, 9, d, h).getTime();
    const days = sentDays([
      { at: at(24, 9), unitId: 'u1', files: 2, changes: 0 },
      { at: at(25, 14), unitId: 'u2', files: 3, changes: 4 },
      { at: at(25, 10), unitId: 'u1', files: 1, changes: 0 },
      { at: at(20, 10), unitId: null, files: 0, changes: 2 }
    ], 10);
    expect(days.map((d) => [dayKind(d.start, now), d.entries.map((e) => e.unitId)])).toEqual([
      ['today', ['u2', 'u1']], ['yesterday', ['u1']], ['date', [null]]
    ]);
    expect(sentDays([{ at: now, unitId: 'u1', files: 1, changes: 0 }, { at: now - 1, unitId: 'u2', files: 1, changes: 0 }], 1)[0]!.entries).toHaveLength(1);
  });
});

describe('the bar and the card, as words and rules', () => {
  it('shows "done" only when the last of it just went up', async () => {
    const { emptiedStep } = await import('../src/sync/uploadsModel');
    expect(emptiedStep(3, 0)).toBe('show');
    expect(emptiedStep(0, 0)).toBe('keep');
    expect(emptiedStep(0, 2)).toBe('hide');
    expect(emptiedStep(2, 1)).toBe('hide');
  });

  it('keeps "done" on the screen it came to, and lets it go at a move to another screen once it has shown long enough', async () => {
    const { doneAfterCount, doneAfterMove, DONE_SHOWN_MS } = await import('../src/sync/uploadsModel');
    const done = doneAfterCount(null, 2, 0, 1000);
    expect(done).toEqual({ at: 1000 });
    // Nothing on the screen itself ends it: no clock, and counts that stay at zero keep it.
    expect(doneAfterCount(done, 0, 0, 1000 + 60_000)).toBe(done);
    // A move before its time keeps it for the next move; a move after, and it goes.
    const kept = doneAfterMove(done, 'record', 1000 + DONE_SHOWN_MS - 1);
    expect(kept).toEqual({ at: 1000, to: 'record' });
    expect(doneAfterMove(done, 'record', 1000 + DONE_SHOWN_MS)).toBeNull();
    expect(doneAfterMove(kept, 'review', 1000 + DONE_SHOWN_MS)).toBeNull();
    // Something waiting again ends it, as the waiting bar takes its place.
    expect(doneAfterCount(done, 0, 1, 2000)).toBeNull();
    expect(doneAfterMove(null, 'record', 5000)).toBeNull();
  });

  it('answers a move once: the shell says it as it starts, and the stack says it again, later', async () => {
    const { doneAfterCount, doneAfterMove, DONE_SHOWN_MS } = await import('../src/sync/uploadsModel');
    const done = doneAfterCount(null, 1, 0, 1000);
    // Said in time to stay; said again after its time, the same move does not end it under the person.
    const kept = doneAfterMove(done, 'record', 1000 + DONE_SHOWN_MS - 200);
    expect(doneAfterMove(kept, 'record', 1000 + DONE_SHOWN_MS + 900)).toBe(kept);
    // The next move does.
    expect(doneAfterMove(kept, 'home', 1000 + DONE_SHOWN_MS + 900)).toBeNull();
  });

  it('is offline only when told so, not while unknown', async () => {
    const { isOffline } = await import('../src/sync/uploadsModel');
    expect([isOffline(false), isOffline(true), isOffline(null)]).toEqual([true, false, false]);
  });

  it('counts only the organization\'s other languages as elsewhere', async () => {
    const { elsewhereStreams } = await import('../src/sync/uploadsModel');
    const streams = [
      { orgId: 'o', streamId: 'open' }, { orgId: 'o', streamId: 'org' }, { orgId: 'o', streamId: 'other' }, { orgId: 'x', streamId: 'foreign' }
    ];
    expect(elsewhereStreams(streams, 'o', 'open', 'org')).toEqual(['other']);
  });

  it('summarizes: what waits, whether it is going up, or when the last went', async () => {
    const { uploadsSummary } = await import('../src/sync/uploadsModel');
    const now = new Date(2026, 9, 25, 15, 0).getTime();
    const waiting = uploadsSummary({ recordings: 2, changes: 1 }, true, 0, now);
    expect(waiting.waiting).toBe(true);
    expect(uploadsSummary({ recordings: 0, changes: 0 }, false, 0, now)).toMatchObject({ waiting: false, sub: null });
    expect(uploadsSummary({ recordings: 0, changes: 0 }, false, now - 1000, now).sub).not.toBeNull();
  });
});
