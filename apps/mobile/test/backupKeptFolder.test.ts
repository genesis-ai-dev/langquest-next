import { MemoryStore } from '@langquest-next/sync';
import { signUnsent } from '@langquest-next/sync/backup';
import { unsentFilesKey } from '../../../packages/sync/src/unsentFiles';
import { backupKeyPair } from '../../../packages/sync/src/testing/backupCrypto';
import { signerOf, teammate, unitBy } from '../../../packages/sync/test/nearbyFixtures';
import { backupNative, blobStore, folderAt, newPhone, record, unsentUnit, world, type Phone } from './backupPhoneFakes';

/**
 * Saving a backup and the kept folder on a phone (src/backup/backupPhone.native.ts, docs/backups.md),
 * over a fake card. Why each test is here is said in it: most are ways a copy lost work.
 */

const platform = vi.hoisted(() => ({ OS: 'android' }));
vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('../src/server/secureStorage', async () => (await import('./backupPhoneFakes')).secureStorage);
vi.mock('../src/storage/store', () => ({ getStore: async () => world.phone.store }));
vi.mock('../src/sync/blobs', () => ({ getBlobStore: async () => blobStore }));
/** What this phone signs with, none unless a test gives it; and what it recorded of its backups. */
const nearby = vi.hoisted(() => ({ signer: async (_orgId: string): Promise<unknown> => null, said: [] as { n: Record<string, number>; t: Record<string, string> }[] }));
vi.mock('../src/diagnostics/diagnostics', () => ({ diagnostics: { allow: () => undefined, record: (_kind: string, r: (typeof nearby.said)[number]) => { nearby.said.push(r); } } }));
vi.mock('../src/nearby/nearbyPhone.native', () => ({ nearbyMarks: async () => ({ all: async () => [], put: async () => undefined }), phoneSignerFor: (orgId: string) => nearby.signer(orgId), readRevoked: async () => null, ROOT_KEYS: new Map() }));
vi.mock('../src/backup/backupCryptoModel', async () => {
  const { nodeBackupCrypto } = await import('../../../packages/sync/src/testing/backupCrypto');
  return { backupCryptoOf: (_random: unknown, _aes: unknown, rest: (done: number) => Promise<void>) => {
    const node = nodeBackupCrypto();
    // As the phone's scrypt, which rests and says how far it is.
    return { ...node, scrypt: async (...a: Parameters<typeof node.scrypt>) => { await rest(0.5); return node.scrypt(...a); } };
  } };
});
vi.mock('expo-crypto', () => ({ AESEncryptionKey: { generate: async () => undefined }, randomUUID: () => 'd-ana' }));
vi.mock('expo-file-system', async () => (await import('./backupPhoneFakes')).fileSystem);
vi.mock('../modules/backup-native', async () => ({ backupNative: (await import('./backupPhoneFakes')).backupNative }));

const ME = 'ana';
const CARD = 'content://com.android.externalstorage.documents/tree/6BFE-131A%3ABackups';
const STICK = 'content://com.android.externalstorage.documents/tree/1A2B-3C4D%3ABackups';
const NOW = 1_700_000_000_000;
const askOf = (o: object = {}) => ({ actorId: ME, orgIds: ['o'], password: 'pw', plainNames: false, now: NOW, ...o });

/** A store that, as the phone's does while other reads run, answers the first read after a write with what was there before. */
class LateStore extends MemoryStore {
  private before = new Map<string, string | undefined>();
  override async setMeta(key: string, value: string): Promise<void> {
    this.before.set(key, await super.meta(key));
    await super.setMeta(key, value);
  }
  override async meta(key: string): Promise<string | undefined> {
    if (!this.before.has(key)) return super.meta(key);
    const old = this.before.get(key);
    this.before.delete(key);
    return old;
  }
}

let backup: typeof import('../src/backup/backupPhone.native');
let restore: typeof import('../src/backup/backupRestorePhone.native');
beforeAll(async () => {
  vi.stubEnv('EXPO_PUBLIC_BACKUP_KEYS', (await import('@langquest-next/core/backup')).backupKeyText(backupKeyPair('server').key));
  backup = await import('../src/backup/backupPhone.native');
  restore = await import('../src/backup/backupRestorePhone.native');
});
beforeEach(async () => {
  world.disk.clear();
  Object.assign(world, { writeFails: null, forceFails: null, forced: [], free: null, cards: ['6BFE-131A', '1A2B-3C4D'], pickedAt: [] });
  platform.OS = 'android';
  Object.assign(nearby, { signer: async () => null, said: [] });
  world.phone = await newPhone(ME);
});
afterAll(() => { vi.unstubAllEnvs(); });

const pieces = (dir: { files: Map<string, unknown> }) => [...dir.files.keys()].filter((n) => /^[0-9a-f]{32}\.bin$/.test(n)).length;
/** What opens from a folder or a file, by the hashes of its recordings. */
const opened = async (picked: Parameters<typeof restore.lookAtPicked>[0], password = 'pw') => {
  const looked = await restore.lookAtPicked(picked);
  if (!('backups' in looked)) return looked;
  return restore.openPicked(looked.backups, password);
};
/** The changes of a stream went up and their recording did not: as a sync that stopped half way leaves it. */
async function sentWithoutItsFile(phone: Phone, r: ReturnType<typeof record>, streamId = 'L1') {
  await phone.store.put({ event: { ...(r.event as object), serverSeq: 90 } as never, status: 'confirmed' });
  await phone.store.setMeta(unsentFilesKey('o', streamId), JSON.stringify([[r.hash, 'm4a']]));
}

