// i18n-ignore-file: files, keys and records; no words shown to people.
import {
  backupSummaryOf, newBackupId, newDataKey, parseBackupKeys, partsOf, wrapForPassword, wrapForServer, type BackupCrypto, type BackupHeader, type BackupIndex
} from '@langquest-next/core/backup';
import { base64urlDecode, base64urlEncode } from '@langquest-next/core/nearby';
import {
  BACKUP_DIAG_SCHEMA, BackupFolderHeld, backupContentsOf, emptyRestoreReport, openBackupFile, openBackupFolder, planPieces, restoreBackupPart, updateBackupFolder, writeBackupFile,
  type BackupFile, type BackupFolder, type BackupNamedFile, type BackupFolderReadable, type BackupOut, type BackupReadable, type BackupRestoreReport, type BackupSeal, type OpenedBackup
} from '@langquest-next/sync/backup';
import type { NearbySigner } from '@langquest-next/sync/nearby';
import { sha256 } from '@noble/hashes/sha2';
import * as Crypto from 'expo-crypto';
import { Directory, File, FileMode } from 'expo-file-system';
import { diagnostics } from '../diagnostics/diagnostics';
import { nearbyMarks, phoneSignerFor, readRevoked, ROOT_KEYS } from '../nearby/nearbyPhone.native';
import { nobleSha256, nobleVerify } from '../nearby/nearbyCryptoModel';
import { deviceOnlyStorage } from '../server/secureStorage';
import { getStore } from '../storage/store';
import { getBlobStore } from '../sync/blobs';
import { backupCryptoOf, type BackupAes } from './backupCryptoModel';
import { backupFileName, backupRecords, goesWithPhone, type BackupOutcome, type BackupRecord, type BackupRecords, type BackupSaved, type BackupLook, type BackupRestored, type BackupWaiting, type PreparedSeal, type SaveAsk } from './backupModel';

/**
 * Backups on an Android phone or an iPhone (docs/backups.md): save one to a folder the person
 * picks, keep one up to date in a folder (by itself on Android, by hand on an iPhone), and restore one into this phone's log. The
 * format, the seal and the restore's rules are core's and sync's; here are the phone's pieces:
 * expo-crypto's native AES-GCM (JavaScript AES is too slow for gigabytes), the folder the system
 * picker grants (no new permission), the event store, the file store and nearby's marks.
 * Nothing here logs a password, a key, a name or what a backup holds.
 */

const aes: BackupAes = {
  async seal(key, nonce, plain, aad) {
    const sealed = await Crypto.aesEncryptAsync(plain, await Crypto.AESEncryptionKey.import(key), { nonce: { bytes: nonce }, additionalData: aad });
    return sealed.ciphertext({ includeTag: true });
  },
  async open(key, nonce, sealed, aad) {
    if (sealed.length < 16) return null;
    try {
      return await Crypto.aesDecryptAsync(Crypto.AESSealedData.fromParts(nonce, sealed, 16), await Crypto.AESEncryptionKey.import(key), { additionalData: aad });
    } catch {
      return null;
    }
  }
};

/**
 * The phone's crypto. `heard` is told how far the password's scrypt is, 0 to 1. Each rest is a native
 * call answered from another thread (a key made and dropped), so whatever waits for JavaScript runs
 * first. A timer would not do: Android stops them while its folder picker covers the app.
 */
const cryptoOf = (heard?: (done: number) => void): BackupCrypto => backupCryptoOf((n) => Crypto.getRandomBytes(n), aes, async (done) => {
  heard?.(done);
  await Crypto.AESEncryptionKey.generate();
});
const crypto = cryptoOf();

/** `EXPO_PUBLIC_BACKUP_KEYS`, inlined at bundle time; phones seal to the newest (scripts/backup-key.sh). */
const SERVER_KEYS = parseBackupKeys(process.env.EXPO_PUBLIC_BACKUP_KEYS);

