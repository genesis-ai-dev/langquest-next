import { describe, expect, it, vi } from 'vitest';
import type { IssueWay } from '../map/host';
import { TODAY } from '../map/today';
import { findIssues, stayed, summary, withNow, wordsOf } from '../map/way';
import { wayOf, type WayFlow, type WayIssue } from '../src/sources/issueWay';

// A map that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('../../../scripts/flow.json', () => import('../../../scripts/testFlow.json'));

const M = 60, H = 3600, MADE = Date.UTC(2026, 11, 20, 12) / 1000;
const iso = (after: number) => new Date((MADE + after) * 1000).toISOString();
const issue = (states: [after: number, state: string][], over: Partial<WayIssue> = {}): WayIssue => ({
  number: 7, title: 'User issue: a thing', state: 'Backlog', stateType: 'backlog', closed: false, createdAt: iso(0), events: states.map(([after, toState]) => ({ at: iso(after), toState })), ...over
});
const flow = (...steps: [after: number, kind: string, decision?: string, pr?: number][]): WayFlow => ({
  steps: steps.map(([after, kind, decision, pr]) => ({ at: iso(after), kind, detail: decision ? { decision } : {}, pr: pr ?? null }))
});
const LIVE = { state: 'Live', stateType: 'completed', closed: true };
const stages = (way: IssueWay) => way.steps.map((s) => `${(s.at - MADE) / M} ${s.to}`);

describe('the way of one issue', () => {
  it('goes from its source to Live, one step for each record that moves it', () => {
    const way = wayOf(issue([[0, 'Backlog'], [100 * M, 'Deploying'], [110 * M, 'Live']], LIVE), flow([1 * M, 'filed'], [1 * M, 'handed'], [20 * M, 'fix', 'none'], [20 * M, 'plan'], [40 * M, 'taken'], [60 * M, 'fix', 'waits', 12], [90 * M, 'fix', 'merge', 12], [112 * M, 'merged'], [113 * M, 'closed']));
    expect(way.from).toBe('s-fail');
    expect(stages(way)).toEqual(['1 fix', '20 answer', '40 fix', '60 yes', '90 merge', '100 live', '110 closed']);
    expect(way.steps[3]).toMatchObject({ dec: 'waits', pr: 12, via: 'may' });
    const known = new Set(TODAY.stages.map((s) => s.id));
    for (const id of [way.from, ...way.steps.flatMap((s) => [s.to, s.via ?? s.to])]) expect(known).toContain(id);
  });

  it('waits for a person when nothing took it, and shows when a person began', () => {
    const way = wayOf(issue([[5 * H, 'In Progress']], { title: 'Longer names', state: 'In Progress', stateType: 'started' }), flow());
    expect(way.from).toBe('s-person');
    expect(way.steps.map((s) => [s.to, s.k])).toEqual([['start', 'made'], ['start', 'began']]);
  });

  it('gives a fault of a film to a person, then to the fix team', () => {
    const way = wayOf(issue([], { title: 'Tutorial feedback: a word is cut off' }), flow([600 * M, 'handed']));
    expect([way.from, ...stages(way)]).toEqual(['look', '0 vperson', '600 fix']);
  });

  it('opens again where it was: with Claude when Claude had it, else with a person', () => {
    const states: [number, string][] = [[1 * H, 'Live'], [9 * H, 'Todo']];
    expect(stages(wayOf(issue(states), flow([0, 'handed'])))).toEqual(['0 fix', '60 closed', '540 fix']);
    expect(stages(wayOf(issue(states), flow()))).toEqual(['0 start', '60 closed', '540 start']);
  });

  it('leaves out what the watch wrote down after the end, and "Live" for a moment', () => {
    expect(stages(wayOf(issue([[60 * M, 'Canceled']], { state: 'Canceled', stateType: 'canceled', closed: true }), flow([0, 'filed'], [60.5 * M, 'fix', 'waits'], [60.6 * M, 'merged'], [60.7 * M, 'closed'])))).toEqual(['0 fix', '60 canceled']);
    expect(stages(wayOf(issue([[60 * M, 'Live'], [61 * M, 'Deploying'], [90 * M, 'Live']], LIVE), flow([0, 'filed'])))).toEqual(['0 fix', '61 live', '90 closed']);
  });

  it('ends where the issue is, also when no record says how', () => {
    expect(wayOf(issue([], { state: 'Canceled', stateType: 'canceled', closed: true }), flow()).steps.map((s) => s.to)).toEqual(['start', 'canceled']);
    const open = wayOf(issue([]), flow([0, 'filed'], [20 * M, 'fix', 'none']));
    expect(withNow(open, { fix: { failure: [7] }, start: { person: [8] } }).map((s) => s.to)).toEqual(['fix', 'answer', 'fix']);
    expect(withNow(open, { answer: { failure: [7] } })).toHaveLength(2);
    expect(withNow(open, {})).toHaveLength(2);
  });
});

describe('what a person reads', () => {
  const lines = [{ n: 59, title: 'The Bible opens late', state: 'Live', changed: 1 }, { n: 594, title: 'A digit in Bangla', state: 'Todo', changed: 9 }, { n: 12, title: 'Late alerts', state: 'Todo', changed: 5 }];
  it('finds an issue by its number and by words in any order, the last changed first', () => {
    expect(findIssues(lines, '').map((i) => i.n)).toEqual([594, 12, 59]);
    expect(findIssues(lines, 'LAN-59').map((i) => i.n)).toEqual([594, 59]);
    expect(findIssues(lines, ' late  bible ').map((i) => i.n)).toEqual([59]);
    expect(findIssues(lines, 'nothing')).toEqual([]);
  });

  it('says how long it took, where it was longest and where it came again', () => {
    const step = (hour: number, to: string) => ({ at: MADE + hour * H, to, k: 'handed' });
    const way: IssueWay = { n: 7, title: 'x', made: MADE, from: 's-fail', ...LIVE, steps: [step(0, 'fix'), step(1, 'yes'), step(20, 'fix'), step(21, 'yes'), step(30, 'fix'), step(31, 'closed')] };
    expect(summary(way, (id) => id)).toBe('It took 31 hours. It was longest at “yes”: 28 hours. It came to “fix” 3 times.');
    expect(summary({ ...way, closed: false, steps: way.steps.slice(0, 2) }, (id) => id, MADE + 73 * H)).toBe('It is open for 3 days. It was longest at “yes”: 3 days.');
    expect([20, 60, 90 * M, 50 * H].map(stayed)).toEqual(['less than a minute', '1 minute', '2 hours', '2 days']);
  });

  it('has words for each kind of step', () => {
    for (const k of ['made', 'filed', 'handed', 'taken', 'reopened', 'again', 'began', 'merged', 'closed', 'now']) expect(wordsOf({ at: 0, to: 'fix', k })).not.toBe('The issue moved.');
    expect(wordsOf({ at: 0, to: 'live', k: 'state', st: 'Deploying' })).toBe('The change is on its way to the app.');
  });
});
