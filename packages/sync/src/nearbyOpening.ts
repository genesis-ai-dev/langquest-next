import {
  base64urlDecode, base64urlEncode, bytesToHex, concatBytes, MLKEM768_CT_BYTES, MLKEM768_EK_BYTES, NEARBY_OPENING_I_BYTES, NEARBY_OPENING_R_BYTES, openingMaskInfo, openingTagInputI, openingTagInputR, transcriptInput, utf8Encode
} from '@langquest-next/core/nearby';
import type { NearbyCrypto } from './nearbyLink';

/**
 * The keys and first bytes of a channel (docs/nearby-sync-plan.md 5.12, Session keys).
 * Nothing readable goes out until the other side proves it holds `kSess`. The opening is
 * X25519MLKEM768 on every link, a QR link's too: raw bytes with no type or version, and every
 * byte looks random. Its form is frozen for the life of the app: a phone that cannot open it
 * never reaches Hello (docs/decisions/2026-12-10-nearby-opens-only-with-x25519mlkem768.md).
 * Nothing here keeps, logs or sends a private key.
 */

export type NearbyCryptoLike = Pick<NearbyCrypto, 'sha256' | 'hmacSha256' | 'hkdfSha256' | 'x25519Pair' | 'x25519' | 'mlkem768' | 'randomBytes'>;

const NONE = new Uint8Array(0);
const NONCE_BYTES = 32;
const EPH_BYTES = 32;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const KEM_SS_BYTES = 32;
const SHARE_I_BYTES = MLKEM768_EK_BYTES + EPH_BYTES;
const SHARE_R_BYTES = MLKEM768_CT_BYTES + EPH_BYTES;

const xor = (a: Uint8Array, b: Uint8Array) => a.map((x, i) => x ^ b[i]!);
/** The whole length, whatever differs first, so that a stranger cannot read a tag off how long a check took. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/** What one generation of a language's discovery key gives. */
export interface NearbyChannelKeys {
  kFind: Uint8Array;
  kSess: Uint8Array;
}

export function channelKeysOf(crypto: Pick<NearbyCrypto, 'hkdfSha256'>, discoveryKey: Uint8Array): NearbyChannelKeys {
  return {
    kFind: crypto.hkdfSha256(discoveryKey, NONE, 'lq-nearby-find-v1', KEY_BYTES),
    kSess: crypto.hkdfSha256(discoveryKey, NONE, 'lq-nearby-sess-v1', KEY_BYTES)
  };
}

/** On a QR link the salt is the fixed bytes `qr`, and `kSess` comes from the code's secret (phase 6). */
export const QR_SALT = utf8Encode('qr');

/** On a QR start, `kSess` comes from the code's 16-byte secret (docs/nearby-sync-plan.md 5.12, Session keys). */
export const qrSessionKeyOf = (crypto: Pick<NearbyCrypto, 'hkdfSha256'>, secret: Uint8Array): Uint8Array => crypto.hkdfSha256(secret, NONE, 'lq-nearby-qr-v1', KEY_BYTES);

/** Bytes of the pin a QR code holds on the inviter's opening. */
export const QR_PIN_BYTES = 16;

/** An X25519 key and nonce drawn before an opening is made. */
export interface NearbyDrawn {
  nonce: Uint8Array;
  eph: { secret: Uint8Array; public: Uint8Array };
}

/**
 * The inviter's X25519 key and nonce, drawn before its QR code is shown, so the code can hold a pin
 * on the reply it will send (section 14.1, 3). Used for one opening only. Its ML-KEM-768 ciphertext
 * cannot be drawn ahead, since it is made to the newcomer's key; the pin does not need it, because
 * the session keys take the X25519 secret too, which only the inviter can work out.
 */
export function drawOpening(crypto: Pick<NearbyCrypto, 'x25519Pair' | 'randomBytes'>): NearbyDrawn {
  return { nonce: crypto.randomBytes(NONCE_BYTES), eph: crypto.x25519Pair() };
}

/** The pin: the first 16 bytes of SHA-256(eph_r || nonce_r). The newcomer refuses any opening that does not match it, so a rogue group cannot pose as the inviter. */
export const openingPinOf = (crypto: Pick<NearbyCrypto, 'sha256'>, eph: Uint8Array, nonce: Uint8Array): Uint8Array => crypto.sha256(concatBytes(eph, nonce)).slice(0, QR_PIN_BYTES);

