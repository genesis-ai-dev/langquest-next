import { describe, expect, it } from 'vitest';
import { FIX_MAX, FIX_PULLS_MAX, fixPullsWaiting, orderToTake, orderWhilePullsWait } from '../../../scripts/user-issues-fix.mjs';
import { FLOW_LIMITS } from '../../../server/flow';
import type { Waits } from '../map/host';
import { alarmsOf, bandOf, inOrder, rowsOf, runsOf, shareBand, trafficOf, type Row } from '../map/stuck';
import { TODAY } from '../map/today';
import { fixPrs } from '../src/sources/fixes';
import type { LineStep } from '../src/sources/issueLine';
import { stageMapData, type IssueFacts, type StageFacts } from '../src/sources/stageMap';
import { fixRuns, flowOf, issueWait, type OrderRow } from '../src/sources/stageWaits';
import { usualDay } from '../src/sources/videoStages';
import { VS_LOGIC } from '../src/pageVideoStages';
import type { Videos } from '../src/sources/videos';

const NOW = Date.UTC(2026, 11, 24, 17), S = NOW / 1000, H = 3600, DAY = 24 * H;
const issue = (n: number, over: Partial<IssueFacts> = {}): IssueFacts => ({ n, state: 'Backlog', type: 'backlog', made: S - 90 * DAY, kinds: ['error'], filed: true, ...over });
const step = (hoursAgo: number, k: string, over: Partial<LineStep> = {}): LineStep => ({ at: new Date(NOW - hoursAgo * H * 1000).toISOString(), k, ...over });
const row = (n: number, over: Partial<OrderRow> = {}): OrderRow => ({ issue: `LAN-${n}`, ...over });

describe('the runs of the fix team', () => {
  it('has the limits of the fix team itself', () => {
    expect([FLOW_LIMITS.issues, FLOW_LIMITS.waiting]).toEqual([FIX_MAX, FIX_PULLS_MAX]);
  });

  it('gives the next run the same issues as the fix team takes', () => {
    const orders: OrderRow[][] = [
      [1, 2, 3, 4, 5].map((n) => row(n)),
      [row(1, { group: 0 }), row(2, { group: 0 }), row(3, { area: 'Sync' }), row(4, { area: 'sync ' }), row(5), row(6)],
      [row(1, { held: true }), row(2, { sent: true }), row(3), row(4, { sent: true }), row(5, { priority: 2 }), row(6, { priority: 3 })]
    ];
    for (const order of orders) {
      for (const wait of [0, FIX_PULLS_MAX, FIX_PULLS_MAX + 1]) {
        const { take } = orderToTake(orderWhilePullsWait(order, wait), []);
        expect([...fixRuns([], order, wait)].filter(([, run]) => run === 1).map(([id]) => id)).toEqual(take);
      }
    }
  });

  it('puts what an admin asked first, and says why another issue does not go', () => {
    const runs = fixRuns(['LAN-9'], [row(1), row(2, { group: 1 }), row(3, { group: 1 }), row(4), row(5), row(6, { held: true })], 0);
    expect(Object.fromEntries(runs)).toEqual({ 'LAN-9': 1, 'LAN-1': 1, 'LAN-2': 1, 'LAN-3': 'group', 'LAN-4': 2, 'LAN-5': 2, 'LAN-6': 'group' });
    expect(Object.fromEntries(fixRuns(['LAN-9'], [row(1), row(2, { sent: true })], 11))).toEqual({ 'LAN-9': 1, 'LAN-2': 1, 'LAN-1': 'fixes' });
  });

  it('counts only the open pull requests of the fix team', () => {
    const pull = (number: number, ref: string, merged = false) => ({ number, title: `Fix LAN-${number}`, html_url: '', state: merged ? 'closed' : 'open', merged_at: merged ? new Date(NOW).toISOString() : null, updated_at: '', body: '', head: { ref } });
    const pulls = [pull(1, 'user-issue/lan-1'), pull(2, 'claude/other'), pull(3, 'user-issue/lan-3', true)];
    expect(fixPrs(pulls, NOW).filter((p) => p.team).map((p) => p.number)).toEqual([1]);
    expect(fixPullsWaiting(pulls)).toEqual(['LAN-1']);
  });
});

