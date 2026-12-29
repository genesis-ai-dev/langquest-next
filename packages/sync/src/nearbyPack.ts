import { NEARBY_MESSAGE_MAX } from './nearbyLink';
import type { Message } from './nearbyWire';

/**
 * A nearby message packed for the Bluetooth pipe (docs/nearby-sync-plan.md 5.12, step 2): one mark byte, the message's
 * own size as `u32be`, then its bytes as raw DEFLATE (RFC 1951). A plain message is JSON and starts with `{`, so the
 * mark cannot be mistaken for one. The stream is the ordinary one and `inflate` reads all of it, so a later build may
 * pack with a library, or on the phone's own zlib, and this one still reads it. Written here, and not taken from a
 * package, because it reads what strangers could send and the app carries no other compressor
 * (docs/decisions/2026-12-11-share-nearby-moves-more-at-once.md). Pure.
 */

const MARK = 1;
const HEADER_BYTES = 5;
/** Under this a message is sent plain: it fits in a few GATT values already. */
export const NEARBY_PACK_MIN_BYTES = 1024;

/**
 * The messages worth packing: the long ones. None of them carries a key: how small a sealed message packs says a
 * little about what is in it, so `join-grant`, `discovery-key` and `host` always go plain.
 */
const PACKED: ReadonlySet<Message['t']> = new Set(['have', 'batch', 'claims', 'holdings', 'lib-held', 'lib-list', 'units-held', 'copy-part']);

/**
 * The bytes to send for a message: packed when that is worth it, else as they are. A long one takes a while on an old
 * phone, so `pause` lets the app have a turn between its blocks.
 */
export async function packMessage(t: Message['t'], bytes: Uint8Array, pause: () => Promise<void>): Promise<Uint8Array> {
  if (!packable(t, bytes)) return bytes;
  const deflater = new Deflater(bytes);
  while (deflater.block()) await pause();
  const packed = deflater.end();
  if (packed.length + HEADER_BYTES >= bytes.length) return bytes;
  const out = new Uint8Array(HEADER_BYTES + packed.length);
  out[0] = MARK;
  new DataView(out.buffer).setUint32(1, bytes.length);
  out.set(packed, HEADER_BYTES);
  return out;
}

/** Whether a message is of a kind, and long enough, to be packed. */
export function packable(t: Message['t'], bytes: Uint8Array): boolean {
  return PACKED.has(t) && bytes.length >= NEARBY_PACK_MIN_BYTES;
}

export function isPacked(bytes: Uint8Array): boolean {
  return bytes[0] === MARK;
}

/** A packed message's own bytes, or null: the wrong size, over the ceiling a plain one has, or not a stream. Never throws. */
export function unpackMessage(bytes: Uint8Array): Uint8Array | null {
  if (!isPacked(bytes) || bytes.length <= HEADER_BYTES) return null;
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(1);
  // A sender packs only what comes out smaller, so a size under the bytes here is not one's.
  if (size > NEARBY_MESSAGE_MAX || size <= bytes.length) return null;
  return inflate(bytes.subarray(HEADER_BYTES), size);
}

// ---- RFC 1951 ------------------------------------------------------------------

const WINDOW = 32 * 1024;
const MIN_MATCH = 3;
const MAX_MATCH = 258;
const MAX_BITS = 15;
const END = 256;
const LITERALS = 286;
const DISTANCES = 30;
/** The order a dynamic block lists its code lengths' code lengths in. */
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

/** Which of the codes past 256 says each match length. */
const LENGTH_CODE = new Uint8Array(MAX_MATCH + 1);
for (let code = 0; code < LENGTH_BASE.length; code++) for (let l = LENGTH_BASE[code]!; l <= MAX_MATCH; l++) LENGTH_CODE[l] = code;

/** Which code says a distance: two to each doubling. */
function distanceCode(distance: number): number {
  const d = distance - 1;
  if (d < 4) return d;
  const top = 31 - Math.clz32(d);
  return top * 2 + ((d >> (top - 1)) & 1);
}

class BitWriter {
  private out = new Uint8Array(0);
  private at = 0;
  private hold = 0;
  private held = 0;

