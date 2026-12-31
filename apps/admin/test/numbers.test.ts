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
import { numberFaults, researchAlerts, researchAnswers, researchWaiting, userIssueAlerts, withOver, type Research, type UserIssues } from '../src/sources/ops';

/**
 * One fact, one number (docs/decisions/2026-12-31-the-dashboard-checks-its-own-numbers.md): the six wrong rows of the
 * audit of 2026-12-31. Each test counts the same thing in every place that shows it.
 */
type Row = Record<string, unknown>;
interface Way { tab: string; pill: unknown; pr?: { number: number } | null; over?: number }
const logic = new Function(`${ISSUE_LOGIC}; ${LISTS_LOGIC}; ${RESEARCH_LOGIC}; ${QUESTIONS_LOGIC}; ${IL_LOGIC}; ${START_LOGIC}; ${BLOCKS_LOGIC};
  return { issueWay, issueTabs, unlistedIssues, decisions, listRows, researchWay, researchTabs, yqAsk, markOver, yqByPr, yqAnswer, yqAlso, ilLife, ilWayState, claudeWork, issueNext, jobRows };`)() as {
  issueWay: (r: Row, prs: Row[] | null, notes?: Row[] | null, fix?: Row | null) => Way;
  issueTabs: (ways: Way[], chosen: string | null, unlisted?: number) => { count: Record<string, number> };
  unlistedIssues: (d: Row) => number;
  decisions: (ways: Way[]) => number;
  listRows: (part: string, d: Row) => { items: { s: string }[] }[];
  researchWay: (item: Row, fix: Row | null, notes?: Row[] | null, later?: string) => Way;
  researchTabs: (ways: Way[], chosen: string | null, unlisted?: Row) => { count: Record<string, number> };
  markOver: (rows: Row[], fixes: Row, github: Row | null, ud: Row) => Row[];
  yqAsk: (o: Row) => Row | null;
  yqByPr: (rows: Row[], goes?: Set<number>) => (Row & { also?: string[] })[];
  yqAnswer: (q: Row, how: string) => { note: string } | null;
  yqAlso: (q: Row) => string;
  ilLife: (steps: Row[], r: Row, way: Way | null, now: number, notes: Row[]) => { segs: { st: string }[]; now: string };
  claudeWork: (u: Row, now: number) => { state: string }[];
  issueNext: (o: Row) => { todo: string; ask: { label: string; text: string } | null };
  jobRows: (jobs: Row[], now: Row, sends?: Row) => { state: [string, string] }[];
};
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
  // Every kind of item with every kind of record and message.
  const kinds: Row[] = [{}, { ask: null }, { action: 'fix' }, done, { ...done, action: 'fix' }, { state: 'Canceled', stands: 'dropped', closedAt: '2026-12-29T00:00:00Z' }, { state: 'Deploying' }, { over: 9 }, { over: 9, action: 'fix' }, { decision: 'watch', stands: 'watch' }, { decision: 'reject', stands: 'reject', issue: null }];
  const fixes: (Row | null)[] = [null, { decision: 'merge', pr: 9 }, { decision: 'waits', pr: 9 }, { decision: 'none', pr: null }, { decision: 'none', pr: null, plan: { next: 'Look again.', tries: 1 } }, { decision: 'none', pr: null, plan: { next: 'Look again.', tries: 3 } }];
  const notes: Row[][] = [[], [{ state: 'waiting' }], [{ state: 'answered' }]];
  it('a closed item waits on nobody, whatever its records say', () => {
    for (const fix of fixes) for (const n of notes) {
      expect(logic.researchWay(item(1, done), fix, n)).toMatchObject({ tab: 'fixed', pill: ['Fixed', 'done'] });
      expect(logic.researchWay(item(1, { stands: 'dropped' }), fix, n).tab).toBe('reject');
    }
  });
  it('the menu, the Overview and the page wait for the same items as the line of the server', () => {
    let k = 0;
    const items: Row[] = [], fx: Row = {}, nt: Row = {}, ways: Way[] = [];
    for (const kind of kinds) for (const fix of fixes) for (const n of notes) {
      const it0 = item(++k, kind), f = fix && { ...fix, ...(fix.pr ? { pr: 100 + (k % 7) } : {}) };
      items.push(it0);
      if (it0.issue && f) fx[it0.issue as string] = f;
      if (it0.issue) nt[it0.issue as string] = n;
      ways.push(logic.researchWay(it0, it0.issue ? f : null, it0.issue ? n : null, ''));
    }
    const r = { items, notes: nt, fixes: fx, lastAt: null } as unknown as Research;
    expect(researchWaiting(r).map((i) => i.tag)).toEqual(items.filter((_, i) => ways[i]!.tab === 'you').map((i) => i.tag));
    expect(researchAnswers(r)).toBe(logic.decisions(ways));
    expect(researchAlerts(r).find((a) => a.key === 'research-waits')?.count).toBe(logic.decisions(ways));
  });
  it('a closed hole is no serious hole that waits', () => {
    expect(researchAlerts({ items: [item(1, done)], lastAt: null } as unknown as Research)).toEqual([]);
  });
  it('counts the closed findings that the list leaves out', () => {
    const ways = [logic.researchWay(item(1), null), logic.researchWay(item(2, done), null)];
    expect(logic.researchTabs(ways, null, { fixed: 40, dropped: 1, watch: 170, reject: 200 }).count).toMatchObject({ you: 1, fixed: 41, watch: 170, reject: 201, all: 413 });
  });
});

