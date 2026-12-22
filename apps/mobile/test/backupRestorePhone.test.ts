import { createHash } from 'node:crypto';
import type { File } from 'expo-file-system';
import { openBackupUpload } from '@langquest-next/sync/backup';
import { backupKeyPair, nodeBackupCrypto } from '../../../packages/sync/src/testing/backupCrypto';
import { blobStore, folderAt, newPhone, record, unsentUnit, world, type FakeFile } from './backupPhoneFakes';

/** Restoring backups on a phone, and reading them out for the server (src/backup/backupRestorePhone.native.ts, docs/backups.md). */

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('../src/server/secureStorage', async () => (await import('./backupPhoneFakes')).secureStorage);
vi.mock('../src/storage/store', () => ({ getStore: async () => world.phone.store }));
vi.mock('../src/sync/blobs', () => ({ getBlobStore: async () => blobStore }));
vi.mock('../src/diagnostics/diagnostics', () => ({ diagnostics: { allow: () => undefined, record: () => undefined } }));
vi.mock('../src/nearby/nearbyPhone.native', () => ({ nearbyMarks: async () => ({ all: async () => [], put: async () => undefined }), phoneSignerFor: async () => null, readRevoked: async () => null, ROOT_KEYS: new Map() }));
vi.mock('../src/backup/backupCryptoModel', async () => {
  const { nodeBackupCrypto: node } = await import('../../../packages/sync/src/testing/backupCrypto');
  return { backupCryptoOf: () => node() };
});
vi.mock('expo-crypto', () => ({ AESEncryptionKey: { generate: async () => undefined } }));
vi.mock('expo-file-system', async () => (await import('./backupPhoneFakes')).fileSystem);
// A build made before the module: everything here goes on without it.
vi.mock('../modules/backup-native', () => ({ backupNative: null }));

const ME = 'ana';
const server = backupKeyPair('server');
const STICK = 'content://com.android.externalstorage.documents/tree/1A2B-3C4D%3AStick';
const askOf = (o: object = {}) => ({ actorId: ME, orgIds: ['o'], password: 'pw', plainNames: false, now: 1_700_000_000_000, ...o });
const nothing = { actorId: ME, refold: async () => undefined };

let backup: typeof import('../src/backup/backupPhone.native');
let restore: typeof import('../src/backup/backupRestorePhone.native');
beforeAll(async () => {
  vi.stubEnv('EXPO_PUBLIC_BACKUP_KEYS', (await import('@langquest-next/core/backup')).backupKeyText(server.key));
  backup = await import('../src/backup/backupPhone.native');
  restore = await import('../src/backup/backupRestorePhone.native');
});
beforeEach(async () => { world.disk.clear(); world.writeFails = null; world.free = null; world.phone = await newPhone(ME); });
afterAll(() => { vi.unstubAllEnvs(); });

/** Two backups, of two days, each with its own change and recording. */
async function twoDays(dir = folderAt(STICK)) {
  await backup.saveBackup(askOf(), dir);
  world.phone = await newPhone(ME);
  await world.phone.store.put({ event: record(world.phone, ME).event, status: 'pending' });
  await backup.saveBackup(askOf({ now: 1_700_090_000_000 }), dir);
  return dir;
}
const filesOf = (dir: { files: Map<string, FakeFile> }) => [...dir.files.values()] as unknown as File[];
const look = async (picked: Parameters<typeof restore.lookAtPicked>[0]) => {
  const got = await restore.lookAtPicked(picked);
  if (!('backups' in got)) throw new Error(`no backup: ${got.outcome}`);
  return got.backups;
};

