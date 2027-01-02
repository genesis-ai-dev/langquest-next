import { t } from '../i18n';
import { formatAgo, formatBytes, formatNumber, joinAnd, wholeSentences } from '../i18n/format';

/**
 * Backups' words and names on a phone (docs/backups.md): a file's name, the Backup fold's line and
 * what a backup holds in plain words. Pure. The web build carries none of it: what the web needs
 * too is in backupOrgsModel.ts.
 */

export type BackupOutcome =
  | 'ok' | 'nothing' | 'wrong-password' | 'no-key' | 'not-a-backup' | 'newer' | 'unfinished' | 'damaged' | 'someone-else' | 'no-room' | 'phone-full' | 'gone' | 'other-backup'
  | 'restore-first' | 'key-gone' | 'cancelled' | 'failed';

/** The person pressed Cancel: thrown where the work can stop, between two chunks. */
export class BackupStopped extends Error {
  override name = 'BackupStopped';
}

/** A write would take the phone's own storage under the room kept for recording: thrown before it is written. */
export class BackupNoRoom extends Error {
  override name = 'BackupNoRoom';
}

/** How many bytes go between two reads of the phone's free room: each is a call to the system. */
export const ROOM_CHECK_BYTES = 4 * 1024 * 1024;

/**
 * One backup's guard over what it writes to the phone's own storage: told each write's size before it
 * goes, it throws `BackupNoRoom` when the write would leave less than `keep` free, as downloads and
 * study files never do. `free` reads the room again every `every` bytes, and counts what went
 * between; a room the system does not say (null) stops nothing, as for downloads.
 */
export function roomGuard(free: () => number | null, keep: number, every = ROOM_CHECK_BYTES): (bytes: number) => void {
  let known: number | null = null;
  let read = false;
  let since = 0;
  return (bytes) => {
    if (!read || since + bytes > every) {
      known = free();
      read = true;
      since = 0;
    }
    if (known !== null && known - since - bytes < keep) throw new BackupNoRoom();
    since += bytes;
  };
}

/** What went wrong that the same tap may put right: the card back in, room made, another folder chosen. */
const MAY_WORK_AGAIN = new Set<BackupOutcome>(['no-room', 'phone-full', 'gone', 'other-backup', 'cancelled', 'failed']);
export const mayWorkAgain = (o: BackupOutcome): boolean => MAY_WORK_AGAIN.has(o);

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

/** Changes and recordings, counted. */
export interface BackupCounts { changes: number; recordings: number }

/** What a save would hold now: unsent changes, and the recordings on this phone the server lacks. */
export interface BackupWaiting extends BackupCounts {
  /** How many of the changes the server refused: those are not on their way. */
  refused: number;
  /** What of it is not in the last backup kept apart from the phone; null with none saved. */
  apart: BackupCounts | null;
  /** What of it is not in the copy on the phone's own card; null with no copy kept. */
  card: BackupCounts | null;
  /** Unsent work of organizations where backups are off: in no backup, and not counted in the rest. */
  off: BackupCounts;
}

const none = (c: BackupCounts) => c.changes === 0 && c.recordings === 0;

/**
 * What the Backup fold says of the work a backup would hold now, and whether it offers Save. A
 * backup holds only what the server lacks (2026-12-18-a-backup-holds-only-unsent-work.md), so with
 * nothing unsent Save would ask for a password and a folder only to write nothing: the fold says
 * the server has it all instead. Unsent work is named, and while sync is live, that it is going
 * there now, so the person can wait for it rather than save. Online alone says nothing: a send
 * can stall, and what the server refused is going nowhere. Not counted yet (or the count failed):
 * Save, as before. `also`: work that waits elsewhere, so the server does not have it all: of an
 * organization where backups are off, in no backup, and what only the kept folder holds (`only`).
 */
export function backupNow(waiting: BackupWaiting | null, live: boolean, only: BackupCounts | null = null): { save: boolean; line: string | null; also: string[] } {
  const also = only && !none(only) ? [t('backup.now.only', { what: countsLine(only.recordings, only.changes) })] : [];
  if (!waiting) return { save: true, line: null, also };
  if (!none(waiting.off)) also.push(t('backup.now.off', { what: countsLine(waiting.off.recordings, waiting.off.changes) }));
  if (none(waiting)) return { save: false, line: also.length ? null : t('backup.now.nothing'), also };
  const what = countsLine(waiting.recordings, waiting.changes);
  return { save: true, line: live && waiting.refused === 0 ? t('backup.now.waitingLive', { what }) : t('backup.now.waiting', { what }), also };
}