describe('An issue that opened again after its pull request merged (LAN-423)', () => {
  const at = (d: string) => `2026-12-${d}:00Z`;
  const fix = { decision: 'merge', reason: null, why: null, pr: 1186, at: at('17T19:27') };
  const steps = [{ at: at('17T19:27'), kind: 'fix', pr: 1186 }, { at: at('17T16:43'), kind: 'handed', pr: null }, { at: at('17T16:42'), kind: 'reopened', pr: null }, { at: at('16T10:37'), kind: 'merged', pr: 1186 }];
  const row = issue(423) as { issue: string; closedAt: null; state: string };
  const over = (r = row, f: Row = fix, s: Row[] = steps, order: Row[] = []) => withOver([r], { 'LAN-423': f } as never, { 'LAN-423': s } as never, order as never)[0]!.over;
  it('is marked, and not while a run, the order, a plan or a new pull request has it', () => {
    expect(over()).toBe(1186);
    expect(over(row, fix, steps, [{ issue: 'LAN-423' }])).toBeUndefined();
    expect(over(row, fix, [{ at: at('18T01:00'), kind: 'handed', pr: null }, ...steps])).toBeUndefined();
    expect(over(row, { ...fix, pr: 1200 })).toBeUndefined();
    expect(over(row, { ...fix, plan: { nextAt: at('19T00:00') } })).toBeUndefined();
    expect(over(row, { ...fix, plan: { nextAt: 'infinity' } })).toBe(1186);
    expect(over({ ...row, state: 'Deploying' })).toBeUndefined();
    expect(over({ ...row, state: 'In Progress' })).toBeUndefined();
    expect(over(row, fix, steps.filter((s) => s.kind !== 'merged'))).toBeUndefined();
  });
  it('waits on a person in every place, and no place says that its fix merges', () => {
    const r = { ...row, over: 1186 }, way = logic.issueWay(r, [], [], fix);
    expect(way).toMatchObject({ tab: 'you', pill: 'Waits on you', over: 1186, pr: null });
    expect(logic.claudeWork({ issues: [r], fixes: { 'LAN-423': fix } }, NOW)[0]!.state).toBe('again');
    const next = logic.issueNext({ way, issue: 'LAN-423', pr: null, fix: null, notes: [] });
    expect(next).toMatchObject({ ask: { label: 'Try again' } });
    expect(next.todo).toContain('Pull request 1186 is not open now');
    expect(logic.yqAsk({ issue: 'LAN-423', title: 'T', href: '#', tab: way.tab, pr: null, fix, over: way.over, offer: '' })).toMatchObject({ ask: 'Must Claude try again?', yes: { text: next.ask!.text } });
    const line = steps.map((s) => ({ at: s.at, k: s.kind, ...(s.pr ? { pr: s.pr } : {}), ...(s.kind === 'fix' ? { dec: 'merge', ver: 'review' } : {}) }));
    // Also before the page read the pull requests, when the card's way is not known yet.
    for (const w of [way, null]) {
      const life = logic.ilLife(line, r, w, NOW, []);
      expect(life.now).toBe('you');
      expect(life.segs.map((s) => s.st)).not.toContain('merging');
    }
  });
  it('a message to Claude goes first', () => {
    expect(logic.issueWay({ ...row, over: 1186 }, [], [{ state: 'waiting' }], fix)).toMatchObject({ pill: 'Claude acts next' });
  });
});