describe('how long an issue waits', () => {
  it('counts from the step that brought it to its stage, and each time that Claude took it', () => {
    const steps = [step(100, 'filed'), step(99, 'handed'), step(90, 'fix', { dec: 'none' }), step(50, 'handed'), step(40, 'fix', { dec: 'waits' }), step(39, 'plan'), step(20, 'fix', { dec: 'waits' })];
    expect(issueWait(issue(1), 'yes', steps)).toEqual({ made: S - 90 * DAY, since: S - 40 * H, tries: 2 });
  });
  it('waits since it was made when nothing took it, and says when no record has the time', () => {
    expect(issueWait(issue(1), 'start', [])).toEqual({ made: S - 90 * DAY, since: S - 90 * DAY, tries: 0 });
    expect(issueWait(issue(1), 'yes', [step(9, 'handed')])).toMatchObject({ since: S - 9 * H, after: true });
  });
});

describe('what waits at each stage', () => {
  const stages = {
    lines: { film: [], look: [[1, '2026-12-01T00:00:00Z'], [0, null]], person: [], change: [], test: [], tube: [[2, '2026-12-20T00:00:00Z']] }, up: { now: [], old: [2], none: [1] }, codes: ['ln', 'lx', 'yo'], tries: { 1: 4 },
    done: { film: { ok: [0, 0, 0, 0, 0, 0, 0] }, tube: { ok: [9, 0, 70, 60, 80, 70, 75, 90] } }, settings: { lookFilms: 1, filmLanguages: 5, fixChanges: 3 }
  };
  const videos = { videos: ['a', 'b', 'c'].map((t) => ({ tutorial: t, language: 'fr', title: t.toUpperCase() })), stages } as unknown as Videos;
  const facts: StageFacts = { issues: [issue(1), issue(2), issue(3, { next: 'set' }), issue(4, { next: 'set' }), issue(5, { type: 'completed' })], steps: {}, used: {}, did: { tries: 0, tried: 0, ready: 0, nofix: 0, back: 0 }, live: 0, mergeHours: [] };
  const line = { 'LAN-1': [step(200, 'filed')], 'LAN-2': [step(1, 'handed')], 'LAN-3': [step(80, 'handed'), step(60, 'fix', { dec: 'none' })] };
  const plans = { 'LAN-3': { nextAt: new Date(NOW + 2 * H * 1000).toISOString() }, 'LAN-4': { nextAt: 'infinity' } };
  const { waits, live } = stageMapData(facts, [], videos, { from: S - 72 * H, start: [['a', 'fr', S - 80 * H, 'yn']], moves: [['a', 'fr', S - 5 * H, 'ln']] }, NOW, { line, order: [row(1), row(2)], plans });

  it('says for each issue which run takes it', () => {
    expect(live.issues['fix']).toEqual({ failure: [1, 2, 3, 4] });
    expect(waits!.issues[1]).toEqual({ made: S - 90 * DAY, since: S - 200 * H, tries: 0, run: 1 });
    expect(waits!.issues[2]).toMatchObject({ tries: 1, now: true });
    expect(waits!.issues[3]).toMatchObject({ next: S + 2 * H, after: true });
    expect(waits!.issues[4]).toEqual({ made: S - 90 * DAY, since: S - 90 * DAY, tries: 0 });
    expect(waits!.issues[5]).toBeUndefined();
  });

  it('keeps the videos in the order of their stage, with the time that a record knows', () => {
    const name = (item: number) => waits!.ids[item];
    expect(waits!.videos['look']!.map(([item, since]) => [name(item), since])).toEqual([['b/fr', Date.UTC(2026, 11, 1) / 1000], ['a/fr', S - 5 * H]]);
    expect(waits!.tries).toEqual({ [waits!.ids.indexOf('b/fr')]: 4 });
    expect(waits!.each).toEqual({ fix: { n: 3 }, look: { n: 1 }, change: { n: 3 }, tube: { n: 70, about: true } });
  });

  it('has the usual day of the Tutorial videos page', () => {
    const { stPerDay } = new Function(`${VS_LOGIC}; return { stPerDay };`)() as { stPerDay: (st: object, key: string) => number };
    for (const ok of [[], [4], [0, 9, 3], [9, 0, 70, 60, 80, 70, 75, 90]]) expect(usualDay(ok)).toBe(stPerDay({ done: { film: { ok } } }, 'film'));
  });

  it('puts the rows in the order that a person chooses', () => {
    const rows = rowsOf('fix', [1, 2, 3, 4], waits!);
    const ids = (order: Parameters<typeof inOrder>[1]) => inOrder(rows, order).map((r) => r.issue);
    expect(ids('old')).toEqual([4, 1, 3, 2]);
    expect(ids('tries')).toEqual([3, 2, 4, 1]);
    expect(ids('next')).toEqual([2, 1, 3, 4]);
    expect(rowsOf('look', [], waits!).map((r) => r.run)).toEqual([1, 2]);
    // Before the numbers of the lists are there, the issues still show.
    expect(rowsOf('fix', [1], null)).toEqual([{ key: 'issue 1', issue: 1, since: null, tries: 0, run: null }]);
  });

  it('says how many go in the next runs, and what stops the others', () => {
    const said = (stage: string, issues: number[], w = waits!, clock = '') => runsOf(stage, rowsOf(stage, issues, w), w, clock);
    expect(said('fix', [1, 2, 3, 4])).toEqual({ counts: [[1, 'Claude works on now'], [1, 'in the next run'], [1, 'at a set time']], stopped: '' });
    expect(said('look', [], waits!, 'tomorrow 3:00 AM').counts).toEqual([[1, 'in the next run, tomorrow 3:00 AM'], [2, 'runs for all, one a day']]);
    expect(said('tube', []).counts).toEqual([[1, 'about in the next run']]);
    expect(said('yes', [1]).counts).toEqual([]);
    const full: Waits = { ...waits!, issues: { 1: { made: 0, since: 0, tries: 0, held: 'fixes' } }, fixes: { wait: 14, most: 10 } };
    expect(said('fix', [1], full)).toEqual({ counts: [[1, 'stopped']], stopped: '14 fixes wait for a yes, and the limit is 10. Until then, Claude starts only what a person sent or asked, and issues with priority Urgent or High.' });
  });
});

