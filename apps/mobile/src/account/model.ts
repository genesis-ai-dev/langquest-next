// Pure pieces of the account screens (Inbox, Settings, Sync status): no
// React, no I/O, so they are tested on their own (test/accountModel.test.ts).
import type { LocalEvent } from '@langquest-next/sync';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import type { WaitingWork } from '@langquest-next/sync';
import type { UnsentElsewhere } from '../sync/waitingElsewhere';

/** Every refused event, once: the clients' own view and the log's, which also covers a language whose client is not open. */
export function refusedHere(...sources: ({ rejected: LocalEvent[] } | null)[]): LocalEvent[] {
  const byId = new Map<string, LocalEvent>();
  for (const s of sources) for (const l of s?.rejected ?? []) byId.set(l.event.id, l);
  return [...byId.values()].sort((a, b) => (a.event.hlc < b.event.hlc ? -1 : a.event.hlc > b.event.hlc ? 1 : 0));
}

/** A transfer speed in the unit that reads best: B/s, KB/s or MB/s. */
export function speed(bytesPerSecond: number): string {
  if (bytesPerSecond < 1024) return t('account.sync.speedB', { value: formatNumber(Math.round(bytesPerSecond)) });
  if (bytesPerSecond < 1024 * 1024) return t('account.sync.speedKB', { value: formatNumber(bytesPerSecond / 1024, { maximumFractionDigits: 0 }) });
  return t('account.sync.speedMB', { value: formatNumber(bytesPerSecond / (1024 * 1024), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
}

/**
 * What this session could still upload from this phone, in words; sign-out and deletion wait for it. Whether it waits
 * goes by every event and file of theirs (`pending`, `uploads`, `orgPending`), so that none is ever lost. How much it
 * says is by passage, as the sync icon and the Uploads fold count the same work (`work`, `orgWork`): one recording read
 * "6 changes and 1 recording" here and "1 passage" there. Where that count has not caught up, the events and files say it.
 */
export function unsentWork(w: {
  refused: string | null; pending: number; uploads: number; work: WaitingWork; orgPending: number; orgWork: number; accountQueued: number;
}): string[] {
  const inLanguage = !w.refused && (w.pending > 0 || w.uploads > 0);
  const { passages, other } = w.work;
  const counted = passages + other > 0;
  const language = !inLanguage ? [] : counted ? [
    passages > 0 ? t('reports.counts.passages', { count: passages }) : null,
    other > 0 ? t('account.unsent.changes', { count: other }) : null
  ] : [
    w.pending > 0 ? t('account.unsent.changes', { count: w.pending }) : null,
    w.uploads > 0 ? t('account.unsent.recordings', { count: w.uploads }) : null
  ];
  return [
    ...language,
    w.orgPending > 0 ? t('account.unsent.orgChanges', { count: w.orgWork || w.orgPending }) : null,
    w.accountQueued > 0 ? t('account.unsent.accountChanges', { count: w.accountQueued }) : null
  ].filter((s): s is string => s !== null);
}

/** Each language that still waits, by name, with how much: "Alpha · 1 passage". */
export function unsentThings(rows: readonly UnsentElsewhere[]): string[] {
  return rows.map(({ name, languageId, work }) => {
    const things = unsentWork(languageId
      ? { refused: null, pending: 1, uploads: 0, work, orgPending: 0, orgWork: 0, accountQueued: 0 }
      : { refused: null, pending: 0, uploads: 0, work, orgPending: work.other, orgWork: work.other, accountQueued: 0 });
    return t('account.sync.fold.join', { a: name, b: things.join(', ') });
  });
}

/**
 * How the Inbox shows one of the server's notifications, or null when it
 * shows it another way. This organization's updates are derived from the
 * open language's record, and its join requests and reports too once they
 * are listed; the organization's other languages, and other organizations,
 * come from the server.
 */
export function remoteRowView(
  row: { org_id: string; kind: string; language_id: string | null },
  here: { orgId: string; languageId: string; requestsListed: boolean; reportsListed: boolean; mayAdmitAndAssign: boolean; mayModerate: boolean }
): 'otherOrg' | 'otherLanguage' | 'connectToSee' | 'openMembers' | 'openOwnContent' | null {
  const inThisOrg = row.org_id === here.orgId;
  if (inThisOrg && ['content_request', 'content_key', 'content_new'].includes(row.kind)) return 'openOwnContent';
  if (inThisOrg && row.kind === 'join_request' && (here.requestsListed || !here.mayAdmitAndAssign)) return null;
  if (inThisOrg && row.kind === 'content_report' && (here.reportsListed || !here.mayModerate)) return null;
  const otherLanguage = inThisOrg && !!row.language_id && row.language_id !== here.languageId;
  if (inThisOrg && row.kind !== 'join_request' && row.kind !== 'content_report' && !otherLanguage) return null;
  return !inThisOrg ? 'otherOrg' : otherLanguage ? 'otherLanguage' : row.kind === 'content_report' ? 'connectToSee' : 'openMembers';
}

/**
 * Someone known to be in more than one organization: Me's Switch Organization
 * row says which is active. Known to be in one, it offers to start a new one
 * (decision 71, amended 2026-10-14 and 2026-12-01).
 */
export function inSeveral(orgs: readonly unknown[] | null): boolean {
  return orgs !== null && orgs.length > 1;
}