describe('turning on the kept folder', () => {
  it('writes the unsent work at once, though the store still answers that it is off', async () => {
    // Why: a read right after a write can still answer what was there before, while other reads run on the same connection,
    // as they do when Android's picker closes. The folder's own "on" read back as off, so nothing was written.
    world.phone = await newPhone(ME, { store: new LateStore() });
    const dir = folderAt(CARD);
    expect(await backup.keepFolder(askOf(), dir)).toMatchObject({ outcome: 'ok', changes: 1 });
    expect([...dir.files.keys()].sort()).toEqual([expect.stringMatching(/^[0-9a-f]{32}\.bin$/), 'header.bin', 'index-1.bin']);
  });

  it('waits for an update already under way, whose answer is not this folder\'s', async () => {
    const before = backup.updateFolder(askOf());
    expect(await backup.keepFolder(askOf(), folderAt(CARD))).toMatchObject({ outcome: 'ok', changes: 1 });
    expect(await before).toEqual({ outcome: 'nothing' });
  });

  it('goes on with the person\'s own backup when it is turned off and on again in the same folder', async () => {
    // Why: it made a new backup each time, found the old one there, and said the folder held another backup.
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    const header = dir.files.get('header.bin')!.bytes;
    await backup.stopFolder(ME);
    await world.phone.store.put({ event: unsentUnit(ME), status: 'pending' });
    expect(await backup.keepFolder(askOf(), dir)).toMatchObject({ outcome: 'ok', changes: 2 });
    expect(dir.files.get('header.bin')!.bytes).toEqual(header);
    // With the key it opened, the next update goes on too.
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok', changes: 2 });
  });

  it('never writes over work only that folder has: a lost phone\'s card is restored first, then kept', async () => {
    // Why: an update removes what the phone does not hold. Turned on over a lost phone's copy, it would empty it.
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    const before = [...dir.files.keys()].sort();
    world.phone = await newPhone(ME, { empty: true });
    expect(await backup.keepFolder(askOf(), dir)).toEqual({ outcome: 'restore-first' });
    expect([...dir.files.keys()].sort()).toEqual(before);
    expect((await backup.keptFolder(ME))?.on ?? false).toBe(false);

    const got = await opened({ folder: dir });
    if (!('backups' in got)) throw new Error('did not open');
    expect(await restore.restoreBackups(got.backups, { actorId: ME, refold: async () => undefined })).toMatchObject({ outcome: 'ok', report: { own: 1 } });
    expect(await backup.keepFolder(askOf(), dir)).toMatchObject({ outcome: 'ok', changes: 1 });
  });

  it('says a folder\'s backup is damaged when none of it opens, and leaves it as it is', async () => {
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    await backup.stopFolder(ME);
    dir.files.get('index-1.bin')!.bytes = new Uint8Array(40);
    const before = [...dir.files.keys()];
    expect(await backup.keepFolder(askOf(), dir)).toEqual({ outcome: 'damaged' });
    expect([...dir.files.keys()]).toEqual(before);
  });

  it('leaves a folder alone that holds someone else\'s backup, or one of another password', async () => {
    const dir = folderAt(CARD);
    world.phone = await newPhone('ben');
    await backup.keepFolder(askOf({ actorId: 'ben' }), dir);
    const before = [...dir.files.keys()].sort();
    world.phone = await newPhone(ME);
    expect(await backup.keepFolder(askOf(), dir)).toEqual({ outcome: 'other-backup' });
    expect(await backup.keepFolder(askOf({ password: 'other' }), dir)).toEqual({ outcome: 'other-backup' });
    expect([...dir.files.keys()].sort()).toEqual(before);
  });
});