  /** Room for this many more bytes, which `put` then takes for granted. */
  room(bytes: number): void {
    if (this.at + bytes <= this.out.length) return;
    const wider = new Uint8Array(Math.max(this.out.length * 2, this.at + bytes));
    wider.set(this.out);
    this.out = wider;
  }

  /** At most 16 bits at once, least significant first. */
  put(value: number, bits: number): void {
    this.hold |= value << this.held;
    this.held += bits;
    while (this.held >= 8) {
      this.out[this.at++] = this.hold & 0xff;
      this.hold >>>= 8;
      this.held -= 8;
    }
  }

  end(): Uint8Array {
    this.room(1);
    if (this.held > 0) this.put(0, 8 - this.held);
    return this.out.slice(0, this.at);
  }
}

/**
 * Code lengths for these counts, none over `limit`: Huffman's, with the counts flattened until it fits. Always at
 * least two codes, since a lone one is a code some readers refuse.
 */
function lengthsOf(counts: Uint32Array, limit: number): Uint8Array {
  const weights = counts.slice();
  for (let i = 0, used = weights.reduce((n, w) => n + (w > 0 ? 1 : 0), 0); used < 2; i++) {
    if (weights[i] === 0) {
      weights[i] = 1;
      used += 1;
    }
  }
  for (;;) {
    const lengths = new Uint8Array(weights.length);
    const leaves = [...weights.keys()].filter((i) => weights[i]! > 0).sort((a, b) => weights[a]! - weights[b]! || a - b);
    // Two queues, leaves and the nodes made from them, both lightest first.
    const weight = leaves.map((i) => weights[i]!);
    const parent: number[] = [];
    let leaf = 0;
    let node = leaves.length;
    const lightest = (): number => (leaf < leaves.length && (node >= weight.length || weight[leaf]! <= weight[node]!) ? leaf++ : node++);
    for (let left = leaves.length; left > 1; left--) {
      const a = lightest();
      const b = lightest();
      parent[a] = parent[b] = weight.length;
      weight.push(weight[a]! + weight[b]!);
    }
    const depth = new Uint8Array(weight.length);
    let deepest = 0;
    for (let i = weight.length - 2; i >= 0; i--) {
      depth[i] = depth[parent[i]!]! + 1;
      if (i < leaves.length) {
        lengths[leaves[i]!] = depth[i]!;
        deepest = Math.max(deepest, depth[i]!);
      }
    }
    if (deepest <= limit) return lengths;
    for (let i = 0; i < weights.length; i++) if (weights[i]! > 0) weights[i] = (weights[i]! >> 1) + 1;
  }
}

/** The canonical codes of these lengths, each turned round, since a stream holds a code's first bit first. */
function codesOf(lengths: Uint8Array): Uint16Array {
  const next = new Uint16Array(MAX_BITS + 2);
  for (const l of lengths) if (l > 0) next[l + 1]! += 1;
  for (let l = 1; l <= MAX_BITS; l++) next[l + 1] = (next[l + 1]! + next[l]!) << 1;
  const codes = new Uint16Array(lengths.length);
  for (let i = 0; i < lengths.length; i++) {
    const l = lengths[i]!;
    if (l > 0) codes[i] = reversed(next[l]!++, l);
  }
  return codes;
}

function reversed(code: number, bits: number): number {
  let r = 0;
  for (let i = 0; i < bits; i++) r |= ((code >> i) & 1) << (bits - 1 - i);
  return r;
}

/** The code lengths as a dynamic block lists them: symbols 0 to 15 themselves, 16 to 18 for runs, each with its extra bits. */
function runsOf(lengths: readonly number[]): { symbol: number; extra: number; bits: number }[] {
  const out: { symbol: number; extra: number; bits: number }[] = [];
  for (let i = 0; i < lengths.length;) {
    const v = lengths[i]!;
    let run = 1;
    while (i + run < lengths.length && lengths[i + run] === v) run += 1;
    i += run;
    if (v !== 0) {
      out.push({ symbol: v, extra: 0, bits: 0 });
      run -= 1;
    }
    while (run >= 3) {
      const n = Math.min(run, v !== 0 ? 6 : run >= 11 ? 138 : 10);
      out.push(v !== 0 ? { symbol: 16, extra: n - 3, bits: 2 } : n >= 11 ? { symbol: 18, extra: n - 11, bits: 7 } : { symbol: 17, extra: n - 3, bits: 3 });
      run -= n;
    }
    for (; run > 0; run--) out.push({ symbol: v, extra: 0, bits: 0 });
  }
  return out;
}