/** `kOpen`, which keys the opening's masks and tags. */
export const openingKeyOf = (crypto: Pick<NearbyCrypto, 'hkdfSha256'>, kSess: Uint8Array): Uint8Array => crypto.hkdfSha256(kSess, NONE, 'lq-nearby-open-x25519mlkem768-v1', KEY_BYTES);
const tag = (crypto: NearbyCryptoLike, kOpen: Uint8Array, input: Uint8Array) => crypto.hmacSha256(kOpen, input).slice(0, TAG_BYTES);
/** The mask on a share: HKDF-SHA256 under `kOpen`, of the share's length (`openingMaskInfo`). */
const mask = (crypto: NearbyCryptoLike, kOpen: Uint8Array, role: 'i' | 'r', salt: Uint8Array, length: number, ...nonces: Uint8Array[]) =>
  crypto.hkdfSha256(kOpen, NONE, openingMaskInfo(role, salt, ...nonces), length);

/** What `i` keeps of its opening. `secret` and `kemSecret` (the decapsulation key) are not sent. */
export interface NearbyOpeningI {
  bytes: Uint8Array;
  nonce: Uint8Array;
  secret: Uint8Array;
  eph: Uint8Array;
  /** Encapsulation key || X25519 public: the X25519MLKEM768 client share. */
  share: Uint8Array;
  ek: Uint8Array;
  kemSecret: Uint8Array;
}

/** What `r` keeps of its reply. `secret` and `kemShared` (the ML-KEM shared secret) are not sent. */
export interface NearbyOpeningR {
  bytes: Uint8Array;
  nonce: Uint8Array;
  secret: Uint8Array;
  eph: Uint8Array;
  /** Ciphertext || X25519 public: the X25519MLKEM768 server share. */
  share: Uint8Array;
  cipherText: Uint8Array;
  kemShared: Uint8Array;
}

/** `i`'s opening as `r` read it. */
export interface NearbySeenI {
  nonce: Uint8Array;
  eph: Uint8Array;
  share: Uint8Array;
  ek: Uint8Array;
}

/** `r`'s reply as `i` read it. */
export interface NearbySeenR {
  nonce: Uint8Array;
  eph: Uint8Array;
  share: Uint8Array;
  cipherText: Uint8Array;
}

/** `i`'s opening: an ML-KEM-768 encapsulation key, then its X25519 public key, masked. Each is drawn here. */
export function makeOpeningI(crypto: NearbyCryptoLike, kOpen: Uint8Array, salt: Uint8Array): NearbyOpeningI {
  const nonce = crypto.randomBytes(NONCE_BYTES);
  const eph = crypto.x25519Pair();
  const kem = crypto.mlkem768.pair();
  if (eph.public.length !== EPH_BYTES || kem.public.length !== MLKEM768_EK_BYTES) throw new Error('X25519MLKEM768 share is the wrong length.');
  const share = concatBytes(kem.public, eph.public);
  const masked = xor(share, mask(crypto, kOpen, 'i', salt, share.length, nonce));
  const bytes = concatBytes(nonce, masked, tag(crypto, kOpen, openingTagInputI(salt, nonce, masked)));
  if (bytes.length !== NEARBY_OPENING_I_BYTES) throw new Error('X25519MLKEM768 opening is the wrong length.');
  return { bytes, nonce, secret: eph.secret, eph: eph.public, share, ek: kem.public, kemSecret: kem.secret };
}

/** `i`'s opening as `r` reads it: the HMAC before anything else. Null with no difference between a wrong key and random bytes. */
export function checkOpeningI(crypto: NearbyCryptoLike, kOpen: Uint8Array, salt: Uint8Array, bytes: Uint8Array): NearbySeenI | null {
  if (bytes.length !== NEARBY_OPENING_I_BYTES) return null;
  const nonce = bytes.slice(0, NONCE_BYTES);
  const masked = bytes.slice(NONCE_BYTES, NONCE_BYTES + SHARE_I_BYTES);
  if (!sameBytes(bytes.slice(NONCE_BYTES + SHARE_I_BYTES), tag(crypto, kOpen, openingTagInputI(salt, nonce, masked)))) return null;
  const share = xor(masked, mask(crypto, kOpen, 'i', salt, masked.length, nonce));
  return { nonce, eph: share.slice(MLKEM768_EK_BYTES), share, ek: share.slice(0, MLKEM768_EK_BYTES) };
}