/**
 * Whether the unsent work is in a backup already, which is what a person opens this to learn:
 * all of it, or what is not. `apart`: the last backup kept apart from the phone. `card`: the copy
 * on the phone's own card. Null with nothing unsent, or no such backup. A last backup saved on that
 * same card goes with the phone: it is not one kept apart, and "your last backup" would name it.
 */
export function inBackupLine(waiting: BackupWaiting | null, where: 'apart' | 'card', saved: BackupRecord | null = null): string | null {
  if (where === 'apart' && saved?.withPhone) return null;
  const missing = waiting && !none(waiting) ? waiting[where] : null;
  if (!missing) return null;
  if (none(missing)) return where === 'apart' ? t('backup.held.apartAll') : t('backup.held.cardAll');
  const what = countsLine(missing.recordings, missing.changes);
  return where === 'apart' ? t('backup.held.apartSome', { what }) : t('backup.held.cardSome', { what });
}

/**
 * What the Backup sheet shows while it works: a bar filled to `percent` (0 to 100), or a moving bar
 * while the amount is not known yet, and a line saying what it does. Before the first byte a save
 * seals with the password, which takes seconds on a phone, then signs and gathers the work; a
 * restore opens the backup with the password. Without a line there, it looked stopped. `stretched`:
 * how far the phone is with the password (0 to 100), which fills the bar until it is done.
 */
export function backupWorking(
  mode: 'save' | 'folder' | 'update' | 'restore' | 'send', progress: { done: number; total: number } | null, opened: boolean, stretched: number | null
): { percent: number | null; line: string } {
  if (progress && progress.total > 0) {
    return { percent: Math.min(100, (progress.done / progress.total) * 100), line: t('backup.saving.progress', { done: formatBytes(progress.done), total: formatBytes(progress.total) }) };
  }
  const line = mode === 'send' ? t('backup.send.sending') : mode === 'restore' ? (opened ? t('backup.restoring.progress') : t('backup.restoring.unsealing'))
    : mode === 'update' ? t('backup.saving.gathering') : t('backup.saving.sealing');
  return { percent: !opened && stretched !== null && stretched > 0 && stretched < 100 ? stretched : null, line };
}

/** Why the kept copy could not be written, where the phone can tell: its card is not in, its folder is not on the card, or the card is full. */
export type FolderTrouble = 'out' | 'folder' | 'full';

