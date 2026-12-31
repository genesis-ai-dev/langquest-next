import { describe, expect, it } from 'vitest';
import {
  clampFrames, FRAME_PUBLISH_MS, framePublishDue, LIVE_BARS, LIVE_COLUMNS, MAX_LIVE_FRAMES, MIN_LIVE_FRAMES, MIN_PART_FRAMES, framesPerBar, liveBars, liveBoxes, liveChunkDone, liveDrop, liveEdge,
  liveClip, liveEdgeRange, liveFrame, liveKept, liveKeptCount, liveNext, livePartEnd, livePartStart, liveSeam, liveSilenceSwitch, liveStart, MIN_SILENCE_MS, type LiveState,
  keepRoomNow, liveAdd, liveDropSilence, liveGaps, liveNumbered, ROOM_KEPT_MS, boxEdges, dropSpot, hitTest, MARK_SIZE
} from '../src/recording/livePartsModel';

// A recording session's parts (LAN-82): fed the microphone module's events
// in the order the module sends them (a part's start just before the frame
// that started it, its end with where it is kept in its chunk), one frame
// every 46 ms.
const MS = 46.4;
const e = (db: number) => 10 ** (db / 20);
function feed(s: LiveState, dbs: number[], quiet = -46): LiveState {
  let at = (s.lastAt ?? 0);
  for (const db of dbs) { at += MS; s = liveFrame(s, e(db), quiet, at); }
  return s;
}
const frames = (n: number, db: number) => Array.from({ length: n }, () => db);

/**
 * Say a part: `before` frames of room, `n` of voice, `after` of room, kept in
 * `chunk` with 10 frames of room before its head; the part ends where the
 * module would say so, after the room that follows it.
 */
function say(s: LiveState, chunk: string, n: number, after = 22, before = 10): LiveState {
  s = feed(s, frames(before, -52));
  const from = s.count;
  s = livePartStart(s, MS);
  s = feed(s, frames(n, -20));
  s = feed(s, frames(after, -52));
  const at = s.chunks[chunk]?.at ?? from - 10;
  return livePartEnd(s, { chunk, fromMs: (from - at) * MS, toMs: (from + n + 6 - at) * MS });
}

