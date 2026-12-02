import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addCatalog, showLanguage } from '../src/i18n';
import { dayKind, sentDays, sentWords, waitingRowWords, waitingRows } from '../src/sync/uploadListsModel';
import { barState, waitingHere, waitingWords, workCount } from '../src/sync/uploadsModel';

const uploads = new Map([['u2', { waiting: 2, of: 9 }], ['u1', { waiting: 1, of: 1 }]]);

describe('what waits to upload, as people count their work', () => {
  it('adds the open language\'s work, the organization\'s things done, and the other languages\' work', () => {
    expect(waitingHere({ work: { passages: 2, teammates: 1, other: 1 }, orgWork: 2 })).toEqual({ passages: 2, teammates: 1, other: 3 });
    expect(waitingHere({ work: { passages: 0, teammates: 0, other: 0 }, orgWork: 0 }, [{ work: { passages: 1, teammates: 0, other: 2 } }, { work: { passages: 0, teammates: 1, other: 0 } }])).toEqual({ passages: 1, teammates: 1, other: 2 });
    expect(workCount({ passages: 2, teammates: 1, other: 3 })).toBe(6);
  });

  it('shows the bar while anything waits, "all uploaded" just after, then nothing', () => {
    expect(barState({ passages: 0, teammates: 0, other: 2 }, true, false)).toEqual({ kind: 'waiting', work: { passages: 0, teammates: 0, other: 2 }, offline: true });
    expect(barState({ passages: 0, teammates: 0, other: 0 }, false, true)).toEqual({ kind: 'done' });
    expect(barState({ passages: 0, teammates: 0, other: 0 }, false, false)).toBeNull();
  });

  it('says passages and things done about no passage, adding up to the sync icon\'s number', () => {
    // The field case: one recording made and published offline is one passage, not a recording and six changes.
    expect(waitingWords({ passages: 1, teammates: 0, other: 0 })).toBe('1 passage waiting to upload');
    expect(waitingWords({ passages: 3, teammates: 0, other: 0 })).toBe('3 passages waiting to upload');
    expect(waitingWords({ passages: 0, teammates: 0, other: 2 })).toBe('2 changes waiting to upload');
    expect(waitingWords({ passages: 3, teammates: 0, other: 1 })).toBe('3 passages and 1 other change waiting to upload');
    expect(waitingWords({ passages: 1200, teammates: 0, other: 2 })).toBe('1,200 passages and 2 other changes waiting to upload');
  });

  it('says how many of the passages are teammates\' held here, or that all are', () => {
    // The teammate's phone in the field case: the copy it holds is not its person's own work.
    expect(waitingWords({ passages: 0, teammates: 1, other: 0 })).toBe('1 passage waiting to upload (for teammates)');
    expect(waitingWords({ passages: 2, teammates: 1, other: 0 })).toBe('3 passages waiting to upload (1 for teammates)');
    expect(waitingWords({ passages: 0, teammates: 2, other: 1 })).toBe('2 passages and 1 other change waiting to upload (for teammates)');
  });

  it('says it in another language with each count in its own plural form', () => {
    addCatalog('ar', JSON.parse(readFileSync(join(__dirname, '../src/i18n/ar.json'), 'utf8')) as Record<string, unknown>);
    showLanguage('ar');
    try {
      // Arabic's dual for the passages, and its own form for the one other change.
      expect(waitingWords({ passages: 2, teammates: 0, other: 1 })).toBe('مقطعان وتغيير آخر بانتظار الرفع');
    } finally {
      showLanguage('en');
    }
  });

  it('gives a passage\'s row its recordings, or saved on this device, and the row of no passage its things done', () => {
    expect(waitingRowWords({ unitId: 'u1', recordings: { waiting: 1, of: 1 }, changes: 0 })).toBe('0 of 1 recording uploaded');
    expect(waitingRowWords({ unitId: 'u1', recordings: { waiting: 2, of: 9 }, changes: 0 })).toBe('7 of 9 recordings uploaded');
    expect(waitingRowWords({ unitId: 'u3', recordings: null, changes: 0 })).toBe('Saved on this device');
    expect(waitingRowWords({ unitId: null, recordings: null, changes: 1 })).toBe('1 change waiting');
  });

  it('lists passages in the language order, with the things done about no passage last', () => {
    const order = (id: string) => ({ u1: 'a', u2: 'b', u3: 'c' })[id] ?? id;
    const rows = waitingRows(uploads, ['u3', 'u2'], 2, order);
    expect(rows.map((r) => [r.unitId, r.recordings?.waiting ?? 0, r.changes])).toEqual([['u1', 1, 0], ['u2', 2, 0], ['u3', 0, 0], [null, 0, 2]]);
    expect(waitingRows(new Map(), ['u1'], 0, order).map((r) => r.unitId)).toEqual(['u1']);
  });

  it('says what went up as its time, and the recordings that went', () => {
    const at = new Date(2026, 9, 25, 14, 5).getTime();
    expect(sentWords({ at, unitId: 'u1', files: 2, changes: 6 })).toMatch(/ · 2 recordings$/);
    expect(sentWords({ at, unitId: 'u1', files: 0, changes: 6 })).not.toContain('·');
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

  it('keeps the bar at its tallest on a screen, and lets it go once, at the next move', async () => {
    const { holdAfterLayout, holdAfterMove } = await import('../src/sync/uploadsModel');
    let hold = holdAfterLayout({ tallest: 0 }, 50);
    expect(hold.tallest).toBe(50);
    // Three lines while the other change waits; two once it went ahead of the recordings: three until the screen changes.
    hold = holdAfterLayout(hold, 71);
    expect(holdAfterLayout(hold, 50)).toBe(hold);
    expect(holdAfterLayout(hold, 71.3)).toBe(hold);
    const moved = holdAfterMove(hold, 'review');
    expect(moved).toEqual({ tallest: 0, to: 'review' });
    // The stack's top says the same move a draw or two later: answered already, the new screen's height stands.
    const settled = holdAfterLayout(moved, 50);
    expect(holdAfterMove(settled, 'review')).toBe(settled);
    expect(holdAfterMove(settled, 'home')).toEqual({ tallest: 0, to: 'home' });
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
    const { uploadsSummary } = await import('../src/sync/uploadListsModel');
    const now = new Date(2026, 9, 25, 15, 0).getTime();
    const waiting = uploadsSummary({ passages: 2, teammates: 0, other: 1 }, true, 0, now);
    expect(waiting).toMatchObject({ waiting: true, title: '2 passages and 1 other change waiting to upload' });
    expect(uploadsSummary({ passages: 0, teammates: 0, other: 0 }, false, 0, now)).toMatchObject({ waiting: false, sub: null });
    expect(uploadsSummary({ passages: 0, teammates: 0, other: 0 }, false, now - 1000, now).sub).not.toBeNull();
  });
});
