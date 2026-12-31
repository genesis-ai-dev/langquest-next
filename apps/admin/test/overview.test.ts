import { describe, expect, it } from 'vitest';
import { GROUPS } from '../src/pageOps';
import { OVERVIEW_HTML, OVERVIEW_LOGIC } from '../src/pageOverview';
import { mergedPull } from '../src/sources/releases';

interface Unread { title: string; error?: string }
interface Way { row: { issue: string }; fix: { why?: string } | null; way: { why: string; tab: string; pr?: unknown; gone?: boolean } }
interface You { fixes: number; read: { issue: string }[]; live: { issue: string }[]; stopped: { issue: string }[]; ended: { issue: string }[] }
const logic = new Function(`${OVERVIEW_LOGIC}; return { planOf, unreadSaid, issuesYou, issuesYouSaid };`)() as {
  planOf: (results: Record<string, unknown>, now: number) => Plan;
  unreadSaid: (parts: Unread[]) => { title: string; said: string } | null;
  issuesYou: (ways: Way[]) => You;
  issuesYouSaid: (y: You) => string;
};
interface Plan { used: number | null; gone: number | null; level: string; said: string; resetsAt: string | null; runsOut: string | null; readAt: string | null; old: boolean }
const ok = (data: unknown, alerts: unknown[] = []) => ({ state: 'ok', alerts, data });

describe('The Overview on one screen (docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md)', () => {
  it('keeps only what says what to act on: the map, the charts, the merges and More numbers are not on it', () => {
    for (const id of ['start-tiles', 'start-own', 'start-you', 'start-decide', 'start-way', 'start-watch', 'start-resolved']) expect(OVERVIEW_HTML).toContain('id="' + id + '"');
    for (const id of ['start-ask', 'start-plan', 'start-charts', 'start-shipped', 'start-more', 'sm-frame']) expect(OVERVIEW_HTML).not.toContain('id="' + id + '"');
    // One word for a choice, the same as on each page and each card.
    expect(OVERVIEW_HTML).toContain('<h2 id="ov-decide">You decide</h2>');
    expect(OVERVIEW_HTML).not.toContain('This week, you decide');
    // The pages still have every part the Overview's numbers read.
    for (const part of ['people', 'clients']) expect(GROUPS.some((g) => (g.parts as readonly string[]).includes(part)), part).toBe(true);
  });

  it('says what the dashboard itself could not read as one row, and a reason shared by several parts once', () => {
    expect(logic.unreadSaid([])).toBeNull();
    expect(logic.unreadSaid([{ title: 'Nightly tests', error: 'GitHub answered HTTP 403.' }, { title: 'main and CI', error: 'GitHub answered HTTP 403' }, { title: 'Backups', error: 'Supabase answered 502' }]))
      .toEqual({ title: 'The dashboard could not read 3 parts', said: 'Nightly tests, main and CI: GitHub answered HTTP 403. Backups: Supabase answered 502.' });
    expect(logic.unreadSaid([{ title: 'Expo' }])).toEqual({ title: 'The dashboard could not read 1 part', said: 'Expo: unknown.' });
  });

  it('makes the user issues that wait on a person one row, by what waits, and calls a run that ended a run to try again', () => {
    const way = (issue: string, w: Way['way'], why?: string): Way => ({ row: { issue }, fix: why === undefined ? null : { why }, way: w });
    const y = logic.issuesYou([
      way('LAN-1', { why: 'read', tab: 'you', pr: { number: 9 } }),
      way('LAN-2', { why: 'stopped', tab: 'you' }, 'The cause is in another repository.'),
      way('LAN-3', { why: 'stopped', tab: 'you' }, "The manager's run ended before it wrote its verdict, so the cause is neither proven nor ruled out."),
      // A question on a problem that does not show now is a question all the same.
      way('LAN-4', { why: 'choice', tab: 'you', gone: true }),
      // No run came back at all, and a merged fix whose deploy failed.
      way('LAN-7', { why: 'noAnswer', tab: 'you' }), way('LAN-8', { why: 'outage', tab: 'you', pr: { number: 4 } }),
      // Not a person's: Claude acts next, or it is merged.
      way('LAN-5', { why: 'plan', tab: 'nofix' }), way('LAN-6', { why: 'deploys', tab: 'merged', pr: { number: 3 } })
    ]);
    expect([y.read, y.live, y.stopped, y.ended].map((l) => l.map((r) => r.issue))).toEqual([['LAN-1'], ['LAN-8'], ['LAN-2', 'LAN-4'], ['LAN-3', 'LAN-7']]);
    expect(logic.issuesYouSaid(y)).toBe("1 fix to read · 1 fix that did not go live · 2 where Claude stopped · 2 where Claude's run ended with no answer");
    expect(logic.issuesYouSaid({ read: [{ issue: 'a' }, { issue: 'b' }], fixes: 2, live: [], stopped: [], ended: [] })).toBe('2 fixes to read');
    // One pull request that fixes both is one fix to read.
    expect(logic.issuesYouSaid(logic.issuesYou([way('LAN-1', { why: 'read', tab: 'you', pr: { number: 9 } }), way('LAN-2', { why: 'stuck', tab: 'you', pr: { number: 9 } })]))).toBe('1 fix to read, for 2 issues');
  });
});