describe('the live waveform (livePartsModel.ts)', () => {
  it('boxes a part from where its head reaches, numbered from the first part', () => {
    let s = feed(liveStart(3), frames(30, -52));
    s = feed(s, frames(6, -40)); // a soft start, before the part is confirmed
    s = livePartStart(s, 7 * MS); // the head: those six frames and the one that starts it
    s = feed(s, frames(20, -20));
    const box = liveBoxes(s).at(-1)!;
    expect(box).toMatchObject({ n: 3, open: true });
    expect(box.to - box.from).toBe(26);
    expect(liveBars(s).slice(-26).every((b) => b.kind === 'open')).toBe(true);
  });

  it('closes a kept part where its chunk says and counts on; a dropped tap gets no box and no number', () => {
    let s = say(liveStart(1), 'c1', 20);
    expect(liveBoxes(s).at(-1)).toMatchObject({ n: 1, open: false });
    expect(liveBoxes(s).at(-1)!.to - liveBoxes(s).at(-1)!.from).toBe(26);
    s = livePartStart(s, MS);
    s = feed(s, frames(1, -15));
    s = livePartEnd(s, null);
    expect(liveBoxes(s).map((b) => b.n)).toEqual([1]);
    s = livePartStart(s, MS);
    expect(liveBoxes(s).at(-1)).toMatchObject({ n: 2, open: true });
    expect(liveNext(s)).toBe(2);
  });

  it('shows sound out of the room in no part as not kept, once no part can still claim it', () => {
    let s = feed(liveStart(1), frames(30, -52));
    s = feed(s, frames(4, -30)); // heard, never a part
    expect(liveBars(s).slice(-4).every((b) => b.kind === 'heard')).toBe(true);
    s = feed(s, frames(80, -52));
    const kinds = liveBars(s).map((b) => b.kind);
    expect(kinds.filter((k) => k === 'lost')).toHaveLength(4);
  });

  it('keeps every frame of a long session, so it can be looked back over once stopped', () => {
    const s = feed(liveStart(1), frames(2000, -52));
    expect(s.count).toBe(2000);
    expect(liveBars(s)).toHaveLength(LIVE_BARS);
    expect(liveBars(s, LIVE_BARS, 200, false)).toHaveLength(LIVE_BARS);
  });

  it('a bar keeps its frames as the window moves on, zoomed in or out, so only the newest are drawn', () => {
    for (const shown of [LIVE_BARS, 300, MAX_LIVE_FRAMES]) {
      const per = framesPerBar(shown);
      let s = say(liveStart(1), 'c1', 20, 900);
      for (let tick = 0; tick < 12; tick++) {
        const before = liveBars(s, shown);
        expect(before.every((b) => b.from % per === 0)).toBe(true);
        expect(before.length).toBeLessThanOrEqual(LIVE_COLUMNS + 1);
        s = feed(s, frames(2, -52));
        const after = liveBars(s, shown);
        const was = new Map(before.slice(0, -1).map((b) => [b.from, b]));
        for (const b of after) if (was.has(b.from)) expect(b).toEqual(was.get(b.from));
        expect(after.filter((b) => !was.has(b.from)).length).toBeLessThanOrEqual(3);
      }
    }
  });

  it('never starts a box inside the last one, or before recording carried on', () => {
    let s = feed(liveStart(1), frames(10, -52));
    s = livePartStart(s, MS);
    s = feed(s, frames(10, -20));
    s = livePartEnd(s, { chunk: 'c', fromMs: 0, toMs: 10 * MS });
    s = livePartStart(s, 60 * MS);
    const [a, b] = liveBoxes(s);
    expect(b!.from).toBeGreaterThanOrEqual(a!.to);
    let t = feed(liveStart(1), frames(10, -52));
    t = liveSeam(t);
    t = feed(t, frames(3, -20));
    t = livePartStart(t, 60 * MS);
    expect(t.open!.from).toBe(10);
  });

  it('zooms: nearer shows fewer, wider bars; farther keeps the bar count and lets a part win over the room', () => {
    let s = feed(liveStart(1), frames(600, -52));
    s = livePartStart(s, MS);
    s = feed(s, frames(3, -20));
    s = livePartEnd(s, { chunk: 'c', fromMs: 0, toMs: 3 * MS });
    s = feed(s, frames(40, -52));
    expect(liveBars(s, 50)).toHaveLength(50);
    const far = liveBars(s, MAX_LIVE_FRAMES);
    expect(far.length).toBeLessThanOrEqual(LIVE_COLUMNS);
    expect(far.filter((b) => b.kind === 'kept').length).toBeGreaterThanOrEqual(1);
    expect(liveBoxes(s, MAX_LIVE_FRAMES)[0]).toMatchObject({ n: 1, open: false });
    expect(clampFrames(5)).toBe(MIN_LIVE_FRAMES);
    expect(clampFrames(10_000)).toBe(MAX_LIVE_FRAMES);
  });
});

