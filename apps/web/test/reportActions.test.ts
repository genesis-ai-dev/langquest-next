import { describe, expect, it, vi } from 'vitest';

vi.mock('cloudflare:workers', () => ({ WorkerEntrypoint: class {}, DurableObject: class {} }));
const { parseAction } = await import('../worker/opsActions');
const { actOnReport, reportIssueOf, reportTitle } = await import('../worker/reportActions');
type Deps = Parameters<typeof actOnReport>[0];
type Item = NonNullable<Awaited<ReturnType<Deps['reportForIssue']>>>;

/**
 * A report or a contact email marked, or turned into a Linear issue, from the User reports page
 * (worker/reportActions.ts, docs/decisions/2026-12-21-staff-mark-reports-and-emails-and-the-watch-reads-emails.md).
 */

const STAFF = '0857d1bc-0000-4000-8000-000000000001';
const REPORT = '11111111-1111-4111-8111-111111111111';
const EMAIL: Item = {
  source: 'email', id: 12, at: '2026-12-21T16:00:00Z', kind: 'email', subject: 'The app crashes when I tap Record',
  text: 'Every time I tap Record it closes.\nWrite to [email] or me@example.org.', screen: null, os: null, app: null, uiLanguage: null,
  screenshot: false, picture: false, voiceMs: null, files: 2, issue: null, issueUrl: null
};

function deps(over: Partial<Deps> = {}): Deps & { done: string[]; rows: unknown[] } {
  const done: string[] = [];
  const rows: unknown[] = [];
  return {
    done, rows,
    markReport: async (source, id, mark, by) => { done.push(`mark ${source} ${id} ${mark} by ${by}`); return id === '404' ? 'not_found' : 'marked'; },
    reportForIssue: async (source, id) => { done.push(`read ${source} ${id}`); return id === '404' ? null : id === '13' ? { ...EMAIL, id: 13, issue: 'LAN-7', issueUrl: 'https://linear.app/x/issue/LAN-7' } : EMAIL; },
    createIssue: async (title) => { done.push(`create ${title}`); return { identifier: 'LAN-600', url: 'https://linear.app/frontierrandd/issue/LAN-600' }; },
    reportFiled: async (source, id, issue, _url, title) => { done.push(`filed ${source} ${id} ${issue} ${title}`); return 'filed'; },
    startRun: async (workflow) => { done.push(`run ${workflow}`); return 'started'; },
    record: async (row) => { rows.push(row); },
    ...over
  };
}

describe('a report or an email marked from the User reports page', () => {
  it('takes a report by its id and an email by its number, and only the four marks', () => {
    expect(parseAction({ kind: 'report-mark', source: 'report', id: REPORT.toUpperCase(), mark: 'resolved' })).toEqual({ kind: 'report-mark', source: 'report', id: REPORT, mark: 'resolved' });
    expect(parseAction({ kind: 'report-mark', source: 'email', id: '12', mark: 'in_progress' })).toEqual({ kind: 'report-mark', source: 'email', id: '12', mark: 'in_progress' });
    expect(parseAction({ kind: 'report-issue', source: 'email', id: 12 })).toEqual({ kind: 'report-issue', source: 'email', id: '12' });
    for (const bad of [{ kind: 'report-mark', source: 'email', id: '12', mark: 'deleted' }, { kind: 'report-mark', source: 'email', id: REPORT, mark: 'open' },
      { kind: 'report-mark', source: 'report', id: '12', mark: 'open' }, { kind: 'report-mark', source: 'other', id: '12', mark: 'open' },
      { kind: 'report-issue', source: 'email', id: '0' }, { kind: 'report-issue', source: 'email', id: '12; drop' }, { kind: 'report-mark', source: 'email', id: '12' }]) {
      expect(parseAction(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('marks it as the staff member who clicked, and logs it, or says it is gone', async () => {
    const d = deps();
    expect(await actOnReport(d, STAFF, { kind: 'report-mark', source: 'email', id: '12', mark: 'archived' }, 'report_archived', 'email:12')).toEqual({ ok: true, result: 'archived' });
    expect(await actOnReport(d, STAFF, { kind: 'report-mark', source: 'email', id: '404', mark: 'open' }, 'report_open', 'email:404')).toMatchObject({ ok: false, status: 404 });
    expect(d.done).toEqual([`mark email 12 archived by ${STAFF}`, `mark email 404 open by ${STAFF}`]);
    expect(d.rows).toEqual([
      { profileId: STAFF, action: 'report_archived', target: 'email:12', result: 'ok' },
      { profileId: STAFF, action: 'report_open', target: 'email:404', result: 'refused', detail: 'not_found' }
    ]);
  });
});

describe('Turn into an issue', () => {
  it('files it in Linear, keeps the issue, starts the watch so the fix team takes it, and logs it', async () => {
    const d = deps();
    expect(await actOnReport(d, STAFF, { kind: 'report-issue', source: 'email', id: '12' }, 'report_issue', 'email:12')).toEqual({ ok: true, result: 'LAN-600', run: 'started' });
    expect(d.done).toEqual(['read email 12', 'create User issue: The app crashes when I tap Record', 'filed email 12 LAN-600 The app crashes when I tap Record', 'run user-issues.yml']);
    expect(d.rows).toEqual([{ profileId: STAFF, action: 'report_issue', target: 'email:12', result: 'ok', detail: 'filed:LAN-600:run:started' }]);
  });

  it('files nothing for an item in an issue already, one that is gone, or where Linear is not set up', async () => {
    const d = deps();
    expect(await actOnReport(d, STAFF, { kind: 'report-issue', source: 'email', id: '13' }, 'report_issue', 'email:13')).toMatchObject({ ok: false, status: 400, error: 'It is in LAN-7 already.' });
    expect(await actOnReport(d, STAFF, { kind: 'report-issue', source: 'email', id: '404' }, 'report_issue', 'email:404')).toMatchObject({ ok: false, status: 404 });
    expect(d.done.some((x) => x.startsWith('create'))).toBe(false);
    const off = deps({ createIssue: async () => null });
    expect(await actOnReport(off, STAFF, { kind: 'report-issue', source: 'email', id: '12' }, 'report_issue', 'email:12')).toMatchObject({ ok: false, status: 503 });
    expect(off.done.some((x) => x.startsWith('filed'))).toBe(false);
  });

  it('writes an issue the watch and the fix team know by its kind, never with an address', () => {
    const { title, description } = reportIssueOf(EMAIL);
    expect(title).toBe('User issue: The app crashes when I tap Record');
    expect(description).toContain('- `email:12`');
    expect(description).toContain('> Every time I tap Record it closes.');
    expect(description).toContain('With 2 attached files');
    expect(description).not.toContain('me@example.org');
    const report = reportIssueOf({ ...EMAIL, source: 'report', id: REPORT, kind: 'idea', subject: null, text: 'Add a dark mode', screen: 'Record', files: 0 });
    expect(report.title).toBe('User issue: Add a dark mode');
    expect(report.description).toContain(`- \`feedback:${REPORT}\``);
    expect(report.description).toContain('from the screen `Record`');
    expect(reportTitle({ ...EMAIL, subject: '', text: '' })).toBe('An email with no subject or text');
    expect(reportTitle({ ...EMAIL, subject: 'x '.repeat(80) }).length).toBeLessThanOrEqual(91);
  });
});