describe('A merge on main', () => {
  it("reads a merge commit's pull request and title, and a squashed one's", () => {
    expect(mergedPull('Merge pull request #504 from genesis-ai-dev/claude/x\n\nEach issue on a line shows its own fix')).toEqual({ pr: 504, title: 'Each issue on a line shows its own fix' });
    expect(mergedPull('Merge pull request #7 from o/b')).toEqual({ pr: 7, title: 'Pull request 7' });
    expect(mergedPull('Show the fix (LAN-158) (#500)\n\nbody')).toEqual({ pr: 500, title: 'Show the fix (LAN-158)' });
    expect(mergedPull("Merge remote-tracking branch 'origin/main' into x")).toBeNull();
  });
});

describe('The Frontier Claude plan monitor', () => {
  const resetsAt = '2026-11-26T00:00:00.000Z';
  const start = Date.parse(resetsAt) - 7 * 864e5;
  const at = (days: number) => start + days * 864e5;
  const plan = (used: number, readDay: number) => ({ claudeplan: ok({ repo: 'o/r', run: { url: 'https://github.com/o/r/actions/runs/1', at: new Date(at(readDay)).toISOString(), conclusion: 'success' },
    week: { used, resetsAt }, fiveHour: null, readAt: new Date(at(readDay)).toISOString(), said: null }) });

  it('sets the share used against the share of the week gone', () => {
    const p = logic.planOf(plan(0.2, 2.1), at(2.1));
    expect(p).toMatchObject({ used: 0.2, level: 'ok', said: 'Less used than the week gone.', runsOut: null, old: false });
    expect(p.gone).toBeCloseTo(0.3);
    expect(logic.planOf(plan(0.35, 2.1), at(2.1))).toMatchObject({ level: 'ok', said: 'About even with the week.' });
  });

  it('is a watch past 10 points ahead of the week, with when it runs out at that speed, and a problem at 90%', () => {
    const p = logic.planOf(plan(0.6, 2.1), at(2.1));
    expect(p).toMatchObject({ level: 'watch', said: 'Used faster than the week goes.' });
    expect(Date.parse(p.runsOut!)).toBeCloseTo(at(3.5), -3);
    expect(logic.planOf(plan(0.92, 6), at(6))).toMatchObject({ level: 'problem', said: 'Almost used up. The automatic jobs stop at 100%.' });
    expect(logic.planOf(plan(1, 6), at(6))).toMatchObject({ level: 'problem', runsOut: null });
  });

  it('says a reading is late, and never shows last week\'s reading or a missing one as a number', () => {
    expect(logic.planOf(plan(0.2, 2), at(2.5)).old).toBe(true);
    expect(logic.planOf(plan(0.9, 6.9), at(7.01))).toMatchObject({ used: null, level: 'none' });
    expect(logic.planOf({ claudeplan: ok({ repo: 'o/r', run: null, week: null, fiveHour: null, readAt: null, said: 'The plan has not been read yet.' }) }, at(1)))
      .toMatchObject({ used: null, said: 'The plan has not been read yet.' });
    expect(logic.planOf({ claudeplan: { state: 'error', alerts: [], error: 'x' } }, at(1))).toMatchObject({ used: null, said: 'Could not read' });
    expect(logic.planOf({}, at(1))).toMatchObject({ used: null, said: 'Loading…' });
  });
});
