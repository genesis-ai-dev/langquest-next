import { ADDRESSES, ISSUE_PREFIX } from '../../../scripts/watch-model.mjs';
import type { RunStart } from './startRun';

/**
 * The ops dashboard's taps on a report or an email on the User reports page
 * (docs/decisions/2026-12-21-staff-mark-reports-and-emails-and-the-watch-reads-emails.md), checked here before
 * opsActions.ts acts on them: a mark (In progress, Resolved, Archived, or Open again), and "Turn into an issue",
 * which files the report or the email in Linear for the agent team. A report is a problem or an idea sent from help
 * mode (diag.feedback, a UUID); an email is one sent to the contact address (ops.contact_emails, a number).
 */

export const REPORT_MARKS = ['open', 'in_progress', 'resolved', 'archived'] as const;
export type ReportMark = (typeof REPORT_MARKS)[number];
export type ReportSource = 'report' | 'email';

export type ReportAction =
  | { kind: 'report-mark'; source: ReportSource; id: string; mark: ReportMark }
  | { kind: 'report-issue'; source: ReportSource; id: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_ID = /^[1-9][0-9]{0,17}$/;

/** What the dashboard sent, checked; null when it is not a report action, or not a good one. */
export function parseReportAction(input: unknown): ReportAction | null {
  if (typeof input !== 'object' || input === null) return null;
  const a = input as { kind?: unknown; source?: unknown; id?: unknown; mark?: unknown };
  const id = typeof a.id === 'number' ? String(a.id) : typeof a.id === 'string' ? a.id.trim().toLowerCase() : '';
  const good = (a.source === 'report' && UUID.test(id)) || (a.source === 'email' && EMAIL_ID.test(id));
  if (!good) return null;
  const source = a.source as ReportSource;
  if (a.kind === 'report-mark') {
    return typeof a.mark === 'string' && (REPORT_MARKS as readonly string[]).includes(a.mark) ? { kind: 'report-mark', source, id, mark: a.mark as ReportMark } : null;
  }
  return a.kind === 'report-issue' ? { kind: 'report-issue', source, id } : null;
}

/** What `ops_report_for_issue` answers: the item as the issue may say it, addresses and phone numbers out. */
export interface ReportForIssue {
  source: ReportSource; id: string | number; at: string; kind: 'bug' | 'idea' | 'email';
  subject: string | null; text: string; screen: string | null; os: string | null; app: string | null; uiLanguage: string | null;
  screenshot: boolean; picture: boolean; voiceMs: number | null; files: number;
  /** The issue it is in already, or null. */
  issue: string | null; issueUrl: string | null;
}

const OPS = 'https://next.langquest.org/ops-dashboard#g/userreports';
/** A text with addresses out (the database took them out already; this is the last lock), cut at max characters. */
const clean = (t: string | null | undefined, max: number) => {
  const s = String(t ?? '').replace(ADDRESSES, '[address]').trim();
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
};
const PACIFIC = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const when = (iso: string) => (Number.isNaN(Date.parse(iso)) ? '?' : `${PACIFIC.format(new Date(iso))} PT`);

/** The issue's title, without the watch's "User issue: ": the email's subject, else the first line of the words. */
export function reportTitle(r: ReportForIssue): string {
  const first = (r.subject && clean(r.subject, 300)) || clean(r.text, 2000).split('\n').find((l) => l.trim()) || '';
  const t = first.trim();
  if (!t) return r.source === 'email' ? 'An email with no subject or text' : r.voiceMs ? 'A voice note sent from help mode' : 'A report with no words';
  return t.length <= 90 ? t : `${t.slice(0, 90).replace(/\s+\S*$/, '')}…`;
}

/**
 * The Linear issue of a report or an email a staff member turned into one: what the person said, where, and the
 * agent notes in the watch's form (scripts/user-issues-text.mjs agentNotes), so the watch and the fix team know
 * its kind. Never who sent it.
 */
export function reportIssueOf(r: ReportForIssue): { title: string; description: string } {
  const key = `${r.source === 'email' ? 'email' : 'feedback'}:${String(r.id).toLowerCase()}`;
  const words = clean(r.text, 4000).split('\n').map((l) => `> ${l}`).join('\n') || '> (no words)';
  const media = [r.screenshot && 'a screenshot', r.picture && 'a picture', r.voiceMs !== null && r.voiceMs !== undefined && `a voice note (${Math.max(1, Math.round(r.voiceMs / 1000))} s)`,
    r.files > 0 && `${r.files} attached ${r.files === 1 ? 'file' : 'files'}`].filter(Boolean);
  const said = r.source === 'email'
    ? [`**Sent to the contact address** on ${when(r.at)}${r.subject ? `, subject “${clean(r.subject, 300)}”` : ''}. Who sent it is on the [ops dashboard](${OPS}), User reports, never here.`]
    : [`**Sent from help mode** on ${when(r.at)}${r.screen ? `, from the screen \`${clean(r.screen, 80)}\`` : ''} · ${clean(r.app ?? r.os ?? '?', 80)}${r.uiLanguage ? ` · app language ${clean(r.uiLanguage, 20)}` : ''}${r.kind === 'idea' ? ' · sent as an idea' : ''}`];
  const description = [
    'A staff member turned this into an issue from the ops dashboard\'s User reports page.',
    '',
    ...said,
    '',
    words,
    ...(media.length ? ['', `With ${media.join(' and ')}: [ops dashboard](${OPS}).`] : []),
    '',
    '+++ Agent notes',
    '',
    'Kinds (the watch matches later records to this issue by these lines; keep them):',
    `- \`${key}\``,
    '',
    'Filed from the ops dashboard\'s User reports page (Turn into an issue). The fix team takes it as an issue Claude never tried.',
    '',
    '+++'
  ].join('\n');
  return { title: `${ISSUE_PREFIX}${reportTitle(r)}`, description };
}