const HASH_BITS = 14;
/** How many earlier places a match is looked for at: more finds little in JSON and costs time on an old phone. */
const TRIES = 4;
/** What one block holds of the input: enough to be worth its own codes, and a moment's work on an old phone. */
const BLOCK_BYTES = 32 * 1024;

/** Raw DEFLATE, a block at a time. */
class Deflater {
  private readonly w = new BitWriter();
  private readonly heads = new Int32Array(1 << HASH_BITS).fill(-1);
  private readonly before: Int32Array;
  private at = 0;

  constructor(private readonly input: Uint8Array) {
    this.before = new Int32Array(input.length);
  }

  end(): Uint8Array {
    return this.w.end();
  }

  /** The next block; whether there is another after it. */
  block(): boolean {
    const { input, heads, before } = this;
    const end = Math.min(input.length, this.at + BLOCK_BYTES);
    /** Where three bytes start that can be looked up. */
    const hashed = input.length - MIN_MATCH + 1;
    // What the block says, in order: a byte, or a match's length above its distance, in one number past any byte.
    const said = new Int32Array(end - this.at);
    let count = 0;
    const literals = new Uint32Array(LITERALS);
    const distances = new Uint32Array(DISTANCES);
    let i = this.at;
    while (i < end) {
      let best = 0;
      let distance = 0;
      if (i < hashed) {
        const most = Math.min(MAX_MATCH, end - i);
        const h = hashAt(input, i);
        let j = heads[h]!;
        before[i] = j;
        heads[h] = i;
        for (let tries = TRIES; j >= 0 && tries > 0 && i - j <= WINDOW; j = before[j]!, tries--) {
          if (best > 0 && input[j + best] !== input[i + best]) continue;
          let length = 0;
          while (length < most && input[j + length] === input[i + length]) length += 1;
          if (length > best) {
            best = length;
            distance = i - j;
            if (best === most) break;
          }
        }
      }
      if (best >= MIN_MATCH) {
        literals[257 + LENGTH_CODE[best]!]! += 1;
        distances[distanceCode(distance)]! += 1;
        said[count++] = (best << 16) | distance;
        const past = i + best;
        for (i += 1; i < past; i++) {
          if (i >= hashed) continue;
          const h = hashAt(input, i);
          before[i] = heads[h]!;
          heads[h] = i;
        }
      } else {
        literals[input[i]!]! += 1;
        said[count++] = input[i]!;
        i += 1;
      }
    }
    literals[END] = 1;
    this.at = end;
    this.write(said.subarray(0, count), literals, distances, end === input.length);
    return end < input.length;
  }

  private write(said: Int32Array, literals: Uint32Array, distances: Uint32Array, last: boolean): void {
    const { w } = this;
    const literalLengths = lengthsOf(literals, MAX_BITS);
    const distanceLengths = lengthsOf(distances, MAX_BITS);
    const literalCodes = codesOf(literalLengths);
    const distanceCodes = codesOf(distanceLengths);
    let literalCount = LITERALS;
    while (literalCount > 257 && literalLengths[literalCount - 1] === 0) literalCount -= 1;
    let distanceCount = DISTANCES;
    while (distanceCount > 1 && distanceLengths[distanceCount - 1] === 0) distanceCount -= 1;
    const runs = runsOf([...literalLengths.subarray(0, literalCount), ...distanceLengths.subarray(0, distanceCount)]);
    const runCounts = new Uint32Array(ORDER.length);
    for (const r of runs) runCounts[r.symbol]! += 1;
    const runLengths = lengthsOf(runCounts, 7);
    const runCodes = codesOf(runLengths);
    let listed = ORDER.length;
    while (listed > 4 && runLengths[ORDER[listed - 1]!] === 0) listed -= 1;

    // At most 14 bits for each length listed, and 48 for each thing said.
    w.room(1024 + said.length * 6);
    w.put(last ? 1 : 0, 1);
    w.put(2, 2); // a block with codes of its own
    w.put(literalCount - 257, 5);
    w.put(distanceCount - 1, 5);
    w.put(listed - 4, 4);
    for (let i = 0; i < listed; i++) w.put(runLengths[ORDER[i]!]!, 3);
    for (const r of runs) {
      w.put(runCodes[r.symbol]!, runLengths[r.symbol]!);
      w.put(r.extra, r.bits);
    }
    for (let i = 0; i < said.length; i++) {
      const s = said[i]!;
      if (s < 256) {
        w.put(literalCodes[s]!, literalLengths[s]!);
        continue;
      }
      const length = s >> 16;
      const distance = s & 0xffff;
      const l = LENGTH_CODE[length]!;
      w.put(literalCodes[257 + l]!, literalLengths[257 + l]!);
      w.put(length - LENGTH_BASE[l]!, LENGTH_EXTRA[l]!);
      const d = distanceCode(distance);
      w.put(distanceCodes[d]!, distanceLengths[d]!);
      w.put(distance - DISTANCE_BASE[d]!, DISTANCE_EXTRA[d]!);
    }
    w.put(literalCodes[END]!, literalLengths[END]!);
  }
}