/** The last backup this phone saved for this person: when, where, and what it held. Kept in the event store's meta. */
export interface BackupRecord extends BackupHolds {
  at: number;
  where: 'file' | 'folder';
  parts: number;
  /** Saved on the phone itself, or on the card inside it: lost with the phone, so not one kept apart. */
  withPhone?: boolean;
  /** The folder it was saved in, where the picker opens the next time; and on an iPhone the way back to it (`FolderAt`). */
  dir?: string;
  way?: string;
  /** When the kept folder last could not be written, and why; absent once it is written again. */
  folderGone?: number;
  folderWhy?: FolderTrouble;
  /** What the kept folder holds and this phone does not, as of that update: a recording whose file it lost, or another phone's work. */
  only?: BackupCounts;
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

export type FolderPlace = 'removable' | 'phone' | 'cloud' | 'unsure';

/**
 * Where a picked folder is, from its address. Android's own storage names the volume first
 * (`tree/primary:Backups`): `primary`, or `home` for Documents, is the phone itself, and anything
 * else is a card or a stick, which Android does not tell apart. Downloads is the phone too, and
 * any other app's folder (Google Drive's) is `cloud`: safe once that app has uploaded it. An
 * iPhone mounts a stick under `LiveFiles` and keeps iCloud Drive under `Mobile Documents`; the
 * iPhone's own folders and other apps' share one place, so those are `unsure`.
 */
export function folderPlace(uri: string): FolderPlace {
  if (/^content:\/\/com\.android\.providers\.downloads\.documents\//.test(uri)) return 'phone';
  const volume = volumeOf(uri);
  if (volume) return volume === 'primary' || volume === 'home' ? 'phone' : 'removable';
  if (/^content:/.test(uri)) return 'cloud';
  if (/\/LiveFiles\//.test(uri)) return 'removable';
  return /\/Mobile(?: |%20)Documents\//.test(uri) ? 'cloud' : 'unsure';
}

/** The volume Android's own storage names in a folder's address; null for any other address. */
const volumeOf = (uri: string) => /^content:\/\/com\.android\.externalstorage\.documents\/tree\/([^/]+?)(?::|%3A)/i.exec(uri)?.[1] ?? null;

/** The card or stick a folder is on, by Android's name for it (`6BFE-131A`); null on the phone itself, and for any other address. */
export const cardOf = (uri: string) => (folderPlace(uri) === 'removable' ? volumeOf(uri) : null);

/**
 * The cards and sticks in the phone now, by those names, from Android's list of what is mounted for
 * this app (`/proc/self/mounts`), which every app may read of itself. Null when the list does not
 * name the phone's own storage either, so its silence about a card says nothing.
 */
export function cardsIn(mounts: string): string[] | null {
  const names = new Set([...mounts.matchAll(/^\S+ \/storage\/([^/\s]+) /gm)].map((m) => m[1]!));
  return names.has('emulated') ? [...names].filter((n) => n !== 'emulated' && n !== 'self') : null;
}

/**
 * Where Android's picker opens. Left to itself it opens on the phone's own folders, with the card
 * behind its menu. So: in the folder picked `last`, when it is still there; else at the top of its
 * card; else of a card or stick that is in, another than the one the kept copy is on when there are
 * two (`keptUri`), since a save is to be kept apart. Undefined with none in: Android decides.
 */
export function pickerStart(cards: readonly string[], last: { uri: string; there: boolean } | null, keptUri: string | null): string | undefined {
  const at = (id: string) => `content://com.android.externalstorage.documents/document/${id}`;
  const lastCard = last && cardOf(last.uri);
  if (last?.there && lastCard) return at(/\/tree\/([^/]+)/.exec(last.uri)![1]!);
  const card = cards.find((c) => c === lastCard) ?? cards.find((c) => c !== (keptUri && cardOf(keptUri))) ?? cards[0];
  return card && at(`${card}%3A`);
}

/** A folder a person picked: its address, and what an iPhone keeps to reach it once the app has closed (`keepWay`, a build with it). */
export interface FolderAt { uri: string; way?: string }

/**
 * The folders an iPhone's picker may open in, the best first: the kept one, and that of the last
 * backup saved on a stick, each standing in for the other when it cannot be reached. A folder kept
 * in iCloud or on the phone is no place to start a backup saved by hand.
 */
export function stickStarts(what: 'kept' | 'saved', kept: FolderAt | null, saved: FolderAt | null): FolderAt[] {
  const both = what === 'kept' ? [kept, saved] : [saved, kept && folderPlace(kept.uri) === 'removable' ? kept : null];
  return both.filter((f): f is FolderAt => !!f?.uri);
}

/** What the phone says of the stick: the names of those that are in, null where it cannot say; and whether the picker opens on one by itself. */
export interface StickNow { names: string[] | null; opens: boolean }

/**
 * Whether a backup saved in `uri` goes with the phone: on the phone itself, or on the card its kept
 * copy is on (`keptUri`), where Android's picker opens again the next time.
 */
export function goesWithPhone(uri: string, keptUri: string | null): boolean {
  if (folderPlace(uri) === 'phone') return true;
  const volume = volumeOf(uri);
  return volume !== null && keptUri !== null && volume === volumeOf(keptUri);
}

/**
 * After a save, what keeps it safe: a card or stick taken out the right way and kept away from the
 * phone (Android writes the last of it when it is ejected; an iPhone has no eject, only a
 * moment to wait), the other app's upload, or, saved on the phone itself, that it is lost with it.
 */
export function apartLine(place: FolderPlace, iphone: boolean): string {
  if (place === 'phone') return t('backup.saving.onPhone');
  if (place === 'cloud') return t('backup.saving.cloud');
  if (place === 'unsure') return t('backup.saving.unsure');
  return iphone ? t('backup.saving.wait') : t('backup.saving.eject');
}

/** Under a copy on the phone's own card: that it goes with the phone, and how old the backup saved to keep apart is. */
export function cardGoesLine(saved: BackupRecord | null, now: number): string {
  return saved && !saved.withPhone ? t('backup.card.goesSaved', { ago: formatAgo(saved.at, now) }) : t('backup.card.goesNever');
}

export type BackupSaved = { outcome: 'ok'; parts: number; names: string[] } & BackupHolds | { outcome: Exclude<BackupOutcome, 'ok'> };

/** What a picked backup holds, before it is restored. `have`, `missing`: its parts' numbers. */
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
  progress?: (done: number, total: number) => void;
  /** How far the phone is with the password of a backup already in the folder, 0 to 1. */
  heard?: (done: number) => void;
  /** Whether the person pressed Cancel. */
  stopped?: () => boolean;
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
  const what = countsLine(h.recordings, h.changes);
  const who = h.people > 1 ? t('backup.holds.people', { what, count: h.people }) : what;
  return t('backup.holds.size', { what: who, size: formatBytes(h.bytes) });
}

/**
 * The fold's line: whether the kept folder is in trouble, that there is nothing to back up, that
 * all of it is in the last backup, or when that was saved. Calm in each but the first: nothing nudges.
 */
export function backupLine(records: BackupRecords, kept: 'card' | 'folder' | null, now: number, waiting: BackupWaiting | null = null): { line: string; tone: 'amber' | null } {
  const { saved, folder } = records;
  const trouble = keptTrouble(records, kept);
  if (trouble) return { line: trouble, tone: 'amber' };
  if (waiting && none(waiting) && none(waiting.off) && !(kept && folder?.only)) return { line: t('backup.line.nothing'), tone: null };
  // An iPhone's kept folder is on a stick, so it is one kept apart too.
  const apartAt = Math.max(saved?.at ?? 0, kept === 'folder' ? folder?.at ?? 0 : 0);
  if (waiting?.apart && none(waiting.apart) && apartAt > 0 && !saved?.withPhone) return { line: t('backup.line.all', { ago: formatAgo(apartAt, now) }), tone: null };
  if (kept && folder && folder.at > 0) {
    const ago = formatAgo(folder.at, now);
    return { line: kept === 'card' ? t('backup.line.card', { ago }) : t('backup.line.folder', { ago }), tone: null };
  }
  const last = saved ?? folder;
  return { line: last && last.at > 0 ? t('backup.line.saved', { ago: formatAgo(last.at, now) }) : t('backup.line.never'), tone: null };
}

/** That the kept copy could not be written, on the fold and on Me; null when it is well. */
export function keptTrouble(records: BackupRecords, kept: 'card' | 'folder' | null): string | null {
  if (!kept || !records.folder?.folderGone) return null;
  if (kept === 'folder') return t('backup.line.folderGone');
  switch (records.folder.folderWhy) {
    case 'folder': return t('backup.line.cardFolder');
    case 'out': return t('backup.line.cardOut');
    case 'full': return t('backup.line.cardFull');
    default: return t('backup.line.cardGone');
  }
}

/** What to do about it, beside the button that chooses the folder again. */
export function troubleHelp(folder: Pick<BackupRecord, 'folderWhy'>): string {
  return folder.folderWhy === 'folder' ? t('backup.card.again') : outcomeLine(folder.folderWhy === 'full' ? 'no-room' : 'gone');
}

/** Why a save, a folder update or a restore did not go through, in words. */
export function outcomeLine(o: Exclude<BackupOutcome, 'ok'>): string {
  return t(`backup.outcome.${o}`);
}

/** Backups picked that are left out, and why: a restore that said nothing of them would look whole. */
export function leftOutLine(left: { count: number; why: Exclude<BackupOutcome, 'ok'> }): string {
  return wholeSentences(t('backup.restoring.left', { count: left.count }), outcomeLine(left.why));
}

/** A restore's result, in a few lines; nothing for a zero. */
export function restoredLines(r: BackupRestoreCounts, notHere: number): string[] {
  const lines: string[] = [];
  if (r.own > 0) lines.push(t('backup.restored.own', { count: r.own }));
  if (r.teammates > 0) lines.push(t('backup.restored.teammates', { count: r.teammates }));
  if (r.files > 0) lines.push(t('backup.restored.files', { count: r.files }));
  if (r.already + r.filesAlready > 0) lines.push(t('backup.restored.already', { count: r.already + r.filesAlready }));
  if (r.rejected > 0) lines.push(t('backup.restored.rejected', { count: r.rejected }));
  if (r.waiting > 0) lines.push(t('backup.restored.waiting', { count: r.waiting }));
  if (r.refused > 0) lines.push(t('backup.restored.refused', { count: r.refused }));
  const { changes, files } = r.damaged;
  if (changes + files > 0) lines.push(t('backup.restored.damaged', { what: countsLine(files, changes) }));
  if (notHere > 0) lines.push(t('backup.restored.notHere', { count: notHere }));
  return lines.length ? lines : [t('backup.restored.none')];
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