/**
 * `r`'s reply, bound to `i`'s whole opening so that a recorded reply cannot be reused: a ciphertext to `ek`,
 * with 32 coins from `randomBytes`, then its X25519 public key, masked. A QR link's inviter passes the key and
 * nonce its code pinned. Throws on an encapsulation key FIPS 203 refuses.
 */
export function makeOpeningR(crypto: NearbyCryptoLike, kOpen: Uint8Array, salt: Uint8Array, openingI: Uint8Array, ek: Uint8Array, drawn?: NearbyDrawn): NearbyOpeningR {
  if (ek.length !== MLKEM768_EK_BYTES) throw new Error('ML-KEM-768 encapsulation key is 1184 bytes.');
  const nonceI = openingI.slice(0, NONCE_BYTES);
  const nonce = drawn?.nonce ?? crypto.randomBytes(NONCE_BYTES);
  const eph = drawn?.eph ?? crypto.x25519Pair();
  const enc = crypto.mlkem768.encapsulate(ek, crypto.randomBytes(KEM_SS_BYTES));
  if (eph.public.length !== EPH_BYTES || enc.cipherText.length !== MLKEM768_CT_BYTES || enc.sharedSecret.length !== KEM_SS_BYTES) throw new Error('X25519MLKEM768 reply is the wrong length.');
  const share = concatBytes(enc.cipherText, eph.public);
  const masked = xor(share, mask(crypto, kOpen, 'r', salt, share.length, nonceI, nonce));
  const bytes = concatBytes(nonce, masked, tag(crypto, kOpen, openingTagInputR(salt, openingI, nonce, masked)));
  if (bytes.length !== NEARBY_OPENING_R_BYTES) throw new Error('X25519MLKEM768 reply is the wrong length.');
  return { bytes, nonce, secret: eph.secret, eph: eph.public, share, cipherText: enc.cipherText, kemShared: enc.sharedSecret };
}

export function checkOpeningR(crypto: NearbyCryptoLike, kOpen: Uint8Array, salt: Uint8Array, openingI: Uint8Array, bytes: Uint8Array): NearbySeenR | null {
  if (bytes.length !== NEARBY_OPENING_R_BYTES) return null;
  const nonceI = openingI.slice(0, NONCE_BYTES);
  const nonce = bytes.slice(0, NONCE_BYTES);
  const masked = bytes.slice(NONCE_BYTES, NONCE_BYTES + SHARE_R_BYTES);
  if (!sameBytes(bytes.slice(NONCE_BYTES + SHARE_R_BYTES), tag(crypto, kOpen, openingTagInputR(salt, openingI, nonce, masked)))) return null;
  const share = xor(masked, mask(crypto, kOpen, 'r', salt, masked.length, nonceI, nonce));
  return { nonce, eph: share.slice(MLKEM768_CT_BYTES), share, cipherText: share.slice(0, MLKEM768_CT_BYTES) };
}

export interface NearbySessionKeys {
  /** Lowercase hex of the transcript hash, which the session proof signs. */
  th: string;
  first: { iToR: Uint8Array; rToI: Uint8Array };
  wifi: { iToR: Uint8Array; rToI: Uint8Array };
}

/** `i`'s keys: it decapsulates `r`'s ciphertext. Null where `sessionKeysFrom` says, or on a ciphertext ML-KEM will not take. */
export function sessionKeysOfI(crypto: NearbyCryptoLike, kSess: Uint8Array, mine: NearbyOpeningI, theirs: NearbySeenR): NearbySessionKeys | null {
  if (theirs.cipherText.length !== MLKEM768_CT_BYTES) return null;
  let kem: Uint8Array;
  try {
    kem = crypto.mlkem768.decapsulate(theirs.cipherText, mine.kemSecret);
  } catch {
    return null;
  }
  return sessionKeysFrom(crypto, kSess, kem, mine.secret, theirs.eph, { shareI: mine.share, shareR: theirs.share, nonceI: mine.nonce, nonceR: theirs.nonce });
}

