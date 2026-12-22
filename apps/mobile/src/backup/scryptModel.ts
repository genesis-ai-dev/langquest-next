// i18n-ignore-file: cryptography; no words shown to people.
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha2';

/**
 * scrypt (RFC 7914) for a backup's password (docs/backups.md), written out for the phone's
 * JavaScript engine. It gives byte for byte what `@noble/hashes` gives, whose PBKDF2 and SHA-256 it
 * uses; only the mixing is here. noble's calls a function for each rotation, 134 million of them
 * at a backup's cost, and Hermes compiles nothing to machine code, so each instruction counts. Here
 * they are written in place, and a sum is left as it is until the shift makes it 32 bits: 2.3 s
 * instead of 3.5 as release bytecode on an Android emulator (2026-12-21). Tested against RFC 7914's vectors and noble's
 * (scryptModel.test.ts). Pure.
 *
 * `rest` is awaited every `REST_MS`, so the app can draw and answer while it runs, and is told how
 * far it is (0 to 1). It must give the engine to other work: a promise already settled does not.
 *
 * `native`: a build's own mixing (modules/backup-native), some fifty times as fast. One that fails
 * (a phone with too little memory left) is not asked again, and the rest is mixed here.
 */
export type NativeMix = (block: Uint8Array, n: number, r: number) => Promise<Uint8Array>;

const REST_MS = 50;

export async function scryptSha256(
  password: Uint8Array, salt: Uint8Array, o: { n: number; r: number; p: number; dkLen: number }, rest: (done: number) => Promise<void>,
  now: () => number = Date.now, native: NativeMix | null = null
): Promise<Uint8Array> {
  const { n, r, p, dkLen } = o;
  if (n < 2 || (n & (n - 1)) !== 0 || r < 1 || p < 1) throw new Error('scrypt: cost');
  const words = 32 * r;
  const blocks = pbkdf2(sha256, password, salt, { c: 1, dkLen: 4 * words * p });
  const view = new DataView(blocks.buffer, blocks.byteOffset, blocks.byteLength);
  // Its 32 MiB only when it is needed: a native mixing has its own.
  let v = new Int32Array(0);
  let x = new Int32Array(words);
  let y = new Int32Array(words);
  let last = now();
  for (let part = 0; part < p; part++) {
    const from = 4 * words * part;
    const mixed = native && await native(blocks.slice(from, from + 4 * words), n, r).catch(() => null);
    if (mixed && mixed.length === 4 * words) {
      blocks.set(mixed, from);
      await rest((part + 1) / p);
      last = now();
      continue;
    }
    native = null;
    if (v.length === 0) v = new Int32Array(words * n);
    for (let i = 0; i < words; i++) x[i] = view.getInt32(from + 4 * i, true);
    for (let i = 0; i < 2 * n; i++) {
      if (i < n) {
        v.set(x, i * words);
      } else {
        const at = (x[words - 16]! & (n - 1)) * words;
        for (let k = 0; k < words; k++) x[k]! ^= v[at + k]!;
      }
      blockMix(x, y, r);
      const swap = x; x = y; y = swap;
      if ((i & 63) === 63 && now() - last >= REST_MS) {
        await rest((part * 2 * n + i + 1) / (2 * n * p));
        last = now();
      }
    }
    for (let i = 0; i < words; i++) view.setInt32(from + 4 * i, x[i]!, true);
  }
  const key = pbkdf2(sha256, password, blocks, { c: 1, dkLen });
  v.fill(0); x.fill(0); y.fill(0); blocks.fill(0);
  return key;
}

