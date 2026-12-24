// The filming build's stand-in for src/backup/backupPhone.native.ts (film/README.md): what a save would hold is counted
// from the film's own work, by the code a phone counts it with; the card, the seal and the writing are acted.
import { backupContentsOf, unsentOrgsHere } from '@langquest-next/sync/backup';
import type { Directory, File } from 'expo-file-system';
import { heldOf, notHeld, type BackupHeld } from '../src/backup/backupHeld';
import { BackupStopped, goesWithPhone, type BackupHolds, type BackupRecord, type BackupRecords, type BackupSaved, type BackupWaiting, type PreparedSeal, type SaveAsk, type StickNow } from '../src/backup/backupModel';
import type { KeptFolder } from '../src/backup/backupPhone';
import { getStore } from '../src/storage/store';
import { getBlobStore } from '../src/sync/blobs';
import { AS_PHONE } from './asPhone';
import { pickFiles, pickFolderOn, pluggedIn } from './phoneStorage';

export const BACKUPS_BUILT = AS_PHONE;
export type { KeptFolder };

let kept: KeptFolder | null = null;
let records: BackupRecords = { saved: null, folder: null };
const held: { apart: BackupHeld | null; folder: BackupHeld | null } = { apart: null, folder: null };
const updated = new Set<() => void>();

const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function contentsOf(orgIds: readonly string[]) {
  const blobs = await getBlobStore();
  const { pieces, files } = await backupContentsOf(await getStore(), new Set(orgIds), blobs.snapshot(), (hash) => blobs.sizeOf(hash));
  const here = files.filter((f) => blobs.has(f.hash));
  const rows = pieces.flatMap((p) => p.rows);
  const holds: BackupHolds = {
    changes: rows.length, recordings: here.length, people: new Set(rows.map((r) => r.event.actorId)).size,
    bytes: here.reduce((n, f) => n + (blobs.sizeOf(f.hash) ?? 0), 0) + pieces.reduce((n, p) => n + JSON.stringify(p).length, 0)
  };
  return { holds, ids: { rows: rows.map((r) => r.event.id), files: here.map((f) => f.hash) }, refused: rows.filter((r) => r.status === 'rejected').length };
}

/** Moves the sheet's bar as a phone does while it writes; Cancel takes hold between two steps. */
async function write(ask: Omit<SaveAsk, 'plainNames'>, sealed: Promise<PreparedSeal> | undefined, bytes: number): Promise<void> {
  await sealed;
  for (let i = 1; i <= 16; i++) {
    if (ask.stopped?.()) throw new BackupStopped();
    ask.progress?.(Math.round((bytes * i) / 16), bytes);
    await rest(120);
  }
}

const recordOf = (holds: BackupHolds, at: number, where: BackupRecord['where'], dir: string): BackupRecord => ({ ...holds, at, where, parts: 1, dir });

export async function stickNow(_actorId: string, _what: 'kept' | 'saved'): Promise<StickNow> { return { names: null, opens: pluggedIn().length > 0 }; }
export async function keptHere(_actorId: string): Promise<Directory | 'out' | null> { return null; }
export const pickFolder = (_actorId: string, what: 'kept' | 'saved'): Promise<Directory | null> => pickFolderOn(what);
export const pickBackupFiles = (_actorId: string): Promise<File[]> => pickFiles();
export async function backupOrgsHere(_actorId: string, heard: readonly string[] | null): Promise<string[]> { return [...(heard ?? [])]; }
export async function readRecords(_actorId: string): Promise<BackupRecords> { return records; }

export async function unsentHere(ask: Pick<SaveAsk, 'actorId' | 'orgIds'>): Promise<BackupWaiting | null> {
  const { holds, ids, refused } = await contentsOf(ask.orgIds);
  const others = [...(await unsentOrgsHere(await getStore()))].filter((o) => !ask.orgIds.includes(o));
  const off = others.length ? (await contentsOf(others)).holds : { changes: 0, recordings: 0 };
  return {
    changes: holds.changes, recordings: holds.recordings, refused, apart: notHeld(ids, [held.apart]), card: notHeld(ids, [kept?.on ? held.folder : null]),
    off: { changes: off.changes, recordings: off.recordings }
  };
}

export async function startSeal(_ask: Pick<SaveAsk, 'actorId' | 'orgIds' | 'password' | 'now'>, heard?: (done: number) => void): Promise<PreparedSeal> {
  for (let i = 1; i <= 10; i++) { await rest(90); heard?.(i / 10); }
  return { kdfMs: 900 };
}

export async function saveBackup(ask: SaveAsk, dir: Directory, sealed?: Promise<PreparedSeal>): Promise<BackupSaved> {
  const { holds, ids } = await contentsOf(ask.orgIds);
  if (holds.changes + holds.recordings === 0) return { outcome: 'nothing' };
  await write(ask, sealed, holds.bytes);
  const withPhone = goesWithPhone(dir.uri, kept?.on ? kept.uri : null);
  records = { ...records, saved: { ...recordOf(holds, Date.now(), 'file', dir.uri), ...(withPhone ? { withPhone } : {}) } };
  if (!withPhone) held.apart = heldOf(ids);
  return { outcome: 'ok', parts: 1, names: [], ...holds };
}

async function keepIn(ask: Omit<SaveAsk, 'plainNames'>, uri: string, sealed?: Promise<PreparedSeal>): Promise<BackupSaved> {
  const { holds, ids } = await contentsOf(ask.orgIds);
  await write(ask, sealed, holds.bytes);
  kept = { uri, on: true };
  records = { ...records, folder: recordOf(holds, Date.now(), 'folder', uri) };
  held.folder = heldOf(ids);
  updated.forEach((l) => l());
  return { outcome: 'ok', parts: 1, names: [], ...holds };
}

export async function keptFolder(_actorId: string): Promise<KeptFolder | null> { return kept; }
export function onKeptUpdated(heard: () => void): () => void {
  updated.add(heard);
  return () => { updated.delete(heard); };
}
export async function updateKept(_actorId: string, _soon?: boolean): Promise<void> {}
export async function lookAtKept(_actorId: string): Promise<boolean> { return false; }
export const keepFolder = (ask: SaveAsk, dir: Directory, sealed?: Promise<PreparedSeal>): Promise<BackupSaved> => keepIn(ask, dir.uri, sealed);
export async function stopFolder(_actorId: string): Promise<void> { kept = null; held.folder = null; }
export async function stoppedSeen(_actorId: string): Promise<void> {}
export async function rewrapFolder(_actorId: string, _password: string): Promise<boolean> { return false; }
export async function updateFolder(ask: Omit<SaveAsk, 'plainNames'>, picked?: Directory): Promise<BackupSaved> {
  const uri = picked?.uri ?? kept?.uri;
  return uri ? keepIn(ask, uri) : { outcome: 'gone' };
}
