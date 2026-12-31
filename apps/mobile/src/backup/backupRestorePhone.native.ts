// i18n-ignore-file: files, keys and records; no words shown to people.
import { backupPackListBytes, partsOf } from '@langquest-next/core/backup';
import {
  emptyRestoreReport, FOLDER_HEADER, folderIndexes, openBackupFile, openBackupFolder, readBackupHeader, restoreBackupPart,
  type BackupReadable, type BackupRestoreReport, type OpenedBackup
} from '@langquest-next/sync/backup';
import { sha256 } from '@noble/hashes/sha2';
import { Directory, FileMode, type File } from 'expo-file-system';
import { nobleSha256, nobleVerify } from '../nearby/nearbyCryptoModel';
import { nearbyMarks, readRevoked, ROOT_KEYS } from '../nearby/nearbyPhone.native';
import { getStore } from '../storage/store';
import { getBlobStore } from '../sync/blobs';
import { BackupStopped, type BackupLook, type BackupOutcome, type BackupRestored } from './backupModel';
import { cryptoOf, diag, filesIn, folderOf, folderRestored, outcomeOf, phoneRoom, readableFile, summaryOf, type RoomCheck } from './backupPhone.native';

/**
 * Restoring backups on a phone (docs/backups.md): what the person picked is looked at before any
 * password is asked for, then opened with it, and restored into this phone's log. Several backups may
 * be picked at once (a stick holds one for each day they were saved), and each is restored. One the
 * phone cannot open, for want of its password or because someone else saved it, goes to the
 * server instead, which can (backupSend.ts reads it from here). Imported by the phones' fold
 * alone (BackupFold.tsx), never the web's.
 */

/** One backup among what was picked: its files, every part, or the folder it is kept in. */
export interface PickedBackup { id: string; files?: File[]; folder?: Directory }

/** Names a picked folder's own pieces have, which are not backups by themselves. */
const FOLDER_FILE = /^(header|index-\d{1,9}|[0-9a-f]{32})\.bin$/;
/** What a saved backup's file may be called, as saved or renamed by a file app ("backup-20261217 (1).bin"). */
const SAVED_FILE = /\.(lqb|bin)$/i;
/** Folders looked into below the one picked: the stick was picked, and a backup is in a folder on it. */
const FOLDERS_INSIDE = 40;

type Unread = Exclude<BackupOutcome, 'ok'>;
interface Found { backups: PickedBackup[]; unread: Unread[] }

/** Files by the backup they are parts of; `unread`, why each of the others is in none. */
async function filesByBackup(files: readonly File[]): Promise<Found> {
  const byId = new Map<string, File[]>();
  const unread: Unread[] = [];
  for (const f of files) {
    const got = await readBackupHeader(readableFile(f));
    if ('error' in got) unread.push(got.error);
    else byId.set(got.header.id, [...(byId.get(got.header.id) ?? []), f]);
  }
  return { backups: [...byId].map(([id, parts]) => ({ id, files: parts })), unread };
}

async function backupsInFolder(dir: Directory): Promise<Found> {
  const here = filesIn(dir);
  const out: Found = { backups: [], unread: [] };
  const header = here.get(FOLDER_HEADER);
  if (header) {
    const got = await readBackupHeader(readableFile(header));
    if ('error' in got) out.unread.push(got.error);
    else out.backups.push({ id: got.header.id, folder: dir });
  }
  // Backups saved by hand may be in the same folder, or the only ones there.
  const saved = await filesByBackup([...here].filter(([name]) => SAVED_FILE.test(name) && !FOLDER_FILE.test(name)).map(([, f]) => f));
  return { backups: [...out.backups, ...saved.backups], unread: [...out.unread, ...saved.unread] };
}

/** Backups picked that cannot be read, and why the first cannot: said, or a file of three would be missed by no one. */
export interface LeftOut { count: number; why: Unread }

