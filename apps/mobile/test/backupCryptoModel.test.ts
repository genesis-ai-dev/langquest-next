import { randomBytes } from 'node:crypto';
import { gcm } from '@noble/ciphers/aes';
import {
  newBackupId, newDataKey, openChunk, openPasswordWrap, openServerWrap, pieceIdOf, sealChunk, wrapForPassword, wrapForServer
} from '@langquest-next/core/backup';
import { backupKeyPair, nodeBackupCrypto, TEST_SCRYPT } from '../../../packages/sync/src/testing/backupCrypto';
import { backupCryptoOf, type BackupAes } from '../src/backup/backupCryptoModel';

/**
 * The phone's backup cryptography (src/backup/backupCryptoModel.ts) against Node's, which the
 * server's job uses: a wrap or a chunk one makes the other opens, so a backup a phone saves opens
 * in the web app's job and on another phone. AES-GCM here is noble's; on a phone it is
 * expo-crypto's native one, which the real-phone test checks (docs/backups.md).
 */

const nobleAes: BackupAes = {
  seal: async (key, nonce, plain, aad) => gcm(key, nonce, aad).encrypt(plain),
  open: async (key, nonce, sealed, aad) => {
    try { return gcm(key, nonce, aad).decrypt(sealed); } catch { return null; }
  }
};
const phone = backupCryptoOf((n) => new Uint8Array(randomBytes(n)), nobleAes, async () => undefined);
const node = nodeBackupCrypto();

describe('a phone\'s backup crypto', () => {
  it('seals for the server as the job opens it, both ways', async () => {
    const { key, secret } = backupKeyPair('phone-test');
    const id = newBackupId(phone);
    const dataKey = newDataKey(phone);
    expect(await openServerWrap(node, await wrapForServer(phone, dataKey, key, id), [secret], id)).toEqual(dataKey);
    expect(await openServerWrap(phone, await wrapForServer(node, dataKey, key, id), [secret], id)).toEqual(dataKey);
  });

  it('wraps for the password as Node opens it, and refuses a wrong one', async () => {
    const id = newBackupId(phone);
    const dataKey = newDataKey(phone);
    const wrap = await wrapForPassword(phone, dataKey, 'río piedra', id, TEST_SCRYPT);
    expect(await openPasswordWrap(node, wrap, 'río piedra', id)).toEqual(dataKey);
    // Typed with a combining accent, the same password: both sides take it in NFC.
    expect(await openPasswordWrap(phone, wrap, 'ri\u0301o piedra', id)).toEqual(dataKey);
    expect(await openPasswordWrap(phone, wrap, 'rio piedra', id)).toBeNull();
  });

  it('gives a new backup the stronger cost where the build mixes in native code, which a build without it opens', async () => {
    const asked: number[] = [];
    // One that fails is mixed in JavaScript: the key is the same.
    const native = backupCryptoOf((n) => new Uint8Array(randomBytes(n)), nobleAes, async () => undefined, { mix: async (block) => { asked.push(block.length); throw new Error('scrypt: no memory'); }, cost: { n: 1024, r: 8, p: 3 } });
    const dataKey = new Uint8Array(randomBytes(32));
    const wrap = await wrapForPassword(native, dataKey, 'río piedra', 'id');
    expect(wrap).toMatchObject({ n: 1024, r: 8, p: 3 });
    expect(asked).toEqual([1024]);
    expect(await openPasswordWrap(phone, wrap, 'río piedra', 'id')).toEqual(dataKey);
    expect(await wrapForPassword(phone, dataKey, 'x', 'id')).toMatchObject({ n: 2 ** 15, r: 8, p: 1 });
  });

  it('seals a chunk the same bytes Node does, and names a piece the same', async () => {
    const key = new Uint8Array(32).map((_, i) => i);
    const plain = new TextEncoder().encode('one chunk of a recording');
    const sealed = await sealChunk(phone, key, 'abc', 3, true, plain);
    expect(sealed).toEqual(await sealChunk(node, key, 'abc', 3, true, plain));
    expect(await openChunk(node, key, 'abc', 3, true, sealed)).toEqual(plain);
    expect(await openChunk(phone, key, 'abc', 4, true, sealed)).toBeNull();
    expect(await pieceIdOf(phone, key, 'a'.repeat(64))).toBe(await pieceIdOf(node, key, 'a'.repeat(64)));
  });
});