/** Without a server key a phone saves no backup: the web app could never open it. */
export const BACKUPS_BUILT = SERVER_KEYS.length > 0;

const MIME = 'application/octet-stream';
const lastKey = (actorId: string) => `backupLast:${actorId}`;
const folderLastKey = (actorId: string) => `backupFolderLast:${actorId}`;
const folderKey = (actorId: string) => `backupFolder:${actorId}`;
/** The kept folder's seal: its data key and header, device-only in the Keychain or Keystore, so the folder updates without the password. */
const folderSealKey = (actorId: string) => `backup-folder-seal:${actorId}`;
/**
 * The kept folder's data key stays on this phone: on an iPhone neither an iCloud backup nor a
 * move to a new iPhone carries it (Android's Keystore never leaves the phone either).
 */
const keptKeys = deviceOnlyStorage;

let allowed = false;
function diag(n: Record<string, number>, t: Record<string, string>): void {
  if (!allowed) { diagnostics.allow(BACKUP_DIAG_SCHEMA); allowed = true; }
  diagnostics.record('backup', { n, t });
}

// ---- reading and writing the person's files ------------------------------------------------

/** One file the picker granted, read a piece at a time. */
function readableFile(file: File): BackupReadable {
  return {
    size: file.size ?? 0,
    async read(offset, length) {
      const handle = file.open(FileMode.ReadOnly);
      try {
        handle.offset = offset;
        return await handle.readBytes(length);
      } finally {
        handle.close();
      }
    }
  };
}

function writer(file: File): BackupOut {
  const handle = file.open(FileMode.WriteOnly);
  return {
    write: (bytes) => handle.writeBytes(bytes),
    close: async () => { handle.close(); }
  };
}

/** The files directly in a folder, by name. */
function filesIn(dir: Directory): Map<string, File> {
  const out = new Map<string, File>();
  for (const item of dir.list()) if (item instanceof File) out.set(item.name, item);
  return out;
}

function folderOf(dir: Directory): BackupFolder & BackupFolderReadable {
  return {
    async list() {
      return new Map([...filesIn(dir)].map(([name, f]) => [name, f.size ?? 0]));
    },
    async create(name) {
      // A piece is written whole or again: one left half-written by a card pulled out has the wrong size, and goes first.
      filesIn(dir).get(name)?.delete();
      return writer(dir.createFile(name, MIME));
    },
    async remove(name) {
      filesIn(dir).get(name)?.delete();
    },
    async read(name, offset, length) {
      const f = filesIn(dir).get(name);
      if (!f) return new Uint8Array(0);
      return readableFile(f).read(offset, length);
    }
  };
}

/** The system's folder picker; null when the person backed out. */
export async function pickFolder(startAt?: string): Promise<Directory | null> {
  try {
    return await Directory.pickDirectoryAsync(startAt || undefined);
  } catch {
    return null;
  }
}

/** The system's file picker, for every part of a backup at once; empty when the person backed out. */
export async function pickBackupFiles(): Promise<File[]> {
  try {
    const picked = await File.pickFileAsync({ multipleFiles: true });
    return picked.canceled ? [] : picked.result;
  } catch {
    return [];
  }
}

/** Share nearby's signer for this organization, so what is still unsigned goes signed (decision 236); null where nearby is off. */
export function backupSigner(orgId: string, actorId: string): Promise<NearbySigner | null> {
  return phoneSignerFor(orgId, actorId);
}

// ---- what to save --------------------------------------------------------------------------

