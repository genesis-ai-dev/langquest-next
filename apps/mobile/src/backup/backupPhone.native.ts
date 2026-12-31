// i18n-ignore-file: files, keys and records; no words shown to people.
import {
  BACKUP_SCRYPT_NATIVE, backupSummaryOf, newBackupId, newDataKey, parseBackupKeys, wrapForPassword, wrapForServer, type BackupCrypto, type BackupHeader, type BackupIndex
} from '@langquest-next/core/backup';
import { base64urlDecode, base64urlEncode } from '@langquest-next/core/nearby';
import { ensureDeviceId } from '@langquest-next/sync';
import {
  BACKUP_DIAG_SCHEMA, BackupFolderHeld, backupContentsOf, FOLDER_HEADER, openBackupFolder, planPieces, signUnsent, unsentOrgsHere, unsignedWork, updateKeptFolder, writeBackupFile,
  type BackupFile, type BackupFolder, type BackupNamedFile, type BackupFolderReadable, type BackupOut, type BackupReadable, type BackupSeal
} from '@langquest-next/sync/backup';
import * as Crypto from 'expo-crypto';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { backupNative } from '../../modules/backup-native';
import { diagnostics } from '../diagnostics/diagnostics';
import { nearbyMarks, phoneSignerFor } from '../nearby/nearbyPhone.native';
import { deviceOnlyStorage } from '../server/secureStorage';
import { getStore } from '../storage/store';
import { getBlobStore } from '../sync/blobs';
import { RECORDING_RESERVE_BYTES } from '../sync/blobsModel';
import { backupCryptoOf, type BackupAes } from './backupCryptoModel';
import { heldOf, heldIn, notHeld, readHeld, type BackupIds } from './backupHeld';
import { BackupNoRoom, BackupStopped, backupFileName, backupRecords, cardOf, cardsIn, folderPlace, goesWithPhone, pickerStart, roomGuard, stickStarts, type FolderAt, type FolderTrouble, type BackupOutcome, type BackupRecord, type BackupRecords, type BackupSaved, type BackupWaiting, type PreparedSeal, type SaveAsk, type StickNow } from './backupModel';

/**
 * Backups on an Android phone or an iPhone (docs/backups.md): save one to a folder the person
 * picks, and keep one up to date in a folder (by itself on Android, by hand on an iPhone).
 * Restoring one, or sending one to the server, is backupRestorePhone.native.ts. The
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
 * first. A timer would not do: Android stops them while its folder picker covers the app. A build with
 * the backup-native module mixes there, and gives a new backup the stronger cost that allows.
 */
export const cryptoOf = (heard?: (done: number) => void): BackupCrypto => backupCryptoOf((n) => Crypto.getRandomBytes(n), aes, async (done) => {
  heard?.(done);
  await Crypto.AESEncryptionKey.generate();
}, backupNative ? { mix: (block, n, r) => backupNative!.mix(block, n, r), cost: BACKUP_SCRYPT_NATIVE } : null);
const crypto = cryptoOf();

/** `EXPO_PUBLIC_BACKUP_KEYS`, inlined at bundle time; phones seal to the newest (scripts/backup-key.sh). */
const SERVER_KEYS = parseBackupKeys(process.env.EXPO_PUBLIC_BACKUP_KEYS);

/** Without a server key a phone saves no backup: the web app could never open it. */
export const BACKUPS_BUILT = SERVER_KEYS.length > 0;

const MIME = 'application/octet-stream';
const lastKey = (actorId: string) => `backupLast:${actorId}`;
const folderLastKey = (actorId: string) => `backupFolderLast:${actorId}`;
const folderKey = (actorId: string) => `backupFolder:${actorId}`;
/** What the last backup kept apart from the phone holds, and what the kept folder holds (backupHeld.ts). */
const heldKey = (actorId: string, what: 'apart' | 'folder') => `backupHeld:${what}:${actorId}`;
/** The folders this phone wrote or has restored, by their backup's id, each with the update it knows of. */
const knownKey = (actorId: string) => `backupFoldersKnown:${actorId}`;
/** The kept folder's seal: its data key and header, device-only in the Keychain or Keystore, so the folder updates without the password. */
const folderSealKey = (actorId: string) => `backup-folder-seal:${actorId}`;
/**
 * The kept folder's data key stays on this phone: on an iPhone neither an iCloud backup nor a
 * move to a new iPhone carries it (Android's Keystore never leaves the phone either).
 */
const keptKeys = deviceOnlyStorage;