describe('what a backup holds', () => {
  it('keeps a recording in the folder until the server has it, though its change went up', async () => {
    // Why: a change goes up before its recording. The next update found no unsent change naming the recording, and deleted it from the card.
    const { store } = world.phone;
    const r = record(world.phone, ME, 3_000);
    await store.put({ event: r.event, status: 'pending' });
    const dir = folderAt(CARD);
    expect(await backup.keepFolder(askOf(), dir)).toMatchObject({ outcome: 'ok', recordings: 1 });
    await sentWithoutItsFile(world.phone, r);
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok', recordings: 1 });
    const got = await opened({ folder: dir });
    expect('backups' in got && got.backups[0]!.parts[0]!.index.pieces.filter((p) => p.kind === 'file').map((p) => p.hash)).toEqual([r.hash]);
    // Its upload done, it goes from the folder.
    await store.setMeta(unsentFilesKey('o', 'L1'), '[]');
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok', recordings: 0 });
  });

  it('keeps the last copy of a recording whose file this phone lost, though it can save it no more', async () => {
    // Why: the update could not write the recording again, so it took it for sent and removed it: the only copy there was.
    const { store } = world.phone;
    const r = record(world.phone, ME, 3_000);
    await store.put({ event: r.event, status: 'pending' });
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    world.phone.blobs.delete(r.hash);
    await store.put({ event: unsentUnit(ME), status: 'pending' });
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok', recordings: 1, changes: 3 });
    // Its change sent, still not its file.
    await sentWithoutItsFile(world.phone, r);
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok', recordings: 1, changes: 2 });
    await store.put({ status: 'confirmed', event: { ...(r.event as object), id: 'stored', type: 'v1.BlobStored', serverSeq: 91, payload: { hash: r.hash, size: 3_000 } } as never });
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok', recordings: 0, changes: 2 });
  });

  it('says what only the folder has, until it is restored here', async () => {
    const r = record(world.phone, ME, 3_000);
    await world.phone.store.put({ event: r.event, status: 'pending' });
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    expect((await backup.readRecords(ME)).folder?.only).toBeUndefined();
    world.phone.blobs.delete(r.hash);
    await sentWithoutItsFile(world.phone, r);
    await backup.updateFolder(askOf({ password: '' }));
    expect((await backup.readRecords(ME)).folder?.only).toEqual({ changes: 0, recordings: 1 });
    const got = await opened({ folder: dir });
    if (!('backups' in got)) throw new Error('did not open');
    expect(await restore.restoreBackups(got.backups, { actorId: ME, refold: async () => undefined })).toMatchObject({ outcome: 'ok', report: { files: 1 } });
    expect((await backup.readRecords(ME)).folder?.only).toBeUndefined();
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok', recordings: 1 });
    expect((await backup.readRecords(ME)).folder?.only).toBeUndefined();
  });

  it('keeps what another phone of theirs wrote on the same card, and drops their own once it is sent and gone from the log', async () => {
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    const first = world.phone;
    // The second phone restores the card's work, then keeps the same folder, and adds its own.
    const second = await newPhone(ME, { empty: true });
    world.phone = second;
    const got = await opened({ folder: dir });
    if (!('backups' in got)) throw new Error('did not open');
    await restore.restoreBackups(got.backups, { actorId: ME, refold: async () => undefined });
    const theirs = record(second, ME, 2_000, 'L2');
    await second.store.put({ event: theirs.event, status: 'pending' });
    expect(await backup.keepFolder(askOf(), dir)).toMatchObject({ outcome: 'ok', changes: 2, recordings: 1 });
    // The card back in the first: its next update knows nothing of the second's work.
    world.phone = first;
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok', recordings: 1 });
    // The first phone's own change goes up, and a checkpoint takes its row from the log.
    const empty = await newPhone(ME, { empty: true });
    for (const [k, v] of await first.store.metaUnder('backup')) await empty.store.setMeta(`backup${k}`, v);
    world.phone = { ...first, store: empty.store };
    const after = await backup.updateFolder(askOf({ password: '' }));
    expect(after).toMatchObject({ outcome: 'ok', recordings: 1 });
    const there = await opened({ folder: dir });
    if (!('backups' in there)) throw new Error('did not open');
    const third = await newPhone(ME, { empty: true });
    world.phone = third;
    await restore.restoreBackups(there.backups, { actorId: ME, refold: async () => undefined });
    expect(third.blobs).toEqual(new Map([[theirs.hash, theirs.bytes]]));
    expect((await third.store.getMany([(theirs.event as { id: string }).id])).length).toBe(1);
  });

  it('turns the folder off, and says so, when its key did not come with the phone\'s own backup', async () => {
    // Why: an iPhone set up again from iCloud has the folder's address and not its key. Update then said there was nothing to back up.
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    world.phone.secure.clear();
    expect(await backup.updateFolder(askOf({ password: '' }))).toEqual({ outcome: 'key-gone' });
    expect((await backup.keptFolder(ME))?.on).toBe(false);
    // Found in the background, no one heard it: it is kept to say on Me and in the fold, until it is read or turned on again.
    expect(await backup.keptFolder(ME)).toMatchObject({ on: false, lost: true });
    // Turned on again there, the password opens it and it goes on.
    expect(await backup.keepFolder(askOf(), dir)).toMatchObject({ outcome: 'ok', changes: 1 });
    expect(await backup.keptFolder(ME)).toEqual({ uri: CARD, on: true });
    world.phone.secure.clear();
    await backup.updateFolder(askOf({ password: '' }));
    await backup.stoppedSeen(ME);
    expect(await backup.keptFolder(ME)).toEqual({ uri: CARD, on: false });
  });

  it('counts apart what waits in an organization where backups are off', async () => {
    const { store } = world.phone;
    await store.put({ event: unsentUnit(ME, 'o2', 'L9'), status: 'pending' });
    const r = record(world.phone, ME);
    await store.setMeta(unsentFilesKey('o3', 'L7'), JSON.stringify([[r.hash, 'm4a']]));
    expect(await backup.unsentHere(askOf())).toMatchObject({ changes: 1, recordings: 0, off: { changes: 1, recordings: 1 } });
  });

  it('counts and holds the recordings still to upload of every language, not only the open one', async () => {
    // Why: only the open language's were counted, so the screen said the server had all the work when it did not.
    world.phone = await newPhone(ME, { empty: true });
    await sentWithoutItsFile(world.phone, record(world.phone, ME, 1_000, 'L1'), 'L1');
    await sentWithoutItsFile(world.phone, record(world.phone, ME, 1_000, 'L2'), 'L2');
    expect(await backup.unsentHere(askOf())).toEqual({ changes: 0, recordings: 2, refused: 0, apart: null, card: null, off: { changes: 0, recordings: 0 } });
    expect(await backup.saveBackup(askOf(), folderAt(STICK))).toMatchObject({ outcome: 'ok', recordings: 2, changes: 0 });
  });

  it('keeps the folder readable when the person joins another organization with backups on', async () => {
    // Why: the folder's header named the organizations of the day it was turned on, and work of a new one made the whole folder unreadable.
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    await world.phone.store.put({ event: unsentUnit(ME, 'o2', 'L9'), status: 'pending' });
    expect(await backup.updateFolder(askOf({ password: '', orgIds: ['o2', 'o'] }))).toMatchObject({ outcome: 'ok', changes: 2 });
    const got = await opened({ folder: dir });
    expect(got).toMatchObject({ backups: [{ look: { changes: 2, orgIds: ['o', 'o2'] } }], shut: [] });
  });

  it('says how much of the unsent work is in no backup, and not on the card', async () => {
    const { store } = world.phone;
    expect(await backup.unsentHere(askOf())).toMatchObject({ changes: 1, apart: null, card: null });
    await backup.saveBackup(askOf(), folderAt(STICK));
    expect(await backup.unsentHere(askOf())).toMatchObject({ apart: { changes: 0, recordings: 0 }, card: null });
    const r = record(world.phone, ME);
    await store.put({ event: r.event, status: 'pending' });
    expect(await backup.unsentHere(askOf())).toMatchObject({ changes: 2, recordings: 1, apart: { changes: 1, recordings: 1 } });
    // The copy on the phone's own card goes with the phone: it is counted by itself.
    await backup.keepFolder(askOf(), folderAt(CARD));
    expect(await backup.unsentHere(askOf())).toMatchObject({ apart: { changes: 1, recordings: 1 }, card: { changes: 0, recordings: 0 } });
    // A backup on that same card is not one kept apart.
    await backup.saveBackup(askOf(), folderAt(`${CARD}2`));
    expect(await backup.unsentHere(askOf())).toMatchObject({ apart: { changes: 1, recordings: 1 } });
    // An iPhone's kept folder is on a stick, so it counts as apart.
    platform.OS = 'ios';
    expect(await backup.unsentHere(askOf())).toMatchObject({ apart: { changes: 0, recordings: 0 }, card: null });
  });
});

