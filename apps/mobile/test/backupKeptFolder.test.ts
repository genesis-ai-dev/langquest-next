import { newBackupId, newDataKey, wrapForPassword, wrapForServer, type BackupHeader } from '@langquest-next/core/backup';
import { MemoryStore } from '@langquest-next/sync';
import type { Directory } from 'expo-file-system';
import { backupKeyPair, nodeBackupCrypto, TEST_SCRYPT } from '../../../packages/sync/src/testing/backupCrypto';
import { language } from './configFixtures';

/**
 * Turning on the kept folder (src/backup/backupPhone.native.ts, docs/backups.md). Why: a read
 * right after a write can still answer what was there before, while other reads run on the same
 * connection, as they do when Android's picker closes. The folder's own "on" read back as off, so
 * it was turned on, nothing was written, and the sheet said the server had all the work.
 */

const fake = vi.hoisted(() => ({ secure: new Map<string, string>(), store: null as unknown }));
vi.mock('../src/server/secureStorage', () => ({
  deviceOnlyStorage: {
    getItem: async (k: string) => fake.secure.get(k) ?? null,
    setItem: async (k: string, v: string) => { fake.secure.set(k, v); },
    removeItem: async (k: string) => { fake.secure.delete(k); }
  }
}));
vi.mock('../src/storage/store', () => ({ getStore: async () => fake.store }));
vi.mock('../src/sync/blobs', () => ({ getBlobStore: async () => ({ has: () => false, exists: () => false, formatOf: () => null }) }));
vi.mock('../src/diagnostics/diagnostics', () => ({ diagnostics: { allow: () => undefined, record: () => undefined } }));
vi.mock('../src/nearby/nearbyPhone.native', () => ({ nearbyMarks: async () => ({ all: async () => [] }), phoneSignerFor: async () => null, readRevoked: async () => [], ROOT_KEYS: [] }));
vi.mock('../src/backup/backupCryptoModel', () => ({ backupCryptoOf: () => nodeBackupCrypto('kept-folder') }));
vi.mock('expo-crypto', () => ({}));
vi.mock('expo-file-system', () => {
  class File {
    bytes = new Uint8Array(0);
    constructor(readonly name: string, private readonly files: Map<string, File>) {}
    get size() { return this.bytes.length; }
    delete() { this.files.delete(this.name); }
    open() {
      let offset = 0;
      return {
        set offset(n: number) { offset = n; },
        readBytes: async (n: number) => this.bytes.slice(offset, offset + n),
        writeBytes: async (b: Uint8Array) => { this.bytes = new Uint8Array([...this.bytes, ...b]); },
        close: () => undefined
      };
    }
  }
  class Directory {
    exists = true;
    files = new Map<string, File>();
    constructor(readonly uri: string) {}
    list() { return [...this.files.values()]; }
    createFile(name: string) { const f = new File(name, this.files); this.files.set(name, f); return f; }
  }
  return { File, Directory, FileMode: { ReadOnly: 'r', WriteOnly: 'w' } };
});

const ME = 'ana';
const crypto = nodeBackupCrypto('kept-folder-test');
const server = backupKeyPair('server');
const CARD = 'content://com.android.externalstorage.documents/tree/6BFE-131A%3ABackups';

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

async function phone() {
  vi.resetModules();
  vi.stubEnv('EXPO_PUBLIC_BACKUP_KEYS', (await import('@langquest-next/core/backup')).backupKeyText(server.key));
  const store = new LateStore();
  const made = language();
  made.run([{ type: 'v1.UnitAdded', payload: { unitId: 'luke16', parentUnitId: 'luke', kind: 'passage', label: 'Luke 16:1-13', order: 'b' } }]);
  await store.put({ event: { ...made.log.at(-1)!, actorId: ME, serverSeq: undefined } as never, status: 'pending' });
  fake.store = store;
  const { Directory } = await import('expo-file-system');
  const backup = await import('../src/backup/backupPhone.native');
  const id = newBackupId(crypto);
  const dataKey = newDataKey(crypto);
  const header: BackupHeader = { v: 1, id, orgIds: ['o'], part: 1, server: await wrapForServer(crypto, dataKey, server.key, id), password: await wrapForPassword(crypto, dataKey, 'pw', id, TEST_SCRYPT) };
  const now = 1_700_000_000_000;
  const ask = { actorId: ME, orgIds: ['o'], password: 'pw', plainNames: false, now };
  const sealed = Promise.resolve({ kdfMs: 0, seal: { crypto, dataKey, header, savedBy: ME, savedAt: now } });
  return { backup, ask, sealed, dir: new Directory(CARD) as Directory & { files: Map<string, unknown> } };
}

beforeEach(() => { fake.secure.clear(); });
afterEach(() => { vi.unstubAllEnvs(); });

describe('turning on the kept folder', () => {
  it('writes the unsent work at once, though the store still answers that it is off', async () => {
    const { backup, ask, sealed, dir } = await phone();
    expect(await backup.keepFolder(ask, dir, sealed)).toMatchObject({ outcome: 'ok', changes: 1 });
    expect([...dir.files.keys()].sort()).toEqual([expect.stringMatching(/^[0-9a-f]{32}\.bin$/), 'header.bin', 'index-1.bin']);
  });

  it('waits for an update already under way, whose answer is not this folder\'s', async () => {
    const { backup, ask, sealed, dir } = await phone();
    const before = backup.updateFolder(ask);
    expect(await backup.keepFolder(ask, dir, sealed)).toMatchObject({ outcome: 'ok', changes: 1 });
    expect(await before).toEqual({ outcome: 'nothing' });
  });
});
