import { createHash, createHmac, createPrivateKey, createPublicKey, decapsulate, diffieHellman, encapsulate, hkdfSync, type KeyObject } from 'node:crypto';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { concatBytes, MLKEM768_CT_BYTES, MLKEM768_EK_BYTES, NEARBY_OPENING_HYBRID_I_BYTES, NEARBY_OPENING_HYBRID_R_BYTES, openingTagInputI, openingTagInputR, utf8Encode } from '@langquest-next/core/nearby';
import type { NearbyCrypto } from '../src/nearbyLink';
import { checkOpeningHybridI, checkOpeningHybridR, makeOpeningHybridI, makeOpeningHybridR, openingKeyHybridOf, sessionKeysHybridOf, type NearbyHybridCrypto } from '../src/nearbyOpening';
import { fakeSigner } from '../src/testing/memoryNearbyLink';

/**
 * The X25519MLKEM768 opening (docs/decisions/2026-12-09-nearby-session-keys-add-mlkem768.md), proved two ways.
 *
 * Fixed values: phones on different versions of the app's JavaScript meet each other for months, so a change to these
 * bytes or keys must be a new opening with a new ability in Hello, never an edit. The values below are frozen.
 *
 * OpenSSL: every step is worked out again from the decision's text with Node's own crypto, and ML-KEM-768 with OpenSSL's
 * (FIPS 203, in OpenSSL 3.5), not with `@noble/post-quantum`, which the phone runs. OpenSSL makes the encapsulation key
 * from the same 64-byte seed, takes the phone's ciphertext, and the phone takes OpenSSL's.
 */

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const bytes = (b: Buffer | ArrayBuffer) => new Uint8Array(b instanceof ArrayBuffer ? b : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const SALT = new Uint8Array([1, 2, 3, 4, 5, 6]);
const K_SESS = new Uint8Array(32).fill(4);

/** A fleet signer with the phone's ML-KEM-768, that keeps each key seed and each set of coins it draws. */
function recorded(name: string): NearbyHybridCrypto & { seeds: Uint8Array[]; coins: Uint8Array[] } {
  const base: NearbyCrypto = fakeSigner(name);
  const seeds: Uint8Array[] = [];
  const coins: Uint8Array[] = [];
  return {
    ...base, seeds, coins,
    mlkem768: {
      pair: () => {
        const seed = base.randomBytes(ml_kem768.lengths.seed!);
        seeds.push(seed);
        const { secretKey, publicKey } = ml_kem768.keygen(seed);
        return { secret: secretKey, public: publicKey };
      },
      encapsulate: (publicKey, c) => {
        coins.push(c);
        return ml_kem768.encapsulate(publicKey, c);
      },
      decapsulate: (cipherText, secret) => ml_kem768.decapsulate(cipherText, secret)
    }
  };
}

/** OpenSSL's ML-KEM-768 private key from a 64-byte seed (FIPS 203 d || z). */
const opensslKeyOf = (seed: Uint8Array): KeyObject => createPrivateKey({ key: Buffer.from(seed), format: 'raw-seed', asymmetricKeyType: 'ml-kem-768' });
const opensslPublicOf = (key: KeyObject) => new Uint8Array(Buffer.from(createPublicKey(key).export({ format: 'jwk' }).pub as string, 'base64url'));
const x25519Of = (secret: Uint8Array, theirs: Uint8Array) => bytes(diffieHellman({
  privateKey: createPrivateKey({ key: Buffer.from(secret), format: 'raw-private', asymmetricKeyType: 'x25519' }),
  publicKey: createPublicKey({ key: Buffer.from(theirs), format: 'raw-public', asymmetricKeyType: 'x25519' })
}));
const hkdf = (ikm: Uint8Array, salt: Uint8Array, info: string, length: number) => bytes(hkdfSync('sha256', ikm, salt, info, length));
const xor = (a: Uint8Array, b: Uint8Array) => a.map((x, k) => x ^ b[k]!);

/** One whole opening, both sides, from two fleet signers. */
function both() {
  const i = recorded('mlkem-vectors-i');
  const r = recorded('mlkem-vectors-r');
  const kOpen = openingKeyHybridOf(i, K_SESS);
  const oi = makeOpeningHybridI(i, kOpen, SALT);
  const seenI = checkOpeningHybridI(r, kOpen, SALT, oi.bytes)!;
  const or = makeOpeningHybridR(r, kOpen, SALT, oi.bytes, seenI.ek);
  const seenR = checkOpeningHybridR(i, kOpen, SALT, oi.bytes, or.bytes)!;
  const t = { shareI: oi.share, shareR: or.share, nonceI: oi.nonce, nonceR: or.nonce };
  const ki = sessionKeysHybridOf(i, K_SESS, { secret: oi.secret, kemSecret: oi.kemSecret }, { eph: seenR.eph, kem: seenR.cipherText }, t)!;
  const kr = sessionKeysHybridOf(r, K_SESS, { secret: or.secret, kemShared: or.kemShared }, { eph: seenI.eph, kem: seenI.ek }, t)!;
  return { i, r, kOpen, oi, or, ki, kr };
}

describe('the X25519MLKEM768 opening', () => {
  it('gives the frozen bytes and keys', () => {
    const { oi, or, ki, kr } = both();
    expect(kr).toEqual(ki);
    expect([oi.bytes.length, or.bytes.length]).toEqual([1264, 1168]);
    expect({ i: sha(oi.bytes), r: sha(or.bytes), th: ki.th, first: [hex(ki.first.iToR), hex(ki.first.rToI)], wifi: [hex(ki.wifi.iToR), hex(ki.wifi.rToI)] }).toEqual(FROZEN);
  });

  it('is what the decision says, worked out again with Node and with OpenSSL\'s ML-KEM-768', () => {
    const { i, r, kOpen, oi, or, ki } = both();
    // kOpen: HKDF-SHA256 of kSess, no salt, under its own info, so no X25519 tag ever checks as a hybrid one.
    expect(kOpen).toEqual(hkdf(K_SESS, new Uint8Array(0), 'lq-nearby-open-x25519mlkem768-v1', 32));
    expect(kOpen).not.toEqual(hkdf(K_SESS, new Uint8Array(0), 'lq-nearby-open-v1', 32));

    // i: nonce (32) || (ek (1184) || X25519 public (32)) masked || HMAC tag (16). OpenSSL makes the same ek from the seed.
    const key = opensslKeyOf(i.seeds[0]!);
    const ek = opensslPublicOf(key);
    expect(ek.length).toBe(MLKEM768_EK_BYTES);
    expect(ek).toEqual(oi.ek);
    const nonceI = oi.bytes.slice(0, 32);
    const maskedI = oi.bytes.slice(32, 32 + MLKEM768_EK_BYTES + 32);
    const maskI = hkdf(kOpen, new Uint8Array(0), `lq-nearby-eph-i-x25519mlkem768-v1\n${hex(SALT)}\n${hex(nonceI)}`, maskedI.length);
    expect(xor(maskedI, maskI)).toEqual(concatBytes(ek, oi.eph));
    expect(oi.bytes.slice(-16)).toEqual(bytes(createHmac('sha256', kOpen).update(openingTagInputI(SALT, nonceI, maskedI)).digest()).slice(0, 16));
    expect(oi.bytes.length).toBe(NEARBY_OPENING_HYBRID_I_BYTES);

    // r: nonce || (ciphertext (1088) || X25519 public) masked || HMAC tag, bound to all of i's opening.
    const nonceR = or.bytes.slice(0, 32);
    const maskedR = or.bytes.slice(32, 32 + MLKEM768_CT_BYTES + 32);
    const maskR = hkdf(kOpen, new Uint8Array(0), `lq-nearby-eph-r-x25519mlkem768-v1\n${hex(SALT)}\n${hex(nonceI)}\n${hex(nonceR)}`, maskedR.length);
    expect(xor(maskedR, maskR)).toEqual(concatBytes(or.cipherText, or.eph));
    expect(or.bytes.slice(-16)).toEqual(bytes(createHmac('sha256', kOpen).update(openingTagInputR(SALT, oi.bytes, nonceR, maskedR)).digest()).slice(0, 16));
    expect(or.bytes.length).toBe(NEARBY_OPENING_HYBRID_R_BYTES);

    // OpenSSL opens the phone's ciphertext to the phone's shared secret.
    const kemShared = bytes(decapsulate(key, Buffer.from(or.cipherText)));
    expect(kemShared).toEqual(or.kemShared);
    // The keys: HKDF-SHA256 of ML-KEM secret || X25519 secret || kSess, salted with the hash of both shares and nonces.
    const x = x25519Of(oi.secret, or.eph);
    expect(x).toEqual(x25519Of(or.secret, oi.eph));
    const th = bytes(createHash('sha256').update(concatBytes(utf8Encode('lq-nearby-th-x25519mlkem768-v1\n'), ek, oi.eph, or.cipherText, or.eph, nonceI, nonceR)).digest());
    const okm = hkdf(concatBytes(kemShared, x, K_SESS), th, 'lq-nearby-keys-x25519mlkem768-v1', 128);
    expect(ki.th).toBe(hex(th));
    expect([ki.first.iToR, ki.first.rToI, ki.wifi.iToR, ki.wifi.rToI]).toEqual([okm.slice(0, 32), okm.slice(32, 64), okm.slice(64, 96), okm.slice(96, 128)]);
    // The responder's coins came from its own random bytes, 32 of them, once.
    expect(r.coins.map((c) => c.length)).toEqual([32]);
  });

  it('meets OpenSSL both ways: OpenSSL encapsulates to the phone\'s key, and the phone opens it', () => {
    const { i, oi } = both();
    const key = opensslKeyOf(i.seeds[0]!);
    for (let n = 0; n < 8; n++) {
      const sent = encapsulate(createPublicKey(key));
      expect(sent.ciphertext.length).toBe(MLKEM768_CT_BYTES);
      expect(i.mlkem768.decapsulate(bytes(sent.ciphertext), oi.kemSecret)).toEqual(bytes(sent.sharedKey));
    }
  });

  it('a changed ciphertext gives keys that do not match, never the right ones and never a throw', () => {
    const { i, r, oi, or, kr } = both();
    const wrong = or.cipherText.slice();
    wrong[7] = wrong[7]! ^ 0x01;
    const t = { shareI: oi.share, shareR: or.share, nonceI: oi.nonce, nonceR: or.nonce };
    const ki = sessionKeysHybridOf(i, K_SESS, { secret: oi.secret, kemSecret: oi.kemSecret }, { eph: or.eph, kem: wrong }, t)!;
    expect(ki.first.iToR).not.toEqual(kr.first.iToR);
    // FIPS 203's implicit rejection, as OpenSSL does it: the same wrong secret, not an error.
    expect(i.mlkem768.decapsulate(wrong, oi.kemSecret)).toEqual(bytes(decapsulate(opensslKeyOf(i.seeds[0]!), Buffer.from(wrong))));
    // A ciphertext of the wrong length is no key at all.
    expect(sessionKeysHybridOf(i, K_SESS, { secret: oi.secret, kemSecret: oi.kemSecret }, { eph: or.eph, kem: wrong.slice(1) }, t)).toBeNull();
    // An encapsulation key that fails FIPS 203's check is refused: the responder makes no reply.
    const bad = oi.ek.slice();
    bad[0] = 0xff;
    bad[1] = 0xff;
    expect(() => makeOpeningHybridR(r, openingKeyHybridOf(r, K_SESS), SALT, oi.bytes, bad)).toThrow();
  });
});

/** Frozen 2026-12-09 from the code above. A change here is a change to what phones send each other. */
const FROZEN = {
  /** SHA-256 of i's 1264 bytes and of r's 1168. */
  i: 'e0fe4886abdfcd0c6cfdf778fb26c9320015e9fb98275d83bf152505821b8731',
  r: 'f92785ee97bf3507b10f90e3051997a9ca342a5e5e95969b0b0601aed1edb1d3',
  th: '8fe778d4d60e526006d9d9abf4062efa9803bc2df47448577270b6d2e1be6ded',
  first: ['fe5daf30d307d62329dad35a7ae10576c1624c48aa6ef41dc98feccad610bb9e', '9d24adc41c870a7064f8eb10f5a50332480828ef6583709d158849be9fe7d9d5'],
  wifi: ['df288f1c7a18ebee02dfe57d4bf675a72dcb8be43b87b00e2557f43e7fc1605f', 'ec65db67f49f847e36dbe95769e941adc4287c13c895cf7bcea85026b1841daf']
};
