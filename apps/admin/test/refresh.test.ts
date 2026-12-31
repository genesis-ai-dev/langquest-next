import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { SLOW_IDS } from '../src/pageOps';
import { OVERVIEW_SCRIPT } from '../src/pageOverview';
import { START_SCRIPT } from '../src/pageStart';
import { SYSMAP_SCRIPT } from '../src/pageSysMap';

/** The page's script between two markers. */
function between(text: string, from: string, to: string): string {
  const a = text.indexOf(from);
  const b = text.indexOf(to, a + from.length);
  expect(a).toBeGreaterThanOrEqual(0);
  expect(b).toBeGreaterThan(a);
  return text.slice(a, b);
}

describe('the five-minute refresh keeps the page still', async () => {
  const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
  const load = between(html, 'async function load(fresh) {', '\nasync function start()');

  it('keeps every answer, chart and status on the page until its new answer comes', () => {
    expect(load).not.toMatch(/delete results\[/);
    expect(load).not.toMatch(/glanceData = null|fixData = null/);
    expect(load).not.toMatch(/Loading…/);
    // renderHist draws each chart as "Loading…" first: a refresh draws over the old charts (refreshCharts).
    expect(load).not.toMatch(/renderHist\(/);
    expect(load).toMatch(/refreshCharts\(\)/);
  });

  it('draws a section, the attention list, the Overview and a chart over the old one in place', () => {
    expect(between(html, 'function show(id, s) {', '\nfunction attention()')).toMatch(/redraw\(\$\('body-' \+ g\.id\)/);
    expect(between(html, 'function attention() {', '\n/** The CLI')).toMatch(/redraw\(\$\('attention-list'\)/);
    for (const box of ['start-you', 'start-tiles', 'start-own', 'start-decide', 'start-way', 'start-watch']) {
      expect(OVERVIEW_SCRIPT).toContain(`redraw($('${box}')`);
      expect(OVERVIEW_SCRIPT).not.toContain(`$('${box}').innerHTML`);
    }
    // The map of where problems happen is drawn once; a refresh changes only its states, so its zoom, scroll and panel stay.
    expect(between(SYSMAP_SCRIPT, 'function smBuild() {', '\nfunction ')).toContain('if (!canvas || sm.built) return;');
    expect(SYSMAP_SCRIPT).toContain('function drawSysMap() { smBuild(); smLive(); }');
    expect(between(START_SCRIPT, 'function drawPart(part, hst) {', '\nfunction bucketLabel')).toMatch(/redraw\(box,/);
  });
});

describe('what a load asks the Worker for', async () => {
  const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
  const script = between(html, 'const SLOW = ', '\nasync function start()');

  /** The page's load, with each call's path kept, and every part's answer given as read at `now`. */
  function loader(now: () => number) {
    const calls: string[] = [];
    const answer = (path: string) => {
      calls.push(path);
      const part = () => ({ state: 'ok', alerts: [], checkedAt: new Date(now()).toISOString() });
      return Promise.resolve(path.startsWith('/ops/api/ops') || path.startsWith('/ops/api/diag') ? new Proxy({}, { get: part }) : part());
    };
    const results: Record<string, unknown> = {};
    const nothing = () => {};
    const load = new Function('api', 'results', 'show', '$', 'refreshCharts', 'rlineLoad', 'ilLoad', 'stagesLoad', 'rlineRedraw', 'renderStart', 'attention',
      'takeNavHist', 'takeResolves', 'takeQuestions', 'takeMine', 'Date',
      `let loading = false, loadAgain = false, glanceData = null, fixData = null;\n${script}\nreturn load;`)(
      answer, results, (id: string, s: unknown) => { results[id] = s; }, () => ({}), nothing, nothing, nothing, nothing, nothing, nothing, nothing,
      nothing, nothing, nothing, nothing, Object.assign(function () { return { toLocaleTimeString: () => '' }; }, { now, parse: Date.parse })) as (fresh: boolean) => Promise<void>;
    return async (fresh = false) => { calls.length = 0; await load(fresh); return calls.map((c) => c.replace('/ops/api/', '')); };
  }

  it('leaves a part that changes by the hour or the day until its answer is 15 minutes old, and reads every part on Refresh', async () => {
    // Why: one load made 27 calls, again every five minutes for each open tab, most of them for answers that had not changed.
    let now = Date.UTC(2026, 11, 11, 12);
    const load = loader(() => now);
    const first = await load();
    expect(first).toContain('start');
    for (const id of SLOW_IDS) expect(first).toContain(id);
    now += 5 * 60_000;
    const later = await load();
    expect(first.filter((c) => !later.includes(c))).toEqual(expect.arrayContaining([...SLOW_IDS]));
    expect(first.length - later.length).toBe(SLOW_IDS.length);
    for (const id of ['diag', 'ops', 'start', 'code', 'cloudflare', 'supabase', 'pipeline', 'container', 'videos', 'fixes']) expect(later).toContain(id);
    expect((await load(true)).sort()).toEqual(first.map((c) => (c === 'start' ? c : `${c}?fresh=1`)).sort());
    now += 15 * 60_000;
    expect(await load()).toHaveLength(first.length);
  });

  it('reads a part again on a computer whose clock is wrong, and after a failure', () => {
    const at = Date.UTC(2026, 11, 11, 12);
    const stands = new Function('results', 'Date', `${script.slice(0, script.indexOf('/** The small reads'))}\nreturn stands;`)(
      { expo: { state: 'ok', checkedAt: new Date(at + 3 * 3_600_000).toISOString() }, appstore: { state: 'ok', checkedAt: new Date(at).toISOString() }, storage: { state: 'error', checkedAt: new Date(at).toISOString() } },
      { now: () => at, parse: Date.parse }) as (id: string) => boolean;
    expect([stands('expo'), stands('appstore'), stands('storage'), stands('code')]).toEqual([false, true, false, false]);
  });
});