describe('A pull request that closed (LAN-629)', () => {
  const rows = [{ issue: 'LAN-629', state: 'Backlog', closedAt: null }], fixes = { 'LAN-629': { decision: 'waits', pr: 1620, at: '2026-12-27T09:04:00Z' } };
  const over = (github: Row | null, ud: Row = { order: [] }) => logic.markOver(rows, fixes, github, ud)[0]!.over;
  it('waits for a person as an issue with no fix, on Research too, once GitHub says that it is not open', () => {
    expect(over({ open: [1], prs: [] })).toBe(1620);
    expect(over({ open: [1620], prs: [] })).toBeUndefined();
    expect(over({ open: [], prs: [{ number: 1620, mergedAt: new Date().toISOString() }] })).toBeUndefined();
    expect(over({ open: [], prs: [] }, { order: [{ issue: 'LAN-629' }] })).toBeUndefined();
    expect(over({ open: [], prs: [] }, { order: [], steps: { 'LAN-629': [{ kind: 'handed', at: '2026-12-28T00:00:00Z' }] } })).toBeUndefined();
    // GitHub or the order was not read: nothing is known, so nothing is said.
    expect(over(null)).toBeUndefined();
    expect(over({ open: [], prs: [] }, {})).toBeUndefined();
    expect(logic.researchWay({ ...rows[0], decision: 'recommend', action: 'fix', over: 1620 }, fixes['LAN-629'])).toMatchObject({ tab: 'you', pill: ['Waits on you', 'you'] });
  });
  it('is no question while Claude writes it again, on Research as on User issues (LAN-657)', () => {
    expect(logic.researchWay({ ...rows[0], decision: 'recommend', action: 'fix', rewriting: true }, fixes['LAN-629'])).toMatchObject({ tab: 'team', pill: ['Claude writes it again', 'claude'] });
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
  it('finds a fix that "merges by itself" for more than 3 days', () => {
    const fixes = { 'LAN-5': { decision: 'merge', pr: 9, at: '2026-12-17T19:27:00Z' } } as never;
    const issues = [issue(5)] as never, order: never[] = [];
    expect(numberFaults({ issues, fixes }, NOW)).toEqual([]);
    expect(numberFaults({ issues, fixes, order }, NOW)).toEqual([{ rule: 'fix-merges-late', n: 1, issues: ['LAN-5'] }]);
    expect(numberFaults({ issues, fixes, order }, Date.parse('2026-12-18T00:00:00Z'))).toEqual([]);
    expect(numberFaults({ issues: [issue(5, { over: 9 })] as never, fixes, order }, NOW)).toEqual([]);
    expect(numberFaults({ issues: [issue(5, closed)] as never, fixes, order }, NOW)).toEqual([]);
  });
});