describe('editing a stopped session (livePartsModel.ts)', () => {
  /** Two parts in one chunk, its file written: 10 frames of room, part 1 (20), room (22), part 2 (20), room. */
  function twoParts(): LiveState {
    let s = say(liveStart(1), 'c1', 20);
    s = say(s, 'c1', 20, 22, 0);
    return liveChunkDone(s, 'c1', 'file:///c1.wav', (s.count - s.chunks['c1']!.at) * MS);
  }

  it('a file that ends early (a full phone) ends the part it cuts, and drops the part after it with its place free', () => {
    let s = say(liveStart(1), 'c1', 20);
    s = say(s, 'c1', 20, 22, 0);
    const [a, b] = s.parts;
    const inSecond = liveChunkDone(s, 'c1', 'file:///c1.wav', b!.fromMs! + 10 * MS);
    expect(inSecond.parts[0]).toBe(a);
    expect(inSecond.parts[1]).toMatchObject({ from: b!.from, toMs: b!.fromMs! + 10 * MS });
    expect(inSecond.parts[1]!.to! - b!.from).toBeGreaterThanOrEqual(9);
    expect(inSecond.parts[1]!.to! - b!.from).toBeLessThanOrEqual(10);

    const before = liveChunkDone(s, 'c1', 'file:///c1.wav', b!.fromMs! - MS);
    expect(before.parts.map((p) => !!p.dropped)).toEqual([false, true]);
    expect(liveKept(before)).toHaveLength(1);
    expect(liveNext(before)).toBe(2);
    expect(liveKept(liveChunkDone(s, 'c1', 'file:///c1.wav', 0))).toEqual([]);
  });

  it('moves an edge out into the room, never into the next part, and keeps a part at least a fifth of a second', () => {
    let s = twoParts();
    const [a, b] = s.parts;
    expect(liveEdgeRange(s, 0)).toEqual({ lo: 0, hi: b!.from });
    s = liveEdge(s, 0, 'from', -50);
    expect(s.parts[0]!.from).toBe(0);
    expect(s.parts[0]!.fromMs).toBe(0);
    s = liveEdge(s, 0, 'to', 1000);
    expect(s.parts[0]!.to).toBe(b!.from);
    s = liveEdge(s, 1, 'from', a!.from + 3);
    expect(s.parts[1]!.from).toBe(s.parts[0]!.to);
    s = liveEdge(s, 1, 'to', s.parts[1]!.from);
    expect(s.parts[1]!.to! - s.parts[1]!.from).toBe(MIN_PART_FRAMES);
    // Where the part is cut follows its box.
    expect(s.parts[1]!.toMs! - s.parts[1]!.fromMs!).toBeCloseTo(MIN_PART_FRAMES * MS, 0);
  });

  it('leaves edges alone until the chunk is written', () => {
    const s = say(liveStart(1), 'c1', 20);
    expect(liveEdgeRange(s, 0)).toBeNull();
    expect(liveEdge(s, 0, 'from', 0)).toBe(s);
  });

  it('drops a part: its place and number stay, and the next part said fills it', () => {
    let s = twoParts();
    s = say(s, 'c2', 10, 22, 60);
    s = liveDrop(s, 1);
    expect(liveBoxes(s, s.count).map((b) => b.n)).toEqual([1, 3]);
    expect(liveNext(s)).toBe(2);
    expect(liveKeptCount(s)).toBe(2);
    s = say(s, 'c3', 10, 22, 60);
    expect(liveBoxes(s, s.count).map((b) => [b.index, b.n])).toEqual([[0, 1], [2, 3], [3, 2]]);
    s = say(s, 'c4', 10, 22, 60);
    // Said after the one that filled the place: it follows it, before part 4.
    expect(liveBoxes(s, s.count).find((b) => b.index === 4)!.n).toBe(3);
  });

  it('keeps the parts not dropped, in passage order, as they are cut from their chunks', () => {
    let s = twoParts();
    s = say(s, 'c2', 10, 22, 60);
    s = liveChunkDone(s, 'c2', 'file:///c2.wav', 40 * MS);
    s = liveDrop(s, 0);
    s = say(s, 'c3', 10, 22, 60);
    const kept = liveKept(s);
    expect(kept.map((k) => k.chunk)).toEqual(['c3', 'c1', 'c2']);
    expect(kept[1]).toMatchObject({ uri: 'file:///c1.wav' });
    expect(kept[1]!.toMs - kept[1]!.fromMs).toBeCloseTo(26 * MS, 0);
  });

  it('gives each kept part the levels its box shows, for its bars, and follows a dragged edge', () => {
    let s = twoParts();
    const box = s.parts[0]!;
    const levels = liveKept(s).find((k) => k.fromMs === box.fromMs)!.levels;
    expect(levels).toHaveLength(box.to! - box.from);
    expect(levels.slice(0, 20).every((db) => Math.abs(db + 20) < 0.01)).toBe(true);
    expect(levels.slice(20).every((db) => Math.abs(db + 52) < 0.01)).toBe(true);
    s = liveEdge(s, 0, 'from', box.from - 4);
    const moved = liveKept(s).find((k) => k.toMs === box.toMs)!.levels;
    expect(moved).toHaveLength(box.to! - box.from + 4);
    expect(moved.slice(0, 4).every((db) => Math.abs(db + 52) < 0.01)).toBe(true);
  });

  it('shows a dropped part as not kept', () => {
    let s = twoParts();
    s = liveDrop(s, 0);
    const bars = liveBars(s, s.count, s.count, false);
    expect(bars.slice(10, 30).every((b) => b.kind === 'lost')).toBe(true);
  });

  it('marks each bar by the earliest part that holds its frame, as a search over the parts would', () => {
    let s = say(liveStart(1), 'c1', 20);
    s = say(s, 'c1', 30);
    s = say(s, 'c2', 12);
    s = livePartStart(s, MS);
    s = feed(s, frames(15, -20));
    s = liveDrop(s, 1);
    for (const [n, end] of [[LIVE_BARS, s.count], [100, 120], [LIVE_COLUMNS, 60], [MIN_LIVE_FRAMES, 60]] as const) {
      const bars = liveBars(s, n, end);
      expect(bars).toHaveLength(n);
      bars.forEach((bar, i) => {
        const f = end - n + i;
        const part = s.parts.find((p) => !p.dropped && f >= p.from && (p.to === null || f < p.to));
        const inPart = bar.kind === 'kept' || bar.kind === 'open';
        expect(inPart && f >= 0 && f < s.count ? bar.kind : null).toBe(f >= 0 && f < s.count && part ? (part.to === null ? 'open' : 'kept') : null);
      });
    }
  });

  it('tells the waveform about frames about ten times a second, the first one at once', () => {
    expect(framePublishDue(null, 1000)).toBe(true);
    expect(framePublishDue(1000, 1000 + MS)).toBe(false);
    expect(framePublishDue(1000, 1000 + 2 * MS)).toBe(true);
    expect(framePublishDue(1000, 1000 + FRAME_PUBLISH_MS - 1)).toBe(false);
    // A clock that went back (a restarted stream) does not hold the waveform still.
    expect(framePublishDue(5000, 100)).toBe(true);
    let shown: number | null = null, told = 0;
    for (let at = 0; at < 60_000; at += MS) if (framePublishDue(shown, at)) { shown = at; told++; }
    expect(told / 60).toBeGreaterThan(9);
    expect(told / 60).toBeLessThan(12);
  });
});