let allowed = false;
export function diag(n: Record<string, number>, t: Record<string, string>): void {
  if (!allowed) { diagnostics.allow(BACKUP_DIAG_SCHEMA); allowed = true; }
  diagnostics.record('backup', { n, t });
}

// ---- reading and writing the person's files ------------------------------------------------

async function readAt(file: File, offset: number, length: number): Promise<Uint8Array> {
  const handle = file.open(FileMode.ReadOnly);
  try {
    handle.offset = offset;
    return await handle.readBytes(length);
  } finally {
    handle.close();
  }
}

/** One file the picker granted, read a piece at a time. */
export function readableFile(file: File): BackupReadable {
  return { size: file.size ?? 0, read: (offset, length) => readAt(file, offset, length) };
}

/** Told each write's size before it goes; throws `BackupNoRoom` when it would eat into the room kept for recording. */
export type RoomCheck = (bytes: number) => void;

/** The phone's own free room; null when the system does not say. */
function freeRoom(): number | null {
  try {
    return Paths.availableDiskSpace;
  } catch {
    return null;
  }
}

/**
 * The guard for a backup or restore that writes to the phone's own storage: it stops while
 * `RECORDING_RESERVE_BYTES` (500 MB) is still free, so the translator can still record. One run
 * shares one guard over all its files.
 */
export const phoneRoom = (): RoomCheck => roomGuard(freeRoom, RECORDING_RESERVE_BYTES);

/**
 * The guard for writing into a picked folder, by its address: none on a card or a stick, which is not
 * the phone's own storage (Android's kept folder is only ever there). A folder on the phone, another
 * app's (which keeps the file on the phone until it is uploaded) or one the address does not place is.
 */
export const roomFor = (uri: string): RoomCheck | undefined => (folderPlace(uri) === 'removable' ? undefined : phoneRoom());

/**
 * A file on the card. Once closed it is forced onto it (the backup-native module), so "Saved" is not said
 * of bytes still in the phone's memory; a card that failed or went away meanwhile throws, as a write to it does.
 * `room` checks each write first: refused, the file goes at once, so no half piece keeps the room it took.
 */
function writer(file: File, room?: RoomCheck): BackupOut {
  const handle = file.open(FileMode.WriteOnly);
  return {
    async write(bytes) {
      try {
        room?.(bytes.length);
      } catch (e) {
        try { handle.close(); } catch { /* closed already */ }
        try { file.delete(); } catch { /* the folder may be gone */ }
        throw e;
      }
      await handle.writeBytes(bytes);
    },
    async close() {
      handle.close();
      try {
        await backupNative?.force(file.uri);
      } catch (e) {
        // Its size can still read right, and an update would keep it for that: it goes, to be written again.
        try { file.delete(); } catch { /* the card may be gone */ }
        throw e;
      }
    }
  };
}

/** The files directly in a folder, by name. */
export function filesIn(dir: Directory): Map<string, File> {
  const out = new Map<string, File>();
  for (const item of dir.list()) if (item instanceof File) out.set(item.name, item);
  return out;
}

/**
 * A folder the person picked. Listed once and followed from there: Android asks the folder's app
 * for each file's name, one question a file, so listing it again for every piece read or written
 * cost a folder of 200 recordings 40,000 questions to read back.
 */
export function folderOf(dir: Directory, room?: RoomCheck): BackupFolder & BackupFolderReadable {
  let listed: Map<string, File> | null = null;
  const here = () => (listed ??= filesIn(dir));
  return {
    async list() {
      listed = filesIn(dir);
      return new Map([...listed].map(([name, f]) => [name, f.size ?? 0]));
    },
    async create(name) {
      // A piece is written whole or again: one left half-written by a card pulled out has the wrong size, and goes first.
      here().get(name)?.delete();
      const file = dir.createFile(name, MIME);
      here().set(name, file);
      return writer(file, room);
    },
    async remove(name) {
      here().get(name)?.delete();
      here().delete(name);
    },
    async read(name, offset, length) {
      const f = here().get(name);
      return f ? readAt(f, offset, length) : new Uint8Array(0);
    }
  };
}

function isThere(dir: () => Directory): boolean {
  try {
    return dir().exists;
  } catch {
    return false;
  }
}

/** The cards and sticks in the phone now (`cardsIn`); null when it does not say, as on an iPhone. */
async function cardsHere(): Promise<string[] | null> {
  if (Platform.OS !== 'android') return null;
  try {
    return cardsIn(await new File('file:///proc/self/mounts').text());
  } catch {
    return null;
  }
}

