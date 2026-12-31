import { describe, expect, it } from 'vitest';
import { GROUPS } from '../src/pageOps';
import { OVERVIEW_HTML, OVERVIEW_LOGIC } from '../src/pageOverview';
import { mergedPull } from '../src/sources/releases';

interface Unread { title: string; error?: string }
const logic = new Function(`${OVERVIEW_LOGIC}; return { planOf, unreadSaid };`)() as {
  planOf: (results: Record<string, unknown>, now: number) => Plan;
  unreadSaid: (parts: Unread[]) => { title: string; said: string } | null;
};
interface Plan { used: number | null; gone: number | null; level: string; said: string; resetsAt: string | null; runsOut: string | null; readAt: string | null; old: boolean }
const ok = (data: unknown, alerts: unknown[] = []) => ({ state: 'ok', alerts, data });

describe('The Overview on one screen (docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md)', () => {
  it('keeps only what says what to act on: the map, the charts, the merges and More numbers are not on it', () => {
    for (const id of ['start-own', 'ov-waits', 'start-urgent', 'start-way', 'start-tiles', 'ov-later', 'start-watch', 'start-resolved']) expect(OVERVIEW_HTML).toContain('id="' + id + '"');
    for (const id of ['start-ask', 'start-plan', 'start-charts', 'start-shipped', 'start-more', 'sm-frame']) expect(OVERVIEW_HTML).not.toContain('id="' + id + '"');
    // What waits for a person is first, then the urgent problems beside what comes next, then today's numbers.
    const at = ['ov-waits', 'start-urgent', 'start-way', 'start-tiles'].map((id) => OVERVIEW_HTML.indexOf('id="' + id + '"'));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(OVERVIEW_HTML).not.toMatch(/You decide|Needs you|Your questions/);
    // The pages still have every part the Overview's numbers read.
    for (const part of ['people', 'clients']) expect(GROUPS.some((g) => (g.parts as readonly string[]).includes(part)), part).toBe(true);
  });

  it('says what the dashboard itself could not read as one row, and a reason shared by several parts once', () => {
    expect(logic.unreadSaid([])).toBeNull();
    expect(logic.unreadSaid([{ title: 'Nightly tests', error: 'GitHub answered HTTP 403.' }, { title: 'main and CI', error: 'GitHub answered HTTP 403' }, { title: 'Backups', error: 'Supabase answered 502' }]))
      .toEqual({ title: 'The dashboard could not read 3 parts', said: 'Nightly tests, main and CI: GitHub answered HTTP 403. Backups: Supabase answered 502.' });
    expect(logic.unreadSaid([{ title: 'Expo' }])).toEqual({ title: 'The dashboard could not read 1 part', said: 'Expo: unknown.' });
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