describe('the silence switch (livePartsModel.ts, decision 194)', () => {
  /** Two parts in one chunk with 16 frames (0.7 s) of room between them, its file written; the switch on. */
  function twoParts(): LiveState {
    let s = say(liveStart(1, true), 'c1', 20);
    s = say(s, 'c1', 20, 22, 0);
    return liveChunkDone(s, 'c1', 'file:///c1.wav', (s.count - s.chunks['c1']!.at) * MS);
  }
  const shown = (s: LiveState, recording = false) => liveBoxes(s, s.count, s.count, recording).map((b) => [b.silence ? 'silence' : 'part', b.n]);

  it('boxes the silence between two parts as a part of its own, numbered between them; off, as before', () => {
    const s = twoParts();
    expect(shown(s)).toEqual([['part', 1], ['part', 3], ['silence', 2]]);
    const q = liveBoxes(s, s.count, s.count, false).find((b) => b.silence)!;
    expect([q.from, q.to]).toEqual([s.parts[0]!.to, s.parts[1]!.from]);
    expect(liveKeptCount(s)).toBe(3);
    expect(liveNext(s)).toBe(4);
    const off = liveSilenceSwitch(s, false);
    expect(shown(off)).toEqual([['part', 1], ['part', 2]]);
    expect(liveKeptCount(off)).toBe(2);
    expect(liveSilenceSwitch(off, false)).toBe(off);
  });

  it('keeps the silence in its place, cut from the chunk between its two parts, with its own levels', () => {
    const s = twoParts();
    const kept = liveKept(s);
    expect(kept.map((k) => !!k.silence)).toEqual([false, true, false]);
    expect(kept[1]).toMatchObject({ id: null, chunk: 'c1', uri: 'file:///c1.wav', fromMs: kept[0]!.toMs, toMs: kept[2]!.fromMs });
    expect(kept[1]!.toMs - kept[1]!.fromMs).toBeGreaterThanOrEqual(MIN_SILENCE_MS);
    expect(kept[1]!.levels).toHaveLength(16);
    expect(kept[1]!.levels.every((db) => Math.abs(db + 52) < 0.01)).toBe(true);
    expect(liveClip(s, { index: 0, silence: true })).toMatchObject({ fromMs: kept[0]!.toMs, toMs: kept[2]!.fromMs, from: s.parts[0]!.to });
    expect(liveClip(s, { index: 1, silence: true })).toBeNull();
  });

  it('follows its parts when their edges are dragged, as it always fills the room between them', () => {
    let s = twoParts();
    s = liveEdge(s, 0, 'to', s.parts[0]!.to! + 3);
    s = liveEdge(s, 1, 'from', s.parts[1]!.from - 2);
    const q = liveBoxes(s, s.count, s.count, false).find((b) => b.silence)!;
    expect([q.from, q.to]).toEqual([s.parts[0]!.to, s.parts[1]!.from]);
    expect(liveKept(s)[1]).toMatchObject({ fromMs: s.parts[0]!.toMs, toMs: s.parts[1]!.fromMs });
    // Dragged until less than MIN_SILENCE_MS is left, it is no longer a part.
    s = liveEdge(s, 0, 'to', s.parts[1]!.from - 5);
    expect(shown(s)).toEqual([['part', 1], ['part', 2]]);
  });

  it('boxes no silence across two chunks, a stop, a dropped part, or between parts apart in the passage', () => {
    // Across chunks: the room between them was never all kept.
    let s = say(twoParts(), 'c2', 10, 22, 60);
    expect(shown(s).filter(([k]) => k === 'silence')).toHaveLength(1);
    // A stop between them.
    let t = say(liveStart(1, true), 'c1', 20);
    t = liveSeam(t);
    t = say(t, 'c1', 20, 22, 10);
    expect(shown(t)).toEqual([['part', 1], ['part', 2]]);
    // Beside a dropped part: the silences either side go with it.
    let u = say(twoParts(), 'c1', 20, 22, 0);
    expect(shown(u).filter(([k]) => k === 'silence')).toHaveLength(2);
    u = liveDrop(u, 1);
    expect(liveBoxes(u, u.count, u.count, false).some((b) => b.silence)).toBe(false);
    // The dropped part's place filled by a part said later: it is not beside the one said before it.
    u = say(u, 'c1', 20, 22, 0);
    expect(liveBoxes(u, u.count, u.count, false).filter((b) => b.silence).map((b) => b.index)).toEqual([]);
  });

  it('boxes no silence shorter than MIN_SILENCE_MS', () => {
    let s = say(liveStart(1, true), 'c1', 20, 12);
    s = say(s, 'c1', 20, 22, 0);
    expect(s.parts[1]!.from - s.parts[0]!.to!).toBeLessThan(MIN_SILENCE_MS / MS);
    expect(shown(s)).toEqual([['part', 1], ['part', 2]]);
  });

  it('while recording, grows the silence after the last part until the next is said, and takes its number', () => {
    let s = say(liveStart(1, true), 'c1', 20);
    s = feed(s, frames(10, -52));
    expect(liveBoxes(s, s.count, s.count, true).find((b) => b.silence)).toMatchObject({ n: 2, open: true, from: s.parts[0]!.to, to: s.count });
    expect(liveNext(s, true)).toBe(2);
    // Stopped, nothing grows: the silence after the last part is not kept.
    expect(shown(s)).toEqual([['part', 1]]);
    expect(liveKept(s).filter((k) => k.silence)).toEqual([]);
    // The next part starts: the silence closes where it starts, and the part takes the number after it.
    s = livePartStart(s, MS);
    s = feed(s, frames(5, -20));
    expect(liveBoxes(s, s.count, s.count, true).map((b) => [b.silence ? 'silence' : 'part', b.n, b.open])).toEqual([['part', 1, false], ['part', 3, true], ['silence', 2, false]]);
    expect(liveNext(s, true)).toBe(3);
  });

  it('grows nothing once the last part\'s chunk is closed (the switch was off), or with the switch off', () => {
    let s = say(liveStart(1, true), 'c1', 20);
    s = liveChunkDone(s, 'c1', 'file:///c1.wav', (s.count - s.chunks['c1']!.at) * MS);
    s = feed(s, frames(10, -52));
    expect(shown(s, true)).toEqual([['part', 1]]);
    let t = say(liveStart(1), 'c1', 20);
    t = feed(t, frames(10, -52));
    expect(shown(t, true)).toEqual([['part', 1]]);
    expect(liveNext(t, true)).toBe(2);
  });

  it('shows sound in a silence box as kept with it, never as lost', () => {
    const cough = (on: boolean) => {
      let s = say(liveStart(1, on), 'c1', 20, 12);
      s = feed(s, frames(4, -30));
      s = feed(s, frames(12, -52));
      s = say(s, 'c1', 20, 80, 0);
      return liveBars(s, s.count, s.count, false).map((b) => b.kind);
    };
    expect(cough(false)).toContain('lost');
    expect(cough(true).filter((k) => k === 'lost')).toHaveLength(0);
  });
});

