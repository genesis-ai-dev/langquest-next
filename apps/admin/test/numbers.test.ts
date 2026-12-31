import { readdirSync, readFileSync } from 'node:fs';
import { pathBeside } from '../../../scripts/testFiles';
import { describe, expect, it } from 'vitest';
import { BLOCKS_LOGIC } from '../src/pageBlocks';
import { IL_LOGIC } from '../src/pageIssueLine';
import { ISSUE_LOGIC } from '../src/pageIssues';
import { LISTS_LOGIC } from '../src/pageLists';
import { QUESTIONS_LOGIC } from '../src/pageQuestions';
import { RESEARCH_LOGIC } from '../src/pageResearch';
import { START_LOGIC } from '../src/pageStart';
import { numberFaults, researchAlerts, researchWaiting, userIssueAlerts, type Research, type UserIssues } from '../src/sources/ops';
import { answersOf, orderAgainstRule, waysOf, type IssueFacts, type IssueWay, type Ways } from '../../../server/issueWay';
import { ruled, ruleFor, WAY_JS } from './ruled';

/**
 * One fact, one number (docs/decisions/2026-12-31-the-dashboard-checks-its-own-numbers.md): the six wrong rows of the
 * audit of 2026-12-31. Each test counts the same thing in every place that shows it.
 */
type Row = Record<string, unknown>;
interface Way { why: string; tab: string; pill: unknown; pr?: { number: number } | null; over?: number }
const pure = new Function(`${WAY_JS} ${ISSUE_LOGIC}; ${LISTS_LOGIC}; ${RESEARCH_LOGIC}; ${QUESTIONS_LOGIC}; ${IL_LOGIC}; ${START_LOGIC}; ${BLOCKS_LOGIC};
  return { issueWay, issueTabs, unlistedIssues, decisions, listRows, researchWay, researchTabs, yqAsk, yqByPr, yqAnswer, yqAlso, ilLife, ilWayState, claudeWork, issueNext, jobRows };`)() as {
  issueWay: (r: Row, prs: Row[] | null, notes?: Row[] | null, fix?: Row | null) => Way;
  issueTabs: (ways: Way[], chosen: string | null, unlisted?: number) => { count: Record<string, number> };
  unlistedIssues: (d: Row) => number;
  decisions: (ways: Way[]) => number;
  listRows: (part: string, d: Row) => { items: { s: string }[] }[];
  researchWay: (item: Row, notes?: Row[] | null) => Way;
  researchTabs: (ways: Way[], chosen: string | null, unlisted?: Row) => { count: Record<string, number> };
  yqAsk: (o: Row) => Row | null;
  yqByPr: (rows: Row[], goes?: Set<number>) => (Row & { also?: string[] })[];
  yqAnswer: (q: Row, how: string) => { note: string } | null;
  yqAlso: (q: Row) => string;
  ilLife: (steps: Row[], r: Row, way: Way | null, now: number, notes: Row[]) => { segs: { st: string }[]; now: string };
  claudeWork: (u: Row) => { state: string }[];
  issueNext: (o: Row) => { todo: string; ask: { label: string; text: string } | null };
  jobRows: (jobs: Row[], now: Row, sends?: Row) => { state: [string, string] }[];
};
/** A page's words for an issue, from the one rule's answer to its facts (ruled.ts). */
const logic = { ...pure, issueWay: (r: Row, prs: Row[], notes?: Row[] | null, fix?: Row | null, more?: Partial<IssueFacts>) => pure.issueWay(ruled(r, prs, notes, fix, more), prs, notes, fix) };
const NOW = Date.parse('2026-12-31T16:00:00Z');
const issue = (n: number, over: Row = {}): Row => ({ issue: 'LAN-' + n, issueUrl: null, title: 'T' + n, verdict: 'filed', state: 'Todo', closedAt: null, fixedBy: null, fixedAt: null, keys: ['k' + n], people: 1, firstAt: '2026-12-01T00:00:00Z', lookedAt: '2026-12-30T00:00:00Z', ...over });
const closed = { closedAt: '2026-12-20T00:00:00Z', state: 'Live' };

