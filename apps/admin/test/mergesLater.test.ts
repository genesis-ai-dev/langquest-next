import { describe, expect, it } from 'vitest';
import { CARD_LOGIC } from '../src/pageCards';
import { IL_LOGIC } from '../src/pageIssueLine';
import { ISSUE_LOGIC, ISSUE_SCRIPT } from '../src/pageIssues';
import { RESEARCH_LOGIC } from '../src/pageResearch';
import { beingRewritten, CONFLICT_READS, fixPrs, mergesAfter, withConflicts, type FixPr } from '../src/sources/fixes';

// A repair that merges by itself after one day (docs/decisions/2026-12-31-one-list-with-all-the-questions.md): the line
// in its pull request says when, and every page says the time and has the button that stops it, never "Waits on you".

type Row = Record<string, unknown>;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
// The two one-line functions of the drawing code that find a record's pull request.
const finds = ISSUE_SCRIPT.match(/^function (readPrs|laterOf)\(.*$/gm)!.join('\n');
const logic = new Function('esc', `let fixData = null; ${ISSUE_LOGIC}\n${finds}; return { issueWay, issueNext, issueTrack, mergesLater, mergesSaid, laterOf, prs: (list) => { fixData = { state: 'ok', data: { prs: list } }; } };`)(esc) as {
  issueWay: (r: Row, prs: Row[], notes?: Row[] | null, fix?: Row | null) => Row & { tab: string; pill: string };
  issueNext: (o: Row) => { todo: string; ask: { label: string; text: string } | null; short?: string };
  issueTrack: (o: Row) => { dots: { key: string; sub: string; state: string }[]; who: string };
  mergesLater: (pr: Row | null, fix?: Row | null) => string;
  mergesSaid: (iso: string, now?: number) => string;
  laterOf: (fix: Row | null) => string;
  prs: (list: Row[]) => void;
};
const LINE = '<!-- agent-team: merges after 2027-01-01T05:00:00.000Z -->';
const pull = (over: Row = {}) => ({ number: 41, title: 'LAN-1: x', html_url: 'https://github.com/o/r/pull/41', body: `Fixes LAN-1\n${LINE}\nMore`, merged_at: null, state: 'open', draft: false, updated_at: '2026-12-31T00:00:00Z', head: { ref: 'user-issue/lan-1' }, ...over });
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();
const NOW = at(30, 12), MERGES = new Date(at(31, 21)).toISOString();
const pr = (over: Row = {}): Row => ({ number: 41, state: 'open', title: 'x', issues: ['LAN-1'], team: true, mergedAt: null, mergesAt: MERGES, ...over });
const fix = { decision: 'merge', reason: null, pr: 41 };

describe('the line that says when a pull request merges', () => {
  it('counts only in the first three lines, with a valid date', () => {
    expect(mergesAfter(LINE)).toBe('2027-01-01T05:00:00.000Z');
    expect(mergesAfter(`a\nb\n${LINE}`)).toBe('2027-01-01T05:00:00.000Z');
    expect(mergesAfter(`a\nb\nc\n${LINE}`)).toBe('');
    expect(mergesAfter('<!-- agent-team: merges after 2027-13-41T99:00:00Z -->')).toBe('');
    expect(mergesAfter('<!-- agent-team: merges after tomorrow -->')).toBe('');
    expect(mergesAfter(null)).toBe('');
  });

  it('is on an open pull request only', () => {
    const now = Date.parse('2026-12-31T12:00:00Z');
    expect(fixPrs([pull()] as never, now)[0]?.mergesAt).toBe('2027-01-01T05:00:00.000Z');
    expect(fixPrs([pull({ merged_at: '2026-12-31T10:00:00Z', state: 'closed' })] as never, now)[0]).not.toHaveProperty('mergesAt');
    expect(fixPrs([pull({ body: 'Fixes LAN-1' })] as never, now)[0]).not.toHaveProperty('mergesAt');
  });
});

describe('a repair that Claude writes again after the daily check', () => {
  const AT = '2026-12-31T10:41:00.000Z', now = Date.parse('2026-12-31T11:30:00Z');
  const body = (finding: string, again = AT, said = 'It keeps an old name.') => `**It waits for a developer.** x\n\n**The daily check, 2026-12-31 (a fault):** ${said}\n\n<!-- agent-team: checked ${AT} ${'a'.repeat(40)} ${finding} -->\n\n<!-- agent-team: again 1 ${again} -->`;
  it('is known from the two hidden lines, until Claude said what came of it', () => {
    expect(beingRewritten(body('repair'), now)).toBe(true);
    expect(beingRewritten(body('simpler'), now)).toBe(true);
    expect(beingRewritten(body('correct'), now)).toBe(false);
    expect(beingRewritten(body('repair', '2026-12-30T10:41:00.000Z'), now)).toBe(false);
    expect(beingRewritten(body('repair', AT, 'It keeps an old name. **Then:** The new version did not pass.'), now)).toBe(false);
    // A run that ended without a word: a person sees the question again.
    expect(beingRewritten(body('repair'), now + 86_400_000)).toBe(false);
    expect(fixPrs([pull({ body: `LAN-1 ${body('repair')}` })] as never, now)[0]?.rewriting).toBe(true);
  });
  it('is no question meanwhile, and the card says who acts', () => {
    const open = pr({ mergesAt: undefined, rewriting: true, conflict: true }), waits = { decision: 'waits', reason: 'review', pr: 41 };
    const way = logic.issueWay({ issue: 'LAN-1' }, [open], [], waits);
    expect(way.pill).toBe('Claude writes it again');
    expect(logic.issueNext({ issue: 'LAN-1', way, pr: open, fix: waits, notes: [] })).toMatchObject({ todo: expect.stringMatching(/^Nothing\. .*Claude writes it again now/), ask: null });
  });
});

describe('the merge state of each repair that waits', () => {
  const open = (number: number, team: boolean): FixPr => ({ number, title: 't', url: 'u', state: 'open', mergedAt: null, issues: ['LAN-1'], ...(team ? { team } : {}) });
  it('is read for every repair of the team, also the ones behind 12 newer pull requests', async () => {
    const prs = [...Array.from({ length: 20 }, (_, i) => open(i + 1, false)), ...Array.from({ length: 15 }, (_, i) => open(i + 101, true))];
    const read: number[] = [];
    await withConflicts(prs, async (n) => { read.push(n); return { mergeable_state: n === 115 ? 'dirty' : 'clean' }; });
    expect(read.filter((n) => n > 100)).toHaveLength(15);
    expect(read.filter((n) => n < 100)).toHaveLength(12);
    expect(prs.find((p) => p.number === 115)?.conflict).toBe(true);
  });

  it('costs at most 40 requests, and is read again when GitHub did not know it yet', async () => {
    const many = Array.from({ length: 60 }, (_, i) => open(i + 1, true));
    let reads = 0;
    await withConflicts(many, async () => { reads++; return { mergeable_state: 'unknown' }; });
    expect(reads).toBe(CONFLICT_READS);
    const one = [open(1, true)], answers = ['unknown', 'dirty'];
    await withConflicts(one, async () => ({ mergeable_state: answers.shift()! }));
    expect(one[0]?.conflict).toBe(true);
  });
});

describe('a repair that merges by itself after one day', () => {
  it('waits on nobody: Claude acts next, with the time in the reader\'s clock and Stop it', () => {
    const way = logic.issueWay({ issue: 'LAN-1', keys: [] }, [pr()], [], fix);
    expect(way).toMatchObject({ tab: 'claude', pill: 'Merges by itself' });
    const next = logic.issueNext({ way, pr: pr(), fix, notes: [], issue: 'LAN-1', now: NOW });
    expect(next.todo).toBe('Nothing. Pull request 41 merges tomorrow at 9:00 PM. Tap Stop it to keep it.');
    expect(next.ask).toEqual({ label: 'Stop it', text: 'Stop it. Wait for my yes.' });
    // No action for a person: the timeline shows none.
    expect(next.short).toBeUndefined();
    const track = logic.issueTrack({ way: { tab: 'claude', pr: pr() }, fix, notes: [], firstAt: '2026-12-20', now: NOW });
    expect(track.dots.find((d) => d.key === 'merge')).toMatchObject({ state: 'wait', sub: 'by itself, tomorrow, 9:00 PM' });
    expect(track.who).not.toBe('you');
  });

  it('says today, a date, or the next run once its time is over', () => {
    expect(logic.mergesSaid(MERGES, at(31, 8))).toBe('merges today at 9:00 PM');
    expect(logic.mergesSaid(MERGES, at(20, 8))).toBe('merges on Dec 31 at 9:00 PM');
    expect(logic.mergesSaid(MERGES, at(31, 22))).toBe('merges at the next run of the watch');
  });

  it('is an ordinary question once a person stopped it, or when it cannot merge', () => {
    expect(logic.mergesLater(pr(), { decision: 'waits', reason: 'instruction', pr: 41 })).toBe('');
    expect(logic.issueWay({ issue: 'LAN-1', keys: [] }, [pr()], [], { decision: 'waits', reason: 'instruction', pr: 41 })).toMatchObject({ tab: 'you', pill: 'Waits on you' });
    expect(logic.mergesLater(pr({ conflict: true }))).toBe('');
    expect(logic.mergesLater(pr({ autoMerge: true }))).toBe('');
    expect(logic.mergesLater(null)).toBe('');
  });

  it('is found from the team\'s record of a research item, a line and the timeline too', () => {
    logic.prs([pr()]);
    expect(logic.laterOf(fix)).toBe(MERGES);
    expect(logic.laterOf({ ...fix, pr: 42 })).toBe('');
    const { researchWay } = new Function(`${RESEARCH_LOGIC}; return { researchWay };`)() as { researchWay: (i: Row, f: Row, n: Row[], later: string) => Row };
    expect(researchWay({ decision: 'recommend', action: 'ask' }, fix, [], MERGES)).toEqual({ tab: 'team', pill: ['Merges by itself', 'claude'] });
    const { lineWay } = new Function(`${CARD_LOGIC}; return { lineWay };`)() as { lineWay: (f: Row, alone: unknown, asked: boolean) => Row };
    expect(lineWay({ state: 'open', issues: ['LAN-1'] }, 'later', false)).toMatchObject({ pill: ['Merges by itself', 'claude'] });
    const { ilWayState } = new Function(`${IL_LOGIC}; return { ilWayState };`)() as { ilWayState: (w: Row) => string };
    expect(ilWayState({ tab: 'claude', pill: 'Merges by itself' })).toBe('merging');
  });
});
