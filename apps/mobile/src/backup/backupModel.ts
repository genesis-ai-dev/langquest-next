import { t } from '../i18n';
import { formatAgo, formatBytes, formatNumber, joinAnd } from '../i18n/format';

/**
 * Backups' words and names on a phone (docs/backups.md): a file's name, the Backup fold's line and
 * what a backup holds in plain words. Pure. The web build carries none of it: what the web needs
 * too is in backupOrgsModel.ts.
 */

export type BackupOutcome =
  | 'ok' | 'nothing' | 'wrong-password' | 'no-key' | 'not-a-backup' | 'newer' | 'unfinished' | 'damaged' | 'someone-else' | 'no-room' | 'gone' | 'other-backup' | 'cancelled' | 'failed';

export interface BackupHolds { recordings: number; changes: number; people: number; bytes: number }

/**
 * What the Set a password sheet says of the password set for a backup. With no password on the
 * account either, it becomes the account's when the phone is next online; someone who joined by
 * invite then signs in with the sign-in name the server made (decision 59), which nothing showed
 * them, so it is named, as Edit Profile names it.
 */
export function setPasswordLine(forAccount: boolean, signInName: string | null): string {
  if (!forAccount) return t('backup.password.setOwn');
  return signInName ? t('backup.password.setForAccountName', { name: signInName }) : t('backup.password.setForAccount');
}

/**
 * A backup's seal, made while the person picks a folder: making it stretches the password through
 * scrypt, the slowest part of a save on a cheap phone, so the two overlap (backupPhone.native.ts,
 * `startSeal`).
 */
export interface PreparedSeal { readonly kdfMs: number }

/** What a save would hold now: unsent changes, and the recordings on this phone the server lacks. */
export interface BackupWaiting { changes: number; recordings: number }

/**
 * What the Backup fold says of the work a backup would hold now, and whether it offers Save. A
 * backup holds only what the server lacks (2026-12-18-a-backup-holds-only-unsent-work.md), so with
 * nothing unsent Save would ask for a password and a folder only to write nothing: the fold says
 * the server has it all instead. Unsent work is named, and while sync is live, that it is going
 * there now, so the person can wait for it rather than save. Online alone says nothing: a send
 * can stall or be refused. Not counted yet (or the count failed): Save, as before.
 */
export function backupNow(waiting: BackupWaiting | null, live: boolean): { save: boolean; line: string | null } {
  if (!waiting) return { save: true, line: null };
  if (waiting.changes === 0 && waiting.recordings === 0) return { save: false, line: t('backup.now.nothing') };
  const recordings = t('backup.holds.recordings', { count: waiting.recordings });
  const changes = t('backup.holds.changes', { count: waiting.changes });
  const what = waiting.recordings > 0 && waiting.changes > 0 ? t('backup.holds.both', { recordings, changes }) : waiting.recordings > 0 ? recordings : changes;
  return { save: true, line: live ? t('backup.now.waitingLive', { what }) : t('backup.now.waiting', { what }) };
}

/**
 * What the Backup sheet shows while it works: a bar filled to `percent` (0 to 100), or a moving bar
 * while the amount is not known yet, and a line saying what it does. Before the first byte a save
 * seals with the password, which takes seconds on a phone, then signs and gathers the work; a
 * restore opens the backup with the password. Without a line there, it looked stopped. `stretched`:
 * how far the phone is with the password (0 to 100), which fills the bar until it is done.
 */
export function backupWorking(
  mode: 'save' | 'folder' | 'update' | 'restore', progress: { done: number; total: number } | null, opened: boolean, stretched: number | null
): { percent: number | null; line: string } {
  if (progress && progress.total > 0) {
    return { percent: Math.min(100, (progress.done / progress.total) * 100), line: t('backup.saving.progress', { done: formatBytes(progress.done), total: formatBytes(progress.total) }) };
  }
  const line = mode === 'restore' ? (opened ? t('backup.restoring.progress') : t('backup.restoring.unsealing'))
    : mode === 'update' ? t('backup.saving.gathering') : t('backup.saving.sealing');
  return { percent: !opened && stretched !== null && stretched > 0 && stretched < 100 ? stretched : null, line };
}

/** The last backup this phone saved for this person: when, where, and what it held. Kept in the event store's meta. */
export interface BackupRecord extends BackupHolds {
  at: number;
  where: 'file' | 'folder';
  parts: number;
  /** Saved on the phone itself, or on the card inside it: lost with the phone, so not one kept apart. */
  withPhone?: boolean;
  /** When the kept folder last could not be written (the card out, or full); absent once it is written again. */
  folderGone?: number;
}