describe('User issues: one number of closed issues', () => {
  const list = [issue(1), issue(2), ...Array.from({ length: 6 }, (_, i) => issue(10 + i, { ...closed, verdict: i % 2 ? 'fixed' : 'filed' })), issue(0, { issue: null, verdict: 'fixed', fixedBy: 4, fixedAt: '2026-12-02T00:00:00Z' })];
  it.each([['every issue is in the list', 6, 0], ['the list is cut', 31, 25]])('the tab, the tile and the squares agree when %s', (_, all, cut) => {
    const d = { issues: list, open: 2, closed: all, fixed: 1 };
    expect(logic.unlistedIssues(d)).toBe(cut);
    const tabs = logic.issueTabs(list.map((r) => logic.issueWay(r, [])), null, logic.unlistedIssues(d)).count;
    const squares = logic.listRows('userissues', d)[0]!.items;
    expect(tabs.closed).toBe(all + 1);
    expect(squares.filter((x) => x.s === 'ok')).toHaveLength(all + 1);
    expect(squares.filter((x) => x.s === 'part')).toHaveLength(2);
    expect(tabs.all).toBe(squares.length);
  });
});

describe('One pull request is one decision', () => {
  const pr = { number: 1743, state: 'open', team: true, issues: [694, 695, 696, 697, 698].map((n) => 'LAN-' + n), title: 'x', url: '' };
  const ways = [694, 695, 696, 697, 698].map((n) => logic.issueWay(issue(n), [pr], [], n === 695 ? { decision: 'waits', pr: 1743 } : null));
  it('counts the five issues of one pull request once, and the others each', () => {
    expect(logic.issueTabs(ways, null).count.you).toBe(5);
    expect(logic.decisions(ways)).toBe(1);
    expect(logic.decisions([...ways, logic.issueWay(issue(1), [], [], { decision: 'none', reason: 'decision' }), logic.issueWay(issue(2), [], [], { decision: 'none', reason: 'decision' })])).toBe(3);
  });
  it('needs no answer for one that Claude works on now', () => {
    const again = logic.issueWay(issue(694), [{ ...pr, rewriting: true }], []);
    const asked = logic.issueWay(issue(1), [], [{ state: 'waiting' }], { decision: 'none', reason: 'decision' });
    expect([again.tab, asked.tab]).toEqual(['nofix', 'nofix']);
    expect(logic.decisions([again, asked])).toBe(0);
  });
  it('asks one question, names the other issues, and asks no more once a person answered one of them', () => {
    const rows = [694, 695, 696].map((n) => ({ id: 'LAN-' + n, issue: 'LAN-' + n, pr: 1743, no: { text: 'No.', then: '' }, yes: { text: 'merge it', then: '' } }));
    const got = logic.yqByPr([...rows, { id: 'LAN-1', issue: 'LAN-1', pr: null }]);
    expect(got.map((r) => r.issue)).toEqual(['LAN-694', 'LAN-1']);
    expect(logic.yqAlso(got[0]!)).toBe('LAN-695 and LAN-696');
    expect(logic.yqAnswer(got[0]!, 'no')!.note).toBe('No. It is also the pull request of LAN-695 and LAN-696: close each that needs no other fix.');
    // Yes stays the exact words that merge (scripts/agent-team.mjs saysMerge).
    expect(logic.yqAnswer(got[0]!, 'yes')!.note).toBe('merge it');
    expect(logic.yqByPr(rows, new Set([1743]))).toEqual([]);
  });
});

