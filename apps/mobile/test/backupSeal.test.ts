import { backupKeyText, openPasswordWrap, type BackupHeader } from '@langquest-next/core/backup';
import { backupKeyPair, nodeBackupCrypto } from '../../../packages/sync/src/testing/backupCrypto';

/**
 * Making a backup's seal (`startSeal`, src/backup/backupPhone.native.ts, docs/backups.md) leaves
 * JavaScript free. Why: the password's scrypt takes many seconds on a cheap phone, and it held
 * JavaScript until it was done. The folder the person picked meanwhile was heard only then, so
 * the picker closed on the password sheet, which stood there as if nothing had been saved.
 */

vi.mock('../src/server/secureStorage', () => ({ deviceOnlyStorage: {} }));
vi.mock('../src/storage/store', () => ({}));
vi.mock('../src/sync/blobs', () => ({}));
vi.mock('../src/diagnostics/diagnostics', () => ({ diagnostics: {} }));
vi.mock('../src/nearby/nearbyPhone.native', () => ({ ROOT_KEYS: [] }));
vi.mock('expo-file-system', () => ({}));
vi.mock('../modules/backup-native', () => ({ backupNative: null }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-crypto', async () => {
  const { createCipheriv, randomBytes } = await import('node:crypto');
  return {
    getRandomBytes: (n: number) => new Uint8Array(randomBytes(n)),
    // As the phone's: the key comes from another thread, after what already waits for JavaScript.
    AESEncryptionKey: { generate: () => new Promise((made) => { setImmediate(made); }), import: async (key: Uint8Array) => key },
    aesEncryptAsync: async (plain: Uint8Array, key: Uint8Array, o: { nonce: { bytes: Uint8Array }; additionalData: Uint8Array }) => {
      const c = createCipheriv('aes-256-gcm', key, o.nonce.bytes);
      c.setAAD(o.additionalData);
      const sealed = Buffer.concat([c.update(plain), c.final()]);
      return { ciphertext: async () => new Uint8Array(Buffer.concat([sealed, c.getAuthTag()])) };
    }
  };
});

describe('making a backup\'s seal', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('hears the folder picked while the password is stretched, and says how far it is', async () => {
    vi.stubEnv('EXPO_PUBLIC_BACKUP_KEYS', backupKeyText(backupKeyPair('server').key));
    const { startSeal } = await import('../src/backup/backupPhone.native');
    // Each look at the clock is 10 ms later, so it rests as often on a fast computer.
    let clock = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => (clock += 10));
    const heard: number[] = [];
    let done = false;
    const made = startSeal({ actorId: 'ana', orgIds: ['o1'], password: 'río piedra', now: 1 }, (d) => { heard.push(d); });
    void made.then(() => { done = true; });
    const pickedWhile = await new Promise<boolean>((heardAt) => { setImmediate(() => heardAt(!done)); });
    expect(pickedWhile).toBe(true);
    const { seal } = await made as unknown as { seal: { dataKey: Uint8Array; header: BackupHeader } };
    expect(heard.length).toBeGreaterThan(50);
    expect(heard).toEqual([...heard].sort((a, b) => a - b));
    expect(await openPasswordWrap(nodeBackupCrypto(), seal.header.password, 'río piedra', seal.header.id)).toEqual(seal.dataKey);
  }, 20_000);
});