/**
 * The last backup the person saved, and the kept folder's last update. Two dates: a kept folder
 * updates after each session, so one date hid how old the backup kept apart from the phone was.
 */
export interface BackupRecords { saved: BackupRecord | null; folder: BackupRecord | null }

/** The two records from what the phone kept; before they were two, `last` held whichever came later. */
export function backupRecords(last: BackupRecord | null, folder: BackupRecord | null): BackupRecords {
  return { saved: last?.where === 'file' ? last : null, folder: folder ?? (last?.where === 'folder' ? last : null) };
}

/**
 * Where a picked folder is, from its address. Android's own storage names the volume first
 * (`tree/primary:Backups`): `primary`, or `home` for Documents, is the phone itself, and anything
 * else is a card or a stick, which Android does not tell apart. Downloads is the phone too.
 * `other`: a cloud app's folder, or an iPhone's, whose address does not say.
 */
export function folderPlace(uri: string): 'removable' | 'phone' | 'other' {
  if (/^content:\/\/com\.android\.providers\.downloads\.documents\//.test(uri)) return 'phone';
  const volume = volumeOf(uri);
  if (!volume) return 'other';
  return volume === 'primary' || volume === 'home' ? 'phone' : 'removable';
}

/** The volume Android's own storage names in a folder's address; null for any other address. */
const volumeOf = (uri: string) => /^content:\/\/com\.android\.externalstorage\.documents\/tree\/([^/]+?)(?::|%3A)/i.exec(uri)?.[1] ?? null;

/**
 * Whether a backup saved in `uri` goes with the phone: on the phone itself, or on the card its kept
 * copy is on (`keptUri`), where Android's picker opens again the next time.
 */
export function goesWithPhone(uri: string, keptUri: string | null): boolean {
  if (folderPlace(uri) === 'phone') return true;
  const volume = volumeOf(uri);
  return volume !== null && keptUri !== null && volume === volumeOf(keptUri);
}

/** After a save: keep it away from the phone, or, saved on the phone itself, that it is lost with it. */
export function apartLine(onPhone: boolean): string {
  return onPhone ? t('backup.saving.onPhone') : t('backup.saving.apart');
}

/** Under a copy on the phone's own card: that it goes with the phone, and how old the backup saved to keep apart is. */
export function cardGoesLine(saved: BackupRecord | null, now: number): string {
  return saved && !saved.withPhone ? t('backup.card.goesSaved', { ago: formatAgo(saved.at, now) }) : t('backup.card.goesNever');
}

export type BackupSaved = { outcome: 'ok'; parts: number; names: string[] } & BackupHolds | { outcome: Exclude<BackupOutcome, 'ok'> };

/** What a picked backup holds, before it is restored. */
export interface BackupLook extends BackupHolds {
  savedBy: string;
  savedAt: number;
  have: number[];
  missing: number[];
  knownTotal: number | null;
  orgIds: string[];
}

export interface BackupRestoreCounts {
  own: number; teammates: number; rejected: number; already: number; waiting: number; refused: number;
  files: number; filesAlready: number; damaged: { events: number; files: number; changes: number };
  streams: { orgId: string; streamId: string }[];
}

/** `notHere`: languages in the backup this phone has never downloaded; their work shows once they are. */
export type BackupRestored = { outcome: 'ok'; report: BackupRestoreCounts; notHere: number } | { outcome: Exclude<BackupOutcome, 'ok'> };

export interface SaveAsk {
  actorId: string;
  /** The organizations whose work it holds: the person's own where backups are on. */
  orgIds: readonly string[];
  password: string;
  /** Name the file plainly, saying nothing of the app (a phone that wears a cover, decisions.md 171). */
  plainNames: boolean;
  now: number;
  /** Signs what is still unsigned, where Share nearby can sign. */
  signFirst?: () => Promise<unknown>;
  /** Recordings the server has not confirmed though their changes went up (the open language's upload list). */
  moreFiles?: () => Promise<{ hash: string; format?: string; orgId: string; streamId: string }[]>;
  progress?: (done: number, total: number) => void;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A backup file's name. Plain, it says nothing of LangQuest (`backup-20261217.bin`), for a phone
 * that wears a cover; otherwise it says what it is and when (`langquest-backup-2026-12-17-1430.lqb`). Parts after the
 * first say which they are, since a file over 2 GB is split.
 */
export function backupFileName(at: Date, plain: boolean, part: number): string {
  const day = `${at.getFullYear()}${plain ? '' : '-'}${pad(at.getMonth() + 1)}${plain ? '' : '-'}${pad(at.getDate())}`;
  const suffix = part > 1 ? `-part${part}` : '';
  return plain ? `backup-${day}${suffix}.bin` : `langquest-backup-${day}-${pad(at.getHours())}${pad(at.getMinutes())}${suffix}.lqb`;
}

/** "12 recordings and 340 changes", "12 recordings" or "340 changes": the words a backup's counts use. */
function countsLine(recordings: number, changes: number): string {
  if (recordings > 0 && changes > 0) return t('backup.holds.both', { recordings: t('backup.holds.recordings', { count: recordings }), changes: t('backup.holds.changes', { count: changes }) });
  return recordings > 0 ? t('backup.holds.recordings', { count: recordings }) : t('backup.holds.changes', { count: changes });
}

/** "12 recordings and 340 changes, from 3 people · 410 MB". */
export function holdsLine(h: BackupHolds): string {
  const what = h.recordings > 0
    ? t('backup.holds.both', { recordings: t('backup.holds.recordings', { count: h.recordings }), changes: t('backup.holds.changes', { count: h.changes }) })
    : t('backup.holds.changes', { count: h.changes });
  const who = h.people > 1 ? t('backup.holds.people', { what, count: h.people }) : what;
  return t('backup.holds.size', { what: who, size: formatBytes(h.bytes) });
}

/**
 * The fold's line: whether the kept folder is in trouble, that there is nothing to back up, or when
 * the last backup was saved. Calm in each but the first: nothing nudges.
 */
export function backupLine(records: BackupRecords, kept: 'card' | 'folder' | null, now: number, nothingWaiting = false): { line: string; tone: 'amber' | null } {
  const { saved, folder } = records;
  if (kept && folder?.folderGone) return { line: kept === 'card' ? t('backup.line.cardGone') : t('backup.line.folderGone'), tone: 'amber' };
  if (nothingWaiting) return { line: t('backup.line.nothing'), tone: null };
  if (kept && folder && folder.at > 0) {
    const ago = formatAgo(folder.at, now);
    return { line: kept === 'card' ? t('backup.line.card', { ago }) : t('backup.line.folder', { ago }), tone: null };
  }
  const last = saved ?? folder;
  return { line: last && last.at > 0 ? t('backup.line.saved', { ago: formatAgo(last.at, now) }) : t('backup.line.never'), tone: null };
}

/** Why a save, a folder update or a restore did not go through, in words. */
export function outcomeLine(o: Exclude<BackupOutcome, 'ok'>): string {
  return t(`backup.outcome.${o}`);
}

/** A restore's result, in a few lines. */
export function restoredLines(r: BackupRestoreCounts, notHere: number): string[] {
  const lines = [t('backup.restored.own', { count: r.own }), t('backup.restored.teammates', { count: r.teammates })];
  if (r.files > 0) lines.push(t('backup.restored.files', { count: r.files }));
  if (r.already + r.filesAlready > 0) lines.push(t('backup.restored.already', { count: r.already + r.filesAlready }));
  if (r.rejected > 0) lines.push(t('backup.restored.rejected', { count: r.rejected }));
  if (r.waiting > 0) lines.push(t('backup.restored.waiting', { count: r.waiting }));
  if (r.refused > 0) lines.push(t('backup.restored.refused', { count: r.refused }));
  const { changes, files } = r.damaged;
  if (changes + files > 0) lines.push(t('backup.restored.damaged', { what: countsLine(files, changes) }));
  if (notHere > 0) lines.push(t('backup.restored.notHere', { count: notHere }));
  return lines;
}

/**
 * The files a restore still needs, as a line; null when it has every one. Saving calls each part a
 * file, and a file is found by its name: the first has no number, the others end in `-part2` and on
 * (`backupFileName`).
 */
export function missingLine(look: Pick<BackupLook, 'missing' | 'knownTotal' | 'have'>): string | null {
  if (look.missing.length) return t('backup.parts.missing', { files: joinAnd(look.missing.map((n) => (n === 1 ? t('backup.parts.first') : `…-part${n}`))) });
  if (look.knownTotal === null) return t('backup.parts.more', { have: formatNumber(look.have.length) });
  return null;
}