describe('stopping, and a card in trouble', () => {
  it('stops when the person cancels, leaving no half backup and no trouble on the screen', async () => {
    const dir = folderAt(STICK);
    await world.phone.store.put({ event: record(world.phone, ME, 3_000_000).event, status: 'pending' });
    let told = 0;
    expect(await backup.saveBackup(askOf({ progress: () => { told += 1; }, stopped: () => told >= 1 }), dir)).toEqual({ outcome: 'cancelled' });
    expect(dir.files.size).toBe(0);
    expect(await backup.keepFolder(askOf({ stopped: () => true }), folderAt(CARD))).toEqual({ outcome: 'cancelled' });
    expect((await backup.keptFolder(ME))?.on).toBe(false);
    expect((await backup.readRecords(ME)).folder).toBeNull();
  });

  it('says a full card is full, and that a card taken out is gone, until an update goes through', async () => {
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    await world.phone.store.put({ event: unsentUnit(ME), status: 'pending' });
    world.writeFails = 'ENOSPC: no space left on device';
    expect(await backup.updateFolder(askOf({ password: '' }))).toEqual({ outcome: 'no-room' });
    expect((await backup.readRecords(ME)).folder?.folderGone).toBe(NOW);
    world.writeFails = null;
    dir.exists = false;
    expect(await backup.updateFolder(askOf({ password: '' }))).toEqual({ outcome: 'gone' });
    dir.exists = true;
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok', changes: 2 });
    expect((await backup.readRecords(ME)).folder?.folderGone).toBeUndefined();
  });

  const why = async () => (await backup.readRecords(ME)).folder?.folderWhy;

  it('tells a folder renamed or removed from a card taken out, and from a full one', async () => {
    // Why: a renamed folder said "The memory card is out or full", with the card in the phone and room on it.
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    dir.exists = false;
    await backup.updateFolder(askOf({ password: '' }));
    expect(await why()).toBe('folder');
    world.cards = ['1A2B-3C4D'];
    await backup.updateFolder(askOf({ password: '' }));
    expect(await why()).toBe('out');
    Object.assign(dir, { exists: true });
    world.cards = ['6BFE-131A'];
    await world.phone.store.put({ event: unsentUnit(ME), status: 'pending' });
    world.writeFails = 'ENOSPC: no space left on device';
    await backup.updateFolder(askOf({ password: '' }));
    expect(await why()).toBe('full');
    // Neither of the three: it says only that it could not be written.
    world.writeFails = 'EIO: i/o error';
    await backup.updateFolder(askOf({ password: '' }));
    expect(await why()).toBeUndefined();
    world.writeFails = null;
    await backup.updateFolder(askOf({ password: '' }));
    expect((await backup.readRecords(ME)).folder).not.toHaveProperty('folderWhy');
  });

  it('says neither where the phone does not say which cards are in', async () => {
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    dir.exists = false;
    world.cards = null;
    await backup.updateFolder(askOf({ password: '' }));
    expect(await why()).toBeUndefined();
  });

  it('is looked at again when it was in trouble, or is not there now though its last update went well', async () => {
    // Why: a folder renamed after the last update still said "On the memory card · updated Just now", and
    // a card put back in was still said to be out.
    await backup.backupOrgsHere(ME, ['o']);
    expect(await backup.lookAtKept(ME)).toBe(false);
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    expect(await backup.lookAtKept(ME)).toBe(false);
    dir.exists = false;
    expect(await backup.lookAtKept(ME)).toBe(true);
    expect(await why()).toBe('folder');
    dir.exists = true;
    expect(await backup.lookAtKept(ME)).toBe(true);
    expect((await backup.readRecords(ME)).folder?.folderGone).toBeUndefined();
    expect(await backup.lookAtKept(ME)).toBe(false);
    // An iPhone keeps no access to the folder between two updates by hand, so it says nothing of it.
    dir.exists = false;
    platform.OS = 'ios';
    expect(await backup.lookAtKept(ME)).toBe(false);
  });

  it('goes on in the folder under its new name, or in an empty one, with no password, and by itself from then on', async () => {
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    const renamed = folderAt(`${CARD}2`);
    for (const [name, f] of dir.files) renamed.files.set(name, f);
    dir.exists = false;
    await backup.updateFolder(askOf({ password: '' }));
    const header = renamed.files.get('header.bin')!.bytes;
    expect(await backup.updateFolder(askOf({ password: '' }), renamed)).toMatchObject({ outcome: 'ok', changes: 1 });
    expect(renamed.files.get('header.bin')!.bytes).toEqual(header);
    expect((await backup.readRecords(ME)).folder?.folderGone).toBeUndefined();

    renamed.exists = false;
    const fresh = folderAt(`${CARD}3`);
    expect(await backup.updateFolder(askOf({ password: '' }), fresh)).toMatchObject({ outcome: 'ok', changes: 1 });
    expect(await opened({ folder: fresh })).toMatchObject({ backups: [expect.anything()] });
    await world.phone.store.put({ event: unsentUnit(ME), status: 'pending' });
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok', changes: 2 });
    expect(pieces(fresh)).toBeGreaterThan(0);
  });

  it('writes the folder just chosen though an update of the old one is still under way', async () => {
    // Why: Android's picker sends the app to the background, which starts an update of the folder that is
    // gone; the chosen folder got that one's answer, and nothing was written to it.
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    dir.exists = false;
    const old = backup.updateFolder(askOf({ password: '' }));
    const fresh = folderAt(`${CARD}2`);
    expect(await backup.updateFolder(askOf({ password: '' }), fresh)).toMatchObject({ outcome: 'ok', changes: 1 });
    expect(await old).toEqual({ outcome: 'gone' });
    expect(fresh.files.size).toBeGreaterThan(0);
    expect((await backup.keptFolder(ME))?.uri).toBe(fresh.uri);
  });
});