/** The recordings unsent work names, read from the file store as they go into the backup. */
async function filesToSave(named: readonly (Omit<BackupNamedFile, 'mark'> & { mark?: BackupFile['mark'] })[]): Promise<BackupFile[]> {
  const store = await getBlobStore();
  // A teammate's recording keeps its nearby mark, so a restore marks it as theirs again (decision 226).
  const marks = new Map((await (await nearbyMarks()).all().catch(() => [])).map((m) => [m.hash, m.group]));
  const out: BackupFile[] = [];
  for (const raw of named) {
    const group = marks.get(raw.hash);
    const f = group && !raw.mark ? { ...raw, mark: { group } } : raw;
    const ref = { hash: f.hash, format: (f.format ?? store.formatOf(f.hash) ?? 'm4a') as 'm4a' };
    if (!store.has(ref.hash) || !store.exists(ref)) continue;
    const file = store.fileFor(ref);
    const read = readableFile(file);
    out.push({ hash: ref.hash, format: ref.format, orgId: f.orgId, streamId: f.streamId, size: read.size, ...(f.mark ? { mark: f.mark } : {}), read: read.read });
  }
  return out;
}

/** The unsent changes of these organizations, and the recordings they name or the open language still owes the server. */
async function unsentContents(ask: Pick<SaveAsk, 'orgIds' | 'moreFiles'>) {
  const contents = await backupContentsOf(await getStore(), new Set(ask.orgIds));
  const extra = (await ask.moreFiles?.().catch(() => [])) ?? [];
  return { pieces: contents.pieces, named: [...contents.files, ...extra.filter((f) => !contents.files.some((c) => c.hash === f.hash))] };
}

async function planFor(ask: Pick<SaveAsk, 'orgIds' | 'signFirst' | 'moreFiles'>, seal: BackupSeal) {
  // What is still unsigned is signed first, where Share nearby can sign, so the web app can deliver it as its author's (decision 236).
  await ask.signFirst?.().catch(() => undefined);
  const { pieces, named } = await unsentContents(ask);
  return planPieces(seal, pieces, await filesToSave(named));
}

/**
 * What a save would hold now, counted without sealing or reading a recording: the changes the
 * server has not confirmed, and the recordings on this phone it lacks. With neither, Save is not
 * offered: it would ask for a password and a folder only to write nothing (backupNow).
 */
export async function unsentHere(ask: Pick<SaveAsk, 'orgIds' | 'moreFiles'>): Promise<BackupWaiting> {
  const { pieces, named } = await unsentContents(ask);
  const blobs = await getBlobStore();
  const recordings = named.filter((f) => blobs.has(f.hash) && blobs.exists({ hash: f.hash, format: (f.format ?? blobs.formatOf(f.hash) ?? 'm4a') as 'm4a' })).length;
  return { changes: pieces.reduce((n, p) => n + p.rows.length, 0), recordings };
}

interface Sealed extends PreparedSeal { seal: BackupSeal }

/**
 * Starts making a save's seal at once, so the password's scrypt runs while the person picks the
 * folder. A picker closed with no folder leaves it unused, for the next try. `heard`: how far
 * scrypt is, 0 to 1.
 */
export function startSeal(ask: Pick<SaveAsk, 'actorId' | 'orgIds' | 'password' | 'now'>, heard?: (done: number) => void): Promise<Sealed> {
  const sealing = sealOf(ask, ask.now, heard);
  sealing.catch(() => undefined);
  return sealing;
}

async function sealOf(ask: Pick<SaveAsk, 'actorId' | 'orgIds' | 'password'>, now: number, heard?: (done: number) => void): Promise<Sealed> {
  const id = newBackupId(crypto);
  const dataKey = newDataKey(crypto);
  const started = Date.now();
  const password = await wrapForPassword(cryptoOf(heard), dataKey, ask.password, id);
  const kdfMs = Date.now() - started;
  const header: BackupHeader = { v: 1, id, orgIds: [...ask.orgIds].sort(), part: 1, server: await wrapForServer(crypto, dataKey, SERVER_KEYS[SERVER_KEYS.length - 1]!, id), password };
  return { seal: { crypto, dataKey, header, savedBy: ask.actorId, savedAt: now }, kdfMs };
}

async function keepRecord(actorId: string, record: BackupRecord): Promise<void> {
  await (await getStore()).setMeta(record.where === 'folder' ? folderLastKey(actorId) : lastKey(actorId), JSON.stringify(record));
}