/** scryptBlockMix with Salsa20/8: `from`'s 2r blocks of 16 words mixed into `to`, the even ones first. */
function blockMix(from: Int32Array, to: Int32Array, r: number): void {
  const tail = 32 * r - 16;
  let a0 = from[tail]!, a1 = from[tail + 1]!, a2 = from[tail + 2]!, a3 = from[tail + 3]!;
  let a4 = from[tail + 4]!, a5 = from[tail + 5]!, a6 = from[tail + 6]!, a7 = from[tail + 7]!;
  let a8 = from[tail + 8]!, a9 = from[tail + 9]!, a10 = from[tail + 10]!, a11 = from[tail + 11]!;
  let a12 = from[tail + 12]!, a13 = from[tail + 13]!, a14 = from[tail + 14]!, a15 = from[tail + 15]!;
  for (let b = 0; b < 2 * r; b++) {
    const i = 16 * b;
    a0 ^= from[i]!; a1 ^= from[i + 1]!; a2 ^= from[i + 2]!; a3 ^= from[i + 3]!;
    a4 ^= from[i + 4]!; a5 ^= from[i + 5]!; a6 ^= from[i + 6]!; a7 ^= from[i + 7]!;
    a8 ^= from[i + 8]!; a9 ^= from[i + 9]!; a10 ^= from[i + 10]!; a11 ^= from[i + 11]!;
    a12 ^= from[i + 12]!; a13 ^= from[i + 13]!; a14 ^= from[i + 14]!; a15 ^= from[i + 15]!;
    let x0 = a0, x1 = a1, x2 = a2, x3 = a3, x4 = a4, x5 = a5, x6 = a6, x7 = a7;
    let x8 = a8, x9 = a9, x10 = a10, x11 = a11, x12 = a12, x13 = a13, x14 = a14, x15 = a15;
    let u = 0;
    for (let round = 0; round < 4; round++) {
      u = x0 + x12; x4 ^= u << 7 | u >>> 25; u = x4 + x0; x8 ^= u << 9 | u >>> 23;
      u = x8 + x4; x12 ^= u << 13 | u >>> 19; u = x12 + x8; x0 ^= u << 18 | u >>> 14;
      u = x5 + x1; x9 ^= u << 7 | u >>> 25; u = x9 + x5; x13 ^= u << 9 | u >>> 23;
      u = x13 + x9; x1 ^= u << 13 | u >>> 19; u = x1 + x13; x5 ^= u << 18 | u >>> 14;
      u = x10 + x6; x14 ^= u << 7 | u >>> 25; u = x14 + x10; x2 ^= u << 9 | u >>> 23;
      u = x2 + x14; x6 ^= u << 13 | u >>> 19; u = x6 + x2; x10 ^= u << 18 | u >>> 14;
      u = x15 + x11; x3 ^= u << 7 | u >>> 25; u = x3 + x15; x7 ^= u << 9 | u >>> 23;
      u = x7 + x3; x11 ^= u << 13 | u >>> 19; u = x11 + x7; x15 ^= u << 18 | u >>> 14;
      u = x0 + x3; x1 ^= u << 7 | u >>> 25; u = x1 + x0; x2 ^= u << 9 | u >>> 23;
      u = x2 + x1; x3 ^= u << 13 | u >>> 19; u = x3 + x2; x0 ^= u << 18 | u >>> 14;
      u = x5 + x4; x6 ^= u << 7 | u >>> 25; u = x6 + x5; x7 ^= u << 9 | u >>> 23;
      u = x7 + x6; x4 ^= u << 13 | u >>> 19; u = x4 + x7; x5 ^= u << 18 | u >>> 14;
      u = x10 + x9; x11 ^= u << 7 | u >>> 25; u = x11 + x10; x8 ^= u << 9 | u >>> 23;
      u = x8 + x11; x9 ^= u << 13 | u >>> 19; u = x9 + x8; x10 ^= u << 18 | u >>> 14;
      u = x15 + x14; x12 ^= u << 7 | u >>> 25; u = x12 + x15; x13 ^= u << 9 | u >>> 23;
      u = x13 + x12; x14 ^= u << 13 | u >>> 19; u = x14 + x13; x15 ^= u << 18 | u >>> 14;
    }
    const at = (b & 1 ? 16 * r : 0) + 16 * (b >> 1);
    to[at] = a0 = a0 + x0 | 0; to[at + 1] = a1 = a1 + x1 | 0; to[at + 2] = a2 = a2 + x2 | 0; to[at + 3] = a3 = a3 + x3 | 0;
    to[at + 4] = a4 = a4 + x4 | 0; to[at + 5] = a5 = a5 + x5 | 0; to[at + 6] = a6 = a6 + x6 | 0; to[at + 7] = a7 = a7 + x7 | 0;
    to[at + 8] = a8 = a8 + x8 | 0; to[at + 9] = a9 = a9 + x9 | 0; to[at + 10] = a10 = a10 + x10 | 0; to[at + 11] = a11 = a11 + x11 | 0;
    to[at + 12] = a12 = a12 + x12 | 0; to[at + 13] = a13 = a13 + x13 | 0; to[at + 14] = a14 = a14 + x14 | 0; to[at + 15] = a15 = a15 + x15 | 0;
  }
}