describe('work signed for the backup', () => {
  /** This phone holds Ana's certificate. No language is open in any of these: the engine asks for none. */
  async function signing() {
    const ana = await teammate(ME);
    nearby.signer = async () => signerOf(ana);
    world.phone = await newPhone(ME, { empty: true });
    let n = 0;
    return { ana, work: (streamId = 'L1') => ({ ...unitBy(ana, `luke${++n}`), orgId: 'o', streamId }) };
  }
  const waits = async (streamId = 'L1') => (await world.phone.store.pendingPage('o', streamId, null, 100)).map((l) => (l.via && 'batch' in l.via ? l.via.batch : null));
  const lastSaid = () => nearby.said.at(-1)!;

  it('is signed with no language open, in every language, in the kept folder and in a backup saved by hand', async () => {
    // Why: only the open language was signed. A copy made as the app was left while it started held the work unsigned,
    // and the web app refused it to the admin who uploaded the card (2026-12-22).
    const { work } = await signing();
    await world.phone.store.put({ event: work(), status: 'pending' });
    await world.phone.store.put({ event: work('L2'), status: 'pending' });
    expect(await backup.keepFolder(askOf(), folderAt(CARD))).toMatchObject({ outcome: 'ok', changes: 2 });
    expect([await waits(), await waits('L2')]).toEqual([[1], [1]]);
    expect(lastSaid()).toMatchObject({ n: { unsigned: 0 }, t: { event: 'folder', outcome: 'ok' } });
    expect(lastSaid().t).not.toHaveProperty('signing');

    await world.phone.store.put({ event: work(), status: 'pending' });
    expect(await backup.saveBackup(askOf(), folderAt(STICK))).toMatchObject({ outcome: 'ok', changes: 3 });
    expect(await waits()).toEqual([1, 2]);
  });

  it('is signed when it was saved while the backup was being made', async () => {
    const { work } = await signing();
    await world.phone.store.put({ event: work(), status: 'pending' });
    // A recording's change lands right after the signing, before the backup reads the log.
    const { store } = world.phone;
    const streams = store.unsentStreams.bind(store);
    let asked = 0;
    store.unsentStreams = async () => {
      asked += 1;
      if (asked === 2) await store.put({ event: work(), status: 'pending' });
      return streams();
    };
    expect(await backup.keepFolder(askOf(), folderAt(CARD))).toMatchObject({ outcome: 'ok', changes: 2 });
    expect(await waits()).toEqual([1, 2]);
    expect(lastSaid().n).toMatchObject({ unsigned: 0 });
  });

  it('is read again when another signed it meanwhile, the language open or a backup saved by hand', async () => {
    // Why: finding nothing left to sign ended the reading, with the work held as it was before it was signed.
    const { ana, work } = await signing();
    await world.phone.store.put({ event: work(), status: 'pending' });
    const { store } = world.phone;
    const streams = store.unsentStreams.bind(store);
    let asked = 0;
    store.unsentStreams = async () => {
      asked += 1;
      if (asked === 2) await store.put({ event: work(), status: 'pending' });
      if (asked === 3) await signUnsent(store, new Set(['o']), { actorId: ME, deviceId: async () => ana.deviceId, signerFor: async () => signerOf(ana) });
      return streams();
    };
    await backup.keepFolder(askOf(), folderAt(CARD));
    expect(await waits()).toEqual([1, 2]);
    expect(lastSaid()).toMatchObject({ n: { changes: 2, unsigned: 0 } });
  });

  it('is saved unsigned when it cannot be signed, and the phone says how much and why', async () => {
    const { ana, work } = await signing();
    await world.phone.store.put({ event: work(), status: 'pending' });
    nearby.signer = async () => null;
    expect(await backup.keepFolder(askOf(), folderAt(CARD))).toMatchObject({ outcome: 'ok', changes: 1 });
    expect(lastSaid()).toMatchObject({ n: { unsigned: 1 }, t: { outcome: 'ok', signing: 'no-key' } });
    nearby.signer = async () => { throw new TypeError('the key could not be read'); };
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok', changes: 1 });
    expect(lastSaid()).toMatchObject({ n: { unsigned: 1 }, t: { signing: 'failed', error: 'TypeError' } });
    // Signed at the next update: the unsigned piece goes, and the signed one takes its place.
    nearby.signer = async () => signerOf(ana);
    const dir = folderAt(CARD);
    const before = [...dir.files.keys()];
    await backup.updateFolder(askOf({ password: '' }));
    expect(lastSaid()).toMatchObject({ n: { unsigned: 0, wrote: 1, removed: 1 } });
    expect(pieces(dir)).toBe(1);
    expect([...dir.files.keys()]).not.toEqual(before);
  });
});