/** The kept folder could not be written: its last update's record, with when. */
async function keepGone(actorId: string, at: number): Promise<void> {
  const last = (await readRecords(actorId)).folder;
  await keepRecord(actorId, { ...(last ?? { at: 0, where: 'folder', recordings: 0, changes: 0, people: 0, bytes: 0, parts: 1 }), folderGone: at });
}

const orgsKey = (actorId: string) => `backupOrgs:${actorId}`;

/**
 * The organizations a backup holds, kept on the phone each time the server says, since backups
 * are wanted most when it cannot be reached (get_user_state's `orgFeatures`, nearbyFlag.ts).
 */
export async function backupOrgsHere(actorId: string, heard: readonly string[] | null): Promise<string[]> {
  const store = await getStore();
  if (heard) {
    await store.setMeta(orgsKey(actorId), JSON.stringify(heard));
    return [...heard];
  }
  try {
    const kept = JSON.parse((await store.meta(orgsKey(actorId))) ?? '[]') as unknown;
    return Array.isArray(kept) ? kept.filter((o): o is string => typeof o === 'string') : [];
  } catch {
    return [];
  }
}

export async function readRecords(actorId: string): Promise<BackupRecords> {
  const read = async (key: string) => {
    try {
      return JSON.parse((await (await getStore()).meta(key)) ?? 'null') as BackupRecord | null;
    } catch {
      return null;
    }
  };
  return backupRecords(await read(lastKey(actorId)), await read(folderLastKey(actorId)));
}

const summaryOf = (index: readonly BackupIndex[]) => {
  const s = backupSummaryOf(index);
  return { recordings: s.recordings, changes: s.changes, people: s.people, bytes: s.bytes };
};

// ---- Save a backup -------------------------------------------------------------------------

/** Saves one backup file (and its parts) into the folder the person picked. */
export async function saveBackup(ask: SaveAsk, dir: Directory, sealed?: Promise<Sealed>): Promise<BackupSaved> {
  const started = Date.now();
  const made: File[] = [];
  let kdf = 0;
  try {
    if (!BACKUPS_BUILT) return { outcome: 'no-key' };
    const { seal, kdfMs } = await (sealed ?? sealOf(ask, ask.now));
    kdf = kdfMs;
    const planned = await planFor(ask, seal);
    if (planned.length === 0) {
      diag({ ms: Date.now() - started, kdfMs }, { event: 'save', outcome: 'nothing' });
      return { outcome: 'nothing' };
    }
    const at = new Date(ask.now);
    const written = await writeBackupFile(seal, planned, {
      async openPart(part) {
        const file = dir.createFile(backupFileName(at, ask.plainNames, part), MIME);
        made.push(file);
        return writer(file);
      }
    }, { progress: ask.progress });
    const summary = summaryOf(written.index);
    const kept = await keptFolder(ask.actorId);
    const withPhone = goesWithPhone(dir.uri, kept?.on ? kept.uri : null);
    await keepRecord(ask.actorId, { at: ask.now, where: 'file', ...summary, parts: written.parts, ...(withPhone ? { withPhone } : {}) });
    diag({ ms: Date.now() - started, kdfMs, ...summary, bytes: written.bytes, parts: written.parts, pieces: written.pieces }, { event: 'save', outcome: 'ok' });
    return { outcome: 'ok', ...summary, parts: written.parts, names: made.map((f) => f.name) };
  } catch (e) {
    // Half a backup that looks whole is never left: a file without its trailer is refused anyway, and goes.
    for (const f of made) { try { f.delete(); } catch { /* the card may be gone */ } }
    const outcome: BackupOutcome = /space|full|ENOSPC/i.test(String(e)) ? 'no-room' : 'failed';
    diag({ ms: Date.now() - started, kdfMs: kdf }, { event: 'save', outcome, error: e instanceof Error ? e.name : 'unknown' });
    return { outcome };
  }
}

