import fc from 'fast-check';
import { scryptSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { scryptSha256 } from '../src/backup/scryptModel';

/** A backup's scrypt (src/backup/scryptModel.ts) opens files for years: it must be scrypt, to the byte. */

const bytes = (s: string) => new TextEncoder().encode(s);
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const still = async () => undefined;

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

  it('refuses a cost that is not a power of two', async () => {
    await expect(scryptSha256(bytes('p'), bytes('s'), { n: 1000, r: 8, p: 1, dkLen: 32 }, still)).rejects.toThrow('cost');
  });
});