describe('restoring', () => {
  it('restores every backup picked, newest first, as one', async () => {
    // Why: of two files of two days, only the first was restored, and nothing said so.
    const dir = await twoDays();
    world.phone = await newPhone(ME, { empty: true });
    const got = await restore.openPicked(await look({ files: filesOf(dir) }), 'pw');
    expect(got).toMatchObject({ shut: [], why: null, backups: [{ look: { savedAt: 1_700_090_000_000 } }, { look: { savedAt: 1_700_000_000_000 } }] });
    const bars: [number, number][] = [];
    const done = await restore.restoreBackups(got.backups, { ...nothing, progress: (d, t) => bars.push([d, t]) });
    expect(done).toMatchObject({ outcome: 'ok', report: { own: 3, files: 1 } });
    // One bar over them all, which never goes back.
    expect(new Set(bars.map(([, t]) => t)).size).toBe(1);
    expect(bars.map(([d]) => d)).toEqual(bars.map(([d]) => d).sort((a, b) => a - b));
    expect(bars.at(-1)![0]).toBe(bars.at(-1)![1]);
  });

  it('brings a recording back whole where the phone has only part of it', async () => {
    // Why: a file cut short counted as "already on this phone", so the whole one in the backup was passed over.
    const r = record(world.phone, ME, 3_000);
    await world.phone.store.put({ event: r.event, status: 'pending' });
    const dir = folderAt(STICK);
    await backup.saveBackup(askOf(), dir);
    world.phone.blobs.set(r.hash, r.bytes.slice(0, 10));
    const got = await restore.openPicked(await look({ files: filesOf(dir) }), 'pw');
    expect(await restore.restoreBackups(got.backups, nothing)).toMatchObject({ outcome: 'ok', report: { files: 1, filesAlready: 0 } });
    expect(world.phone.blobs.get(r.hash)).toEqual(r.bytes);
    expect(await restore.restoreBackups(got.backups, nothing)).toMatchObject({ outcome: 'ok', report: { files: 0, filesAlready: 1 } });
  });

  it('finds backups saved by hand in the folder picked, or in a folder on the stick, before any password', async () => {
    // Why: only a kept folder counted, and the person heard it was not a backup only after typing the password.
    const dir = await twoDays();
    expect(await look({ folder: dir })).toHaveLength(2);
    const stick = folderAt('content://other/tree/stick');
    await twoDays(stick.folder('Backups') as never);
    expect(await look({ folder: stick })).toHaveLength(2);
    const kept = folderAt('content://com.android.externalstorage.documents/tree/6BFE-131A%3ABoth');
    await backup.keepFolder(askOf(), kept);
    await backup.saveBackup(askOf(), kept);
    // The kept folder's own pieces are not backups by themselves.
    expect(await look({ folder: kept })).toHaveLength(2);
    const other = folderAt('content://other/tree/photos');
    (other.createFile('photo.bin') as FakeFile).bytes = new Uint8Array(500).fill(7);
    expect(await restore.lookAtPicked({ folder: other })).toEqual({ outcome: 'not-a-backup' });
    expect(await restore.lookAtPicked({ files: filesOf(other) })).toEqual({ outcome: 'not-a-backup' });
  });

  it('says what was picked and does not read, though another opened, and looks in the folders inside too', async () => {
    // Why: of three files picked, one cut short was dropped in silence, and a folder with one backup hid those in the folders below it.
    const dir = await twoDays();
    const [first] = filesOf(dir) as unknown as FakeFile[];
    first!.bytes = first!.bytes.slice(0, 30);
    expect(await restore.lookAtPicked({ files: filesOf(dir) })).toMatchObject({ backups: [{}], left: { count: 1, why: 'unfinished' } });
    (dir.createFile('photo.bin') as FakeFile).bytes = new Uint8Array(500).fill(7);
    await twoDays(dir.folder('2025') as never);
    // Whatever else a folder holds is no backup gone wrong.
    const got = await restore.lookAtPicked({ folder: dir });
    expect(got).toMatchObject({ left: { count: 1, why: 'unfinished' } });
    expect('backups' in got && got.backups).toHaveLength(3);
    expect(await restore.lookAtPicked({ files: filesOf(folderAt(`${STICK}/2025`)) })).toMatchObject({ backups: [{}, {}], left: null });
  });

  it('counts the languages this phone never downloaded, those with only a recording to bring back too', async () => {
    const r = record(world.phone, ME, 2_000, 'L2');
    await world.phone.store.setMeta('files-unsent:o/L2', JSON.stringify([[r.hash, 'm4a']]));
    const dir = folderAt(STICK);
    await backup.saveBackup(askOf(), dir);
    world.phone = await newPhone(ME, { empty: true });
    const got = await restore.openPicked(await look({ folder: dir }), 'pw');
    expect(await restore.restoreBackups(got.backups, nothing)).toMatchObject({ outcome: 'ok', notHere: 2 });
    // One downloaded whose log a checkpoint emptied is here: only its place in the log says so.
    world.phone = await newPhone(ME, { empty: true });
    await world.phone.store.setCursor('o', 'L1', 40);
    expect(await restore.restoreBackups(got.backups, nothing)).toMatchObject({ outcome: 'ok', notHere: 1 });
  });

  it('opens those the password fits and names the rest', async () => {
    const dir = folderAt(STICK);
    await backup.saveBackup(askOf({ password: 'last year' }), dir);
    await backup.saveBackup(askOf({ now: 1_700_090_000_000 }), dir);
    const picked = await look({ folder: dir });
    const got = await restore.openPicked(picked, 'pw');
    expect(got.backups).toHaveLength(1);
    expect(got.shut).toHaveLength(1);
    expect(await restore.openPicked(picked, 'neither')).toMatchObject({ backups: [], why: 'wrong-password', shut: [{}, {}] });
  });

  it('says a full phone is full, and keeps what came back before a Cancel', async () => {
    await world.phone.store.put({ event: record(world.phone, ME, 3_000_000).event, status: 'pending' });
    const dir = folderAt(STICK);
    await backup.saveBackup(askOf(), dir);
    world.phone = await newPhone(ME, { empty: true });
    const got = await restore.openPicked(await look({ folder: dir }), 'pw');
    world.writeFails = 'ENOSPC: no space left on device';
    expect(await restore.restoreBackups(got.backups, nothing)).toEqual({ outcome: 'phone-full' });
    world.writeFails = null;
    world.phone = await newPhone(ME, { empty: true });
    const refolded: string[] = [];
    let told = 0;
    expect(await restore.restoreBackups(got.backups, {
      actorId: ME, refold: async (_o, s) => { refolded.push(s); }, progress: () => { told += 1; }, stopped: () => told >= 1
    })).toEqual({ outcome: 'cancelled' });
    expect(refolded).toEqual(['L1']);
    expect(await world.phone.store.pendingCount('o', 'L1')).toBe(2);
    expect(blobStore.staged.size).toBe(0);
  });
});

