import { t } from '../i18n';
import { formatAgo, formatBytes } from '../i18n/format';
import type { BackupOutcome } from './backupModel';

/**
 * The web app's Upload a backup in words (docs/backups.md, "Through the web app"): an upload's
 * line, what the server's job did with it, and why one did not go. Pure.
 */

export type UploadStatus = 'uploading' | 'queued' | 'opening' | 'done' | 'failed' | 'expired';

export interface UploadShown {
  status: UploadStatus;
  sizeBytes: number;
  createdAt: string;
  error: string | null;
  result: {
    byAuthor: { delivered: number; already: number; refused: Record<string, number>; waiting: number }[];
    files: { stored: number; already: number; waiting: number; damaged: number };
    damaged: number;
  } | null;
}

/** The failures a file itself explains, said as a phone says them. */
const FILE_OUTCOMES = new Set<string>(['not-a-backup', 'newer', 'unfinished', 'damaged', 'no-key']);

/** Why the Worker or the job would not take a file: its code in words. */
export function uploadErrorLine(code: string | undefined): string {
  if (code === 'not-allowed') return t('backup.upload.notAllowed');
  if (code === 'busy') return t('backup.upload.busy');
  if (code === 'too-many') return t('backup.upload.tooMany');
  if (code === 'size' || code === 'too-long') return t('backup.outcome.not-a-backup');
  if (code && FILE_OUTCOMES.has(code)) return t(`backup.outcome.${code as Exclude<BackupOutcome, 'ok'>}`);
  return t('backup.upload.again');
}

/** An upload's heading and its state, for the list under the button. */
export function uploadLine(u: UploadShown, now: number): { title: string; line: string; tone: 'amber' | 'red' | null } {
  const title = t('backup.upload.row', { size: formatBytes(u.sizeBytes), ago: formatAgo(Date.parse(u.createdAt), now) });
  switch (u.status) {
    case 'uploading': return { title, line: t('backup.upload.unfinished'), tone: 'amber' };
    case 'queued': return { title, line: t('backup.upload.queued'), tone: null };
    case 'opening': return { title, line: t('backup.upload.opening'), tone: null };
    case 'failed': return { title, line: uploadErrorLine(u.error ?? undefined), tone: 'red' };
    case 'expired': return { title, line: u.result ? resultLines(u.result).join(' · ') : t('backup.upload.expired'), tone: null };
    case 'done': return { title, line: u.result ? resultLines(u.result).join(' · ') : t('backup.upload.done'), tone: u.result && waitingOf(u.result) + u.result.files.waiting > 0 ? 'amber' : null };
  }
}

const waitingOf = (r: NonNullable<UploadShown['result']>) => r.byAuthor.reduce((n, a) => n + a.waiting, 0);

/** What the server's job did with a backup, in a few short phrases; nothing for a zero. */
export function resultLines(r: NonNullable<UploadShown['result']>): string[] {
  const sum = (f: (a: NonNullable<UploadShown['result']>['byAuthor'][number]) => number) => r.byAuthor.reduce((n, a) => n + f(a), 0);
  const delivered = sum((a) => a.delivered);
  const already = sum((a) => a.already);
  const refused = sum((a) => Object.values(a.refused).reduce((n, c) => n + c, 0));
  const waiting = waitingOf(r);
  const lines: string[] = [];
  if (delivered > 0) lines.push(t('backup.upload.delivered', { count: delivered }));
  if (r.files.stored > 0) lines.push(t('backup.upload.files', { count: r.files.stored }));
  if (already + r.files.already > 0) lines.push(t('backup.upload.already', { count: already + r.files.already }));
  if (refused > 0) lines.push(t('backup.upload.refusedCount', { count: refused }));
  if (waiting > 0) lines.push(t('backup.upload.waitingCount', { count: waiting }));
  // Said, since its file goes from the server: a recording whose change no one has sent yet.
  if (r.files.waiting > 0) lines.push(t('backup.upload.leftOut', { count: r.files.waiting }));
  if (r.damaged + r.files.damaged > 0) lines.push(t('backup.upload.damagedCount', { count: r.damaged + r.files.damaged }));
  return lines.length ? lines : [t('backup.upload.done')];
}

/** The fold's line: the newest upload's state, or none yet. */
export function uploadsSummary(uploads: readonly UploadShown[], now: number): { line: string; tone: 'amber' | 'red' | null } {
  const newest = uploads[0];
  if (!newest) return { line: t('backup.upload.none'), tone: null };
  const { line, tone } = uploadLine(newest, now);
  return { line, tone };
}

/** Whether the server is still working on one, so the list is read again. */
export const stillOpening = (uploads: readonly Pick<UploadShown, 'status'>[]): boolean => uploads.some((u) => u.status === 'queued' || u.status === 'opening');

/** Past this, waiting for the server is no longer the usual wait. */
const LONG_WAIT_MS = 3 * 60_000;

/** What to expect while the server opens one, `waited` ms so far: how long it takes, and that the page needs no reload. */
export const waitLine = (waited: number): string => t(waited < LONG_WAIT_MS ? 'backup.upload.wait' : 'backup.upload.waitLong');

/** How long until the list is read again: soon at first, since most backups open in seconds, then seldom. */
export const readAgainMs = (waited: number): number => (waited < LONG_WAIT_MS ? 3_000 : 15_000);