describe('boxes edited freely once stopped (livePartsModel.ts, LAN-199)', () => {
  /** Parts in one chunk, its file written: 10 frames of room, part (20 + 6), 16 of room, part, and `tail` frames of room. */
  function parts(n: number, on = false, tail = 16): LiveState {
    let s = say(liveStart(1, on), 'c1', 20);
    for (let k = 1; k < n; k++) s = say(s, 'c1', 20, k === n - 1 ? tail + 6 : 22, 0);
    return liveChunkDone(s, 'c1', 'file:///c1.wav', (s.count - s.chunks['c1']!.at) * MS);
  }
  const numbers = (s: LiveState) => liveNumbered(s).map((p) => (p.silence ? `s${p.n}` : `${p.index}:${p.n}`));
  const spans = (s: LiveState) => liveGaps(s).map((g) => [g.from, g.to]);

  it('stretches a box over a dropped neighbour\'s sound, never over another box', () => {
    let s = parts(3);
    const [, b, c] = s.parts;
    expect(liveEdgeRange(s, 0)!.hi).toBe(b!.from);
    s = liveDrop(s, 1);
    expect(liveEdgeRange(s, 0)!.hi).toBe(c!.from);
    s = liveEdge(s, 0, 'to', 10_000);
    expect(s.parts[0]!.to).toBe(c!.from);
    expect(liveKept(s)[0]!.toMs).toBeCloseTo(c!.fromMs!, 0);
  });

  it('finds the room no box covers in each written chunk, before, between and after the boxes', () => {
    const s = parts(2);
    expect(spans(s)).toEqual([[0, 10], [36, 52], [78, 94]]);
    // A dropped part's sound is room again; a chunk still being written has none.
    expect(spans(liveDrop(s, 0))).toEqual([[0, 52], [78, 94]]);
    expect(liveGaps(say(liveStart(1), 'c1', 20))).toEqual([]);
    // Where two chunks hold the same frames, the earlier one has them.
    let t = say(s, 'c2', 10, 22, 4);
    t = liveChunkDone(t, 'c2', 'file:///c2.wav', (t.count - t.chunks['c2']!.at) * MS);
    expect(t.chunks['c2']!.at).toBeLessThan(94);
    expect(liveGaps(t).filter((g) => g.chunk === 'c2').map((g) => g.from)).toEqual([94, t.parts[2]!.to]);
  });

  it('adds a box with a +, a part like any said, numbered in its place in time', () => {
    let s = parts(2);
    s = liveAdd(s, { chunk: 'c1', from: 36, to: 52 }, 'added');
    expect(numbers(s)).toEqual(['0:1', '2:2', '1:3']);
    expect(spans(s)).toEqual([[0, 10], [78, 94]]);
    expect(liveKept(s)[1]).toMatchObject({ id: 'added', chunk: 'c1', uri: 'file:///c1.wav' });
    expect(liveKept(s)[1]!.fromMs).toBeCloseTo(36 * MS, 5);
    expect(liveKept(s)[1]!.toMs).toBeCloseTo(52 * MS, 5);
    // Not over another box, not shorter than MIN_PART_FRAMES, not outside the room kept.
    expect(liveAdd(s, { chunk: 'c1', from: 40, to: 50 })).toBe(s);
    expect(liveAdd(s, { chunk: 'c1', from: 0, to: MIN_PART_FRAMES - 1 })).toBe(s);
    expect(liveAdd(s, { chunk: 'c1', from: 80, to: 200 })).toBe(s);
    // Before the first box, it goes first.
    s = liveAdd(s, { chunk: 'c1', from: 0, to: 10 });
    expect(numbers(s)).toEqual(['3:1', '0:2', '2:3', '1:4']);
    // Its edges move like any part's, and what is said next comes after everything.
    expect(liveEdgeRange(s, 2)).toEqual({ lo: 36, hi: 52 });
    s = say(liveSeam(s), 'c2', 10, 22, 30);
    expect(numbers(s).at(-1)).toBe('4:5');
  });

  it('fills a dropped part\'s free place, and what is said next follows on after it', () => {
    let s = liveDrop(parts(2), 0);
    expect(liveNext(s)).toBe(1);
    s = liveAdd(s, { chunk: 'c1', from: 10, to: 36 });
    expect(numbers(s)).toEqual(['2:1', '1:2']);
    expect(liveNext(s)).toBe(3);
    // A place filled by speech: a box added after it keeps the parts said next following on.
    let t = say(liveDrop(parts(2), 1), 'c2', 10, 22, 30);
    t = liveChunkDone(t, 'c2', 'file:///c2.wav', (t.count - t.chunks['c2']!.at) * MS);
    const gap = liveGaps(t).find((g) => g.chunk === 'c2' && g.from === t.parts[2]!.to)!;
    t = liveAdd(t, gap);
    t = say(liveSeam(t), 'c3', 10, 22, 30);
    expect(numbers(t)).toEqual(['0:1', '2:2', '3:3', '4:4']);
  });

  it('boxes the silence around an added box, as around a part said', () => {
    let s = parts(2, false, 34);
    s = liveAdd(s, { chunk: 'c1', from: 90, to: 112 });
    s = liveSilenceSwitch(s, true);
    expect(numbers(s)).toEqual(['0:1', 's2', '1:3', 's4', '2:5']);
    expect(liveKept(s).map((k) => !!k.silence)).toEqual([false, true, false, true, false]);
  });

  it('drops one silence with its ×: the numbers close up, and turning the switch on boxes it again', () => {
    let s = parts(3, true);
    expect(numbers(s)).toEqual(['0:1', 's2', '1:3', 's4', '2:5']);
    s = liveDropSilence(s, 0);
    expect(numbers(s)).toEqual(['0:1', '1:2', 's3', '2:4']);
    expect(liveKeptCount(s)).toBe(4);
    expect(liveKept(s).filter((k) => k.silence)).toHaveLength(1);
    expect(liveDropSilence(s, 0)).toBe(s);
    expect(liveDropSilence(s, 2)).toBe(s);
    // It stays dropped while its parts' edges move.
    s = liveEdge(s, 0, 'to', s.parts[0]!.to! - 2);
    expect(numbers(s)).toEqual(['0:1', '1:2', 's3', '2:4']);
    expect(numbers(liveSilenceSwitch(liveSilenceSwitch(s, false), true))).toEqual(['0:1', 's2', '1:3', 's4', '2:5']);
  });

  it('keeps the room through a pause of up to ROOM_KEPT_MS, and always with the silence switch on', () => {
    expect(keepRoomNow(false, null)).toBe(true);
    expect(keepRoomNow(false, ROOM_KEPT_MS - 1)).toBe(true);
    expect(keepRoomNow(false, ROOM_KEPT_MS)).toBe(false);
    expect(keepRoomNow(true, 10 * ROOM_KEPT_MS)).toBe(true);
  });
});