/** Raw DEFLATE, all at once. */
export function deflate(input: Uint8Array): Uint8Array {
  const deflater = new Deflater(input);
  while (deflater.block());
  return deflater.end();
}

function hashAt(b: Uint8Array, i: number): number {
  return Math.imul((b[i]! << 16) | (b[i + 1]! << 8) | b[i + 2]!, 0x9e3779b1) >>> (32 - HASH_BITS);
}

/** More blocks than any sender needs for 1 MiB: past it a stream is only there to keep this phone busy. */
const MAX_BLOCKS = 1024;
const BAD = -1;

/** The codes a table finds at one look; a longer one, which is a rarer one, is read a bit at a time. */
const FAST_BITS = 9;

interface Code {
  /** By the next bits of the stream: the symbol above its length, or 0. */
  fast: Uint16Array;
  /** How many codes have each length, and the symbols in the code's order. */
  counts: Uint16Array;
  symbols: Uint16Array;
}

/** Null for lengths no code has: more codes than there is room for. */
function codeFrom(lengths: Uint8Array): Code | null {
  const counts = new Uint16Array(MAX_BITS + 1);
  for (const l of lengths) counts[l]! += 1;
  counts[0] = 0;
  let room = 1;
  for (let l = 1; l <= MAX_BITS; l++) {
    room = room * 2 - counts[l]!;
    if (room < 0) return null;
  }
  const at = new Uint16Array(MAX_BITS + 2);
  for (let l = 1; l <= MAX_BITS; l++) at[l + 1] = at[l]! + counts[l]!;
  const symbols = new Uint16Array(lengths.length);
  const codes = codesOf(lengths);
  const fast = new Uint16Array(1 << FAST_BITS);
  for (let i = 0; i < lengths.length; i++) {
    const l = lengths[i]!;
    if (l === 0) continue;
    symbols[at[l]!++] = i;
    if (l <= FAST_BITS) for (let k = codes[i]!; k < fast.length; k += 1 << l) fast[k] = (i << 4) | l;
  }
  return { fast, counts, symbols };
}

let fixedCodes: { literal: Code; distance: Code } | null = null;
function fixed(): { literal: Code; distance: Code } {
  if (!fixedCodes) {
    const lengths = new Uint8Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280, 288);
    fixedCodes = { literal: codeFrom(lengths)!, distance: codeFrom(new Uint8Array(30).fill(5))! };
  }
  return fixedCodes;
}

