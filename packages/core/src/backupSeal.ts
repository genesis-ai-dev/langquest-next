import { BACKUP_MLKEM_CT_BYTES, BACKUP_MLKEM_EK_BYTES, BACKUP_TAG_BYTES, chunkCountOf, chunkOf, type BackupPasswordWrap, type BackupServerWrap } from './backupFormat';
import { base64urlDecode, base64urlEncode, bytesToHex, concatBytes, utf8Encode } from './nearbySigning';

/**
 * The seal on a backup (docs/backups.md, the decision of 2026-12-18 on how backups are sealed).
 * A random 256-bit data key seals every piece with AES-256-GCM, in 1 MiB chunks whose number,
 * piece and place at the end are bound into each, so pieces cannot be reordered, swapped or cut
 * short unnoticed. The data key is wrapped twice: for the server's backup key with
 * X25519MLKEM768, and for the person's password through scrypt.
 *
 * Crypto comes in as arguments, as nearby's does: core imports no library (invariant 8). The
 * phone passes native AES-GCM (expo-crypto) and noble's curves, ML-KEM and scrypt; the server's
 * job passes Node's own.
 */
export interface BackupCrypto {
  randomBytes(size: number): Uint8Array;
  sha256(bytes: Uint8Array): Uint8Array | Promise<Uint8Array>;
  hkdfSha256(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Uint8Array | Promise<Uint8Array>;
  x25519Pair(): { secret: Uint8Array; public: Uint8Array } | Promise<{ secret: Uint8Array; public: Uint8Array }>;
  x25519(secret: Uint8Array, theirs: Uint8Array): Uint8Array | Promise<Uint8Array>;
  mlkemEncapsulate(publicKey: Uint8Array): { cipherText: Uint8Array; sharedSecret: Uint8Array } | Promise<{ cipherText: Uint8Array; sharedSecret: Uint8Array }>;
  /** Decapsulates under the key a 64-byte seed makes (FIPS 203 `d || z`). */
  mlkemDecapsulate(cipherText: Uint8Array, seed: Uint8Array): Uint8Array | Promise<Uint8Array>;
  /** Ciphertext then the 16-byte tag. */
  aesGcmSeal(key: Uint8Array, nonce: Uint8Array, plain: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
  /** Null when the tag does not check. */
  aesGcmOpen(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array, aad: Uint8Array): Promise<Uint8Array | null>;
  scrypt(password: Uint8Array, salt: Uint8Array, o: { n: number; r: number; p: number; dkLen: number }): Promise<Uint8Array>;
  /** What this platform's scrypt can afford for a new backup; `BACKUP_SCRYPT` when it does not say. */
  passwordCost?: BackupScryptCost;
}

export interface BackupScryptCost { n: number; r: number; p: number }

/** One public half of the server's backup key, as `EXPO_PUBLIC_BACKUP_KEYS` lists it. */
export interface BackupServerKey {
  kid: string;
  x25519: Uint8Array;
  mlkem: Uint8Array;
}

/** One private half, as the server's secret `BACKUP_SERVER_KEYS` lists it. */
export interface BackupServerSecret {
  kid: string;
  x25519: Uint8Array;
  /** The ML-KEM-768 seed (64 bytes). */
  mlkem: Uint8Array;
}

const LABELS = {
  pieceId: 'lq-backup-piece-id-v1\n',
  pieceKey: 'lq-backup-piece-key-v1\n',
  chunk: 'lq-backup-chunk-v1\n',
  wrap: 'lq-backup-wrap-v1\n',
  serverSalt: 'lq-backup-server-salt-v1\n',
  serverKey: 'lq-backup-wrap-server-x25519mlkem768-v1\n'
} as const;

const ZERO_NONCE = new Uint8Array(12);
const KID = /^[A-Za-z0-9_-]{1,64}$/;
/** The scrypt cost of a phone that mixes in JavaScript: 32 MiB, and seconds on Hermes. Each file says its own, so a later build can change it. */
export const BACKUP_SCRYPT = { n: 2 ** 15, r: 8, p: 1 } as const;
/**
 * And of one that mixes in native code: the same 32 MiB three times over, one of the settings OWASP's
 * Password Storage Cheat Sheet gives as equal to its main one (N=2^17, p=1), which takes 128 MiB, more
 * than a cheap phone can spare. Within `BACKUP_SCRYPT_LIMITS`, so a build with no native code opens it too, slower.
 */
export const BACKUP_SCRYPT_NATIVE = { n: 2 ** 15, r: 8, p: 3 } as const;

function keyList<T>(text: string | undefined, size: number, make: (kid: string, bytes: Uint8Array) => T): T[] {
  const out: T[] = [];
  const kids = new Set<string>();
  for (const entry of (text ?? '').split(',').map((e) => e.trim()).filter((e) => e !== '')) {
    const at = entry.indexOf(':');
    const kid = entry.slice(0, at);
    const bytes = at > 0 ? base64urlDecode(entry.slice(at + 1)) : null;
    // One bad or repeated entry empties the list, as the nearby keys' does: a half-read list would seal to a key nobody meant.
    if (!KID.test(kid) || kids.has(kid) || bytes === null || bytes.length !== size) return [];
    kids.add(kid);
    out.push(make(kid, bytes));
  }
  return out;
}

/** `kid:base64url(x25519 public || ML-KEM-768 encapsulation key)`, comma-separated, newest last. */
export function parseBackupKeys(text: string | undefined): BackupServerKey[] {
  return keyList(text, 32 + BACKUP_MLKEM_EK_BYTES, (kid, b) => ({ kid, x25519: b.slice(0, 32), mlkem: b.slice(32) }));
}

/** `kid:base64url(x25519 secret || ML-KEM-768 seed)`, comma-separated. A retired key stays while backups made under it may exist. */
export function parseBackupSecrets(text: string | undefined): BackupServerSecret[] {
  return keyList(text, 32 + 64, (kid, b) => ({ kid, x25519: b.slice(0, 32), mlkem: b.slice(32) }));
}

export const backupKeyText = (k: BackupServerKey) => `${k.kid}:${base64urlEncode(concatBytes(k.x25519, k.mlkem))}`;
export const backupSecretText = (k: BackupServerSecret) => `${k.kid}:${base64urlEncode(concatBytes(k.x25519, k.mlkem))}`;

export const newBackupId = (crypto: Pick<BackupCrypto, 'randomBytes'>) => bytesToHex(crypto.randomBytes(16));
export const newDataKey = (crypto: Pick<BackupCrypto, 'randomBytes'>) => crypto.randomBytes(32);

const wrapAad = (backupId: string) => utf8Encode(`${LABELS.wrap}${backupId}`);

async function serverKek(crypto: BackupCrypto, kemSecret: Uint8Array, xSecret: Uint8Array, ct: Uint8Array, eph: Uint8Array, serverX: Uint8Array, kid: string, backupId: string): Promise<Uint8Array> {
  // The salt binds the transcript (the ciphertext, both X25519 halves), as X-Wing does; ML-KEM binds its own key.
  const salt = await crypto.sha256(concatBytes(utf8Encode(LABELS.serverSalt), ct, eph, serverX));
  return crypto.hkdfSha256(concatBytes(kemSecret, xSecret), salt, utf8Encode(`${LABELS.serverKey}${kid}\n${backupId}`), 32);
}

/** The data key, wrapped for the server's backup key. Only a job that holds the private half opens it. */
export async function wrapForServer(crypto: BackupCrypto, dataKey: Uint8Array, key: BackupServerKey, backupId: string): Promise<BackupServerWrap> {
  const eph = await crypto.x25519Pair();
  const xSecret = await crypto.x25519(eph.secret, key.x25519);
  const { cipherText, sharedSecret } = await crypto.mlkemEncapsulate(key.mlkem);
  const kek = await serverKek(crypto, sharedSecret, xSecret, cipherText, eph.public, key.x25519, key.kid, backupId);
  const sealed = await crypto.aesGcmSeal(kek, ZERO_NONCE, dataKey, wrapAad(backupId));
  return { kid: key.kid, eph: base64urlEncode(eph.public), ct: base64urlEncode(cipherText), sealed: base64urlEncode(sealed) };
}

/** The data key from the server's wrap, or null: no secret for its key id, or a wrap that does not open. */
export async function openServerWrap(crypto: BackupCrypto, wrap: BackupServerWrap, secrets: readonly BackupServerSecret[], backupId: string): Promise<Uint8Array | null> {
  const secret = secrets.find((s) => s.kid === wrap.kid);
  const eph = base64urlDecode(wrap.eph);
  const ct = base64urlDecode(wrap.ct);
  const sealed = base64urlDecode(wrap.sealed);
  if (!secret || !eph || !ct || ct.length !== BACKUP_MLKEM_CT_BYTES || !sealed) return null;
  try {
    const xSecret = await crypto.x25519(secret.x25519, eph);
    const kemSecret = await crypto.mlkemDecapsulate(ct, secret.mlkem);
    // The phone sealed to the public half of this secret, which the X25519 secret gives back.
    const serverX = await crypto.x25519(secret.x25519, BASEPOINT);
    const kek = await serverKek(crypto, kemSecret, xSecret, ct, eph, serverX, wrap.kid, backupId);
    return await crypto.aesGcmOpen(kek, ZERO_NONCE, sealed, wrapAad(backupId));
  } catch {
    return null;
  }
}

/** X25519's base point (RFC 7748): a secret times it is its public key. */
const BASEPOINT = Uint8Array.of(9, ...new Array<number>(31).fill(0));

const passwordBytes = (password: string) => utf8Encode(password.normalize('NFC'));

/** The data key, wrapped under the person's password. scrypt's cost is in the wrap, so a later build can raise it. */
export async function wrapForPassword(
  crypto: BackupCrypto, dataKey: Uint8Array, password: string, backupId: string, cost: BackupScryptCost = crypto.passwordCost ?? BACKUP_SCRYPT
): Promise<BackupPasswordWrap> {
  const salt = crypto.randomBytes(16);
  const kek = await crypto.scrypt(passwordBytes(password), salt, { ...cost, dkLen: 32 });
  const sealed = await crypto.aesGcmSeal(kek, ZERO_NONCE, dataKey, wrapAad(backupId));
  return { kdf: 'scrypt', n: cost.n, r: cost.r, p: cost.p, salt: base64urlEncode(salt), sealed: base64urlEncode(sealed) };
}

/** The data key, or null for a wrong password. */
export async function openPasswordWrap(crypto: BackupCrypto, wrap: BackupPasswordWrap, password: string, backupId: string): Promise<Uint8Array | null> {
  const salt = base64urlDecode(wrap.salt);
  const sealed = base64urlDecode(wrap.sealed);
  if (!salt || !sealed) return null;
  const kek = await crypto.scrypt(passwordBytes(password), salt, { n: wrap.n, r: wrap.r, p: wrap.p, dkLen: 32 });
  return crypto.aesGcmOpen(kek, ZERO_NONCE, sealed, wrapAad(backupId));
}

/**
 * A piece's id, from the data key and what it holds (a recording's hash, an events piece's
 * hash). The same piece keeps its name in a folder from one update to the next, and the
 * name says nothing about the piece to anyone without the key.
 */
export async function pieceIdOf(crypto: BackupCrypto, dataKey: Uint8Array, contentHash: string): Promise<string> {
  return bytesToHex(await crypto.hkdfSha256(dataKey, new Uint8Array(0), utf8Encode(`${LABELS.pieceId}${contentHash}`), 16));
}

/** Each piece has a key of its own, so a chunk's nonce need only count. */
export async function pieceKeyOf(crypto: BackupCrypto, dataKey: Uint8Array, pieceId: string): Promise<Uint8Array> {
  return crypto.hkdfSha256(dataKey, new Uint8Array(0), utf8Encode(`${LABELS.pieceKey}${pieceId}`), 32);
}

function chunkNonce(i: number): Uint8Array {
  const nonce = new Uint8Array(12);
  nonce[8] = (i >>> 24) & 0xff;
  nonce[9] = (i >>> 16) & 0xff;
  nonce[10] = (i >>> 8) & 0xff;
  nonce[11] = i & 0xff;
  return nonce;
}

const chunkAad = (pieceId: string, i: number, last: boolean) => utf8Encode(`${LABELS.chunk}${pieceId}\n${i}\n${last ? 1 : 0}`);

export function sealChunk(crypto: BackupCrypto, pieceKey: Uint8Array, pieceId: string, i: number, last: boolean, plain: Uint8Array): Promise<Uint8Array> {
  return crypto.aesGcmSeal(pieceKey, chunkNonce(i), plain, chunkAad(pieceId, i, last));
}

/** Null when the chunk was changed, moved, or is not where the piece ends but says it is (or the other way). */
export function openChunk(crypto: BackupCrypto, pieceKey: Uint8Array, pieceId: string, i: number, last: boolean, sealed: Uint8Array): Promise<Uint8Array | null> {
  if (sealed.length < BACKUP_TAG_BYTES) return Promise.resolve(null);
  return crypto.aesGcmOpen(pieceKey, chunkNonce(i), sealed, chunkAad(pieceId, i, last));
}

/** A whole piece small enough for memory (an events piece, the index), sealed. */
export async function sealPiece(crypto: BackupCrypto, dataKey: Uint8Array, pieceId: string, plain: Uint8Array): Promise<Uint8Array> {
  const key = await pieceKeyOf(crypto, dataKey, pieceId);
  const parts: Uint8Array[] = [];
  for (let i = 0; i < chunkCountOf(plain.length); i++) {
    const c = chunkOf(plain.length, i);
    parts.push(await sealChunk(crypto, key, pieceId, i, c.last, plain.subarray(c.plainAt, c.plainAt + c.plain)));
  }
  return concatBytes(...parts);
}

/** A whole sealed piece, opened, or null if any chunk fails or it is not the size the index says. */
export async function openPiece(crypto: BackupCrypto, dataKey: Uint8Array, pieceId: string, sealed: Uint8Array, size: number): Promise<Uint8Array | null> {
  const key = await pieceKeyOf(crypto, dataKey, pieceId);
  const out = new Uint8Array(size);
  for (let i = 0; i < chunkCountOf(size); i++) {
    const c = chunkOf(size, i);
    const end = c.sealedAt + c.plain + BACKUP_TAG_BYTES;
    if (end > sealed.length) return null;
    const plain = await openChunk(crypto, key, pieceId, i, c.last, sealed.subarray(c.sealedAt, end));
    if (!plain || plain.length !== c.plain) return null;
    out.set(plain, c.plainAt);
  }
  return out;
}
