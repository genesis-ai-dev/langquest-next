import { describe, expect, it } from 'vitest';
import { navCounts, reportOpen, resolveShows } from '../src/navCounts';
import { FIX_LOGIC } from '../src/pageFixes';
import { REPORT_LOGIC } from '../src/pageReports';
import { RESOLVE_LOGIC } from '../src/pageResolve';
import { SHELL_LOGIC } from '../src/pageShell';
import { GROUPS } from '../src/pageOps';

/** The page's own rules, as they run there: the stored counts must agree with the menu's number. */
const page = new Function(`${FIX_LOGIC}; ${RESOLVE_LOGIC}; ${REPORT_LOGIC}; ${SHELL_LOGIC}; return { resolveBack, splitResolved, reportsOpen, navState };`)() as {
  resolveBack: (a: { level: string }, r: object, now: number) => string;
  splitResolved: (alerts: object[], resolves: Record<string, object>, now: number) => { shown: object[] };
  reportsOpen: (reports: object[]) => number;
  navState: (sections: typeof GROUPS, results: Record<string, unknown>, levels: string[]) => Record<string, { count: number }>;
};
const NOW = Date.parse('2026-11-30T03:00:00Z');
const H = 3_600_000;

describe("each page's count of lines, as the watch keeps it", () => {
  it('shows a resolved line again exactly when the page does', () => {
    const cases: [string, Parameters<typeof resolveShows>[1]][] = [
      ['watch', { line: 'x', level: 'watch', at: new Date(NOW - H).toISOString() }],
      ['problem', { line: 'x', level: 'watch', at: new Date(NOW - H).toISOString() }],
      ['watch', { line: 'x', level: 'problem', at: new Date(NOW - H).toISOString() }],
      ['watch', { line: 'x', level: 'watch', at: new Date(NOW - H).toISOString(), verdict: 'back' }],
      ['watch', { line: 'x', level: 'watch', at: new Date(NOW - 28 * H).toISOString() }],
      ['watch', { line: 'x', level: 'watch', at: new Date(NOW - 28 * H).toISOString(), checkedAt: new Date(NOW - 2 * H).toISOString() }],
      ['urgent', { line: 'x', level: 'urgent', at: null }],
      ['other', { line: 'x', level: 'watch', at: new Date(NOW - H).toISOString() }]
    ];
    for (const [level, r] of cases) expect(resolveShows(level, r, NOW), JSON.stringify([level, r])).toBe(page.resolveBack({ level }, r, NOW) !== '');
  });

  it('counts open problems a person sent exactly as the User reports page does', () => {
    const reports = [
      { kind: 'idea' }, { kind: 'bug' }, { kind: 'bug', verdict: 'noise' }, { kind: 'bug', verdict: 'fixed' },
      { kind: 'bug', issue: 'LAN-1' }, { kind: 'bug', issue: 'LAN-2', closedAt: '2026-11-20T00:00:00Z' }, { kind: 'bug', verdict: 'filed', issue: 'LAN-3' }
    ];
    expect(reports.filter(reportOpen).length).toBe(page.reportsOpen(reports));
  });

  it("gives each page the menu's number: every line of its parts, a part not read, without resolved lines", () => {
    const resolved = { line: 'job-failures:nightly', level: 'problem', at: new Date(NOW - H).toISOString() };
    const parts: Record<string, { state: string; alerts: { level: string; key: string; subject?: string; text: string }[] }> = {
      jobs: { state: 'ok', alerts: [{ level: 'problem', key: 'job-failures', subject: 'nightly', text: 'a' }, { level: 'watch', key: 'job-slow', text: 'b' }] },
      clients: { state: 'ok', alerts: [{ level: 'urgent', key: 'crashes', text: 'c' }] },
      people: { state: 'error', alerts: [] }
    };
    const items = Object.entries(parts).flatMap(([section, s]) => [
      ...s.alerts.map((a) => ({ section, key: a.key, id: a.subject ? `${a.key}:${a.subject}` : a.key, level: a.level })),
      ...(s.state === 'error' ? [{ section, key: 'unreadable', id: `unreadable:${section}`, level: 'watch' }] : [])
    ]);
    const stored = navCounts(items, [resolved], null, NOW);
    // The page: each part without its resolved lines (pageResolve.ts withoutResolved), then the menu's count.
    const shown = Object.fromEntries(Object.entries(parts).map(([p, s]) => [p, { ...s, alerts: page.splitResolved(s.alerts, { [resolved.line]: resolved }, NOW).shown }]));
    const menu = page.navState(GROUPS, shown, ['urgent', 'problem', 'watch']);
    for (const g of GROUPS) if (g.parts.length) expect(stored[g.id], g.id).toBe(menu[g.id]?.count ?? 0);
    expect(stored.jobs).toBe(1);
    // A line that names several issues counts each of them, on the page and in the stored count alike.
    const many = { userissues: { state: 'ok', alerts: [{ level: 'watch', key: 'user-issues-open', count: 20, text: '20 user issues open' }] } };
    const manyItems = [{ section: 'userissues', key: 'user-issues-open', id: 'user-issues-open', level: 'watch', count: 20 }];
    expect(navCounts(manyItems, [], null, NOW).userissues).toBe(20);
    expect(page.navState(GROUPS, many, ['urgent', 'problem', 'watch']).userissues!.count).toBe(20);
    expect(navCounts(items, [], 3, NOW).userreports).toBe(3);
    expect(stored.lookup).toBeUndefined();
  });
});