/** `r`'s keys, from the ML-KEM shared secret its encapsulation gave. */
export function sessionKeysOfR(crypto: NearbyCryptoLike, kSess: Uint8Array, mine: NearbyOpeningR, theirs: NearbySeenI): NearbySessionKeys | null {
  return sessionKeysFrom(crypto, kSess, mine.kemShared, mine.secret, theirs.eph, { shareI: theirs.share, shareR: mine.share, nonceI: theirs.nonce, nonceR: mine.nonce });
}

/**
 * HKDF-SHA256 of the ML-KEM shared secret, the X25519 shared secret and `kSess`, salted with the hash of both
 * shares and both nonces. Null on an all-zero X25519 result, a key X25519 will not take, or an ML-KEM result that
 * is not 32 bytes. A new session is a new exchange and new keys.
 */
function sessionKeysFrom(
  crypto: NearbyCryptoLike, kSess: Uint8Array, kem: Uint8Array, mySecret: Uint8Array, theirEph: Uint8Array,
  t: { shareI: Uint8Array; shareR: Uint8Array; nonceI: Uint8Array; nonceR: Uint8Array }
): NearbySessionKeys | null {
  let x: Uint8Array;
  try {
    x = crypto.x25519(mySecret, theirEph);
  } catch {
    return null;
  }
  if (x.length !== EPH_BYTES || x.every((b) => b === 0) || kem.length !== KEM_SS_BYTES) return null;
  const th = crypto.sha256(transcriptInput(t.shareI, t.shareR, t.nonceI, t.nonceR));
  const okm = crypto.hkdfSha256(concatBytes(kem, x, kSess), th, 'lq-nearby-keys-x25519mlkem768-v1', 128);
  return {
    th: bytesToHex(th),
    first: { iToR: okm.slice(0, 32), rToI: okm.slice(32, 64) },
    wifi: { iToR: okm.slice(64, 96), rToI: okm.slice(96, 128) }
  };
}

/**
 * The keys one Wi-Fi attempt's link is secured with (5.12, Session keys): each attempt of the
 * plan has its own, so a link secured for an abandoned attempt, or its sealed goodbye, never
 * reuses a nonce under the winning attempt's keys. `attempt` is the place in the plan, which the
 * host's `host` message names and both sides check against the plan they worked out.
 */
export function attemptKeysOf(crypto: Pick<NearbyCrypto, 'hkdfSha256'>, wifi: { iToR: Uint8Array; rToI: Uint8Array }, attempt: number): { iToR: Uint8Array; rToI: Uint8Array } {
  if (!Number.isSafeInteger(attempt) || attempt < 0) throw new RangeError('an attempt is a place in the plan');
  const okm = crypto.hkdfSha256(concatBytes(wifi.iToR, wifi.rToI), NONE, `lq-nearby-attempt-v1\n${attempt}`, 2 * KEY_BYTES);
  return { iToR: okm.slice(0, KEY_BYTES), rToI: okm.slice(KEY_BYTES, 2 * KEY_BYTES) };
}

// ---- Find -------------------------------------------------------------------------

/** Hex of a tag or summary as bytes. */
export function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** A phone's tag under one generation: worked out from the install key, because a `deviceId` can name a teammate. */
export function findTagOf(crypto: Pick<NearbyCrypto, 'hmacSha256'>, kFind: Uint8Array, installKey: string): string {
  const key = base64urlDecode(installKey) ?? NONE;
  const tagged = crypto.hmacSha256(kFind, concatBytes(utf8Encode('tag'), key)).slice(0, 6);
  tagged[4] = tagged[4]! & 0x0f;
  return bytesToHex(tagged);
}

/** Base64url, as `SeenPhone.echo` is. */
export function findEchoOf(crypto: Pick<NearbyCrypto, 'hmacSha256'>, kFind: Uint8Array, heardSalt: string, r: string): string {
  const salt = base64urlDecode(heardSalt) ?? NONE;
  const rBytes = base64urlDecode(r) ?? NONE;
  return base64urlEncode(crypto.hmacSha256(kFind, concatBytes(utf8Encode('echo'), salt, rBytes)).slice(0, 4));
}

/** Tag, summary and echo: the 14 bytes of a scan response before native masks them. */
export function findPayload(tagHex: string, summaryHex: string, echo: string): Uint8Array {
  return concatBytes(hexToBytes(tagHex), hexToBytes(summaryHex), base64urlDecode(echo) ?? new Uint8Array(4));
}