describe("where a stopped waveform's marks sit, and what a finger takes (livePartsModel.ts)", () => {
  const size = { w: 400, h: 100 };
  const row = size.h - MARK_SIZE / 2 - 4;

  it("puts a box's × in its corner, or under its middle when the box is narrow", () => {
    expect(dropSpot(100, 200, size)).toEqual({ cx: 200 - MARK_SIZE / 2 - 4, cy: row });
    expect(dropSpot(100, 120, size)).toEqual({ cx: 110, cy: row });
  });

  it('takes the × first, then an edge, then the box, and else slides the waveform', () => {
    const s = say(feed(liveStart(1), frames(10, -52)), 'c1', 40);
    const boxes = liveBoxes(s, 100, s.count, false);
    const bw = 4;
    const b = boxes[0]!;
    const x = dropSpot(...boxEdges(b, bw), size);
    expect(hitTest(x.cx, x.cy, boxes, bw, size, s, [], [])).toEqual({ kind: 'drop', index: b.index });
    expect(hitTest(b.from * bw + 1, 10, boxes, bw, size, s, [], [])).toEqual({ kind: 'edge', index: b.index, edge: 'from' });
    expect(hitTest(((b.from + b.to) / 2) * bw, 10, boxes, bw, size, s, [], [])).toEqual({ kind: 'box', index: b.index });
    expect(hitTest(size.w - 1, 10, boxes, bw, size, s, [], [])).toEqual({ kind: 'pan' });
  });
});
