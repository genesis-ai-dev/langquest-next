import { deflateRawSync, inflateRawSync, constants } from 'node:zlib';
import fc from 'fast-check';
import { utf8Encode } from '@langquest-next/core/nearby';
import { NEARBY_MESSAGE_MAX } from '../src/nearbyLink';
import { deflate, inflate, isPacked, NEARBY_PACK_MIN_BYTES, packMessage, unpackMessage } from '../src/nearbyPack';
import { encodeMessage, parseMessage, type Message } from '../src/nearbyWire';

/**
 * Messages packed for the Bluetooth pipe (docs/nearby-sync-plan.md 5.12), held to Node's own zlib both ways.
 * Why: what comes off the pipe is hostile, so nothing in it may throw, run away or come out larger than a plain
 * message may be; and the stream is ordinary DEFLATE, so a later build may make it with something else.
 */

const SIG = `${'A'.repeat(85)}A`;
const hex = (n: number) => (Math.imul(n + 1, 0x9e3779b1) >>> 0).toString(16).padStart(8, '0');
const EVENTS = Array.from({ length: 120 }, (_, i) => ({
  id: `${hex(i)}-${hex(i * 7).slice(0, 4)}-4000-8000-${hex(i * 31)}${hex(i * 3).slice(0, 4)}`, type: 'v1.ReviewMarked', actorId: `${hex(i % 4)}-profile`,
  clock: { wall: 1_765_000_000_000 + i * 731, counter: 0 }, payload: { unitId: `MAT.${1 + (i % 28)}.${i}`, mark: i % 3 ? 'good' : 'fix', note: 'Kalma ta bambanta a nan' }
}));
/** No turn for anyone else, and how often one was offered. */
let pauses = 0;
const pack = (t: Message['t'], bytes: Uint8Array) => packMessage(t, bytes, async () => { pauses += 1; });
const BATCH = { t: 'batch', manifest: '{}', sig: SIG, chain: [], events: EVENTS } as unknown as Message;

const packed = (size: number, stream: Uint8Array) => {
  const out = new Uint8Array(5 + stream.length);
  out[0] = 1;
  new DataView(out.buffer).setUint32(1, size);
  out.set(stream, 5);
  return out;
};
/** Text as a message is: words again and again, some of it not ASCII, with what never repeats between. */
const jsonish = fc.array(fc.oneof(
  fc.constantFrom('"type":"v1.ReviewMarked"', '"unitId":"MAT.5.', 'Kalma ta bambanta', 'ḱ ƙ ɗ 道', '},{"id":"'), fc.bigInt({ min: 0n, max: 2n ** 96n }).map((n) => n.toString(16))
), { minLength: 0, maxLength: 400 }).map((parts) => utf8Encode(parts.join('')));

