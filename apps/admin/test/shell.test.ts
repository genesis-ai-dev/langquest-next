import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { GROUPS } from '../src/pageOps';
import { ICONS, NAV, SHELL_LOGIC } from '../src/pageShell';

type NavState = Record<string, { count: number; dot: string }>;
const logic = new Function(`${SHELL_LOGIC}; return { navState, navTrend, navSpark };`)() as {
  navState: (sections: typeof GROUPS, results: Record<string, unknown>, levels: string[]) => NavState;
  navTrend: (days: unknown, now: number, today: number) => (number | null)[];
  navSpark: (values: (number | null)[]) => string;
};
const LEVELS = ['urgent', 'problem', 'watch'];
const okSection = { state: 'ok', alerts: [] };
const all = (state: unknown): Record<string, unknown> => Object.fromEntries(GROUPS.flatMap((g) => [...g.parts]).map((p) => [p, state]));

describe('the menu', () => {
  it('has every section but Look up exactly once, each with its drawing', () => {
    const ids = NAV.flatMap((g) => [...g.ids]);
    expect([...ids].sort()).toEqual(GROUPS.filter((g) => g.parts.length).map((g) => g.id).sort());
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of [...ids, 'overview', 'all']) expect(ICONS[id], id).toBeTruthy();
  });

  it('is on the page with the top line, and loads nothing from another host', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain('<nav class="nav" id="nav" aria-label="Pages">');
    expect(html).toContain('<h1 id="view-title">');
    expect(html).toContain('<form class="look" id="start-look" role="search">');
    // The page's policy allows no style attribute and no outside font or picture.
    expect(html).not.toMatch(/<[a-z][^>]*\sstyle=/);
    expect(html).not.toMatch(/https:\/\/fonts\./);
  });

  it('counts every line its page lists, a part not read as one, and shows the most urgent level', () => {
    const results = {
      ...all(okSection),
      jobs: { state: 'ok', alerts: [{ level: 'problem', text: 'a' }, { level: 'urgent', text: 'b' }, { level: 'watch', text: 'c' }] },
      clients: { state: 'ok', alerts: [{ level: 'watch', text: 'w' }] },
      people: { state: 'error', alerts: [], error: 'down' }
    };
    const st = logic.navState(GROUPS, results, LEVELS);
    expect(st.jobs).toEqual({ count: 3, dot: 'urgent' });
    expect(st.phones).toEqual({ count: 1, dot: 'watch' });
    // A part that could not be read is a line to watch, as on the Overview and the page.
    expect(st.people).toEqual({ count: 1, dot: 'watch' });
    expect(st.database).toEqual({ count: 0, dot: 'ok' });
    expect(st.lookup).toBeUndefined();
  });

  it('counts each issue a line names, not the line: 20 open user issues are 20 (Caleb, 2026-12-02)', () => {
    const results = {
      ...all(okSection),
      userissues: { state: 'ok', alerts: [{ level: 'watch', key: 'user-issues-open', count: 20, text: '20 user issues open in Linear (User issues).' }] },
      nightly: { state: 'ok', alerts: [{ level: 'watch', key: 'nightly-failed', count: 3, text: 'a' }, { level: 'problem', key: 'nightly-broke', text: 'b' }] },
      // A count that is not a whole number above one counts the line once.
      research: { state: 'ok', alerts: [{ level: 'watch', count: 0, text: 'c' }, { level: 'watch', count: 'x', text: 'd' }, { level: 'watch', count: 2.5, text: 'e' }] }
    };
    const st = logic.navState(GROUPS, results, LEVELS);
    expect(st.userissues).toEqual({ count: 20, dot: 'watch' });
    expect(st.nightly).toEqual({ count: 4, dot: 'problem' });
    expect(st.research!.count).toBe(4);
  });

  it('draws the last 7 days as the watch kept them, and today as the page counts it now', () => {
    const today = Date.parse('2026-12-10T03:00:00Z');
    const days = [['2026-12-02', 9], ['2026-12-03', 2], ['2026-12-05', 4], ['2026-12-09', 5], ['2026-12-10', 7]];
    // The 2nd is 8 days ago, so not drawn; the kept value for today gives way to the page's own count.
    expect(logic.navTrend(days, 6, today)).toEqual([2, null, 4, null, null, null, 5, 6]);
    // Days before 2026-12-02 kept lines, not issues (20 open user issues kept as 1): the line leaves them out.
    expect(logic.navTrend([['2026-11-30', 1], ['2026-12-01', 1], ['2026-12-03', 20]], 21, Date.parse('2026-12-04T03:00:00Z')))
      .toEqual([null, null, null, null, null, null, 20, 21]);
    const svg = logic.navSpark([2, null, 4, null, null, null, 5, 6]);
    expect(svg).toContain('<polyline points="1.5,');
    expect(svg).toContain('data-tip="Last 7 days: 2 · – · 4 · – · – · – · 5 · 6"');
    expect(logic.navSpark([null, null, null, null, null, null, null, 3])).toBe('');
    expect(logic.navSpark([0, 0, null, 0, 0, 0, 0, 0])).toBe('');
    expect(logic.navTrend(null, 0, today)).toEqual([null, null, null, null, null, null, null, 0]);
  });

  it('says a section still loads or is not connected, never OK before every part answered', () => {
    expect(logic.navState(GROUPS, {}, LEVELS).releases).toEqual({ count: 0, dot: 'wait' });
    const part = { ...all(okSection) };
    delete part.expo;
    expect(logic.navState(GROUPS, part, LEVELS).releases!.dot).toBe('wait');
    expect(logic.navState(GROUPS, all({ state: 'off', alerts: [], setup: 'x' }), LEVELS).stores!.dot).toBe('off');
  });
});