describe('the copy following the work by itself', () => {
  beforeEach(async () => {
    await backup.backupOrgsHere(ME, ['o']);
    await backup.keepFolder(askOf(), folderAt(CARD));
    nearby.said = [];
  });
  const add = () => world.phone.store.put({ event: unsentUnit(ME), status: 'pending' });
  const lacks = async () => (await backup.unsentHere(askOf())).card;

  it('takes in work soon after it is saved, tells the screens, and writes nothing when it has it all', async () => {
    let told = 0;
    const off = backup.onKeptUpdated(() => { told += 1; });
    await backup.updateKept(ME, true);
    expect([nearby.said.length, told]).toEqual([0, 0]);
    await add();
    await backup.updateKept(ME, true);
    expect([nearby.said.length, told]).toEqual([1, 1]);
    expect(await lacks()).toEqual({ changes: 0, recordings: 0 });
    // Also when it could not be written: the line says the card is out.
    folderAt(CARD).exists = false;
    await backup.updateKept(ME);
    off();
    await backup.updateKept(ME);
    expect(told).toBe(2);
  });

  it('is made again when work was saved after the update under way had read it', async () => {
    // Why: a recording is still being saved as the app is left; the one update there was had read the log before it.
    let written: () => void = () => undefined;
    const card = new Promise<void>((done) => { written = done; });
    let writing = false;
    const force = vi.spyOn(backupNative, 'force').mockImplementation(async () => { writing = true; await card; return true; });
    await add();
    const first = backup.updateKept(ME);
    await vi.waitFor(() => { expect(writing).toBe(true); });
    await add();
    const second = backup.updateKept(ME);
    await new Promise((r) => setTimeout(r, 5));
    written();
    await Promise.all([first, second]);
    force.mockRestore();
    expect(nearby.said).toHaveLength(2);
    expect(await lacks()).toEqual({ changes: 0, recordings: 0 });
  });

  it('does nothing with the copy off, on an iPhone, or where no organization has backups on', async () => {
    await add();
    platform.OS = 'ios';
    await backup.updateKept(ME);
    platform.OS = 'android';
    await backup.backupOrgsHere(ME, []);
    await backup.updateKept(ME);
    await backup.backupOrgsHere(ME, ['o']);
    await backup.stopFolder(ME);
    await backup.updateKept(ME);
    expect(nearby.said).toEqual([]);
  });
});

describe('a new password for the account', () => {
  it('opens the kept folder from its next update, and the old one no more, with no piece written again', async () => {
    // Why: after Edit Profile or a reset link the person knows one password. A card still sealed for the old one is work they cannot get back.
    const r = record(world.phone, ME);
    await world.phone.store.put({ event: r.event, status: 'pending' });
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    const piecesBefore = [...dir.files.keys()].filter((n) => /^[0-9a-f]{32}\.bin$/.test(n)).sort();
    expect(await backup.rewrapFolder(ME, 'new stones 10')).toBe(true);
    // The card may be out as the password changes: it opens as it did until an update reaches it.
    expect(await opened({ folder: dir })).toMatchObject({ why: null });
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok' });
    expect(await opened({ folder: dir })).toMatchObject({ why: 'wrong-password' });
    const got = await opened({ folder: dir }, 'new stones 10');
    if (!('backups' in got) || got.why) throw new Error('did not open with the new password');
    expect([...dir.files.keys()].filter((n) => /^[0-9a-f]{32}\.bin$/.test(n)).sort()).toEqual(expect.arrayContaining(piecesBefore));
    world.phone = await newPhone(ME, { empty: true });
    expect(await restore.restoreBackups(got.backups, { actorId: ME, refold: async () => undefined })).toMatchObject({ outcome: 'ok' });
    expect([...world.phone.blobs.keys()]).toEqual([r.hash]);
  });

  it('changes nothing where no folder is kept, or it is turned off while its key is wrapped', async () => {
    expect(await backup.rewrapFolder(ME, 'new stones 10')).toBe(false);
    expect(world.phone.secure.size).toBe(0);
    await backup.keepFolder(askOf(), folderAt(CARD));
    expect(await backup.rewrapFolder(ME, '')).toBe(false);
    const wrapping = backup.rewrapFolder(ME, 'new stones 10');
    await backup.stopFolder(ME);
    expect(await wrapping).toBe(false);
    // Why: a key put back after a sign-out opens the backups of someone who left the phone.
    expect(world.phone.secure.size).toBe(0);
  });
});