describe('Research: the state of the issue decides', () => {
  const item = (n: number, over: Row = {}): Row => ({ tag: 't' + n, issue: 'LAN-' + n, decision: 'recommend', action: 'ask', ask: { why: 'W', choices: [] }, kind: 'vulnerability', severity: 'high', state: 'Backlog', stands: 'open', closedAt: null, firstAt: '2026-12-20T00:00:00Z', at: '2026-12-20T00:00:00Z', ...over });
  const done = { state: 'Live', stands: 'fixed', closedAt: '2026-12-29T00:00:00Z' };
  // Every kind of item with every kind of pull request, record and message.
  const kinds: [Row, Partial<IssueFacts>?][] = [[{}, { ask: true }], [{ ask: null }, { queue: 'research' }], [{ action: 'fix' }], [done], [{ ...done, action: 'fix' }], [{ state: 'Canceled', stands: 'dropped', closedAt: '2026-12-29T00:00:00Z' }],
    [{ state: 'Deploying' }], [{ state: 'In Progress' }], [{}, { tried: NOW / 1000 }], [{ decision: 'watch', stands: 'watch', issue: null }], [{ decision: 'reject', stands: 'reject', issue: null }], [{ issue: null }]];
  const pulls: (Row | null)[] = [null, { state: 'open', autoMerge: true }, { state: 'open' }, { state: 'open', conflict: true, autoMerge: true }, { state: 'open', rewriting: true }, { state: 'closed', mergedAt: '2026-12-22T00:00:00Z' }];
  const fixes: (Row | null)[] = [null, { decision: 'waits', pr: 9 }, { decision: 'none', pr: null }, { decision: 'none', pr: null, plan: { next: 'Look again.', tries: 1 } }, { decision: 'none', pr: null, plan: { next: 'Look again.', tries: 3 } }];
  const notes: Row[][] = [[], [{ state: 'waiting' }], [{ state: 'answered' }]];
  it('a closed item waits on nobody, whatever its records say', () => {
    for (const p of pulls) for (const fix of fixes) for (const n of notes) {
      const prs = p ? [{ ...p, number: 9, issues: ['LAN-1'] }] : [], way = (over: Row) => logic.researchWay(ruled(item(1, over), prs, n, fix), n);
      expect(way(done)).toMatchObject({ tab: 'fixed', pill: ['Fixed', 'done'] });
      expect(way({ state: 'Canceled', stands: 'dropped', closedAt: '2026-12-29T00:00:00Z' }).tab).toBe('reject');
    }
  });
  it('the menu, the Overview and the page wait for the same items as the line of the server', () => {
    let k = 0;
    const items: Row[] = [], all: Ways = {}, shown: Way[] = [];
    for (const [kind, more] of kinds) for (const p of pulls) for (const fix of fixes) for (const n of notes) {
      const it0 = item(++k, kind), nr = 100 + (k % 7), prs = p ? [{ ...p, number: nr, issues: [it0.issue] }] : [];
      const w: IssueWay | null = ruleFor(it0, prs, n, fix && { ...fix, ...(fix.pr ? { pr: nr } : {}) }, more ?? {});
      items.push(it0);
      if (w && w.who !== 'done') all[it0.issue as string] = w;
      shown.push(logic.researchWay(w && w.who !== 'done' ? { ...it0, way: w } : it0, n));
    }
    const r = { items, lastAt: null } as unknown as Research, waits = researchWaiting(r, all);
    expect(waits.map((i) => i.tag)).toEqual(items.filter((_, i) => shown[i]!.tab === 'you').map((i) => i.tag));
    expect(waits.length).toBeGreaterThan(100);
    expect(answersOf(waits.map((i) => all[i.issue!]!))).toBe(logic.decisions(shown));
    expect(researchAlerts(r, all).find((a) => a.key === 'research-waits')?.count).toBe(logic.decisions(shown));
  });
  it('a closed hole is no serious hole that waits', () => {
    expect(researchAlerts({ items: [item(1, done)], lastAt: null } as unknown as Research)).toEqual([]);
  });
  it('counts the closed findings that the list leaves out', () => {
    const ways = [logic.researchWay(ruled(item(1), [], [], null, { ask: true })), logic.researchWay(item(2, done))];
    expect(logic.researchTabs(ways, null, { fixed: 40, dropped: 1, watch: 170, reject: 200 }).count).toMatchObject({ you: 1, fixed: 41, watch: 170, reject: 201, all: 413 });
  });
});

