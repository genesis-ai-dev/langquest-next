// i18n-ignore-file: cryptography; no words shown to people.
import { x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { scryptSha256, type NativeMix } from './scryptModel';

/**
 * A backup's cryptography on a phone (docs/backups.md): core's `BackupCrypto`, written here
 * because core and sync take a platform's crypto as an argument (decisions.md 104). X25519 is
 * `@noble/curves`, SHA-256 and HKDF `@noble/hashes`, ML-KEM-768 `@noble/post-quantum`,
 * as nearby sync's are (nearbyCryptoModel.ts), and scrypt scryptModel.ts. AES-GCM is passed in: a phone seals gigabytes of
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

/**
 * `rest`: awaited every few moments of scrypt, which takes seconds, with how far it is (0 to 1). It
 * must give JavaScript to other work, so the app draws and hears the folder picker meanwhile.
 * `native`: the build's own mixing and the cost a new backup gets with it (backupPhone.native.ts);
 * without it, JavaScript mixes and core's own cost stands.
 */
export function backupCryptoOf(
  random: Random, aes: BackupAes, rest: (done: number) => Promise<void>, native: { mix: NativeMix; cost: { n: number; r: number; p: number } } | null = null
) {
  return {
    ...(native ? { passwordCost: native.cost } : {}),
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
    scrypt: (password: Uint8Array, salt: Uint8Array, o: { n: number; r: number; p: number; dkLen: number }) => scryptSha256(password, salt, o, rest, Date.now, native?.mix)
  };
}