/** The sticks in an iPhone, by name; null where it cannot say (a build made before it could, and Android, which has `cardsHere`). */
const sticksIn = (): string[] | null => (Platform.OS === 'ios' ? backupNative?.sticks?.() ?? null : null);

/** A folder picked on an iPhone, with the way back to it while it is still open to the app; its address alone opens nothing on a stick. */
async function folderAt(uri: string): Promise<FolderAt> {
  const way = Platform.OS === 'ios' ? await backupNative?.keepWay?.(uri).catch(() => null) : null;
  return { uri, ...(way ? { way } : {}) };
}

/** That folder open to the app again with no picker; null with its stick out, the folder gone, or no way kept. */
async function reached(at: FolderAt | null): Promise<string | null> {
  return Platform.OS === 'ios' && at?.way ? await backupNative?.takeWay?.(at.way).catch(() => null) ?? null : null;
}

async function startsFor(actorId: string, what: 'kept' | 'saved'): Promise<FolderAt[]> {
  const { saved } = await readRecords(actorId);
  return stickStarts(what, await keptFolder(actorId), saved?.dir ? { uri: saved.dir, ...(saved.way ? { way: saved.way } : {}) } : null);
}

/**
 * Where the picker opens for this person's kept folder, or for a backup saved by hand: the last one's folder, or the card or stick
 * that is in. An iPhone's opens on no stick an app has not been let into, so there it is the folder used last on one, once reached.
 * Without a way to it the iPhone is left to itself: it opens in the folder picked last, a stick's too.
 */
async function startFor(actorId: string, what: 'kept' | 'saved'): Promise<string | undefined> {
  if (Platform.OS !== 'android') {
    const starts = await startsFor(actorId, what);
    for (const at of starts) {
      const uri = await reached(at);
      if (uri) return uri;
    }
    return starts[0] && folderPlace(starts[0].uri) !== 'removable' ? starts[0].uri : undefined;
  }
  const kept = await keptFolder(actorId);
  const uri = what === 'kept' ? kept?.uri : (await readRecords(actorId)).saved?.dir;
  return pickerStart(await cardsHere() ?? [], uri ? { uri, there: isThere(() => new Directory(uri)) } : null, what === 'saved' && kept?.on ? kept.uri : null);
}

/** What the sheet says before the picker opens: whether a stick is in, and whether the picker opens on it (or on Android's card) by itself. */
export async function stickNow(actorId: string, what: 'kept' | 'saved'): Promise<StickNow> {
  if (Platform.OS === 'android') return { names: null, opens: !!(await cardsHere())?.length };
  const names = sticksIn();
  // Where the build cannot say, one used before is where the iPhone opens by itself.
  const at = names ? await startFor(actorId, what) : (await startsFor(actorId, what))[0]?.uri;
  return { names, opens: at !== undefined && folderPlace(at) === 'removable' };
}

/**
 * An iPhone's kept folder with no picker, to bring up to date: `out` when its stick is not in, as far
 * as the phone can say. Null has the person pick it: a build with no way back, or the folder is gone.
 */
export async function keptHere(actorId: string): Promise<Directory | 'out' | null> {
  const kept = await keptFolder(actorId);
  const uri = await reached(kept);
  if (uri) return new Directory(uri);
  return kept && folderPlace(kept.uri) === 'removable' && sticksIn()?.length === 0 ? 'out' : null;
}

/** The system's folder picker; null when the person backed out. */
export async function pickFolder(actorId: string, what: 'kept' | 'saved'): Promise<Directory | null> {
  try {
    return await Directory.pickDirectoryAsync(await startFor(actorId, what));
  } catch {
    return null;
  }
}

/** The system's file picker, for every part of a backup at once; empty when the person backed out. */
export async function pickBackupFiles(actorId: string): Promise<File[]> {
  try {
    const initialUri = await startFor(actorId, 'saved');
    const picked = await File.pickFileAsync({ multipleFiles: true, ...(initialUri ? { initialUri } : {}) });
    return picked.canceled ? [] : picked.result;
  } catch {
    return [];
  }
}

// ---- what to save --------------------------------------------------------------------------

type Blobs = Awaited<ReturnType<typeof getBlobStore>>;
type Named = Pick<BackupNamedFile, 'hash' | 'format'>;
const refOf = (blobs: Blobs, f: Named) => ({ hash: f.hash, format: (f.format ?? blobs.formatOf(f.hash) ?? 'm4a') as 'm4a' });
/** Whether a recording's file is there, and not only listed: one the system took is still listed until the next start. */
const onPhone = (blobs: Blobs, f: Named) => blobs.has(f.hash) && blobs.exists(refOf(blobs, f));

