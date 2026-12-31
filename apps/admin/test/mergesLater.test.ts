import { describe, expect, it } from 'vitest';
import { CARD_LOGIC } from '../src/pageCards';
import { IL_LOGIC } from '../src/pageIssueLine';
import { ISSUE_LOGIC } from '../src/pageIssues';
import { RESEARCH_LOGIC } from '../src/pageResearch';
import { ruled, WAY_JS } from './ruled';

// A repair that merges by itself after one day (docs/decisions/2026-12-31-one-list-with-all-the-questions.md): the line
// in its pull request says when, and every page says the time and has the button that stops it, never "Waits on you".

type Row = Record<string, unknown>;
type Way = Row & { why: string; tab: string; pill: string; pr: Row | null; later?: string };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const logic = new Function('esc', `${WAY_JS} ${ISSUE_LOGIC}; ${RESEARCH_LOGIC}; ${CARD_LOGIC}; ${IL_LOGIC}; return { issueWay, issueNext, issueTrack, mergesSaid, researchWay, lineWay, ilWayState };`)(esc) as {
  issueWay: (r: Row, prs: Row[], notes?: Row[] | null, fix?: Row | null) => Way;
  issueNext: (o: Row) => { todo: string; ask: { label: string; text: string } | null; short?: string };
  issueTrack: (o: Row) => { dots: { key: string; sub: string; state: string }[]; who: string };
  mergesSaid: (iso: string, now?: number) => string;
  researchWay: (i: Row, n: Row[]) => Row;
  lineWay: (f: Row, rule: Way) => Row;
  ilWayState: (w: Way) => string;
};
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();
const NOW = at(30, 12), MERGES = new Date(at(31, 21)).toISOString();
const pr = (over: Row = {}): Row => ({ number: 41, state: 'open', title: 'x', issues: ['LAN-1'], team: true, mergedAt: null, mergesAt: MERGES, ...over });
const fix = { decision: 'merge', reason: null, pr: 41 };
/** What the card says, from the one rule's answer to these facts (ruled.ts). */
const wayOf = (p: Row, f: Row | null = fix) => logic.issueWay(ruled({ issue: 'LAN-1', keys: [] }, [p], [], f), [p], [], f);

describe('a repair that Claude writes again after the daily check', () => {
  it('is no question meanwhile, and the card says who acts', () => {
    const open = pr({ mergesAt: undefined, rewriting: true, conflict: true }), waits = { decision: 'waits', reason: 'review', pr: 41 };
    const way = wayOf(open, waits);
    expect(way.pill).toBe('Claude writes it again');
    expect(logic.issueNext({ issue: 'LAN-1', way, pr: open, fix: waits, notes: [] })).toMatchObject({ todo: expect.stringMatching(/^Nothing\. .*Claude writes it again now/), ask: null });
  });
});

describe('a repair that merges by itself after one day', () => {
  it('waits on nobody: Claude acts next, with the time in the reader\'s clock and Stop it', () => {
    const way = wayOf(pr());
    expect(way).toMatchObject({ why: 'day', tab: 'claude', pill: 'Merges by itself', later: MERGES });
    const next = logic.issueNext({ way, pr: pr(), fix, notes: [], issue: 'LAN-1', now: NOW });
    expect(next.todo).toBe('Nothing. Pull request 41 merges tomorrow at 9:00 PM. Tap Stop it to keep it.');
    expect(next.ask).toEqual({ label: 'Stop it', text: 'Stop it. Wait for my yes.' });
    // No action for a person: the timeline shows none.
    expect(next.short).toBeUndefined();
    const track = logic.issueTrack({ way, fix, notes: [], firstAt: '2026-12-20', now: NOW });
    expect(track.dots.find((d) => d.key === 'merge')).toMatchObject({ state: 'wait', sub: 'by itself, tomorrow, 9:00 PM' });
    expect(track.who).not.toBe('you');
  });

  it('says today, a date, or the next run once its time is over', () => {
    expect(logic.mergesSaid(MERGES, at(31, 8))).toBe('merges today at 9:00 PM');
    expect(logic.mergesSaid(MERGES, at(20, 8))).toBe('merges on Dec 31 at 9:00 PM');
    expect(logic.mergesSaid(MERGES, at(31, 22))).toBe('merges at the next run of the watch');
  });

  it('is an ordinary question once a person stopped it', () => {
    expect(wayOf(pr(), { decision: 'waits', reason: 'instruction', pr: 41 })).toMatchObject({ why: 'read', tab: 'you', pill: 'Waits on you' });
  });

  it('that cannot merge is Claude\'s to repair when the team made it, and a question when another did', () => {
    expect(wayOf(pr({ conflict: true }))).toMatchObject({ why: 'repairs', tab: 'claude', pill: 'Claude repairs it' });
    expect(wayOf(pr({ conflict: true, team: false }))).toMatchObject({ why: 'stuck', tab: 'you' });
    // With automatic merge on, the checks decide, not the day.
    expect(wayOf(pr({ autoMerge: true }))).toMatchObject({ why: 'merges', pill: 'Merges when checks pass' });
  });

  it('is the same on Research, on a line of another page and on the timeline', () => {
    const item = { decision: 'recommend', action: 'ask', issue: 'LAN-1' };
    expect(logic.researchWay(ruled(item, [pr()], [], fix), [])).toMatchObject({ tab: 'team', pill: ['Merges by itself', 'claude'], later: MERGES });
    expect(logic.lineWay({ state: 'open', issues: ['LAN-1'] }, wayOf(pr()))).toMatchObject({ pill: ['Merges by itself', 'claude'] });
    expect(logic.ilWayState(wayOf(pr()))).toBe('merging');
  });
});