/** What a report tap needs (opsActions.ts ActionDeps has each). */
export interface ReportDeps {
  markReport(source: ReportSource, id: string, mark: ReportMark, by: string): Promise<string>;
  reportForIssue(source: ReportSource, id: string): Promise<ReportForIssue | null>;
  createIssue(title: string, description: string): Promise<{ identifier: string; url: string } | null>;
  reportFiled(source: ReportSource, id: string, issue: string, url: string, title: string): Promise<string>;
  /** The watch's workflow started now, so the fix team takes the new issue at once (startRun.ts): `started`, or why not. */
  startRun(workflow: 'user-issues.yml'): Promise<RunStart>;
  record(row: { profileId: string; action: string; target: string; result: 'ok' | 'refused' | 'error'; detail?: string }): Promise<void>;
}

type ReportResult = { ok: true; result: string; run?: RunStart } | { ok: false; status: 400 | 404 | 503; error: string };
const NOT_FOUND = 'No report or email has that id. It may be older than a year.';

/** One report tap, as the staff member `by` made it, logged under `name` and `target`. */
export async function actOnReport(deps: ReportDeps, by: string, action: ReportAction, name: string, target: string): Promise<ReportResult> {
  if (action.kind === 'report-mark') {
    const answer = await deps.markReport(action.source, action.id, action.mark, by);
    const done = answer === 'marked';
    await deps.record({ profileId: by, action: name, target, result: done ? 'ok' : 'refused', ...(done ? {} : { detail: answer }) });
    return done ? { ok: true, result: action.mark } : { ok: false, status: 404, error: NOT_FOUND };
  }
  const item = await deps.reportForIssue(action.source, action.id);
  if (!item) {
    await deps.record({ profileId: by, action: name, target, result: 'refused', detail: 'not_found' });
    return { ok: false, status: 404, error: NOT_FOUND };
  }
  if (item.issue) {
    await deps.record({ profileId: by, action: name, target, result: 'refused', detail: `has_issue:${item.issue}` });
    return { ok: false, status: 400, error: `It is in ${item.issue} already.` };
  }
  const { title, description } = reportIssueOf(item);
  const issue = await deps.createIssue(title, description);
  if (!issue) {
    await deps.record({ profileId: by, action: name, target, result: 'refused', detail: 'not_set_up' });
    return { ok: false, status: 503, error: 'Linear is not set up here. Make the issue in Linear.' };
  }
  const kept = await deps.reportFiled(action.source, action.id, issue.identifier, issue.url, title.slice(ISSUE_PREFIX.length));
  // Another tap filed it a moment before: the issue made here stays in Linear, and the log says so.
  const run = kept === 'filed' ? await deps.startRun('user-issues.yml').catch((): RunStart => 'error') : null;
  await deps.record({ profileId: by, action: name, target, result: 'ok', detail: `${kept}:${issue.identifier}${run ? `:run:${run}` : ''}`.slice(0, 80) });
  return { ok: true, result: issue.identifier, ...(run ? { run } : {}) };
}
