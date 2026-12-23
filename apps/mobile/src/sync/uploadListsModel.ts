// What Sync's Uploads fold lists, as pure rules: the passages waiting, by passage, and what went
// up, by day (decisions.md 166; docs/decisions/2026-12-01-sync-counts-work-by-passage.md). Only the
// Sync screen reads these, and it loads when first opened, so a first visit carries none of it.
import type { PassageUploads, SentEntry, WaitingWork } from '@langquest-next/sync';
import { t } from '../i18n';
import { formatDayTime, formatTime } from '../i18n/format';
import { waitingWords, workCount } from './uploadsModel';

/** One passage on the Sync screen's "Waiting to upload", with its recordings and how many went up already; or the things done about no passage. */
interface WaitingRow {
  /** Null for things done about no passage: the language's settings, the organization. */
  unitId: string | null;
  recordings: PassageUploads | null;
  /** Things done about no passage, on the row with no passage. */
  changes: number;
}

/**
 * The passages with work waiting (`units`, as waitingWork counts them, and every passage with a
 * recording waiting), in the language's order, then one row for the `other` things done about
 * no passage. `order` is a passage's place.
 */
export function waitingRows(uploads: ReadonlyMap<string, PassageUploads>, units: Iterable<string>, other: number, order: (unitId: string) => string): WaitingRow[] {
  const placed = [...new Set([...units, ...uploads.keys()])].map((unitId) => ({ unitId, recordings: uploads.get(unitId) ?? null, changes: 0 }))
    .sort((a, b) => (order(a.unitId) < order(b.unitId) ? -1 : order(a.unitId) > order(b.unitId) ? 1 : 0));
  return other > 0 ? [...placed, { unitId: null, recordings: null, changes: other }] : placed;
}

/** A day of the Sync screen's "Uploaded": its start (local midnight) and what went up that day, newest first. */
interface SentDay<E extends SentEntry = SentEntry> {
  start: number;
  entries: E[];
}

/** What "Uploaded" lists: work of the language's passages. What went up about no passage has only a time to say, so it is not listed. */
export function sentPassages(sent: readonly SentEntry[], known: (unitId: string) => boolean): (SentEntry & { unitId: string })[] {
  return sent.filter((e): e is SentEntry & { unitId: string } => e.unitId !== null && known(e.unitId));
}

const startOfDay = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** The log in days, newest first, at most `limit` entries in all. */
export function sentDays<E extends SentEntry>(sent: readonly E[], limit: number): SentDay<E>[] {
  const days: SentDay<E>[] = [];
  for (const e of [...sent].sort((a, b) => b.at - a.at).slice(0, limit)) {
    const start = startOfDay(e.at);
    const last = days[days.length - 1];
    if (last && last.start === start) last.entries.push(e);
    else days.push({ start, entries: [e] });
  }
  return days;
}

/** Which day a day is, as people say it: today, yesterday, or its date. */
export function dayKind(start: number, now: number): 'today' | 'yesterday' | 'date' {
  const today = startOfDay(now);
  if (start === today) return 'today';
  return start === startOfDay(today - 1) ? 'yesterday' : 'date';
}

/** A row's line in "Waiting to upload": "0 of 1 recording uploaded", or how many things done about no passage; none for a passage that only waits, which the fold's own line says is saved here. */
export function waitingRowWords(r: WaitingRow): string | null {
  if (r.unitId === null) return t('uploads.changesWaiting', { count: r.changes });
  if (r.recordings) return t('uploads.recordingsUploaded', { uploaded: r.recordings.of - r.recordings.waiting, count: r.recordings.of });
  return null;
}

/** One line of "Uploaded": the time, and the recordings that went; the row already names the passage. */
export function sentWords(e: SentEntry): string {
  return e.files > 0 ? `${formatTime(e.at)} · ${t('uploads.recordings', { count: e.files })}` : formatTime(e.at);
}

/** The Sync screen card's two lines: how much waits (or "All uploaded"), and whether it is going up or when the last went. */
export function uploadsSummary(work: WaitingWork, movingUp: boolean, last: number, now: number): { waiting: boolean; title: string; sub: string | null } {
  const waiting = workCount(work) > 0;
  const title = waiting ? waitingWords(work) : t('uploads.allUploaded');
  const sub = waiting ? (movingUp ? t('uploads.uploading') : t('uploads.savedHere'))
    : last ? t('uploads.lastUpload', { when: dayKind(startOfDay(last), now) === 'today' ? formatTime(last) : formatDayTime(last) }) : null;
  return { waiting, title, sub };
}