/** The recordings unsent work names, read from the file store as they go into the backup. */
async function filesToSave(named: readonly (Omit<BackupNamedFile, 'mark'> & { mark?: BackupFile['mark'] })[]): Promise<BackupFile[]> {
  const store = await getBlobStore();
  // A teammate's recording keeps its nearby mark, so a restore marks it as theirs again (decision 226).
  const marks = new Map((await (await nearbyMarks()).all().catch(() => [])).map((m) => [m.hash, m.group]));
  const out: BackupFile[] = [];
  for (const raw of named) {
    const group = marks.get(raw.hash);
    const f = group && !raw.mark ? { ...raw, mark: { group } } : raw;
    if (!onPhone(store, f)) continue;
    const ref = refOf(store, f);
    const file = store.fileFor(ref);
    const read = readableFile(file);
    out.push({ hash: ref.hash, format: ref.format, orgId: f.orgId, streamId: f.streamId, size: read.size, ...(f.mark ? { mark: f.mark } : {}), read: read.read });
  }
  return out;
}

/** What the server lacks of these organizations' work, in every language: the unsent changes, and the recordings on this phone still to upload. */
async function unsentContents(orgIds: readonly string[]) {
  const blobs = await getBlobStore();
  return backupContentsOf(await getStore(), new Set(orgIds), blobs.snapshot(), (hash) => blobs.sizeOf(hash));
}

type Contents = Awaited<ReturnType<typeof unsentContents>>;
const idsOf = (pieces: Contents['pieces'], files: readonly { hash: string }[]): BackupIds => ({ rows: pieces.flatMap((p) => p.rows.map((r) => r.event.id)), files: files.map((f) => f.hash) });

/** How many times a save reads the unsent work, when more is saved on the phone meanwhile. */
const READS = 3;

/**
 * The unsent work, signed first where this phone holds its author's certificate, so the web app can
 * deliver it as its author's (decision 236): in every language, open or not. Work saved between the
 * signing and the reading, as a recording is while the app is left, is signed too and read again.
 * `diag` says what still went unsigned, and why.
 */
async function signedContents(ask: Pick<SaveAsk, 'actorId' | 'orgIds'>) {
  const store = await getStore();
  const sign = () => signUnsent(store, new Set(ask.orgIds), {
    actorId: ask.actorId, deviceId: () => ensureDeviceId(store, () => Crypto.randomUUID()), signerFor: (orgId) => phoneSignerFor(orgId, ask.actorId)
  });
  let signed = await sign();
  let contents = await unsentContents(ask.orgIds);
  for (let read = 1; read < READS && unsignedWork(contents.pieces) > 0; read++) {
    signed = await sign();
    // Nothing left to sign may be another's doing, the open language's or a second backup's: read what it signed. Only what cannot be signed ends it.
    if (signed.events === 0 && signed.signing !== 'ok') break;
    contents = await unsentContents(ask.orgIds);
  }
  const unsigned = unsignedWork(contents.pieces);
  return { ...contents, diag: { n: { unsigned }, t: unsigned > 0 ? { signing: signed.signing, ...(signed.error ? { error: signed.error } : {}) } : {} } };
}

/** A save's pieces, the ids of what they hold, and what `diag` says of the signing. */
async function planFor(ask: Pick<SaveAsk, 'actorId' | 'orgIds'>, seal: BackupSeal) {
  const { pieces, files, diag: signing } = await signedContents(ask);
  const saved = await filesToSave(files);
  return { planned: await planPieces(seal, pieces, saved), ids: idsOf(pieces, saved), signing };
}

const heldBy = async (actorId: string, what: 'apart' | 'folder') => readHeld(await (await getStore()).meta(heldKey(actorId, what)));

/**
 * What a save would hold now, counted without sealing or reading a recording: the changes the
 * server has not confirmed, and the recordings on this phone it lacks, in every language. With
 * neither, Save is not offered: it would ask for a password and a folder only to write nothing
 * (backupNow). And how much of it is in no backup yet: in the last one kept apart from the phone
 * (`apart`; an iPhone's kept folder is on a stick, so it counts), and in the copy on the phone's
 * own card (`card`). And what waits in organizations where backups are off (`off`): no backup holds
 * it, but the server lacks it, so nothing may say it has everything.
 */