// Which facts make an issue one of these: server/issueWay.test.ts. Here: every place that shows it says the same.
describe('An issue that is open though its pull request ended (LAN-423, LAN-629)', () => {
  const at = (d: string) => `2026-12-${d}:00Z`;
  const fix = { decision: 'merge', reason: null, why: null, pr: 1186, at: at('16T09:27') };
  const ended = (state: string): Row => ({ number: 1186, state, mergedAt: at('16T10:37'), issues: ['LAN-423'] });
  const steps = [{ at: at('16T10:37'), kind: 'merged', pr: 1186 }, { at: at('16T09:27'), kind: 'fix', pr: 1186 }];
  it.each(['merged', 'closed'])('waits on a person in every place, and no place says that its fix merges: %s', (state) => {
    const prs = [ended(state)], r = ruled(issue(423), prs, [], fix), way = logic.issueWay(r, prs, [], fix);
    expect(way).toMatchObject({ why: 'over', tab: 'you', pill: 'Waits on you', over: 1186, pr: null });
    expect(logic.claudeWork({ issues: [r], fixes: { 'LAN-423': fix } })[0]!.state).toBe('over');
    const next = logic.issueNext({ way, issue: 'LAN-423', pr: null, fix: null, notes: [] });
    expect(next).toMatchObject({ ask: { label: 'Try again' } });
    expect(next.todo).toContain('Pull request 1186 is not open now');
    expect(logic.yqAsk({ issue: 'LAN-423', title: 'T', href: '#', way, pr: null, fix, offer: '' })).toMatchObject({ ask: 'Must Claude try again?', yes: { text: next.ask!.text } });
    expect(logic.researchWay({ ...r, decision: 'recommend', action: 'fix' })).toMatchObject({ tab: 'you', pill: ['Waits on you', 'you'], over: 1186 });
    const line = steps.map((s) => ({ at: s.at, k: s.kind, pr: s.pr, ...(s.kind === 'fix' ? { dec: 'merge', ver: 'review' } : {}) }));
    expect(logic.ilLife(line, r, way, NOW, []).now).toBe('you');
  });
  it('a message to Claude goes first', () => {
    expect(logic.issueWay(issue(423), [ended('merged')], [{ state: 'waiting' }], fix)).toMatchObject({ pill: 'Claude acts next' });
  });
  it('is no question while Claude writes it again, on Research as on User issues (LAN-657)', () => {
    const prs = [{ number: 1186, state: 'open', rewriting: true, issues: ['LAN-423'] }], r = ruled(issue(423), prs, [], { ...fix, decision: 'waits' });
    expect(logic.issueWay(r, prs, [], fix)).toMatchObject({ tab: 'nofix', pill: 'Claude writes it again' });
    expect(logic.researchWay({ ...r, decision: 'recommend', action: 'fix' })).toMatchObject({ tab: 'team', pill: ['Claude writes it again', 'claude'] });
  });
});

describe('Server jobs: phone notifications', () => {
  const job = { job: 'push_delivery', last_outcome: 'ok', runs: 3, failures: 0, streak: 0, stale: false };
  const state = (sends?: Row, over: Row = {}) => logic.jobRows([{ ...job, ...over }], {}, sends)[0]!.state;
  it('does not call a job the team ended stopped', () => {
    expect(state(undefined, { job: 'issues_copy', stale: true })).toEqual(['ok', 'Ended, as planned']);
  });
  const failed = { lastSentAt: '2026-12-11T20:03:00Z', lastFailedAt: '2026-12-11T20:19:00Z', lastArrivedAt: null, failedSince: 114 };
  it('says that every one failed, and that none went after a repair', () => {
    expect(state(failed)).toEqual(['warn', 'The last 114 notifications did not arrive. None went after Dec 11, so no send shows yet that a repair works.']);
    expect(state({ ...failed, lastSentAt: '2026-12-11T20:30:00Z', lastArrivedAt: '2026-12-02T12:00:00Z', failedSince: 1 })).toEqual(['bad', 'The last notification did not arrive. The newest that arrived is of Dec 2.']);
  });
  it('is in order once one arrived after the last that failed, and a stopped job says that first', () => {
    expect(state({ ...failed, lastArrivedAt: '2026-12-31T12:00:00Z', failedSince: 0 })).toEqual(['ok', 'In order']);
    expect(state()).toEqual(['ok', 'In order']);
    expect(state(failed, { stale: true })).toEqual(['bad', 'Stopped']);
  });
});

describe('Every place counts the same rows', () => {
  it('reads the marked rows, never the raw answer', () => {
    const dir = pathBeside('../src/', import.meta.url);
    const raw = readdirSync(dir).filter((f) => f.endsWith('.ts') && f !== 'pageFixes.ts').filter((f) => /okData\(results, '(userissues|research)'\)/.test(readFileSync(`${dir}/${f}`, 'utf8')));
    expect(raw).toEqual([]);
  });
});

