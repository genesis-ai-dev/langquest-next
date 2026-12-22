import fc from 'fast-check';
import { scryptSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scryptSha256 } from '../src/backup/scryptModel';

/** A backup's scrypt (src/backup/scryptModel.ts) opens files for years: it must be scrypt, to the byte. */

const bytes = (s: string) => new TextEncoder().encode(s);
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const still = async () => undefined;

/** RFC 7914's scryptROMix, written plainly from its text: what a native mixing must answer. */
function mixOf(block: Uint8Array, n: number, r: number): Uint8Array {
  const words = 32 * r;
  const from = Buffer.from(block);
  let x = Uint32Array.from({ length: words }, (_, i) => from.readUInt32LE(4 * i));
  const v: Uint32Array[] = [];
  const rotl = (a: number, b: number) => (a << b) | (a >>> (32 - b));
  const salsa = (b: Uint32Array) => {
    const w = Uint32Array.from(b);
    const quarter = (a: number, c: number, d: number, e: number) => {
      w[c]! ^= rotl(w[a]! + w[e]!, 7); w[d]! ^= rotl(w[c]! + w[a]!, 9); w[e]! ^= rotl(w[d]! + w[c]!, 13); w[a]! ^= rotl(w[e]! + w[d]!, 18);
    };
    for (let i = 0; i < 4; i++) {
      quarter(0, 4, 8, 12); quarter(5, 9, 13, 1); quarter(10, 14, 2, 6); quarter(15, 3, 7, 11);
      quarter(0, 1, 2, 3); quarter(5, 6, 7, 4); quarter(10, 11, 8, 9); quarter(15, 12, 13, 14);
    }
    return b.map((word, i) => word + w[i]!);
  };
  const blockMix = (b: Uint32Array) => {
    let t = b.slice(words - 16);
    const out = new Uint32Array(words);
    for (let i = 0; i < 2 * r; i++) {
      t = salsa(t.map((word, k) => word ^ b[16 * i + k]!));
      out.set(t, 16 * ((i >> 1) + (i & 1 ? r : 0)));
    }
    return out;
  };
  for (let i = 0; i < n; i++) { v.push(x); x = blockMix(x); }
  for (let i = 0; i < n; i++) { const at = v[x[words - 16]! & (n - 1)]!; x = blockMix(x.map((word, k) => word ^ at[k]!)); }
  const out = Buffer.alloc(block.length);
  x.forEach((word, i) => out.writeUInt32LE(word >>> 0, 4 * i));
  return new Uint8Array(out);
}

describe('scryptSha256', () => {
  it("gives RFC 7914's answers", async () => {
    expect(hex(await scryptSha256(bytes(''), bytes(''), { n: 16, r: 1, p: 1, dkLen: 64 }, still)))
      .toBe('77d6576238657b203b19ca42c18a0497f16b4844e3074ae8dfdffa3fede21442fcd0069ded0948f8326a753a0fc81f17e8d3e0fb2e0d3628cf35e20c38d18906');
    expect(hex(await scryptSha256(bytes('password'), bytes('NaCl'), { n: 1024, r: 8, p: 16, dkLen: 64 }, still)))
      .toBe('fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b3731622eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640');
  });

  it("gives what Node's gives, at a backup's cost", async () => {
    const [password, salt] = [bytes('ሰላም password'), Uint8Array.from({ length: 16 }, (_, i) => i * 7)];
    expect(hex(await scryptSha256(password, salt, { n: 2 ** 15, r: 8, p: 1, dkLen: 32 }, still)))
      .toBe(scryptSync(password, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex'));
  }, 20_000);

  it("gives what Node's gives, for any password, salt and cost", async () => {
    await fc.assert(fc.asyncProperty(
      fc.uint8Array({ maxLength: 80 }), fc.uint8Array({ maxLength: 40 }), fc.integer({ min: 1, max: 7 }), fc.integer({ min: 1, max: 9 }), fc.integer({ min: 1, max: 3 }), fc.integer({ min: 1, max: 70 }),
      async (password, salt, log, r, p, dkLen) => {
        expect(hex(await scryptSha256(password, salt, { n: 2 ** log, r, p, dkLen }, still)))
          .toBe(scryptSync(password, salt, dkLen, { N: 2 ** log, r, p }).toString('hex'));
      }
    ), { numRuns: 60 });
  });

  it('rests as it goes, says how far it is, and answers the same', async () => {
    let clock = 0;
    const heard: number[] = [];
    const o = { n: 1024, r: 8, p: 2, dkLen: 32 };
    const key = await scryptSha256(bytes('p'), bytes('s'), o, async (done) => { heard.push(done); }, () => (clock += 60));
    expect(heard).toHaveLength(64);
    expect(heard).toEqual([...heard].sort((a, b) => a - b));
    expect(heard.at(-1)).toBe(1);
    expect(hex(key)).toBe(scryptSync('p', 's', 32, { N: o.n, r: o.r, p: o.p }).toString('hex'));
  });

  it('takes a native mixing, block by block, and gives the same key', async () => {
    const o = { n: 64, r: 4, p: 3, dkLen: 32 };
    const heard: number[] = [];
    let asked = 0;
    const key = await scryptSha256(bytes('p'), bytes('s'), o, async (done) => { heard.push(done); }, Date.now, async (block, n, r) => { asked++; return mixOf(block, n, r); });
    expect([asked, heard]).toEqual([3, [1 / 3, 2 / 3, 1]]);
    expect(hex(key)).toBe(scryptSync('p', 's', 32, { N: o.n, r: o.r, p: o.p }).toString('hex'));
  });

  it('mixes the rest itself when the native one fails, and does not ask it again', async () => {
    const o = { n: 64, r: 4, p: 3, dkLen: 32 };
    let asked = 0;
    const once = async (block: Uint8Array, n: number, r: number) => { if (++asked > 1) throw new Error('scrypt: no memory'); return mixOf(block, n, r); };
    expect(hex(await scryptSha256(bytes('p'), bytes('s'), o, still, Date.now, once))).toBe(scryptSync('p', 's', 32, { N: o.n, r: o.r, p: o.p }).toString('hex'));
    expect(asked).toBe(2);
  });

  it("mixes as the native module's vectors say, which hold its Kotlin and Swift too", () => {
    const { mix } = JSON.parse(readFileSync('apps/mobile/modules/backup-native/test-vectors.json', 'utf8')) as { mix: { n: number; r: number; block: string; mixed: string }[] };
    expect(mix.length).toBeGreaterThan(2);
    for (const v of mix) expect(hex(mixOf(Buffer.from(v.block, 'hex'), v.n, v.r))).toBe(v.mixed);
  });

  it('refuses a cost that is not a power of two', async () => {
    await expect(scryptSha256(bytes('p'), bytes('s'), { n: 1000, r: 8, p: 1, dkLen: 32 }, still)).rejects.toThrow('cost');
  });
});