/** Raw DEFLATE read back, or null unless it is a whole stream of exactly `size` bytes. Never throws, and never writes past `size`. */
export function inflate(input: Uint8Array, size: number): Uint8Array | null {
  const out = new Uint8Array(size);
  let to = 0;
  let from = 0;
  let hold = 0;
  let held = 0;

  /** The next bits, at most 13, or BAD past the end. */
  const bits = (n: number): number => {
    while (held < n) {
      if (from >= input.length) return BAD;
      hold |= input[from++]! << held;
      held += 8;
    }
    const v = hold & ((1 << n) - 1);
    hold >>>= n;
    held -= n;
    return v;
  };
  /** The next symbol of a code, or BAD. */
  const symbol = (c: Code): number => {
    while (held < MAX_BITS && from < input.length) {
      hold |= input[from++]! << held;
      held += 8;
    }
    const found = c.fast[hold & ((1 << FAST_BITS) - 1)]!;
    if (found !== 0) {
      const l = found & 15;
      if (l > held) return BAD;
      hold >>>= l;
      held -= l;
      return found >> 4;
    }
    let code = 0;
    let first = 0;
    let index = 0;
    for (let l = 1; l <= MAX_BITS && l <= held; l++) {
      code |= (hold >> (l - 1)) & 1;
      const count = c.counts[l]!;
      if (code - count < first) {
        hold >>>= l;
        held -= l;
        return c.symbols[index + (code - first)]!;
      }
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    return BAD;
  };

  for (let blocks = 0, last = 0; !last; blocks++) {
    if (blocks === MAX_BLOCKS) return null;
    last = bits(1);
    const kind = bits(2);
    if (last === BAD || kind === BAD) return null;
    if (kind === 0) {
      // The rest of this byte is nothing, and whole ones held past it go back.
      from -= held >> 3;
      hold = held = 0;
      if (from + 4 > input.length) return null;
      const length = input[from]! | (input[from + 1]! << 8);
      if ((length ^ 0xffff) !== (input[from + 2]! | (input[from + 3]! << 8))) return null;
      from += 4;
      if (from + length > input.length || to + length > size) return null;
      out.set(input.subarray(from, from + length), to);
      from += length;
      to += length;
      continue;
    }
    let codes: { literal: Code; distance: Code };
    if (kind === 1) codes = fixed();
    else if (kind === 2) {
      const literalCount = bits(5) + 257;
      const distanceCount = bits(5) + 1;
      const listed = bits(4) + 4;
      if (literalCount < 257 || literalCount > LITERALS || distanceCount < 1 || distanceCount > DISTANCES || listed < 4) return null;
      const runLengths = new Uint8Array(ORDER.length);
      for (let i = 0; i < listed; i++) {
        const l = bits(3);
        if (l === BAD) return null;
        runLengths[ORDER[i]!] = l;
      }
      const runs = codeFrom(runLengths);
      if (!runs) return null;
      const lengths = new Uint8Array(literalCount + distanceCount);
      for (let i = 0; i < lengths.length;) {
        const s = symbol(runs);
        if (s === BAD) return null;
        if (s < 16) {
          lengths[i++] = s;
          continue;
        }
        if (s === 16 && i === 0) return null;
        const v = s === 16 ? lengths[i - 1]! : 0;
        const extra = bits(s === 16 ? 2 : s === 17 ? 3 : 7);
        if (extra === BAD) return null;
        const run = extra + (s === 18 ? 11 : 3);
        if (i + run > lengths.length) return null;
        lengths.fill(v, i, i + run);
        i += run;
      }
      const literal = codeFrom(lengths.subarray(0, literalCount));
      const distance = codeFrom(lengths.subarray(literalCount));
      if (!literal || !distance) return null;
      codes = { literal, distance };
    } else return null;

    for (;;) {
      const s = symbol(codes.literal);
      if (s === BAD) return null;
      if (s < END) {
        if (to === size) return null;
        out[to++] = s;
        continue;
      }
      if (s === END) break;
      if (s - 257 >= LENGTH_BASE.length) return null;
      const lengthExtra = bits(LENGTH_EXTRA[s - 257]!);
      const d = symbol(codes.distance);
      if (lengthExtra === BAD || d === BAD || d >= DISTANCES) return null;
      const distanceExtra = bits(DISTANCE_EXTRA[d]!);
      if (distanceExtra === BAD) return null;
      const length = LENGTH_BASE[s - 257]! + lengthExtra;
      const distance = DISTANCE_BASE[d]! + distanceExtra;
      if (distance > to || to + length > size) return null;
      for (let k = 0; k < length; k++, to++) out[to] = out[to - distance]!;
    }
  }
  return to === size ? out : null;
}
