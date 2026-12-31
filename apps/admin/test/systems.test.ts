import { describe, expect, it } from 'vitest';
import { SYSTEMS_LOGIC } from '../src/pageSystems';

/** The Systems page (docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md). */
type Row = Record<string, unknown>;
interface Said { tone: string; text: string }
const logic = new Function(`const daysWords = (n) => 'in ' + n + ' days', countOf = (n, a, b) => n + ' ' + (n === 1 ? a : b); ${SYSTEMS_LOGIC}; return { systemState, systemsSaid, jobsState, keysState, timedShare };`)() as {
  systemState: (c: Row, own: Said | null) => Said;
  systemsSaid: (rows: Row[], keys: number, other: number) => Said;
  jobsState: (rows: Row[]) => Said | null;
  keysState: (rows: Row[]) => Said | null;
  timedShare: (t: Row) => number | null;
};
const none = { need: 0, decide: 0, loading: 0, unread: 0, off: 0, parts: 2 };

describe('the state of a system', () => {
  it('is its worst fact, and Works only when every part answered', () => {
    expect(logic.systemState(none, null)).toEqual({ tone: 'ok', text: 'Works' });
    expect(logic.systemState({ ...none, need: 2, decide: 1 }, null)).toEqual({ tone: 'need', text: '2 problems' });
    expect(logic.systemState({ ...none, decide: 1 }, null).tone).toBe('watch');
    expect(logic.systemState({ ...none, loading: 1 }, null)).toEqual({ tone: 'wait', text: 'Checking…' });
    expect(logic.systemState({ ...none, unread: 1 }, null).text).toBe('The dashboard could not read it');
    expect(logic.systemState({ ...none, off: 2 }, null).text).toBe('Not connected');
    // What it says of itself does not hide a problem.
    expect(logic.systemState({ ...none, need: 1 }, { tone: 'ok', text: 'Done' }).tone).toBe('need');
  });

  it('says how many jobs stopped or fail, and which keys end soon', () => {
    const job = (tone: string, said: string) => ({ state: [tone, said] });
    expect(logic.jobsState([job('ok', 'In order'), job('part', 'Did part of the work')])).toBeNull();
    expect(logic.jobsState([job('bad', 'Stopped'), job('bad', 'Stopped'), job('ok', 'In order')])?.text).toBe('2 of 3 jobs stopped');
    expect(logic.jobsState([job('bad', 'Stopped'), job('bad', 'Failed'), job('ok', 'In order')])?.text).toBe('2 of 3 jobs have a problem');
    expect(logic.keysState([{ tone: 'ok', left: 90 }])).toBeNull();
    expect(logic.keysState([{ tone: 'watch', left: 12 }, { tone: 'ok', left: 90 }])).toEqual({ tone: 'watch', text: '1 key expires in 12 days' });
    expect(logic.keysState([{ tone: 'bad', left: -1 }])).toEqual({ tone: 'need', text: '1 key expired' });
  });

  it('is 100 percent only when no chapter remains', () => {
    expect(logic.timedShare({ chapters: { passed: 999, failed: 0 }, remaining: 1 })).toBe(99);
    expect(logic.timedShare({ chapters: { passed: 999, failed: 1 }, remaining: 0 })).toBe(100);
    expect(logic.timedShare({ chapters: {}, remaining: 0 })).toBeNull();
  });
});

describe('the sentence of the Systems page', () => {
  it('counts the systems with a problem, then what waits for a person', () => {
    const rows = [{ tone: 'need' }, { tone: 'watch' }, { tone: 'ok' }, { tone: 'ok' }, { tone: 'ok' }, { tone: 'ok' }];
    expect(logic.systemsSaid(rows, 1, 0)).toEqual({ tone: 'need', text: '1 of 6 systems has a problem. 1 key waits for you.' });
    expect(logic.systemsSaid(rows.slice(1), 0, 0)).toEqual({ tone: 'ok', text: 'No system has a problem.' });
    expect(logic.systemsSaid([{ tone: 'wait', loading: true }], 0, 0)).toEqual({ tone: 'wait', text: 'Checking…' });
  });
});