describe('packing', () => {
  it('comes back byte for byte, and is what zlib reads', () => {
    fc.assert(fc.property(fc.oneof(jsonish, fc.uint8Array({ maxLength: 3_000 })), (bytes) => {
      const stream = deflate(bytes);
      expect(new Uint8Array(inflateRawSync(stream))).toEqual(bytes);
      expect(inflate(stream, bytes.length)).toEqual(bytes);
    }), { numRuns: 400 });
  });

  it('holds at the edges: nothing, one byte, one byte again and again, every byte, and a match as far back as one goes', () => {
    const far = new Uint8Array(32_768 + 600).map((_, i) => (i < 300 || i >= 32_768 ? (i * 7) % 251 : (Math.imul(i, 0x9e3779b1) >>> 20) & 0xff));
    const shapes = [new Uint8Array(0), new Uint8Array([7]), new Uint8Array(70_000).fill(65), new Uint8Array(1024).map((_, i) => i), far, new Uint8Array(258 * 3 + 1).fill(9)];
    for (const bytes of shapes) {
      const stream = deflate(bytes);
      expect(new Uint8Array(inflateRawSync(stream))).toEqual(bytes);
      expect(inflate(stream, bytes.length)).toEqual(bytes);
    }
  });

  it('keeps every code within fifteen bits, whatever the counts', () => {
    // Why: counts that grow as Fibonacci's do make Huffman's deepest tree, past what DEFLATE can say.
    const parts: number[] = [];
    for (let i = 0, a = 1, b = 1; i < 22; i++, [a, b] = [b, a + b]) for (let k = 0; k < a; k++) parts.push(i * 11);
    // Shuffled by a fixed step, so that few of them repeat near by.
    const bytes = Uint8Array.from(parts, (_, i) => parts[(i * 7919) % parts.length]!);
    const stream = deflate(bytes);
    expect(new Uint8Array(inflateRawSync(stream))).toEqual(bytes);
    expect(inflate(stream, bytes.length)).toEqual(bytes);
  });

  it('reads what zlib makes: stored, fixed and dynamic blocks, at every level', () => {
    fc.assert(fc.property(jsonish, fc.integer({ min: 0, max: 9 }), fc.constantFrom(constants.Z_DEFAULT_STRATEGY, constants.Z_FIXED, constants.Z_HUFFMAN_ONLY, constants.Z_RLE), (bytes, level, strategy) => {
      expect(inflate(new Uint8Array(deflateRawSync(bytes, { level, strategy })), bytes.length)).toEqual(bytes);
    }), { numRuns: 300 });
    const long = new Uint8Array(300_000).map((_, i) => (Math.imul(i, 0x9e3779b1) >>> 24) & 0x3f);
    for (const level of [0, 1, 9]) expect(inflate(new Uint8Array(deflateRawSync(long, { level })), long.length)).toEqual(long);
  });

  it('a page of work comes to under half, and close to what zlib makes of it', async () => {
    const plain = encodeMessage(BATCH);
    const sent = await pack('batch', plain);
    expect(isPacked(sent)).toBe(true);
    expect(sent.length).toBeLessThan(plain.length / 2);
    expect(sent.length).toBeLessThan(deflateRawSync(plain, { level: 6 }).length * 1.15);
    expect(parseMessage(sent)).toEqual(parseMessage(plain));
  });

  it('leaves a short message plain, one that does not shrink, and any that carries a key', async () => {
    const small = new Uint8Array(NEARBY_PACK_MIN_BYTES - 1).fill(65);
    expect(await pack('batch', small)).toBe(small);
    const noise = new Uint8Array(4_000).map((_, i) => Math.imul(i * i + 13, 0x9e3779b1) >>> 24);
    expect(await pack('copy-part', noise)).toBe(noise);
    const long = new Uint8Array(4_000).fill(65);
    for (const t of ['join-grant', 'discovery-key', 'host', 'hello', 'join-ask', 'bye'] as const) expect(await pack(t, long)).toBe(long);
  });

  it('lets the app have a turn after each 32 KB of a long one, and none for one under that', async () => {
    pauses = 0;
    await pack('batch', new Uint8Array(32 * 1024).fill(65));
    expect(pauses).toBe(0);
    const long = new Uint8Array(100 * 1024).map((_, i) => 32 + ((i * i) % 89));
    expect(unpackMessage(await pack('copy-part', long))).toEqual(long);
    expect(pauses).toBe(3);
  });
});

describe('what comes off the pipe', () => {
  const plain = encodeMessage(BATCH);
  let good: Uint8Array;
  beforeAll(async () => { good = await pack('batch', plain); });

  it('never throws, whatever the bytes, and gives back the size it was told or nothing', () => {
    fc.assert(fc.property(fc.uint8Array({ maxLength: 600 }), fc.nat(5_000), (stream, size) => {
      const out = unpackMessage(packed(size, stream));
      expect(out === null || out.length === size).toBe(true);
      expect(parseMessage(packed(size, stream)).kind).toBe('malformed');
    }), { numRuns: 2_000 });
    // And a good one with a byte changed.
    fc.assert(fc.property(fc.nat(good.length - 1), fc.integer({ min: 1, max: 255 }), (at, by) => {
      const bent = good.slice();
      bent[at] = bent[at]! ^ by;
      const out = unpackMessage(bent);
      expect(out === null || out.length === plain.length).toBe(true);
      parseMessage(bent);
    }), { numRuns: 500 });
  });

  it('is malformed cut short at any place, or with the wrong size', () => {
    for (let n = 0; n < good.length; n += 37) expect(unpackMessage(good.subarray(0, n))).toBeNull();
    for (const size of [0, 1, plain.length - 1, plain.length + 1, NEARBY_MESSAGE_MAX, NEARBY_MESSAGE_MAX + 1, 0xffffffff]) expect(unpackMessage(packed(size, good.subarray(5)))).toBeNull();
    expect(parseMessage(packed(plain.length + 1, good.subarray(5)))).toEqual({ kind: 'malformed', reason: 'badly packed' });
  });

  it('stops a bomb at the size it said, and takes none past a message\'s ceiling', () => {
    const bomb = new Uint8Array(deflateRawSync(new Uint8Array(64 * 1024 * 1024)));
    expect(unpackMessage(packed(NEARBY_MESSAGE_MAX, bomb))).toBeNull();
    const over = NEARBY_MESSAGE_MAX + 1;
    expect(unpackMessage(packed(over, new Uint8Array(deflateRawSync(new Uint8Array(over)))))).toBeNull();
    // Blocks that say nothing, one after another: `000` with a length of nothing, for ever.
    const empty = new Uint8Array(200_000);
    for (let i = 0; i + 5 <= empty.length; i += 5) empty.set([0, 0, 0, 0xff, 0xff], i);
    expect(unpackMessage(packed(NEARBY_MESSAGE_MAX, empty))).toBeNull();
  });

  it('is never a packed message inside another', () => {
    const twice = packed(good.length, new Uint8Array(deflateRawSync(good)));
    expect(parseMessage(twice).kind).toBe('malformed');
  });
});