/** What the person picked, looked at before any password is asked for: the backups in it and what is left out, or why there is none. */
export async function lookAtPicked(picked: { files?: File[]; folder?: Directory }): Promise<{ backups: PickedBackup[]; left: LeftOut | null } | { outcome: Unread }> {
  let found: Found;
  if (picked.folder) {
    found = await backupsInFolder(picked.folder);
    for (const dir of picked.folder.list().filter((x): x is Directory => x instanceof Directory).slice(0, FOLDERS_INSIDE)) {
      const more = await backupsInFolder(dir).catch(() => ({ backups: [], unread: [] }));
      found = { backups: [...found.backups, ...more.backups], unread: [...found.unread, ...more.unread] };
    }
  } else found = await filesByBackup(picked.files ?? []);
  // Whatever else a folder holds is not a backup gone wrong; a file the person chose is.
  const left = picked.folder ? found.unread.filter((why) => why !== 'not-a-backup') : found.unread;
  if (found.backups.length) return { backups: found.backups, left: left[0] ? { count: left.length, why: left[0] } : null };
  const outcome = left[0] ?? found.unread[0] ?? 'not-a-backup';
  diag({}, { event: 'restore', outcome });
  return { outcome };
}

export interface OpenedParts {
  id: string;
  parts: OpenedBackup[];
  look: BackupLook;
  /** The kept folder's update it is, when it came from one: once restored, that folder may be kept again here (`folderRestored`). */
  folderSeq?: number;
}

/** What the password opened, newest first; the backups it did not, and why the first did not. */
export interface OpenedBackups { backups: OpenedParts[]; shut: PickedBackup[]; why: Exclude<BackupOutcome, 'ok'> | null }

/** Opens one backup: its first part with the password, which stretches it (seconds on a slow phone), the others with the key that gave. */
async function openOne(b: PickedBackup, password: string, heard?: (done: number) => void): Promise<OpenedParts | { error: Exclude<BackupOutcome, 'ok'> }> {
  const opening = cryptoOf(heard);
  if (b.folder) {
    const got = await openBackupFolder(folderOf(b.folder), opening, { password });
    if ('error' in got) return got;
    return { ...partsLook(b.id, [got]), folderSeq: got.index.seq };
  }
  const parts: OpenedBackup[] = [];
  let unlock: { password: string } | { dataKey: Uint8Array; id: string } = { password };
  let error: Exclude<BackupOutcome, 'ok'> | null = null;
  for (const f of b.files ?? []) {
    const got = await openBackupFile(readableFile(f), opening, unlock);
    if ('error' in got) {
      error ??= got.error;
      // The same password would fail on every other part, each after its own wait.
      if (got.error === 'wrong-password') break;
      continue;
    }
    if (!parts.some((p) => p.index.part === got.index.part)) parts.push(got);
    unlock = { dataKey: got.dataKey, id: got.header.id };
  }
  return parts.length ? partsLook(b.id, parts) : { error: error ?? 'not-a-backup' };
}

function partsLook(id: string, parts: OpenedBackup[]): OpenedParts {
  const indexes = parts.map((p) => p.index);
  return { id, parts, look: { ...summaryOf(indexes), savedBy: indexes[0]!.savedBy, savedAt: indexes[0]!.savedAt, ...partsOf(indexes), orgIds: [...new Set(indexes.flatMap((i) => i.orgIds))] } };
}

/** Opens every backup picked with the one password. `heard` is told how far all of them are, 0 to 1. */
export async function openPicked(picked: readonly PickedBackup[], password: string, heard?: (done: number) => void): Promise<OpenedBackups> {
  const backups: OpenedParts[] = [];
  const shut: PickedBackup[] = [];
  let why: Exclude<BackupOutcome, 'ok'> | null = null;
  for (const [i, b] of picked.entries()) {
    const got = await openOne(b, password, heard ? (done) => heard((i + done) / picked.length) : undefined);
    if ('error' in got) {
      shut.push(b);
      why ??= got.error;
    } else backups.push(got);
  }
  if (!backups.length) diag({}, { event: 'restore', outcome: why ?? 'not-a-backup' });
  backups.sort((a, b) => b.look.savedAt - a.look.savedAt);
  return { backups, shut, why };
}

