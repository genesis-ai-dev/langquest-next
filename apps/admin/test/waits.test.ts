import { describe, expect, it } from 'vitest';
import { WAITS_LOGIC } from '../src/pageWaits';

/** The Overview's first box (docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md). */
type Row = Record<string, unknown>;
interface Said { tone: string; text: string }
const logic = new Function(`${WAITS_LOGIC}; return { waitRows, waitFilters, questionKind, lineKind, answerSaid, overviewSaid, lineWho };`)() as {
  waitRows: (questions: Row[], lines: Row[]) => (Row & { id: string; kind: string })[];
  waitFilters: (rows: Row[]) => [string, string, number][];
  questionKind: (q: Row) => string;
  lineKind: (key: string) => string;
  answerSaid: (kind: string) => string;
  overviewSaid: (waits: number, urgent: string[], loading?: boolean) => Said;
  lineWho: (f: Row | null, rule: Row | null) => { who: string; how: string };
};
const yesNo = { yes: { then: 'a' }, no: { then: 'b' } };
const q = (id: string, more: Row = {}): Row => ({ id, issue: id, title: id, at: '2026-12-20', ...yesNo, ...more });
const line = (key: string, issues: string[] = []): Row => ({ a: { key }, group: 'access', id: 'line:access/' + key, title: key, issues });

describe('what waits for a person', () => {
  it('has each thing one time: a line whose issue has a question is that question', () => {
    const rows = logic.waitRows([q('LAN-1'), q('LAN-2', { also: ['LAN-3'] })], [line('key-expires'), line('needs-you', ['LAN-1']), line('other', ['LAN-3']), line('new', ['LAN-9'])]);
    expect(rows.map((r) => r.id)).toEqual(['LAN-1', 'LAN-2', 'line:access/key-expires', 'line:access/new']);
  });

  it('says what kind of answer each takes, and the filters count every row one time', () => {
    expect([q('a'), q('b', { ways: [{}] }), q('c', { no: null })].map(logic.questionKind)).toEqual(['yesno', 'choose', 'write']);
    expect(['key-expires', 'integration-reconnect', 'blue-check'].map(logic.lineKind)).toEqual(['renew', 'renew', 'do']);
    const rows = logic.waitRows([q('LAN-1'), q('LAN-2', { ways: [{}] }), q('LAN-3', { ways: [{}] })], [line('key-expires')]);
    const f = logic.waitFilters(rows);
    expect(f).toEqual([['all', 'All', 4], ['choose', 'Choose', 2], ['yesno', 'Yes or no', 1], ['renew', 'Renew', 1]]);
    expect(f.slice(1).reduce((n, x) => n + x[2], 0)).toBe(f[0]![2]);
    for (const [k] of f.slice(1)) expect(logic.answerSaid(k)).toBeTruthy();
  });
});

describe('the Overview\'s sentence', () => {
  it('says how many things wait, and who repairs the urgent problems', () => {
    expect(logic.overviewSaid(32, ['claude', 'claude', 'check', 'claude'])).toEqual({ tone: 'watch', text: '32 things wait for you. Claude repairs 4 urgent problems.' });
    expect(logic.overviewSaid(1, [])).toEqual({ tone: 'watch', text: '1 thing waits for you.' });
    expect(logic.overviewSaid(0, [])).toEqual({ tone: 'ok', text: 'Nothing waits for you.' });
  });
  it('says that Claude repairs them only when it is so for each', () => {
    expect(logic.overviewSaid(0, ['claude', 'later'])).toEqual({ tone: 'need', text: 'Nothing waits for you. 2 problems are urgent.' });
  });
  it('never says that nothing waits before every part answered', () => {
    expect(logic.overviewSaid(1, ['claude'], true)).toEqual({ tone: 'wait', text: 'Checking…' });
  });
});

describe('who acts next on a line', () => {
  it('is what the one rule says of its issue, else what the line\'s own state says', () => {
    expect(logic.lineWho({ state: 'person' }, { who: 'claude', how: '' }).who).toBe('you');
    expect(logic.lineWho({ state: 'issue', issues: ['LAN-1'] }, { who: 'you', how: 'Choose one' })).toEqual({ who: 'you', how: 'Choose one' });
    expect(logic.lineWho({ state: 'merged', issues: ['LAN-1'] }, { who: 'claude', how: '' }).who).toBe('check');
    // Its issue closed, but the line shows again: Claude looks again, never Done.
    expect(logic.lineWho({ state: 'back', issues: ['LAN-1'] }, { who: 'done', how: 'Fixed' })).toEqual({ who: 'claude', how: 'Looks at it again' });
    expect(logic.lineWho({ state: 'none', issues: [] }, null)).toEqual({ who: 'claude', how: 'Looks at it at the next run' });
  });
});
