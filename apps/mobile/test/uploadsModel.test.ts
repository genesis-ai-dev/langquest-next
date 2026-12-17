import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addCatalog, showLanguage } from '../src/i18n';
import { dayKind, sentDays, sentWords, waitingRowWords, waitingRows } from '../src/sync/uploadListsModel';
import { waitingHere, waitingWords, workCount } from '../src/sync/uploadsModel';

const uploads = new Map([['u2', { waiting: 2, of: 9 }], ['u1', { waiting: 1, of: 1 }]]);

describe('what waits to upload, as people count their work', () => {
  it('adds the open language\'s work, the organization\'s things done, and the other languages\' work', () => {
    expect(waitingHere({ work: { passages: 2, teammates: 1, other: 1 }, orgWork: 2 })).toEqual({ passages: 2, teammates: 1, other: 3 });
    expect(waitingHere({ work: { passages: 0, teammates: 0, other: 0 }, orgWork: 0 }, [{ work: { passages: 1, teammates: 0, other: 2 } }, { work: { passages: 0, teammates: 1, other: 0 } }])).toEqual({ passages: 1, teammates: 1, other: 2 });
    expect(workCount({ passages: 2, teammates: 1, other: 3 })).toBe(6);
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

describe('the card, as words and rules', () => {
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
