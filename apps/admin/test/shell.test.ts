import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { GROUPS } from '../src/pageOps';
import { ICONS, MENU_SCRIPT, NAV, SHELL_LOGIC } from '../src/pageShell';

type NavState = Record<string, { count: number; dot: string }>;
const logic = new Function(`${SHELL_LOGIC}; return { navState, navFold };`)() as {
  navState: (sections: typeof GROUPS, results: Record<string, unknown>, levels: string[], acts?: (a: { level: string; key?: string }, part: string) => boolean) => NavState;
  navFold: (ids: readonly string[], st: NavState, levels: string[]) => { count: number; dot: string };
};
const LEVELS = ['urgent', 'problem', 'watch'];
const okSection = { state: 'ok', alerts: [] };
const all = (state: unknown): Record<string, unknown> => Object.fromEntries(GROUPS.flatMap((g) => [...g.parts]).map((p) => [p, state]));

describe('the menu', () => {
  it('has every section but Look up exactly once, each with its drawing', () => {
    const ids = NAV.flatMap((g) => [...g.ids]);
    expect([...ids].sort()).toEqual(GROUPS.filter((g) => g.parts.length).map((g) => g.id).sort());
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of [...ids, 'overview', 'systems', 'map', 'all']) expect(ICONS[id], id).toBeTruthy();
  });

  it('is short: a line for each page of the product and of care, one line for the systems, and the Map', async () => {
    expect(NAV.map((g) => g.title)).toEqual(['The product', 'Care', 'Systems']);
    // The pages behind the scenes are one menu line that opens a page with a row for each (docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md).
    expect(NAV.filter((g) => g.fold).map((g) => [g.fold, [...g.ids]])).toEqual([['systems', ['jobs', 'database', 'traffic', 'storage', 'access', 'timings', 'helprecordings']]]);
    // Issues, where the team's issues are kept since they left Linear (docs/decisions/2026-12-21-issues-move-from-linear-into-the-database.md), made it 13.
    // Emails to the team, where each address chooses its emails (docs/decisions/2026-12-29-each-address-chooses-which-emails-it-gets.md), made it 14.
    // Agent sessions, the record of the agents that use the app (docs/decisions/2026-12-31-agents-use-the-app-as-people-do.md), made it 15.
    expect(NAV.filter((g) => !g.fold).flatMap((g) => [...g.ids]).length).toBe(15);
    // What the stores say is on Releases, so no page of its own.
    expect(GROUPS.some((g) => (g.id as string) === 'stores')).toBe(false);
    expect([...GROUPS.find((g) => g.id === 'releases')!.parts]).toEqual(expect.arrayContaining(['googleplay', 'appstore']));
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain("navLine('#map', 'map', 'Map', v.name === 'map')");
    // No line for every section on one page, and no small line of the last 7 days.
    expect(html).not.toContain('All sections\', v.name');
    expect(html).not.toContain('navSpark');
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

  it('has a button that makes it a strip of drawings, which the browser remembers, and each drawing keeps its page’s name', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toMatch(/<button id="menu-size" type="button" aria-controls="nav" aria-expanded="true" aria-label="Collapse the menu">/);
    // Its names use the chart box (pageHover.ts), so it runs after that part.
    expect(html.indexOf("hvOn('#menu-size, #nav a', menuName)")).toBeGreaterThan(html.indexOf('const hvOwn = []'));
    const run = (stored: string | null) => {
      const classes = new Set<string>(), attrs: Record<string, string> = {}, store: Record<string, string> = stored ? { 'lq-ops-menu': stored } : {};
      let click = () => {}, resized = 0;
      const el = { setAttribute: (k: string, v: string) => { attrs[k] = v; }, addEventListener: (t: string, f: () => void) => { if (t === 'click') click = f; } };
      const classList = { contains: (c: string) => classes.has(c), toggle: (c: string, on: boolean) => { if (on) classes.add(c); else classes.delete(c); } };
      new Function('document', 'localStorage', 'window', '$', 'hvHide', 'hvOn', MENU_SCRIPT)(
        { body: { classList } }, { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } },
        { dispatchEvent: () => { resized++; } }, () => el, () => {}, () => {});
      return { small: () => classes.has('menu-small'), attrs, store, click: () => click(), resized: () => resized };
    };
    const first = run(null);
    expect([first.small(), first.attrs['aria-expanded']]).toEqual([false, 'true']);
    first.click();
    expect([first.small(), first.attrs['aria-expanded'], first.attrs['aria-label'], first.resized()]).toEqual([true, 'false', 'Expand the menu', 1]);
    const next = run(first.store['lq-ops-menu']!);
    expect(next.small()).toBe(true);
    next.click();
    expect([next.small(), next.attrs['aria-label'], run(next.store['lq-ops-menu']!).small()]).toEqual([false, 'Collapse the menu', false]);
  });

  it('counts the rows that wait on a person, each line as one row, and shows the most urgent level', () => {
    const results = {
      ...all(okSection),
      jobs: { state: 'ok', alerts: [{ level: 'problem', text: 'a' }, { level: 'urgent', text: 'b' }, { level: 'watch', text: 'c' }] },
      clients: { state: 'ok', alerts: [{ level: 'watch', text: 'w' }] },
      people: { state: 'error', alerts: [], error: 'down' }
    };
    const st = logic.navState(GROUPS, results, LEVELS);
    // Act now and Fix soon need a person; a line to watch does not, so it is no row of the number.
    expect(st.jobs).toEqual({ count: 2, dot: 'urgent' });
    expect(st.phones).toEqual({ count: 0, dot: 'watch' });
    // A part that could not be read is the dashboard's own fault: it turns the dot, and is nothing for the reader to do.
    expect(st.people).toEqual({ count: 0, dot: 'watch' });
    expect(st.database).toEqual({ count: 0, dot: 'ok' });
    expect(st.lookup).toBeUndefined();
  });

  it('counts a line once, whatever number its words name: "20 user issues open" is one row, never 20', () => {
    const results = {
      ...all(okSection),
      userissues: { state: 'ok', alerts: [{ level: 'watch', key: 'user-issues-open', count: 20, text: '20 user issues open (User issues).' }] },
      nightly: { state: 'ok', alerts: [{ level: 'watch', key: 'nightly-failed', count: 3, text: 'a' }, { level: 'problem', key: 'nightly-broke', count: 611, text: 'b' }] }
    };
    const st = logic.navState(GROUPS, results, LEVELS);
    expect(st.userissues).toEqual({ count: 0, dot: 'watch' });
    expect(st.nightly).toEqual({ count: 1, dot: 'problem' });
    // The page says which lines wait on a person (pageSummary.ts lineBucket: a choice at Watch is one too).
    const acts = (a: { level: string; key?: string }) => a.level !== 'watch' || a.key === 'nightly-failed';
    expect(logic.navState(GROUPS, results, LEVELS, acts).nightly).toEqual({ count: 2, dot: 'problem' });
  });

  it('gives the folded Systems line the rows of all its pages and their most urgent dot', () => {
    const st: NavState = { jobs: { count: 2, dot: 'problem' }, database: { count: 0, dot: 'ok' }, storage: { count: 1, dot: 'watch' }, access: { count: 0, dot: 'wait' } };
    expect(logic.navFold(['jobs', 'database', 'storage', 'access'], st, LEVELS)).toEqual({ count: 3, dot: 'problem' });
    expect(logic.navFold(['database', 'access'], st, LEVELS)).toEqual({ count: 0, dot: 'wait' });
    expect(logic.navFold(['database'], st, LEVELS)).toEqual({ count: 0, dot: 'ok' });
    expect(logic.navFold(['x'], { x: { count: 0, dot: 'off' } }, LEVELS)).toEqual({ count: 0, dot: 'off' });
  });

  it('says a section still loads or is not connected, never OK before every part answered', () => {
    expect(logic.navState(GROUPS, {}, LEVELS).releases).toEqual({ count: 0, dot: 'wait' });
    const part = { ...all(okSection) };
    delete part.expo;
    expect(logic.navState(GROUPS, part, LEVELS).releases!.dot).toBe('wait');
    expect(logic.navState(GROUPS, all({ state: 'off', alerts: [], setup: 'x' }), LEVELS).releases!.dot).toBe('off');
  });
});