export async function unsentHere(ask: Pick<SaveAsk, 'actorId' | 'orgIds'>): Promise<BackupWaiting> {
  const blobs = await getBlobStore();
  const idsIn = async (orgIds: readonly string[]) => {
    const { pieces, files } = await unsentContents(orgIds);
    return { pieces, ids: idsOf(pieces, files.filter((f) => onPhone(blobs, f))) };
  };
  const { pieces, ids } = await idsIn(ask.orgIds);
  const others = [...(await unsentOrgsHere(await getStore()))].filter((o) => !ask.orgIds.includes(o));
  const off = others.length ? (await idsIn(others)).ids : { rows: [], files: [] };
  const apart = await heldBy(ask.actorId, 'apart');
  const folder = (await keptFolder(ask.actorId))?.on ? await heldBy(ask.actorId, 'folder') : null;
  return {
    changes: ids.rows.length, recordings: ids.files.length,
    refused: pieces.reduce((n, p) => n + p.rows.filter((r) => r.status === 'rejected').length, 0),
    apart: notHeld(ids, Platform.OS === 'ios' ? [apart, folder] : [apart]),
    card: Platform.OS === 'ios' ? null : notHeld(ids, [folder]),
    off: { changes: off.rows.length, recordings: off.files.length }
  };
}

/** Progress as the sheet asked for it, which is also where a person's Cancel takes hold: between two chunks. */
const stopping = (ask: Pick<SaveAsk, 'progress' | 'stopped'>) => (done: number, total: number) => {
  if (ask.stopped?.()) throw new BackupStopped();
  ask.progress?.(done, total);
};

