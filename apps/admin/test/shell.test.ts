import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { GROUPS } from '../src/pageOps';
import { CARD_LOGIC } from '../src/pageCards';
import { HOMES, HOMES_LOGIC } from '../src/pageHomes';
import { ICONS, MENU_SCRIPT, SHELL_LOGIC } from '../src/pageShell';

type NavState = Record<string, { count: number; dot: string }>;
const logic = new Function(`${SHELL_LOGIC}; return { navState };`)() as {
  navState: (sections: typeof GROUPS, results: Record<string, unknown>, levels: string[]) => NavState;
};
type View = { name: string; id?: string };
const homes = new Function('HOMES', 'titleOf', `${CARD_LOGIC}; ${HOMES_LOGIC}; return { homeOf, homeBroken, homeTitle, hrefOfView, viewOf };`)(HOMES, (id: string) => GROUPS.find((g) => g.id === id)?.title ?? id) as {
  viewOf: (hash: string, sections: typeof GROUPS) => View;
  homeOf: (v: View, all: typeof HOMES, titleOf: (id: string) => string) => { home: { id: string } | null; tab: { title: string } | null; title: string; said: string; back: { id: string } | null };
  homeBroken: (h: { ids: readonly string[] }, st: NavState) => boolean;
  homeTitle: (id: string) => string;
  hrefOfView: (v: View) => string;
};
const at = (hash: string) => { const h = homes.homeOf(homes.viewOf(hash, GROUPS), HOMES, (id) => GROUPS.find((g) => g.id === id)?.title ?? id); return [h.home?.id ?? null, h.tab?.title ?? null, h.title, h.back?.id ?? null]; };
const LEVELS = ['urgent', 'problem', 'watch'];
const okSection = { state: 'ok', alerts: [] };
const all = (state: unknown): Record<string, unknown> => Object.fromEntries(GROUPS.flatMap((g) => [...g.parts]).map((p) => [p, state]));

describe('the menu', () => {
  // docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md
  it('has nine pages, and every section but Look up is on exactly one of them', () => {
    expect(HOMES.map((h) => [h.group, h.title])).toEqual([['', 'Overview'], ['The product', 'People'], ['The product', 'App health'], ['The product', 'Releases'], ['The product', 'Tutorial videos'],
      ['Care', 'Messages'], ['Care', 'Issues'], ['Care', 'Claude\'s work'], ['Care', 'Systems']]);
    const ids = HOMES.flatMap((h) => [...h.ids]);
    expect([...ids].sort()).toEqual(GROUPS.filter((g) => g.parts.length).map((g) => g.id).sort());
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of [...HOMES.map((h) => h.icon), 'jobs', 'access', 'storage', 'traffic', 'database', 'timings']) expect(ICONS[id], id).toBeTruthy();
    // What the stores say is on Releases, so no page of its own.
    expect(GROUPS.some((g) => (g.id as string) === 'stores')).toBe(false);
    expect([...GROUPS.find((g) => g.id === 'releases')!.parts]).toEqual(expect.arrayContaining(['googleplay', 'appstore']));
  });

  it('opens each address that opened before, on its page of the menu', () => {
    expect(at('')).toEqual(['overview', null, 'Overview', null]);
    expect(at('#g/questions')).toEqual(['overview', null, 'Overview', null]);
    expect(at('#g/people')).toEqual(['people', 'Who uses it', 'People', null]);
    expect(at('#g/uploads')).toEqual(['people', 'Recordings', 'People', null]);
    expect(at('#g/userreports')).toEqual(['messages', 'App reports', 'Messages', null]);
    expect(at('#g/teamemails')).toEqual(['messages', 'Who gets an email', 'Messages', null]);
    expect(at('#g/userissues/LAN-9')).toEqual(['issues', 'Timeline', 'Issues', null]);
    expect(at('#g/issues/LAN-9')).toEqual(['issues', 'List', 'Issues', null]);
    expect(at('#stages')).toEqual(['issues', 'Map', 'Issues', null]);
    expect(at('#claude/map')).toEqual(['claude', 'Map of the work', 'Claude\'s work', null]);
    expect(at('#g/research')).toEqual(['claude', 'Research reports', 'Claude\'s work', null]);
    expect(at('#map')).toEqual(['systems', 'Map of where problems happen', 'Systems', null]);
    expect(at('#systems')).toEqual(['systems', 'All systems', 'Systems', null]);
    // Both sections of App health are the one page; a section that no tab names keeps its title, with the way back.
    expect(at('#g/phones')).toEqual(['health', null, 'App health', null]);
    expect(at('#g/safety')).toEqual(['health', null, 'App health', null]);
    expect(at('#g/nightly')).toEqual(['releases', null, 'Nightly tests', 'releases']);
    expect(at('#g/jobs')).toEqual(['systems', null, 'Server jobs', 'systems']);
    expect(at('#g/lookup')).toEqual([null, null, 'Look up', null]);
    for (const g of GROUPS.filter((x) => x.parts.length)) expect(at('#g/' + g.id)[0], g.id).toBeTruthy();
  });

  it('links each tab to an address that opens that tab', () => {
    for (const h of HOMES) for (const t of [...(h.tabs ?? []), ...(h.more ? [h.more] : [])]) expect(homes.hrefOfView(homes.viewOf(t.href, GROUPS)), t.title).toBe(t.href);
  });

  it('has a red dot on a page with a line at Act now or Fix soon, never for a line to watch or one that loads', () => {
    const st = (dot: string): NavState => ({ jobs: { count: 1, dot }, access: { count: 0, dot: 'ok' } });
    expect(['urgent', 'problem', 'watch', 'wait', 'off', 'ok'].map((dot) => homes.homeBroken({ ids: ['jobs', 'access'] }, st(dot)))).toEqual([true, true, false, false, false, false]);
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
  });

  it('says a section still loads or is not connected, never OK before every part answered', () => {
    expect(logic.navState(GROUPS, {}, LEVELS).releases).toEqual({ count: 0, dot: 'wait' });
    const part = { ...all(okSection) };
    delete part.expo;
    expect(logic.navState(GROUPS, part, LEVELS).releases!.dot).toBe('wait');
    expect(logic.navState(GROUPS, all({ state: 'off', alerts: [], setup: 'x' }), LEVELS).releases!.dot).toBe('off');
  });
});