describe('"Show throughput"', () => {
  const past = (moves: [number, number, string | null, string | null][], start: [number, string][] = []) =>
    ({ from: S - 3 * DAY, now: S, videos: 1, items: ['A video (en)', 'LAN-1', 'LAN-2'], start, moves }) as unknown as Parameters<typeof flowOf>[0];

  it('counts the work on each way, and what comes to a stage of work for a second time', () => {
    const flow = flowOf(past([[S - 9, 1, 'fix', 'good'], [S - 8, 1, 'good', 'fix'], [S - 7, 1, 'fix', 'good'], [S - 6, 2, 'who', 'fix']], [[1, 'fix'], [2, 'who']]), null);
    expect(flow).toEqual([['fix', 'good', 2, 0], ['good', 'fix', 1, 1], ['who', 'fix', 1, 0]]);
  });

  it('puts the work on the lines of the map, and leaves out a line with almost none', () => {
    const traffic = trafficOf(TODAY, [['who', 'fix', 10, 4], ['fix', 'good', 2, 0]]);
    expect([...traffic.values()]).toEqual([{ all: 10, again: 4 }]);
    expect([...traffic.keys()][0]).toMatch(/^who\//);
  });

  it('gives a darker color to a longer time and to more work that came back', () => {
    expect([1, 2, 6.9, 7, 27, 28].map((days) => bandOf(days * DAY))).toEqual([0, 1, 1, 2, 2, 3]);
    expect([0, 0.19, 0.2, 0.4, 0.7, 1].map(shareBand)).toEqual([0, 0, 1, 2, 3, 3]);
  });

  it('names each stage to look at once, the worst first, and says why', () => {
    const rows = (n: number, days: number, tries = 0): Row[] => Array.from({ length: n }, (_, i) => ({ key: `issue ${i + 1}`, issue: i + 1, since: S - days * DAY, tries, run: null }));
    const waits = { issues: {}, videos: {}, ids: {}, tries: {}, each: {}, fixes: { wait: 0, most: 10 }, flow: [['good', 'fix', 20, 12]], days: 3 } as unknown as Waits;
    const alarms = alarmsOf(new Map([['fix', rows(9, 1, 6)], ['start', rows(30, 20)], ['live', rows(4, 40)]]), waits, S);
    expect(alarms).toEqual([
      { stage: 'start', words: '30 of 30 wait more than 7 days', band: 3 },
      { stage: 'fix', words: '6 of 10 came back. LAN-1: 6 tries', band: 2 }
    ]);
  });
});