/** Why writing or restoring stopped, from what was thrown; `otherwise` when it does not say. */
export function outcomeOf(e: unknown, otherwise: 'failed' | 'gone', full: 'no-room' | 'phone-full' = 'no-room'): Exclude<BackupOutcome, 'ok'> {
  if (e instanceof BackupStopped) return 'cancelled';
  // Stopped while 500 MB was still free: it is the phone's own room that is short, wherever the backup was going.
  if (e instanceof BackupNoRoom) return 'phone-full';
  return /space|full|ENOSPC/i.test(String(e)) ? full : otherwise;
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

/** The kept folder could not be written: its last update's record, with when and why. `missing`: a folder that is not there while its card is was renamed or removed. */
async function keepGone(actorId: string, at: number, uri: string, what: 'missing' | 'full' | 'failed'): Promise<void> {
  const { folderWhy: _, ...last } = (await readRecords(actorId)).folder ?? { at: 0, where: 'folder' as const, recordings: 0, changes: 0, people: 0, bytes: 0, parts: 1 };
  const card = cardOf(uri);
  const cards = what === 'missing' && card ? await cardsHere() : null;
  const why: FolderTrouble | null = what === 'full' ? 'full' : cards ? (cards.includes(card!) ? 'folder' : 'out') : null;
  await keepRecord(actorId, { ...last, folderGone: at, ...(why ? { folderWhy: why } : {}) });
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

export const summaryOf = (index: readonly BackupIndex[]) => {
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
    const { planned, ids, signing } = await planFor(ask, seal);
    if (planned.length === 0) {
      diag({ ms: Date.now() - started, kdfMs }, { event: 'save', outcome: 'nothing' });
      return { outcome: 'nothing' };
    }
    const at = new Date(ask.now);
    const room = roomFor(dir.uri);
    const written = await writeBackupFile(seal, planned, {
      async openPart(part) {
        const file = dir.createFile(backupFileName(at, ask.plainNames, part), MIME);
        made.push(file);
        return writer(file, room);
      }
    }, { progress: stopping(ask) });
    const summary = summaryOf(written.index);
    const kept = await keptFolder(ask.actorId);
    const withPhone = goesWithPhone(dir.uri, kept?.on ? kept.uri : null);
    const stick = folderPlace(dir.uri) === 'removable' ? await folderAt(dir.uri) : null;
    await keepRecord(ask.actorId, { at: ask.now, where: 'file', ...summary, parts: written.parts, ...(withPhone ? { withPhone } : {}), ...(stick ? { dir: stick.uri, ...(stick.way ? { way: stick.way } : {}) } : {}) });
    // One saved on the phone itself is lost with it, so what an older one kept apart holds still counts.
    if (!withPhone) await (await getStore()).setMeta(heldKey(ask.actorId, 'apart'), JSON.stringify(heldOf(ids)));
    diag({ ms: Date.now() - started, kdfMs, ...summary, bytes: written.bytes, parts: written.parts, pieces: written.pieces, ...signing.n }, { event: 'save', outcome: 'ok', ...signing.t });
    return { outcome: 'ok', ...summary, parts: written.parts, names: made.map((f) => f.name) };
  } catch (e) {
    // Half a backup that looks whole is never left: a file without its trailer is refused anyway, and goes.
    for (const f of made) { try { f.delete(); } catch { /* the card may be gone */ } }
    const outcome = outcomeOf(e, 'failed');
    diag({ ms: Date.now() - started, kdfMs: kdf }, { event: 'save', outcome, error: e instanceof Error ? e.name : 'unknown' });
    return { outcome };
  }
}

// ---- Keep a backup in a folder ----------------------------------------------------------------

/** `lost`: it stopped by itself, its key gone from this phone, and no one has been told yet. */
export interface KeptFolder extends FolderAt { on: boolean; lost?: boolean }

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

/** The folders this phone knows all of: `id` to the update it wrote or restored last. */
async function foldersKnown(actorId: string): Promise<Record<string, number>> {
  try {
    return (JSON.parse((await (await getStore()).meta(knownKey(actorId))) ?? '{}') as Record<string, number> | null) ?? {};
  } catch {
    return {};
  }
}

/** This phone wrote this update of a folder, or took in all it holds: turned on again, the folder may go on from it. */
export async function folderKnown(actorId: string, id: string, seq: number): Promise<void> {
  const known = await foldersKnown(actorId);
  if ((known[id] ?? -1) >= seq) return;
  await (await getStore()).setMeta(knownKey(actorId), JSON.stringify({ ...known, [id]: seq }));
}

/** All of this update of a folder came back to this phone: it may go on from it, and nothing there is only there. */
export async function folderRestored(actorId: string, id: string, seq: number): Promise<void> {
  await folderKnown(actorId, id, seq);
  const { folder } = await readRecords(actorId);
  if (!folder?.only || (await readKeptSeal(actorId))?.header.id !== id) return;
  const { only: _, ...rest } = folder;
  await keepRecord(actorId, rest);
}

/** Why a folder cannot be kept as it is. */
type InTheWay = 'other-backup' | 'restore-first' | 'newer' | 'damaged';

/**
 * The backup already in a folder the person turns on: their own, to go on with, or null for a
 * folder with none. A folder is only gone on with when this phone wrote it or has restored it:
 * after a phone is lost, the card that comes back may hold the only copy of its work, which the
 * person would think was on this phone (`restore-first`). Anyone else's, or one another password
 * opens, is `other-backup`; one a newer app wrote, or that no longer opens, says so.
 */
async function backupIn(dir: Directory, ask: SaveAsk): Promise<KeptSeal | InTheWay | null> {
  const folder = folderOf(dir);
  if (!(await folder.list()).has(FOLDER_HEADER)) return null;
  const got = await openBackupFolder(folder, cryptoOf(ask.heard), { password: ask.password });
  if ('error' in got) {
    // A header that does not read, or a first update cut short: nothing there restores, so nothing is lost by starting over.
    if (got.error === 'not-a-backup') return null;
    if (got.error === 'unfinished') { await folder.remove(FOLDER_HEADER); return null; }
    return got.error === 'newer' || got.error === 'damaged' ? got.error : 'other-backup';
  }
  if (got.index.savedBy !== ask.actorId) return 'other-backup';
  const known = (await foldersKnown(ask.actorId))[got.header.id];
  if (got.index.pieces.length > 0 && (known === undefined || got.index.seq > known)) return 'restore-first';
  return { header: got.header, dataKey: base64urlEncode(got.dataKey) };
}

/** Turns the folder on: the password is asked once, here, and only the seal it opens is kept. The person's own backup already there goes on. */
export async function keepFolder(ask: SaveAsk, dir: Directory, sealed?: Promise<Sealed>): Promise<BackupSaved> {
  if (!BACKUPS_BUILT) return { outcome: 'no-key' };
  let there: KeptSeal | InTheWay | null;
  let stored: KeptSeal;
  try {
    there = await backupIn(dir, ask);
    if (typeof there === 'string') {
      diag({}, { event: 'folder', outcome: there });
      return { outcome: there };
    }
    if (there) stored = there;
    else {
      const { seal } = await (sealed ?? sealOf(ask, ask.now));
      stored = { header: seal.header, dataKey: base64urlEncode(seal.dataKey) };
    }
  } catch (e) {
    return { outcome: outcomeOf(e, 'gone') };
  }
  const kept: KeptFolder = { ...await folderAt(dir.uri), on: true };
  await keptKeys.setItem(folderSealKey(ask.actorId), JSON.stringify(stored));
  await (await getStore()).setMeta(folderKey(ask.actorId), JSON.stringify(kept));
  // Handed what was just written, not left to read it back: while other reads run, as they do when
  // the picker closes, a read right after a write can still answer what was there before. Read as
  // off, the folder was turned on, nothing was written, and the sheet said there was nothing to save.
  while (updating) await updating.catch(() => undefined);
  const first = await oneUpdate(() => bringUpToDate({ ...ask, password: '' }, kept, stored, dir));
  // Someone else's backup is there, or the person stopped it: the folder is not kept.
  if (first.outcome === 'other-backup' || first.outcome === 'cancelled') await stopFolder(ask.actorId);
  return first;
}

/** Its address stays, so the picker opens there when it is turned on again. */
export async function stopFolder(actorId: string, lost = false): Promise<void> {
  await keptKeys.removeItem(folderSealKey(actorId));
  const { uri, way } = await keptFolder(actorId) ?? { uri: '' };
  await (await getStore()).setMeta(folderKey(actorId), JSON.stringify({ uri, ...(way ? { way } : {}), on: false, ...(lost ? { lost } : {}) } satisfies KeptFolder));
}

/** The person has read that the copy stopped by itself: it is off, as one they turned off. */
export async function stoppedSeen(actorId: string): Promise<void> {
  if ((await keptFolder(actorId))?.lost) await stopFolder(actorId);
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
  if (!now || now.header.password.salt !== header.password.salt) return;
  await keptKeys.setItem(folderSealKey(actorId), JSON.stringify({ header, dataKey: now.dataKey } satisfies KeptSeal));
}

let updating: Promise<BackupSaved> | null = null;
const updated = new Set<() => void>();
function oneUpdate(update: () => Promise<BackupSaved>): Promise<BackupSaved> {
  updating ??= update().finally(() => {
    updating = null;
    for (const heard of [...updated]) heard();
  });
  return updating;
}

/** Told each time an update of the kept folder ends, however it went: it also updates by itself with the app open, behind a screen that says how it stands. */
export function onKeptUpdated(heard: () => void): () => void {
  updated.add(heard);
  return () => { updated.delete(heard); };
}

/**
 * Brings the kept folder up to date; one update at a time. `gone`: the card is out or the folder
 * unwritable; `other-backup`: the folder holds someone else's, and nothing was written; `key-gone`:
 * the folder is on but its key is not on this phone, as after a phone is set up again from its
 * maker's own backup, which leaves the key out: it goes off, so the screen offers to turn it on again,
 * where the password opens it. In the background no one hears that, so Me and the fold say it
 * (`lost`). Android finds the folder by its address; an iPhone keeps no access to it by that once
 * the app closes, so it is reached first (`keptHere`), or picked by the person (`picked`). On
 * Android a person picks one when the folder was renamed or removed, or for another card.
 */
export async function updateFolder(ask: Omit<SaveAsk, 'plainNames'>, picked?: Directory): Promise<BackupSaved> {
  // Android's picker sends the app to the background, which updates the folder that is gone: its answer is not the picked one's.
  while (picked && updating) await updating.catch(() => undefined);
  return oneUpdate(async () => {
    const kept = await keptFolder(ask.actorId);
    if (!kept?.on) return { outcome: 'nothing' };
    const stored = await readKeptSeal(ask.actorId);
    if (stored) return bringUpToDate(ask, kept, stored, picked);
    await stopFolder(ask.actorId, !picked);
    diag({}, { event: 'folder', outcome: 'key-gone' });
    return { outcome: 'key-gone' };
  });
}

/**
 * Android's kept folder brought up to date by itself: as the app leaves the screen, and soon after work
 * is saved (`soon`, useCopySoon.ts), which writes nothing when the folder has it all. One already
 * under way may have read the work before the last of it was saved: then another follows.
 */
export async function updateKept(actorId: string, soon = false): Promise<void> {
  if (Platform.OS !== 'android' || !(await keptFolder(actorId))?.on) return;
  const orgIds = await backupOrgsHere(actorId, null);
  if (orgIds.length === 0) return;
  const lacks = async () => {
    const { card } = await unsentHere({ actorId, orgIds });
    return !card || card.changes + card.recordings > 0;
  };
  if (soon && !(await lacks())) return;
  const update = () => updateFolder({ actorId, orgIds, password: '', now: Date.now() });
  const joined = updating !== null;
  const { outcome } = await update();
  if (joined && outcome === 'ok' && await lacks()) await update();
}

/**
 * Android's kept folder as it is now, not as its last update left it, for what the fold and Me say of
 * it: updated again when it was in trouble, since the card may be back in, or when it is not there,
 * renamed or removed since. Whether it was, so what the phone keeps of it is read again.
 */
export async function lookAtKept(actorId: string): Promise<boolean> {
  const kept = await keptFolder(actorId);
  if (Platform.OS !== 'android' || !kept?.on) return false;
  if (!(await readRecords(actorId)).folder?.folderGone && isThere(() => new Directory(kept.uri))) return false;
  await updateKept(actorId);
  return true;
}

async function bringUpToDate(ask: Omit<SaveAsk, 'plainNames'>, kept: KeptFolder, stored: KeptSeal, picked?: Directory): Promise<BackupSaved> {
  const started = Date.now();
  const dataKey = base64urlDecode(stored.dataKey);
  if (!dataKey) return { outcome: 'failed' };
  // The organizations it holds are the person's now: a piece of one the header does not name would leave the whole folder unreadable.
  const orgIds = [...ask.orgIds].sort();
  const moved = orgIds.join() !== stored.header.orgIds.join();
  const header = moved ? { ...stored.header, orgIds } : stored.header;
  const seal: BackupSeal = { crypto, dataKey, header, savedBy: ask.actorId, savedAt: ask.now };
  // The one picked, not one made from its address: an iPhone's access goes with it.
  const dir = () => picked ?? new Directory(kept.uri);
  const uri = picked?.uri ?? kept.uri;
  if (!isThere(dir)) {
    await keepGone(ask.actorId, ask.now, uri, 'missing');
    diag({ ms: Date.now() - started }, { event: 'folder', outcome: 'gone' });
    return { outcome: 'gone' };
  }
  try {
    const store = await getStore();
    const blobs = await getBlobStore();
    const { planned, ids, signing } = await planFor(ask, seal);
    // What this phone's backups held was unsent here then: gone from its log since, the server has it.
    const were = heldIn([await heldBy(ask.actorId, 'folder'), await heldBy(ask.actorId, 'apart')]);
    const wrote = await updateKeptFolder(seal, planned, folderOf(dir(), roomFor(uri)), { store, hasFile: (f) => onPhone(blobs, f), wasUnsent: were }, { progress: stopping(ask), newHeader: moved || stored.newHeader === true });
    if (moved || stored.newHeader === true) await headerTaken(ask.actorId, header);
    await folderKnown(ask.actorId, header.id, wrote.seq);
    await store.setMeta(heldKey(ask.actorId, 'folder'), JSON.stringify(heldOf(ids)));
    // Another folder now, or one kept before this build could find its way back to it.
    const at = picked ? await folderAt(picked.uri) : null;
    if (at && (at.uri !== kept.uri || (at.way && !kept.way))) await store.setMeta(folderKey(ask.actorId), JSON.stringify({ ...at, on: true } satisfies KeptFolder));
    const summary = summaryOf([wrote.index]);
    const { only } = wrote;
    await keepRecord(ask.actorId, { at: ask.now, where: 'folder', ...summary, parts: 1, ...(only.changes + only.recordings > 0 ? { only } : {}) });
    diag({ ms: Date.now() - started, wrote: wrote.wrote, kept: wrote.kept, removed: wrote.removed, ...summary, ...signing.n }, { event: 'folder', outcome: 'ok', ...signing.t });
    return { outcome: 'ok', ...summary, parts: 1, names: [] };
  } catch (e) {
    if (e instanceof BackupFolderHeld) {
      diag({ ms: Date.now() - started }, { event: 'folder', outcome: 'other-backup' });
      return { outcome: 'other-backup' };
    }
    const outcome = outcomeOf(e, 'gone');
    // Stopped by the person: what is in the folder still opens, and the next update goes on from it.
    if (outcome !== 'cancelled') await keepGone(ask.actorId, ask.now, uri, outcome === 'no-room' ? 'full' : isThere(dir) ? 'failed' : 'missing');
    diag({ ms: Date.now() - started }, { event: 'folder', outcome, error: e instanceof Error ? e.name : 'unknown' });
    return { outcome };
  }
}
