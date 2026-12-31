import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, decapsulate as kemDecapsulate, diffieHellman, encapsulate as kemEncapsulate, hkdfSync, randomBytes as nodeRandom, scrypt as nodeScrypt } from 'node:crypto';
import type { BackupCrypto, BackupServerKey, BackupServerSecret } from '@langquest-next/core/backup';
import { base64urlEncode } from '@langquest-next/core/nearby';

/**
 * `BackupCrypto` under `node:crypto`, for tests and for the server's job (`server/backupCrypto.ts`
 * holds the job's own copy, since a job does not import testing). Given a name, its random
 * bytes repeat from run to run; Node draws ML-KEM's own randomness, so a server wrap differs.
 */
const X25519_PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const bytesOf = (b: Buffer | ArrayBuffer) => new Uint8Array(b as ArrayBuffer);
const x25519Key = (secret: Uint8Array) => createPrivateKey({ key: Buffer.concat([X25519_PKCS8, secret]), format: 'der', type: 'pkcs8' });
const x25519PublicOf = (secret: Uint8Array) => bytesOf(Buffer.from(createPublicKey(x25519Key(secret)).export({ format: 'jwk' }).x!, 'base64url'));
const mlkemKeyOf = (seed: Uint8Array) => createPrivateKey({ key: Buffer.from(seed), format: 'raw-seed', asymmetricKeyType: 'ml-kem-768' });

export function nodeBackupCrypto(name?: string): BackupCrypto {
  let drawn = 0;
  const randomBytes = (size: number) => {
    if (name === undefined) return bytesOf(nodeRandom(size));
    const out = new Uint8Array(size);
    for (let at = 0; at < size; at += 32) out.set(createHash('sha256').update(`backup:${name}:${drawn++}`).digest().subarray(0, Math.min(32, size - at)), at);
    return out;
  };
  return {
    randomBytes,
    sha256: (bytes) => bytesOf(createHash('sha256').update(bytes).digest()),
    hkdfSha256: (ikm, salt, info, length) => bytesOf(hkdfSync('sha256', ikm, salt, info, length)),
    x25519Pair: () => {
      const secret = randomBytes(32);
      return { secret, public: x25519PublicOf(secret) };
    },
    x25519: (secret, theirs) => bytesOf(diffieHellman({
      privateKey: x25519Key(secret),
      publicKey: createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x: base64urlEncode(theirs) }, format: 'jwk' })
    })),
    mlkemEncapsulate: (publicKey) => {
      const sent = kemEncapsulate(createPublicKey({ key: Buffer.from(publicKey), format: 'raw-public', asymmetricKeyType: 'ml-kem-768' }));
      return { cipherText: bytesOf(sent.ciphertext), sharedSecret: bytesOf(sent.sharedKey) };
    },
    mlkemDecapsulate: (cipherText, seed) => bytesOf(kemDecapsulate(mlkemKeyOf(seed), Buffer.from(cipherText))),
    aesGcmSeal: async (key, nonce, plain, aad) => {
      const c = createCipheriv('aes-256-gcm', key, nonce);
      c.setAAD(aad);
      return bytesOf(Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]));
    },
    aesGcmOpen: async (key, nonce, sealed, aad) => {
      if (sealed.length < 16) return null;
      try {
        const d = createDecipheriv('aes-256-gcm', key, nonce);
        d.setAAD(aad);
        d.setAuthTag(sealed.subarray(sealed.length - 16));
        return bytesOf(Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]));
      } catch {
        return null;
      }
    },
    scrypt: (password, salt, o) => new Promise((resolve, reject) => {
      nodeScrypt(password, salt, o.dkLen, { N: o.n, r: o.r, p: o.p, maxmem: 256 * o.n * o.r + 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(bytesOf(key))));
    })
  };
}

/** A server backup key pair from a name: the same name, the same key. */
export function backupKeyPair(name: string, kid = 'b1'): { key: BackupServerKey; secret: BackupServerSecret } {
  const seed = (label: string, size: number) => {
    const out = new Uint8Array(size);
    for (let at = 0, i = 0; at < size; at += 32, i++) out.set(createHash('sha256').update(`${label}:${name}:${i}`).digest().subarray(0, Math.min(32, size - at)), at);
    return out;
  };
  const x = seed('x25519', 32);
  const kem = seed('mlkem', 64);
  const ek = bytesOf(createPublicKey(mlkemKeyOf(kem)).export({ format: 'raw-public' }));
  return { key: { kid, x25519: x25519PublicOf(x), mlkem: ek }, secret: { kid, x25519: x, mlkem: kem } };
}

/** The scrypt cost tests use: the format's floor, so a wrap takes a millisecond. */
export const TEST_SCRYPT = { n: 2 ** 10, r: 8, p: 1 } as const;