// ---- Keep a backup in a folder ----------------------------------------------------------------

export interface KeptFolder { uri: string; on: boolean }

/** What the Keystore keeps for the folder: the header and data key, and whether the header changed since the folder last took it. */
interface KeptSeal { header: BackupHeader; dataKey: string; newHeader?: boolean }

async function readKeptSeal(actorId: string): Promise<KeptSeal | null> {
  const text = await keptKeys.getItem(folderSealKey(actorId));
  return text ? JSON.parse(text) as KeptSeal : null;
}

export async function keptFolder(actorId: string): Promise<KeptFolder | null> {
  try {
    return JSON.parse((await (await getStore()).meta(folderKey(actorId))) ?? 'null') as KeptFolder | null;
  } catch {
    return null;
  }
}

/** Turns the folder on: the password is asked once, here, and only the seal it opens is kept. */
export async function keepFolder(ask: SaveAsk, dir: Directory, sealed?: Promise<Sealed>): Promise<BackupSaved> {
  if (!BACKUPS_BUILT) return { outcome: 'no-key' };
  const { seal } = await (sealed ?? sealOf(ask, ask.now));
  const stored: KeptSeal = { header: seal.header, dataKey: base64urlEncode(seal.dataKey) };
  const kept: KeptFolder = { uri: dir.uri, on: true };
  await keptKeys.setItem(folderSealKey(ask.actorId), JSON.stringify(stored));
  await (await getStore()).setMeta(folderKey(ask.actorId), JSON.stringify(kept));
  // Handed what was just written, not left to read it back: while other reads run, as they do when
  // the picker closes, a read right after a write can still answer what was there before. Read as
  // off, the folder was turned on, nothing was written, and the sheet said there was nothing to save.
  while (updating) await updating.catch(() => undefined);
  const first = await oneUpdate(() => bringUpToDate({ ...ask, password: '' }, kept, stored, dir));
  // Someone else's backup is there: the folder is not kept, so the person picks another.
  if (first.outcome === 'other-backup') await stopFolder(ask.actorId);
  return first;
}

export async function stopFolder(actorId: string): Promise<void> {
  await keptKeys.removeItem(folderSealKey(actorId));
  await (await getStore()).setMeta(folderKey(actorId), JSON.stringify({ uri: '', on: false } satisfies KeptFolder));
}

/**
 * A password remembered here (Edit Profile, a reset link opened while signed in): the kept
 * folder's key is wrapped for it in place of the old one, so the folder opens with the password
 * the person has now. Its data key stays, so no piece is written again; the header is, at the
 * next update. Backups saved by hand before keep the password of their day.
 */
export async function rewrapFolder(actorId: string, password: string): Promise<boolean> {
  const stored = await readKeptSeal(actorId);
  const dataKey = stored ? base64urlDecode(stored.dataKey) : null;
  if (!stored || !dataKey || !password) return false;
  const header: BackupHeader = { ...stored.header, password: await wrapForPassword(crypto, dataKey, password, stored.header.id) };
  // Turned off while the key was being wrapped: nothing to keep.
  if (!(await keptKeys.getItem(folderSealKey(actorId)))) return false;
  await keptKeys.setItem(folderSealKey(actorId), JSON.stringify({ header, dataKey: stored.dataKey, newHeader: true } satisfies KeptSeal));
  return true;
}

/** The folder took this header; unless the key was wrapped again meanwhile, it need not be written again. */
async function headerTaken(actorId: string, header: BackupHeader): Promise<void> {
  const now = await readKeptSeal(actorId);
  if (now?.newHeader !== true || now.header.password.salt !== header.password.salt) return;
  await keptKeys.setItem(folderSealKey(actorId), JSON.stringify({ header: now.header, dataKey: now.dataKey } satisfies KeptSeal));
}