describe('where the picker opens', () => {
  const at = (id: string) => `content://com.android.externalstorage.documents/document/${id}`;
  const opened = async (what: 'kept' | 'saved') => { world.pickedAt = []; await backup.pickFolder(ME, what); return world.pickedAt; };

  it('is on the card, not the phone\'s own folders, and in the folder picked last once there is one', async () => {
    // Why: Android opened its picker on the phone's own folders with a card in, and the card was behind a menu.
    world.cards = ['6BFE-131A'];
    expect(await opened('kept')).toEqual([at('6BFE-131A%3A')]);
    expect(await opened('saved')).toEqual([at('6BFE-131A%3A')]);
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    expect(await opened('kept')).toEqual([at('6BFE-131A%3ABackups')]);
    // Turned off, it is still where the copy was.
    await backup.stopFolder(ME);
    expect(await opened('kept')).toEqual([at('6BFE-131A%3ABackups')]);
    dir.exists = false;
    expect(await opened('kept')).toEqual([at('6BFE-131A%3A')]);
    // Restoring starts there too, for files as for a folder.
    world.pickedAt = [];
    await backup.pickBackupFiles(ME);
    expect(world.pickedAt).toEqual([at('6BFE-131A%3A')]);
  });

  it('is on the stick for a backup kept apart, when the copy is on the card', async () => {
    await backup.keepFolder(askOf(), folderAt(CARD));
    expect(await opened('saved')).toEqual([at('1A2B-3C4D%3A')]);
    await backup.saveBackup(askOf(), folderAt(STICK));
    expect(await opened('saved')).toEqual([at('1A2B-3C4D%3ABackups')]);
    world.cards = ['6BFE-131A'];
    folderAt(STICK).exists = false;
    expect(await opened('saved')).toEqual([at('6BFE-131A%3A')]);
  });

  it('is Android\'s own choice with no card in, and an iPhone\'s with no folder yet', async () => {
    world.cards = [];
    expect(await opened('kept')).toEqual([undefined]);
    world.cards = null;
    expect(await opened('saved')).toEqual([undefined]);
    platform.OS = 'ios';
    expect(await opened('kept')).toEqual([undefined]);
  });
});

describe('an iPhone and its stick', () => {
  const stick = (name: string) => `file:///private/var/mobile/Library/LiveFiles/com.apple.filesystems.userfsd/2C1B/${name}/`;
  const ownStorage = 'file:///private/var/mobile/Containers/Shared/AppGroup/1F/File%20Provider%20Storage/Mine/';
  const cloud = 'file:///private/var/mobile/Library/Mobile%20Documents/com~apple~CloudDocs/Backups/';
  const opened = async (what: 'kept' | 'saved') => { world.pickedAt = []; await backup.pickFolder(ME, what); return world.pickedAt; };
  beforeEach(() => { platform.OS = 'ios'; world.sticks = []; });
  afterEach(() => { world.sticks = null; });

  it('opens the picker on the stick used last for every kind of backup, and says so', async () => {
    // Why: it opened on an empty page, or in the phone's own folders, with the stick plugged in.
    world.sticks = ['IOS'];
    expect(await backup.stickNow(ME, 'saved')).toEqual({ names: ['IOS'], opens: false });
    // One saved on the phone itself is no place to start from.
    await backup.saveBackup(askOf(), folderAt(ownStorage));
    expect(await opened('saved')).toEqual([undefined]);
    await backup.saveBackup(askOf(), folderAt(stick('Saved')));
    expect(await opened('saved')).toEqual([stick('Saved')]);
    expect(await opened('kept')).toEqual([stick('Saved')]);
    expect(await backup.stickNow(ME, 'kept')).toEqual({ names: ['IOS'], opens: true });
    world.pickedAt = [];
    await backup.pickBackupFiles(ME);
    expect(world.pickedAt).toEqual([stick('Saved')]);
    await backup.keepFolder(askOf(), folderAt(stick('Kept')));
    expect(await opened('kept')).toEqual([stick('Kept')]);
    expect(await opened('saved')).toEqual([stick('Saved')]);
    // Out, nothing on it can be opened: the sheet asks for it, and sees it come back.
    world.sticks = [];
    expect(await backup.stickNow(ME, 'kept')).toEqual({ names: [], opens: false });
    expect(await opened('kept')).toEqual([undefined]);
    world.sticks = ['IOS'];
    expect(await backup.stickNow(ME, 'kept')).toEqual({ names: ['IOS'], opens: true });
  });

  it('opens it in the kept folder wherever that is, but no save starts in iCloud for it', async () => {
    await backup.keepFolder(askOf(), folderAt(cloud));
    expect(await opened('kept')).toEqual([cloud]);
    expect((await backup.stickNow(ME, 'kept')).opens).toBe(false);
    expect(await opened('saved')).toEqual([undefined]);
  });

  it('brings the kept folder up to date with no picker while its stick is in, and says when it is out', async () => {
    world.sticks = ['IOS'];
    const dir = folderAt(stick('Kept'));
    await backup.keepFolder(askOf(), dir);
    world.pickedAt = [];
    const here = await backup.keptHere(ME);
    if (!here || here === 'out') throw new Error('not reached');
    expect(here.uri).toBe(stick('Kept'));
    await world.phone.store.put({ event: unsentUnit(ME), status: 'pending' });
    expect(await backup.updateFolder(askOf({ password: '' }), here)).toMatchObject({ outcome: 'ok', changes: 2 });
    expect(world.pickedAt).toEqual([]);
    world.sticks = [];
    expect(await backup.keptHere(ME)).toBe('out');
    // In, but the folder is gone from it, or it is another stick: the person picks.
    world.sticks = ['OTHER'];
    dir.exists = false;
    expect(await backup.keptHere(ME)).toBeNull();
  });

  it('keeps its way to the folder when the copy is turned off and on again', async () => {
    world.sticks = ['IOS'];
    await backup.keepFolder(askOf(), folderAt(stick('Kept')));
    await backup.stopFolder(ME);
    expect(await opened('kept')).toEqual([stick('Kept')]);
  });

  it('is left to open where it was last in a build that cannot reach the stick, and learns the way once it can', async () => {
    // Why: given the folder's address alone, a real iPhone did not open on the stick.
    world.sticks = null;
    const dir = folderAt(stick('Kept'));
    await backup.keepFolder(askOf(), dir);
    expect(await opened('kept')).toEqual([undefined]);
    expect(await backup.stickNow(ME, 'kept')).toEqual({ names: null, opens: true });
    expect(await backup.keptHere(ME)).toBeNull();
    // The build that can, after one update by the picker.
    world.sticks = ['IOS'];
    expect(await backup.keptHere(ME)).toBeNull();
    await backup.updateFolder(askOf({ password: '' }), dir);
    expect(await backup.keptHere(ME)).toMatchObject({ uri: stick('Kept') });
  });
});