describe('the room kept for recording', () => {
  it('stops a restore while 500 MB is still free on the phone, and keeps the changes that came back', async () => {
    // Why: downloads and study files always leave 500 MB free for new recordings; a restore wrote recordings until the phone was full.
    const reserve = 500 * 1024 * 1024;
    await world.phone.store.put({ event: record(world.phone, ME, 3_000_000).event, status: 'pending' });
    const dir = folderAt(STICK);
    await backup.saveBackup(askOf(), dir);
    world.phone = await newPhone(ME, { empty: true });
    const got = await restore.openPicked(await look({ folder: dir }), 'pw');
    world.free = reserve + 1_000_000;
    expect(await restore.restoreBackups(got.backups, nothing)).toEqual({ outcome: 'phone-full' });
    expect(world.free).toBe(reserve + 1_000_000);
    expect(blobStore.staged.size).toBe(0);
    expect(world.phone.blobs.size).toBe(0);
    expect(await world.phone.store.pendingCount('o', 'L1')).toBe(2);
    // With room made, the same restore brings the recording back.
    world.free = reserve + 10_000_000;
    expect(await restore.restoreBackups(got.backups, nothing)).toMatchObject({ outcome: 'ok', report: { files: 1 } });
  });
});

describe('sending to the server', () => {
  it('packs a kept folder into one file the server opens, read a part at a time', async () => {
    // Why: a backup whose password is forgotten was lost to the person, though the server can open it.
    const r = record(world.phone, ME, 1_500_000);
    await world.phone.store.put({ event: r.event, status: 'pending' });
    const dir = folderAt('content://com.android.externalstorage.documents/tree/6BFE-131A%3ABackups');
    await backup.keepFolder(askOf(), dir);
    await world.phone.store.put({ event: unsentUnit(ME), status: 'pending' });
    await backup.updateFolder(askOf({ password: '' }));
    const [file] = await restore.filesToSend(await look({ folder: dir }));
    const parts: Uint8Array[] = [];
    for (let at = 0; at < file!.size; at += 100_000) parts.push(await file!.read(at, 100_000));
    const whole = new Uint8Array(Buffer.concat(parts));
    expect(whole.length).toBe(file!.size);
    const got = await openBackupUpload({ size: whole.length, read: async (o, n) => whole.slice(o, o + n) }, nodeBackupCrypto(), { secrets: [server.secret] });
    if ('error' in got) throw new Error(got.error);
    expect(got.index.savedBy).toBe(ME);
    const entry = got.index.pieces.find((p) => p.kind === 'file')!;
    const hash = createHash('sha256');
    expect(await got.file(entry, async (b) => { hash.update(b); })).toBe(true);
    expect(hash.digest('hex')).toBe(r.hash);
  });

  it('sends each file of a saved backup as it is', async () => {
    const dir = await twoDays();
    const files = await restore.filesToSend(await look({ folder: dir }));
    expect(files.map((f) => f.size)).toEqual([...dir.files.values()].map((f) => f.size));
  });
});