let updating: Promise<BackupSaved> | null = null;
function oneUpdate(update: () => Promise<BackupSaved>): Promise<BackupSaved> {
  updating ??= update().finally(() => { updating = null; });
  return updating;
}

/**
 * Brings the kept folder up to date; one update at a time. `gone`: the card is out or the folder
 * unwritable; `other-backup`: the folder holds someone else's, and nothing was written. Android
 * finds the folder by its address; an iPhone, which keeps no access to it once the app closes,
 * has the person pick it (`picked`), and the picker starts there next time.
 */
export function updateFolder(ask: Omit<SaveAsk, 'plainNames'>, picked?: Directory): Promise<BackupSaved> {
  return oneUpdate(async () => {
    const kept = await keptFolder(ask.actorId);
    const stored = await readKeptSeal(ask.actorId);
    return kept?.on && stored ? bringUpToDate(ask, kept, stored, picked) : { outcome: 'nothing' };
  });
}

async function bringUpToDate(ask: Omit<SaveAsk, 'plainNames'>, kept: KeptFolder, stored: KeptSeal, picked?: Directory): Promise<BackupSaved> {
  const started = Date.now();
  const dataKey = base64urlDecode(stored.dataKey);
  if (!dataKey) return { outcome: 'failed' };
  const seal: BackupSeal = { crypto, dataKey, header: stored.header, savedBy: ask.actorId, savedAt: ask.now };
  let dir: Directory;
  try {
    dir = picked ?? new Directory(kept.uri);
    if (!dir.exists) throw new Error('gone');
  } catch {
    await keepGone(ask.actorId, ask.now);
    diag({ ms: Date.now() - started }, { event: 'folder', outcome: 'gone' });
    return { outcome: 'gone' };
  }
  try {
    const updated = await updateBackupFolder(seal, await planFor(ask, seal), folderOf(dir), { progress: ask.progress, newHeader: stored.newHeader === true });
    if (stored.newHeader === true) await headerTaken(ask.actorId, stored.header);
    if (picked && picked.uri !== kept.uri) await (await getStore()).setMeta(folderKey(ask.actorId), JSON.stringify({ uri: picked.uri, on: true } satisfies KeptFolder));
    const summary = summaryOf([updated.index]);
    await keepRecord(ask.actorId, { at: ask.now, where: 'folder', ...summary, parts: 1 });
    diag({ ms: Date.now() - started, wrote: updated.wrote, kept: updated.kept, removed: updated.removed, ...summary }, { event: 'folder', outcome: 'ok' });
    return { outcome: 'ok', ...summary, parts: 1, names: [] };
  } catch (e) {
    if (e instanceof BackupFolderHeld) {
      diag({ ms: Date.now() - started }, { event: 'folder', outcome: 'other-backup' });
      return { outcome: 'other-backup' };
    }
    const outcome: BackupOutcome = /space|full|ENOSPC/i.test(String(e)) ? 'no-room' : 'gone';
    await keepGone(ask.actorId, ask.now);
    diag({ ms: Date.now() - started }, { event: 'folder', outcome, error: e instanceof Error ? e.name : 'unknown' });
    return { outcome };
  }
}

// ---- Restore from a backup -----------------------------------------------------------------

export interface OpenedParts {
  parts: OpenedBackup[];
  look: BackupLook;
}