describe('the room kept for recording', () => {
  // Downloads and study files always leave 500 MB free on the phone for new recordings (RECORDING_RESERVE_BYTES).
  const RESERVE = 500 * 1024 * 1024;
  const PHONE = 'content://com.android.externalstorage.documents/tree/primary%3ADocuments';
  const IPHONE = 'file:///private/var/mobile/Containers/Shared/AppGroup/A1/File%20Provider%20Storage/Backups';

  it('stops a backup saved on the phone itself while 500 MB is still free, and leaves none of it', async () => {
    // Why: a backup saved on the phone wrote until the phone was full, so the translator had no room to record the next verse.
    await world.phone.store.put({ event: record(world.phone, ME, 3_000_000).event, status: 'pending' });
    world.free = RESERVE + 1_000_000;
    const dir = folderAt(PHONE);
    expect(await backup.saveBackup(askOf(), dir)).toEqual({ outcome: 'phone-full' });
    expect(dir.files.size).toBe(0);
    expect(world.free).toBe(RESERVE + 1_000_000);
  });

  it('stops an iPhone\'s copy kept on the iPhone itself, leaves no half piece, and says the copy could not be written', async () => {
    platform.OS = 'ios';
    const dir = folderAt(IPHONE);
    expect(await backup.keepFolder(askOf(), dir)).toMatchObject({ outcome: 'ok', changes: 1 });
    const before = [...dir.files.keys()].sort();
    await world.phone.store.put({ event: record(world.phone, ME, 3_000_000).event, status: 'pending' });
    world.free = RESERVE + 1_000_000;
    expect(await backup.updateFolder(askOf({ password: '' }), dir)).toEqual({ outcome: 'phone-full' });
    // The changes' small piece went in whole before the recording, and the next update keeps it; nothing of the recording stays.
    const added = [...dir.files].filter(([name]) => !before.includes(name)).map(([, f]) => f.size);
    expect(added.every((size) => size < 100_000)).toBe(true);
    expect(world.free).toBe(RESERVE + 1_000_000 - added.reduce((n, size) => n + size, 0));
    expect((await backup.readRecords(ME)).folder?.folderGone).toBe(NOW);
    // With room made, the same update goes through.
    world.free = RESERVE + 10_000_000;
    expect(await backup.updateFolder(askOf({ password: '' }), dir)).toMatchObject({ outcome: 'ok', recordings: 1 });
  });

  it('lets the copy on a memory card go on though the phone itself is short of room', async () => {
    // The card is not the phone's own storage: writing there takes nothing from the room for recording.
    await world.phone.store.put({ event: record(world.phone, ME, 3_000_000).event, status: 'pending' });
    world.free = RESERVE - 1;
    expect(await backup.keepFolder(askOf(), folderAt(CARD))).toMatchObject({ outcome: 'ok', recordings: 1 });
    expect(await backup.saveBackup(askOf(), folderAt(STICK))).toMatchObject({ outcome: 'ok', recordings: 1 });
  });
});

describe('a file forced onto the card', () => {
  it('is every file, as each is closed: no index before the pieces it names', async () => {
    // Why: a closed file can still be only in the phone's memory, so a card pulled out at "Saved" lacked it.
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    expect([...world.forced].sort()).toEqual([...dir.files.keys()].sort());
    expect(world.forced.at(-1)).toBe('index-1.bin');
    world.forced = [];
    const saved = await backup.saveBackup(askOf(), folderAt(STICK));
    expect('names' in saved && saved.names).toEqual(world.forced);
  });

  it('is not "saved" when the card fails it, and the next update writes it again', async () => {
    const dir = folderAt(CARD);
    await backup.keepFolder(askOf(), dir);
    const before = [...dir.files.keys()].sort();
    await world.phone.store.put({ event: unsentUnit(ME), status: 'pending' });
    world.forceFails = 'fsync: EIO';
    expect(await backup.updateFolder(askOf({ password: '' }))).toEqual({ outcome: 'gone' });
    // The one that failed is not left to be taken for whole by its size.
    expect([...dir.files.keys()].sort()).toEqual(before);
    expect(await backup.saveBackup(askOf(), folderAt(STICK))).toEqual({ outcome: 'failed' });
    world.forceFails = null;
    expect(await backup.updateFolder(askOf({ password: '' }))).toMatchObject({ outcome: 'ok', changes: 2 });
  });
});

describe('a folder of many recordings', () => {
  it('asks each file\'s name a few times, however many recordings there are', async () => {
    // Why: it listed the folder again for every piece written and read, so 200 recordings asked 40,000 names.
    for (let i = 0; i < 60; i++) await world.phone.store.put({ event: record(world.phone, ME, 200).event, status: 'pending' });
    const dir = folderAt(CARD);
    world.names = 0;
    await backup.keepFolder(askOf(), dir);
    expect(pieces(dir)).toBeGreaterThan(60);
    expect(world.names).toBeLessThan(10 * dir.files.size);
    const from = world.phone;
    world.phone = await newPhone(ME, { empty: true });
    world.names = 0;
    const got = await opened({ folder: dir });
    if (!('backups' in got)) throw new Error('did not open');
    expect(await restore.restoreBackups(got.backups, { actorId: ME, refold: async () => undefined })).toMatchObject({ outcome: 'ok', report: { own: 61, files: 60 } });
    expect(world.names).toBeLessThan(10 * dir.files.size);
    expect(world.phone.blobs).toEqual(from.blobs);
  });
});