/**
 * A recording, a chunk at a time, into the file store's staging name, named only once its hash
 * checks. One here at another size was cut short, and one the system took is still listed: neither is here.
 * `room` checks each chunk before it is written, so a restore stops while the room kept for recording is free.
 */
async function filesTarget(room: RoomCheck) {
  const store = await getBlobStore();
  return {
    async has(hash: string, size: number) {
      const ref = { hash, format: (store.formatOf(hash) ?? 'm4a') as 'm4a' };
      return store.has(hash) && store.exists(ref) && store.storedSize(ref) === size;
    },
    async begin(entry: { hash: string; format: string }) {
      const ref = { hash: entry.hash, format: entry.format as 'm4a' };
      const staged = store.stagingFor(ref, true);
      if (staged.exists) staged.delete();
      staged.create();
      const handle = staged.open(FileMode.WriteOnly);
      const hash = sha256.create();
      let size = 0;
      return {
        async write(bytes: Uint8Array) { room(bytes.length); hash.update(bytes); size += bytes.length; await handle.writeBytes(bytes); },
        async commit() {
          handle.close();
          if (base16(hash.digest()) !== entry.hash) return false;
          // The store keeps a file already there by this name: this one is known to be whole.
          const there = store.fileFor(ref);
          if (there.exists) there.delete();
          store.commitStaged(ref, size, true);
          return true;
        },
        async discard() {
          try { handle.close(); } catch { /* closed already */ }
          try { if (staged.exists) staged.delete(); } catch { /* the store's startup cleanup takes it */ }
        }
      };
    }
  };
}

const base16 = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

export interface RestoreAsk {
  actorId: string;
  /** Fold a language that is open on screen again, so its restored rows show at once. */
  refold: (orgId: string, streamId: string) => Promise<void>;
  progress?: (done: number, total: number) => void;
  stopped?: () => boolean;
}

