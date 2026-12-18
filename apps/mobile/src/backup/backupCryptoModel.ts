// i18n-ignore-file: cryptography; no words shown to people.
import { x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { scryptAsync } from '@noble/hashes/scrypt';
import { sha256 } from '@noble/hashes/sha2';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';

/**
 * A backup's cryptography on a phone (docs/backups.md): core's `BackupCrypto`, written here
 * because core and sync take a platform's crypto as an argument (decisions.md 104). X25519 is
 * `@noble/curves`, SHA-256, HKDF and scrypt `@noble/hashes`, ML-KEM-768 `@noble/post-quantum`,
 * as nearby sync's are (nearbyCryptoModel.ts). AES-GCM is passed in: a phone seals gigabytes of
 * audio, which JavaScript AES is far too slow for, so backupPhone.native.ts gives expo-crypto's
 * native one and the tests give noble's. Pure, with randomness passed in. Nothing here keeps,
 * logs or sends a key.
 *
 * Shaped as `BackupCrypto` without importing it: only a phone's own files import the backup
 * entries, and they type this as that.
 */

type Random = (size: number) => Uint8Array;

export interface BackupAes {
  /** Ciphertext then the 16-byte tag. */
  seal(key: Uint8Array, nonce: Uint8Array, plain: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
  /** Null when the tag does not check. */
  open(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array, aad: Uint8Array): Promise<Uint8Array | null>;
}

export function backupCryptoOf(random: Random, aes: BackupAes) {
  return {
    randomBytes: random,
    sha256: (bytes: Uint8Array) => sha256(bytes),
    hkdfSha256: (ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number) => hkdf(sha256, ikm, salt, info, length),
    x25519Pair: () => {
      const secret = random(32);
      return { secret, public: x25519.getPublicKey(secret) };
    },
    x25519: (secret: Uint8Array, theirs: Uint8Array) => x25519.getSharedSecret(secret, theirs),
    mlkemEncapsulate: (publicKey: Uint8Array) => {
      const { cipherText, sharedSecret } = ml_kem768.encapsulate(publicKey, random(32));
      return { cipherText, sharedSecret };
    },
    mlkemDecapsulate: (cipherText: Uint8Array, seed: Uint8Array) => ml_kem768.decapsulate(cipherText, ml_kem768.keygen(seed).secretKey),
    aesGcmSeal: aes.seal,
    aesGcmOpen: aes.open,
    // Yields only to promises (noble's nextTick), never to a timer, so JavaScript stays busy until it is done: the Backup
    // sheet's moving bar runs on the native side, and a save starts it while the native folder picker is open (startSeal).
    scrypt: (password: Uint8Array, salt: Uint8Array, o: { n: number; r: number; p: number; dkLen: number }) =>
      scryptAsync(password, salt, { N: o.n, r: o.r, p: o.p, dkLen: o.dkLen, asyncTick: 20, maxmem: 128 * o.n * o.r * o.p + 1024 * 1024 })
  };
}
