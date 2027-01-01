import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { SCRIPT_PARTS } from '../src/pageParts';
import { REPORT_LOGIC } from '../src/pageReports';

/** The User reports page (docs/decisions/2026-11-24-user-reports-have-their-own-page-and-go-first.md). */
type Row = Record<string, unknown>;
const logic = new Function(`${REPORT_LOGIC}; return { reportTab, reportOrder, reportView, REPORT_VIEWS, osName, reportTitle, reportsOpen, emailTab, emailTabs };`)() as {
  emailTab: (e: Row) => string;
  emailTabs: (emails: Row[], chosen: string | null) => { count: Record<string, number>; tab: string };
  reportTab: (r: Row) => string;
  reportOrder: (reports: Row[]) => Row[];
  reportView: (r: Row) => string;
  REPORT_VIEWS: [string, string][];
  osName: (os: string) => string;
  reportTitle: (r: Row) => string;
  reportsOpen: (reports: Row[]) => number;
};

const report = (o: Row): Row => ({ id: String(o.id ?? 'r'), at: '2026-11-20T10:00:00Z', kind: 'bug', says: 'It broke', verdict: null, issue: null, closedAt: null, priority: null, ...o });

describe('a mark staff gave (docs/decisions/2026-12-21-staff-mark-reports-and-emails-and-the-watch-reads-emails.md)', () => {
  it('puts a report in its tab first: Archived its own, Resolved with the closed ones, In progress where it was', () => {
    expect(logic.reportTab(report({ issue: 'LAN-1', mark: 'archived' }))).toBe('archived');
    expect(logic.reportTab(report({ kind: 'idea', mark: 'resolved' }))).toBe('closed');
    expect(logic.reportTab(report({ issue: 'LAN-1', mark: 'in_progress' }))).toBe('open');
    expect(logic.reportTab(report({ verdict: 'noise', mark: 'open' }))).toBe('noise');
    expect(logic.reportsOpen([report({ issue: 'LAN-1', mark: 'resolved' }), report({ mark: 'archived' }), report({})])).toBe(1);
  });

  it('puts an email in its tab: a mark first, then what Claude decided', () => {
    const email = (o: Row): Row => ({ id: 1, verdict: null, issue: null, closedAt: null, mark: null, ...o });
    expect(logic.emailTab(email({}))).toBe('waiting');
    expect(logic.emailTab(email({ mark: 'in_progress' }))).toBe('open');
    expect(logic.emailTab(email({ verdict: 'noise' }))).toBe('noise');
    expect(logic.emailTab(email({ verdict: 'filed', issue: 'LAN-2' }))).toBe('open');
    expect(logic.emailTab(email({ verdict: 'filed', issue: 'LAN-2', closedAt: '2026-12-20T00:00:00Z' }))).toBe('closed');
    expect(logic.emailTab(email({ verdict: 'fixed' }))).toBe('closed');
    expect(logic.emailTab(email({ verdict: 'noise', mark: 'archived' }))).toBe('archived');
    expect(logic.emailTab(email({ verdict: 'filed', issue: 'LAN-2', mark: 'resolved' }))).toBe('closed');
    const t = logic.emailTabs([email({ verdict: 'noise' }), email({ mark: 'archived' })], null);
    expect(t.count).toEqual({ all: 2, open: 0, waiting: 0, closed: 0, noise: 1, archived: 1 });
    expect(t.tab).toBe('noise');
    expect(logic.emailTabs([email({ verdict: 'noise' }), email({ mark: 'archived' })], 'archived').tab).toBe('archived');
  });
});

describe('a report on the User reports page', () => {
  it('has the tab of where it is', () => {
    expect(logic.reportTab(report({ kind: 'idea', issue: 'LAN-1' }))).toBe('idea');
    expect(logic.reportTab(report({ verdict: 'filed', issue: 'LAN-2' }))).toBe('open');
    // Added to an issue the team had: open while that issue is.
    expect(logic.reportTab(report({ verdict: 'known', issue: 'LAN-3' }))).toBe('open');
    expect(logic.reportTab(report({ verdict: 'filed', issue: 'LAN-4', closedAt: '2026-11-21T00:00:00Z' }))).toBe('closed');
    expect(logic.reportTab(report({ verdict: 'fixed' }))).toBe('closed');
    expect(logic.reportTab(report({ verdict: 'noise' }))).toBe('noise');
    expect(logic.reportTab(report({}))).toBe('waiting');
  });

  it('puts the open problems first, the most important first, as the fix team takes them', () => {
    const order = logic.reportOrder([
      report({ id: 'idea', kind: 'idea', at: '2026-11-23T00:00:00Z' }),
      report({ id: 'low', issue: 'LAN-5', priority: 4, at: '2026-11-01T00:00:00Z' }),
      report({ id: 'new', at: '2026-11-22T00:00:00Z' }),
      report({ id: 'none-late', issue: 'LAN-6', priority: 0, at: '2026-11-10T00:00:00Z' }),
      report({ id: 'urgent', issue: 'LAN-7', priority: 1, at: '2026-11-15T00:00:00Z' }),
      report({ id: 'none-early', issue: 'LAN-8', priority: null, at: '2026-11-02T00:00:00Z' }),
      report({ id: 'fixed', verdict: 'fixed', at: '2026-11-24T00:00:00Z' })
    ]).map((r) => r.id);
    expect(order).toEqual(['urgent', 'none-early', 'none-late', 'low', 'new', 'fixed', 'idea']);
  });

  it('is in one of three filters: open (also one that Claude has not read), an idea, or done', () => {
    const reports = [report({ issue: 'LAN-1' }), report({}), report({ kind: 'idea' }), report({ verdict: 'noise' }), report({ mark: 'archived' }), report({ verdict: 'fixed' })];
    expect(reports.map(logic.reportView)).toEqual(['open', 'open', 'idea', 'done', 'done', 'done']);
    expect(logic.REPORT_VIEWS.map((v) => v[1])).toEqual(['Open', 'Ideas', 'Done', 'All']);
    expect(logic.reportsOpen(reports)).toBe(2);
  });

  it('says the phone that sent it in a word', () => {
    expect(['ios 18.2', 'iPadOS 17', 'android 14', 'web', ''].map(logic.osName)).toEqual(['iPhone', 'iPhone', 'Android', 'Web', '']);
  });

  it('takes its title from the Linear issue, else from what the person said', () => {
    expect(logic.reportTitle(report({ title: 'User issue: Can not remove old passages' }))).toBe('Can not remove old passages');
    expect(logic.reportTitle(report({ says: 'Short\nand more' }))).toBe('Short');
    const long = 'word '.repeat(40);
    expect(logic.reportTitle(report({ says: long })).length).toBeLessThanOrEqual(91);
    expect(logic.reportTitle(report({ says: '', voiceMs: 4000 }))).toBe('A voice note');
  });

  it('is a section of its own, before the issues that the watch files', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain('function userReportsHtml(d)');
    expect(html).toContain('"id":"userreports","title":"User reports"');
    expect(html.indexOf('"id":"userreports"')).toBeLessThan(html.indexOf('"id":"userissues"'));
  });

  it('gives its row no attribute that a button of another page acts on: data-keep closes a video\'s problem', () => {
    for (const script of SCRIPT_PARTS) expect(script).not.toMatch(/<details[^>]*data-keep=/);
  });
});