/** Opens what the person picked, each part with the password or the key the first gave, and says what it holds. */
export async function openPicked(picked: { files?: File[]; folder?: Directory }, password: string, heard?: (done: number) => void): Promise<OpenedParts | { outcome: BackupOutcome }> {
  const opening = cryptoOf(heard);
  const parts: OpenedBackup[] = [];
  let unlock: { password: string } | { dataKey: Uint8Array; id: string } = { password };
  let firstError: BackupOutcome | null = null;
  const sources: (() => Promise<OpenedBackup | { error: string }>)[] = picked.folder
    ? [() => openBackupFolder(folderOf(picked.folder!), opening, unlock)]
    : (picked.files ?? []).map((f) => () => openBackupFile(readableFile(f), opening, unlock));
  for (const open of sources) {
    const got = await open();
    if ('error' in got) { firstError ??= got.error as BackupOutcome; continue; }
    // Parts of one backup only: the first decides which.
    if (parts.length && got.header.id !== parts[0]!.header.id) continue;
    if (!parts.some((p) => p.index.part === got.index.part && p.index.seq === got.index.seq)) parts.push(got);
    unlock = { dataKey: got.dataKey, id: got.header.id };
  }
  if (!parts.length) {
    diag({}, { event: 'restore', outcome: firstError ?? 'not-a-backup' });
    return { outcome: firstError ?? 'not-a-backup' };
  }
  const indexes = parts.map((p) => p.index);
  return { parts, look: { ...summaryOf(indexes), savedBy: indexes[0]!.savedBy, savedAt: indexes[0]!.savedAt, ...partsOf(indexes), orgIds: [...new Set(indexes.flatMap((i) => i.orgIds))] } };
}

/** A recording, a chunk at a time, into the file store's staging name, named only once its hash checks. */
async function filesTarget() {
  const store = await getBlobStore();
  return {
    has: async (hash: string) => store.has(hash),
    async begin(entry: { hash: string; format: string }) {
      const ref = { hash: entry.hash, format: entry.format as 'm4a' };
      const staged = store.stagingFor(ref, true);
      if (staged.exists) staged.delete();
      staged.create();
      const handle = staged.open(FileMode.WriteOnly);
      const hash = sha256.create();
      let size = 0;
      return {
        async write(bytes: Uint8Array) { hash.update(bytes); size += bytes.length; await handle.writeBytes(bytes); },
        async commit() {
          handle.close();
          if (base16(hash.digest()) !== entry.hash) return false;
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

/** Restores every part opened, insert-only: twice is the same as once. */
export async function restoreParts(opened: OpenedParts, actorId: string, refold: (orgId: string, streamId: string) => Promise<void>, progress?: (done: number, total: number) => void): Promise<BackupRestored> {
  const started = Date.now();
  const store = await getStore();
  const revoked = new Map<string, Awaited<ReturnType<typeof readRevoked>>>();
  for (const orgId of opened.look.orgIds) revoked.set(orgId, await readRevoked(orgId).catch(() => null));
  const check = ROOT_KEYS.size ? { rootKeys: ROOT_KEYS, verify: nobleVerify, sha256: nobleSha256, revoked: (orgId: string) => revoked.get(orgId)?.list } : undefined;
  const target = { store, me: actorId, files: await filesTarget(), marks: await nearbyMarks(), refold, ...(check ? { check } : {}), ...(progress ? { progress } : {}) };
  // A language whose stream held nothing before this restore was never downloaded here: its work waits in the log until it is.
  const streams = new Map(opened.parts.flatMap((p) => p.index.pieces.filter((x) => x.kind === 'events').map((x) => [`${x.orgId}\n${x.streamId}`, x] as const)));
  let notHere = 0;
  for (const s of streams.values()) if ((await store.count(s.orgId, s.streamId)) === 0) notHere += 1;
  let report: BackupRestoreReport = emptyRestoreReport();
  for (const part of opened.parts) {
    const done = await restoreBackupPart(part, target, report);
    if ('refusal' in done) {
      diag({ ms: Date.now() - started }, { event: 'restore', outcome: done.refusal });
      return { outcome: done.refusal };
    }
    report = done;
  }
  const r = report;
  diag({
    ms: Date.now() - started, parts: opened.parts.length, own: r.own, teammates: r.teammates, rejected: r.rejected, already: r.already, waiting: r.waiting,
    refused: r.refused, files: r.files, filesAlready: r.filesAlready, damaged: r.damaged.events + r.damaged.files
  }, { event: 'restore', outcome: 'ok' });
  return { outcome: 'ok', report: r, notHere };
}
