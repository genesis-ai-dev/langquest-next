import { describe, expect, it } from 'vitest';
import { CSS_PARTS, SCRIPT_PARTS } from '../src/pageParts';
import { DAY_CSS, DAY_LOGIC, DAY_SCRIPT } from '../src/pageDay';
import { OVERVIEW_HTML } from '../src/pageOverview';

interface Row { issue: string; title: string; rank: string; label: string; text: string; why: string; at: string; merges?: boolean; pr: number | null; group: string; card: string }
const logic = new Function(`${DAY_LOGIC}; return { DAY_MAX, dayIssue, dayResearch, dayList, dayAsks };`)() as {
  DAY_MAX: number;
  dayIssue: (o: Record<string, unknown>) => Row | null;
  dayResearch: (o: Record<string, unknown>) => Row | null;
  dayList: (rows: (Row | null)[]) => { rows: Row[]; all: number };
  dayAsks: (rows: Partial<Row>[]) => string;
};
const you = { tab: 'you', pr: { number: 41 } };
const issue = (over: Record<string, unknown> = {}) => logic.dayIssue({ way: you, issue: 'LAN-1', title: 'A recording stops', at: '2026-12-01', next: { todo: '', ask: null }, merge: true, change: 'It records on.', ...over });
const ask = { choices: [{ label: 'Keep the recording', then: 'The app keeps both.' }, { label: 'Wait', then: null }] };
const research = (item: Record<string, unknown> = {}, over: Record<string, unknown> = {}) =>
  logic.dayResearch({ way: { tab: 'you' }, fix: null, choice: 'I choose: Keep the recording. The app keeps both.', merge: false, item: { issue: 'LAN-2', tag: 'keep', title: 'A copy can replace work', severity: 'high', firstAt: '2026-12-02', ask, ...item }, ...over });

describe('Your list for today (docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md)', () => {
  it('recommends the answer that the issue\'s own card asks for: merge a proven fix, else the words of its button', () => {
    expect(issue()).toMatchObject({ label: 'Merge pull request 41', text: 'merge it', why: 'It records on.', merges: true, card: 'LAN-1', group: 'userissues' });
    const prove = { label: 'Prove the cause and the fix', text: 'Prove the cause of this problem, and prove that pull request 41 fixes it.' };
    expect(issue({ next: { ask: prove }, merge: false })).toMatchObject({ label: prove.label, text: prove.text });
    expect(issue({ next: { ask: prove }, merge: false })?.merges).toBeUndefined();
    expect(issue({ next: { todo: 'Tap Prove the cause and the fix.', ask: prove }, merge: false })?.why).toBe('Nothing shows yet that the fix works.');
    expect(issue({ next: { todo: 'The checks of pull request 41 failed. Tap Fix the checks.', ask: { label: 'Fix the checks', text: 'x' } }, merge: false })?.why).toBe('The checks of pull request 41 failed.');
  });

  it('leaves out what has no answer to recommend, and what does not wait on a person', () => {
    expect(issue({ merge: false })).toBeNull();
    expect(issue({ way: { tab: 'claude', pr: { number: 41 } } })).toBeNull();
    expect(issue({ way: { tab: 'you', gone: true } })).toBeNull();
    expect(issue({ issue: null })).toBeNull();
  });

  it("recommends the research team's first choice, and never a low item", () => {
    expect(research()).toMatchObject({ label: 'Keep the recording', text: 'I choose: Keep the recording. The app keeps both.', rank: 'high', card: 'research:keep' });
    expect(research({ severity: 'low' })).toBeNull();
    expect(research({}, { way: { tab: 'team' } })).toBeNull();
    // Its fix waits: merge it when it is proven, else the item stays on its page.
    expect(research({}, { fix: { pr: 7 }, merge: true })).toMatchObject({ label: 'Merge pull request 7', text: 'merge it', merges: true });
    expect(research({}, { fix: { pr: 7 }, merge: false })).toBeNull();
  });

  it('holds at most 10 things, each issue once, what can hurt a team first and then what waits longest', () => {
    const many = Array.from({ length: 14 }, (_, n) => issue({ issue: `LAN-${100 + n}`, at: `2026-12-${String(24 - n).padStart(2, '0')}` }));
    const got = logic.dayList([...many, null, research(), research({ issue: 'LAN-100' }), research({ issue: 'LAN-3', severity: 'medium' })]);
    expect(got.rows).toHaveLength(logic.DAY_MAX);
    expect(got.all).toBe(16);
    expect(got.rows.map((r) => r.issue).slice(0, 4)).toEqual(['LAN-2', 'LAN-100', 'LAN-113', 'LAN-112']);
    expect(logic.dayList([]).all).toBe(0);
  });

  it('says before it sends how many fixes go live', () => {
    expect(logic.dayAsks([{ merges: true }, { merges: true }, {}])).toBe('Merge 2 fixes? GitHub merges each one when its checks pass, and it then goes live for every team. Also send 1 answer to Claude.');
    expect(logic.dayAsks([{}, {}])).toBe('Send 2 answers to Claude?');
    expect(logic.dayAsks([{ merges: true }])).toContain('Merge 1 fix? GitHub merges it when its checks pass');
  });

  it('is on the Overview, over Needs you, and is a part of the page', () => {
    expect(OVERVIEW_HTML.indexOf('id="start-day"')).toBeGreaterThan(OVERVIEW_HTML.indexOf('id="start-own"'));
    expect(OVERVIEW_HTML.indexOf('id="start-day"')).toBeLessThan(OVERVIEW_HTML.indexOf('id="start-you"'));
    expect(CSS_PARTS).toContain(DAY_CSS);
    expect(SCRIPT_PARTS).toContain(DAY_LOGIC);
    expect(SCRIPT_PARTS).toContain(DAY_SCRIPT);
  });
});