describe('The dashboard checks itself on every read', () => {
  const u = (over: Partial<UserIssues> = {}) => ({ issues: [], open: 0, closed: 0, fixed: 0, noiseWeek: 0, last: null, ...over }) as UserIssues;
  it('writes one line with each rule that does not hold and its issues', () => {
    expect(userIssueAlerts(u({ faults: [] }))).toEqual([]);
    expect(userIssueAlerts(u({ faults: [{ rule: 'research-closed-open', n: 12, issues: ['LAN-1', 'LAN-2'] }] }))).toEqual([
      { level: 'watch', key: 'dashboard-numbers', count: 12, text: 'The dashboard shows wrong facts. LAN-1, LAN-2 and 10 more: Research lists the closed finding as open.' }]);
  });
  it('writes a line for each difference with GitHub, at most five, so that each gets its issue', () => {
    const items = [{ what: 'pull-state', pull: 7, ours: 'open', theirs: 'merged 2026-12-31T08:00:00.000Z' }, { what: 'merged-not-moved', pull: 9, issue: 'LAN-5', ours: 'In Progress', theirs: 'merged 2026-12-30 08:00 UTC' }];
    const said = (list: typeof items) => userIssueAlerts(u({ github: { comparedAt: '2026-12-31T09:30:00Z', items: list } })).map((a) => [a.key, a.subject, a.text]);
    expect(said([])).toEqual([]);
    expect(said(items)).toEqual([
      ['github-difference', 'PR 7', 'The dashboard said that PR 7 is open, and GitHub says merged 2026-12-31T08:00:00.000Z. The comparison last night corrected it.'],
      ['github-difference', 'LAN-5', 'LAN-5 is still In Progress on the dashboard, but its fix, PR 9, merged 2026-12-30 08:00 UTC.']]);
    const many = said(Array.from({ length: 8 }, (_, i) => ({ what: 'pull-missing', pull: i + 1, ours: 'not in the records', theirs: 'open' })));
    expect([many.length, many[4]![2]]).toEqual([5, 'The dashboard did not have PR 5, which is open on GitHub. The comparison last night added it. 3 more differences were found with it.']);
  });
  it('finds an issue that an agent takes next, though the page tells a person to act', () => {
    const facts: IssueFacts[] = [{ n: 1, state: 'Backlog', type: 'backlog', made: 0, queue: 'watch' }, { n: 2, state: 'Backlog', type: 'backlog', made: 0, queue: 'watch', pulls: [{ n: 9, state: 'open' }] }, { n: 3, state: 'Live', type: 'completed', made: 0, queue: 'watch' }];
    expect(orderAgainstRule(facts, waysOf(facts, 1000))).toEqual(['LAN-2']);
  });
  it('finds a fix that "merges by itself" for more than 3 days', () => {
    const fixes = { 'LAN-5': { decision: 'merge', pr: 9, at: '2026-12-17T19:27:00Z' } } as never;
    const ways = (w: Partial<IssueWay>): Ways => ({ 'LAN-5': { stage: 'merge', who: 'itself', why: 'merges', pr: 9, ...w } });
    const late = [{ rule: 'fix-merges-late', n: 1, issues: ['LAN-5'] }];
    expect(numberFaults({ fixes }, NOW)).toEqual([]);
    expect(numberFaults({ fixes, ways: ways({}) }, NOW)).toEqual(late);
    // Claude repairs it, but it does not merge.
    expect(numberFaults({ fixes, ways: ways({ who: 'claude', why: 'repairs' }) }, NOW)).toEqual(late);
    expect(numberFaults({ fixes, ways: ways({}) }, Date.parse('2026-12-18T00:00:00Z'))).toEqual([]);
    expect(numberFaults({ fixes, ways: ways({ who: 'person', why: 'over' }) }, NOW)).toEqual([]);
    // Another pull request than the record's, or a closed issue: nothing is late.
    expect(numberFaults({ fixes, ways: ways({ pr: 10 }) }, NOW)).toEqual([]);
    expect(numberFaults({ fixes, ways: {} }, NOW)).toEqual([]);
  });
});
