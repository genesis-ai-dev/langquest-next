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

  it('draws the last 7 days as the watch kept them, and today as the page counts it now', () => {
    const today = Date.parse('2026-11-30T03:00:00Z');
    const days = [['2026-11-22', 9], ['2026-11-23', 2], ['2026-11-25', 4], ['2026-11-29', 5], ['2026-11-30', 7]];
    // The 22nd is 8 days ago, so not drawn; the kept value for today gives way to the page's own count.
    expect(logic.navTrend(days, 6, today)).toEqual([2, null, 4, null, null, null, 5, 6]);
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