/** Restores every backup opened, each part insert-only: twice is the same as once, and one stopped part way keeps what it wrote. */
export async function restoreBackups(opened: readonly OpenedParts[], ask: RestoreAsk): Promise<BackupRestored> {
  const started = Date.now();
  const { actorId } = ask;
  const parts = opened.flatMap((o) => o.parts);
  const report: BackupRestoreReport = emptyRestoreReport();
  try {
    const store = await getStore();
    const revoked = new Map<string, Awaited<ReturnType<typeof readRevoked>>>();
    for (const orgId of new Set(opened.flatMap((o) => o.look.orgIds))) revoked.set(orgId, await readRevoked(orgId).catch(() => null));
    const check = ROOT_KEYS.size ? { rootKeys: ROOT_KEYS, verify: nobleVerify, sha256: nobleSha256, revoked: (orgId: string) => revoked.get(orgId)?.list } : undefined;
    // One bar over them all: each part's own progress starts from what the parts before it held.
    const total = parts.reduce((n, p) => n + p.index.pieces.reduce((m, x) => m + x.size, 0), 0);
    let before = 0;
    const progress = (done: number) => {
      if (ask.stopped?.()) throw new BackupStopped();
      ask.progress?.(Math.min(total, before + done), total);
    };
    // The changes go into the phone's log first: room for them is asked before anything is written, then each recording's chunk asks again.
    const room = phoneRoom();
    room(parts.reduce((n, p) => n + p.index.pieces.reduce((m, x) => m + (x.kind === 'events' ? x.size : 0), 0), 0));
    const target = { store, me: actorId, files: await filesTarget(room), marks: await nearbyMarks(), refold: ask.refold, progress, ...(check ? { check } : {}) };
    // A language never downloaded here (no row, and no place reached in its log): its work waits until it is.
    const streams = new Map(parts.flatMap((p) => p.index.pieces.map((x) => [`${x.orgId}\n${x.streamId}`, x] as const)));
    let notHere = 0;
    for (const s of streams.values()) if ((await store.cursor(s.orgId, s.streamId)) === 0 && (await store.count(s.orgId, s.streamId)) === 0) notHere += 1;
    const leftOut = () => report.waiting + report.refused + report.damaged.events + report.damaged.files;
    for (const o of opened) {
      const leftBefore = leftOut();
      for (const part of o.parts) {
        const done = await restoreBackupPart(part, target, report);
        if ('refusal' in done) {
          diag({ ms: Date.now() - started }, { event: 'restore', outcome: done.refusal });
          return { outcome: done.refusal };
        }
        before += part.index.pieces.reduce((n, x) => n + x.size, 0);
      }
      // Something left out stays only in that folder, so it is not one this phone may go on from.
      if (o.folderSeq !== undefined && leftOut() === leftBefore) await folderRestored(actorId, o.id, o.folderSeq);
    }
    const r = report;
    diag({
      ms: Date.now() - started, parts: parts.length, own: r.own, teammates: r.teammates, rejected: r.rejected, already: r.already, waiting: r.waiting,
      refused: r.refused, files: r.files, filesAlready: r.filesAlready, damaged: r.damaged.events + r.damaged.files
    }, { event: 'restore', outcome: 'ok' });
    return { outcome: 'ok', report: r, notHere };
  } catch (e) {
    // What came back before it stopped stays, and shows.
    for (const x of report.streams) await ask.refold(x.orgId, x.streamId).catch(() => undefined);
    // The phone itself is what can be full here, not the card the backup is read from.
    const outcome = outcomeOf(e, 'gone', 'phone-full');
    diag({ ms: Date.now() - started }, { event: 'restore', outcome, error: e instanceof Error ? e.name : 'unknown' });
    return { outcome };
  }
}

// ---- for the server ------------------------------------------------------------------------

/** Picked backups as the files the server takes (`POST /api/backups`): each part as it is, a kept folder packed into one as the web app packs it (backupFolderPack.ts). */
export async function filesToSend(picked: readonly PickedBackup[]): Promise<BackupReadable[]> {
  const out: BackupReadable[] = [];
  for (const b of picked) {
    if (b.folder) out.push(await packedFolder(b.folder));
    else for (const f of b.files ?? []) out.push(readableFile(f));
  }
  return out;
}

async function packedFolder(dir: Directory): Promise<BackupReadable> {
  const folder = folderOf(dir);
  const sizes = await folder.list();
  // The newest index, and the one before it where an update was cut off and left both: a reader takes the newest that opens.
  const newest = folderIndexes(sizes.keys()).slice(0, 2);
  const pieces = [...sizes.keys()].filter((n) => /^[0-9a-f]{32}\.bin$/.test(n)).sort();
  const names = [...newest, ...pieces];
  const header = await folder.read(FOLDER_HEADER, 0, sizes.get(FOLDER_HEADER) ?? 0);
  const start = concat([header, backupPackListBytes(names.map((name) => ({ name, size: sizes.get(name)! })))]);
  let at = start.length;
  const ranges = names.map((name) => { const from = at; at += sizes.get(name)!; return { name, from, to: at }; });
  return {
    size: at,
    async read(offset, length) {
      const end = Math.min(at, offset + length);
      const got: Uint8Array[] = offset < start.length ? [start.subarray(offset, Math.min(end, start.length))] : [];
      for (const r of ranges) {
        if (r.to <= offset || r.from >= end) continue;
        const from = Math.max(offset, r.from);
        got.push(await folder.read(r.name, from - r.from, Math.min(end, r.to) - from));
      }
      return concat(got);
    }
  };
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
