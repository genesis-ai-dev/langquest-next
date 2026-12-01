// What waits to upload and what went up, said by passage (decisions.md 166):
// the upload bar over every screen and the Sync screen read these. Pure.
import type { PassageUploads, SentEntry, WaitingWork } from '@langquest-next/sync';
import { t } from '../i18n';
import { formatDayTime, formatTime } from '../i18n/format';

/**
 * What waits to upload on this device, as people count their work
 * (docs/decisions/2026-12-01-sync-counts-work-by-passage.md): the open language's passages and
 * things done (`work`, waitingWork.ts in the sync package), the organization's things done, and
 * the organization's other languages', whose work waits on this device until each is next open.
 * The sync icon, the upload bar, Sync's Uploads fold and Me's line all count this.
 */
export function waitingHere(s: { work: WaitingWork; orgWork: number }, elsewhere: readonly { work: WaitingWork }[] = []): WaitingWork {
  let { passages, teammates, other } = s.work;
  other += s.orgWork;
  for (const e of elsewhere) { passages += e.work.passages; teammates += e.work.teammates; other += e.work.other; }
  return { passages, teammates, other };
}

/** How much waits in all: the sync icon's number. */
export const workCount = (w: WaitingWork): number => w.passages + w.teammates + w.other;

/** What the bar shows: something waiting, everything just went up, or nothing. */
export type BarState =
  | { kind: 'waiting'; work: WaitingWork; offline: boolean }
  | { kind: 'done' }
  | null;

/**
 * Waiting while anything is; "all uploaded" once the last of it went up,
 * until the screen changes (`justEmptied`, `DoneMark`); otherwise nothing.
 */
export function barState(work: WaitingWork, offline: boolean, justEmptied: boolean): BarState {
  if (workCount(work) > 0) return { kind: 'waiting', work, offline };
  return justEmptied ? { kind: 'done' } : null;
}

/** One passage on the Sync screen's "Waiting to upload", with its recordings and how many went up already; or the things done about no passage. */
export interface WaitingRow {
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
export interface SentDay {
  start: number;
  entries: SentEntry[];
}

const startOfDay = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** The log in days, newest first, at most `limit` entries in all. */
export function sentDays(sent: readonly SentEntry[], limit: number): SentDay[] {
  const days: SentDay[] = [];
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

/** The least time "All uploaded" stays on the bar once the last thing went up; it goes at the next move to another screen. */
export const DONE_SHOWN_MS = 4000;

/**
 * What the bar does when the number waiting changes from `was` to `total`:
 * `show` the "done" mark (the last of it just went up), `hide` it (something
 * waits again), or `keep` it as it is.
 */
export function emptiedStep(was: number, total: number): 'show' | 'hide' | 'keep' {
  if (total > 0) return 'hide';
  return was > 0 ? 'show' : 'keep';
}

/**
 * "All uploaded" on the bar, from when the last of it went up (`at`) until
 * the first move to another screen at least DONE_SHOWN_MS later. The bar
 * sits above the screens, so as it goes every screen moves up by its height:
 * going as the screen changes, it never moves one someone is using, where a
 * tap aimed a moment before would land 52 pt low (decisions.md 166).
 *
 * `to` is the screen of the last move it stayed through. A move is said
 * twice: by the shell as it starts one, and by the stack's top a draw or two
 * later (useJustEmptied.ts). The mark answers a move once.
 */
export type DoneMark = { at: number; to?: string } | null;

/** The mark once what waits went from `was` to `total` at `now`. */
export function doneAfterCount(done: DoneMark, was: number, total: number, now: number): DoneMark {
  const step = emptiedStep(was, total);
  return step === 'show' ? { at: now } : step === 'hide' ? null : done;
}

/**
 * The mark once the person moved to the screen `to` (its key in the stack) at
 * `now`: gone if it has shown long enough, kept for the next move if not. A
 * move it has answered already changes nothing, however late it is said again.
 */
export function doneAfterMove(done: DoneMark, to: string, now: number): DoneMark {
  if (!done || done.to === to) return done;
  return now - done.at >= DONE_SHOWN_MS ? null : { at: done.at, to };
}

/**
 * What waits, as the bar, Sync's Uploads fold and Me's sync line say it, adding up to the sync
 * icon's number: "3 passages waiting to upload", "2 changes waiting to upload" for things done
 * about no passage, or both, "3 passages and 1 other change waiting to upload". Passages held
 * here for teammates are among the passages, and said after: "(1 for teammates)", or "(for
 * teammates)" when every passage waiting is theirs.
 */
export function waitingWords(w: WaitingWork): string {
  const passages = w.passages + w.teammates;
  const words = passages > 0 && w.other > 0 ? t('uploads.barBoth', { count: w.other, passages: t('reports.counts.passages', { count: passages }) })
    : passages > 0 ? t('uploads.barPassages', { count: passages })
    : t('uploads.barChanges', { count: w.other });
  if (w.teammates === 0) return words;
  return w.teammates === passages ? t('uploads.allForTeammates', { words }) : t('uploads.forTeammates', { words, count: w.teammates });
}

/** A row's line in "Waiting to upload": "0 of 1 recording uploaded", saved on this device, or the things done about no passage. */
export function waitingRowWords(r: WaitingRow): string {
  if (r.unitId === null) return t('uploads.changesWaiting', { count: r.changes });
  if (r.recordings) return t('uploads.recordingsUploaded', { uploaded: r.recordings.of - r.recordings.waiting, count: r.recordings.of });
  return t('uploads.savedHere');
}

/** One line of "Uploaded": the time, and the recordings that went; the row already names the passage, or "Other changes". */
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

/** A device is offline only when the language says so; unknown (null) is not offline. */
export function isOffline(online: boolean | null): boolean {
  return online === false;
}

/** The organization's other languages (decisions.md 166): pending streams of this person that are not the open language, the organization stream or another organization's. */
export function elsewhereStreams(streams: readonly { orgId: string; streamId: string }[], orgId: string, open: string | null, orgStream: string): string[] {
  return streams.filter((s) => s.orgId === orgId && s.streamId !== open && s.streamId !== orgStream).map((s) => s.streamId);
}
