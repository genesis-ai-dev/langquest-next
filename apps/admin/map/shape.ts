/**
 * The shape of a line (docs/stage-map.md). It is a row of parts that take turns: upright, flat, upright, … Each part
 * has one number, its place, so a line can never go past a point and come back for it. That was how loops came in the
 * trial of the map: a hand-placed line kept points, and had to pass each of them.
 *
 * The parts behave as the segments of a wire in LabVIEW: a person moves one part, and the parts beside it get longer
 * or shorter; a stage that moves takes the end of its line along, and the rest of the line stays.
 *
 * A line that found its own way must fit: it meets both its stages from outside, crosses no stage and never crosses
 * itself. One that does not fit any more finds its way again (route.ts). A line that a person placed goes where they
 * put it, as in draw.io, also under a stage: `kept` always finds a line with their parts, and only its ends give way.
 */
import type { Shape, Side } from './model';

export type Point = [x: number, y: number];
/** A stage on the map: its place and size, `in`: how far down lines enter its sides, `rows`: how far down each exit is. */
export interface Box { x: number; y: number; w: number; h: number; enterY: number; rows: Record<string, number> }

/** How far a line stays from a stage before it turns. */
export const MARGIN = 16;
/** The least space between a placed line and a stage it passes, and between a stage's side and the first turn. */
const CLEAR = 6;
const TURN = 8;
const CLOSE = 0.6;

const near = (a: number, b: number) => Math.abs(a - b) < CLOSE;
export const isFlat = (a: Point, b: Point) => near(a[1], b[1]);

/** The points without repeats, and without points in the middle of a straight part. */
export function tidy(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    const before = out[out.length - 2];
    if (last && near(last[0], p[0]) && near(last[1], p[1])) continue;
    if (last && before && ((near(last[0], before[0]) && near(p[0], last[0])) || (near(last[1], before[1]) && near(p[1], last[1])))) out.pop();
    const end = out[out.length - 1];
    if (!(end && near(end[0], p[0]) && near(end[1], p[1]))) out.push([p[0], p[1]]);
  }
  return out;
}

const span = (a: number, b: number): [number, number] => (a < b ? [a, b] : [b, a]);

/** Where two parts of a line meet, or null. Parts that lie on each other meet at the end of the later one. */
function meeting(a: Point, b: Point, c: Point, d: Point): Point | null {
  const [ax0, ax1] = span(a[0], b[0]);
  const [ay0, ay1] = span(a[1], b[1]);
  const [cx0, cx1] = span(c[0], d[0]);
  const [cy0, cy1] = span(c[1], d[1]);
  if (ax0 > cx1 + CLOSE || cx0 > ax1 + CLOSE || ay0 > cy1 + CLOSE || cy0 > ay1 + CLOSE) return null;
  const inside = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  return [inside(d[0], Math.max(ax0, cx0), Math.min(ax1, cx1)), inside(d[1], Math.max(ay0, cy0), Math.min(ay1, cy1))];
}

/** How often a line crosses or touches itself. */
export function selfCrossings(points: readonly Point[]): number {
  let n = 0;
  for (let i = 1; i < points.length; i += 1) for (let j = i + 2; j < points.length; j += 1) if (meeting(points[i - 1]!, points[i]!, points[j - 1]!, points[j]!)) n += 1;
  return n;
}

/** The line without its loops: where it comes back to itself, it goes on from there and leaves out the way round. */
export function withoutLoops(points: readonly Point[]): Point[] {
  let line = tidy(points);
  for (;;) {
    const cut = firstLoop(line);
    if (!cut) return line;
    line = tidy([...line.slice(0, cut.from), cut.at, ...line.slice(cut.to)]);
  }
}
function firstLoop(line: Point[]): { from: number; to: number; at: Point } | null {
  for (let i = 1; i < line.length; i += 1) {
    // The last part that comes back here, so that one cut takes out every loop between.
    for (let j = line.length - 1; j >= i + 2; j -= 1) {
      const at = meeting(line[i - 1]!, line[i]!, line[j - 1]!, line[j]!);
      if (at) return { from: i, to: j, at };
    }
  }
  return null;
}

/** Whether a line comes nearer to a stage than `space`. A space below zero lets it touch the stage's edge. */
export const touches = (points: readonly Point[], b: Pick<Box, 'x' | 'y' | 'w' | 'h'>, space = CLEAR): boolean => points.some((q, i) => {
  const p = points[i - 1];
  return !!p && Math.max(q[0], p[0]) > b.x - space && Math.min(q[0], p[0]) < b.x + b.w + space && Math.max(q[1], p[1]) > b.y - space && Math.min(q[1], p[1]) < b.y + b.h + space;
});

/** Where a line leaves its stage, and where it enters the other. */
export const startOf = (from: Box, exit: string, leave: 'left' | 'right'): Point => [leave === 'left' ? from.x : from.x + from.w, from.rows[exit] ?? from.enterY];
/** `at`: how far along that side, from 0 to 1, where a person put the end. Without it, the usual place of the side. */
export function endOf(to: Box, enter: Side, at?: number): Point {
  const along = (size: number, corner: number) => Math.round(Math.max(corner, Math.min(size - corner, at! * size)));
  if (enter === 'left' || enter === 'right') return [enter === 'left' ? to.x : to.x + to.w, at === undefined ? to.enterY : to.y + along(to.h, 12)];
  return [to.x + (at === undefined ? to.w / 2 : along(to.w, 16)), enter === 'top' ? to.y : to.y + to.h];
}
/** How far along a side a height or a distance is, from 0 to 1. Null when it is not beside that side. */
export function alongSide(to: Box, enter: Side, place: number): number | null {
  const [from, size, corner] = entersFlat(enter) ? [to.y, to.h, 12] : [to.x, to.w, 16];
  return place < from + corner || place > from + size - corner ? null : Math.round(((place - from) / size) * 1000) / 1000;
}
const entersFlat = (enter: Side) => enter === 'left' || enter === 'right';

export interface Ends { from: Box; to: Box; exit: string; leave: 'left' | 'right'; enter: Side; at?: number }

/** The line through these places of its parts, upright first; not yet checked. Null when the parts do not lead to the end. */
export function lineThrough(ends: Ends, places: readonly number[]): Point[] | null {
  const start = startOf(ends.from, ends.exit, ends.leave);
  const end = endOf(ends.to, ends.enter, ends.at);
  // An upright part comes before a flat end, and a flat part before an upright one.
  const wantsOdd = entersFlat(ends.enter);
  if ((places.length % 2 === 1) !== wantsOdd && !(places.length === 0 && wantsOdd && near(start[1], end[1]))) return null;
  const points: Point[] = [start];
  let at: Point = start;
  places.forEach((p, i) => {
    at = i % 2 === 0 ? [p, at[1]] : [at[0], p];
    points.push(at);
  });
  points.push(entersFlat(ends.enter) ? [at[0], end[1]] : [end[0], at[1]], end);
  return points;
}

/** Whether a line leaves and enters its stages from outside, at the sides it says, and with room to turn. */
function meetsEnds(points: readonly Point[], ends: Ends): boolean {
  const first = points[1]!;
  const last = points[points.length - 2]!;
  const start = points[0]!;
  const end = points[points.length - 1]!;
  const room = TURN;
  const straight = points.length === 2;
  if (!near(first[1], start[1])) return false;
  const out = ends.leave === 'right' ? first[0] - start[0] : start[0] - first[0];
  if (out < room) return false;
  if (straight) return true;
  if (entersFlat(ends.enter) !== near(last[1], end[1])) return false;
  return { left: end[0] - last[0], right: last[0] - end[0], top: end[1] - last[1], bottom: last[1] - end[1] }[ends.enter] >= room;
}

/** A line's parts as places, upright first, without its two ends. */
export function placesOf(points: readonly Point[]): number[] {
  const out: number[] = [];
  for (let i = 2; i < points.length - 1; i += 1) out.push(isFlat(points[i - 1]!, points[i]!) ? points[i]![1] : points[i]![0]);
  return out;
}

/**
 * The line of these places when it fits: no loop is left, it meets both stages, and it stays off every stage.
 * Null when it does not fit.
 */
export function fitting(ends: Ends, places: readonly number[], others: readonly Box[]): Point[] | null {
  const raw = lineThrough(ends, places);
  if (!raw) return null;
  const line = withoutLoops(raw);
  if (line.length < 2 || !meetsEnds(line, ends)) return null;
  if (others.some((b) => b !== ends.from && b !== ends.to && touches(line, b))) return null;
  return overOwnStage(line, ends) ? null : line;
}
/** A line may touch its own two stages only where it starts and ends. */
function overOwnStage(line: readonly Point[], ends: Ends): boolean {
  const inner = line.slice(1, -1);
  return (inner.length > 1 && (touches(inner, ends.from, 2) || touches(inner, ends.to, 2)))
    || (line.length > 2 && (touches(line.slice(1), ends.from, 0) || touches(line.slice(0, -1), ends.to, 0)));
}
/** Just outside a stage, before the end of a line: the x of an upright part, or the y of a flat one. */
function besideEnd(ends: Ends): number {
  const end = endOf(ends.to, ends.enter, ends.at);
  return { left: end[0] - MARGIN, right: end[0] + MARGIN, top: end[1] - MARGIN, bottom: end[1] + MARGIN }[ends.enter];
}
/** Just outside a stage, after the start of a line. */
const besideStart = ({ from, leave }: Ends) => (leave === 'right' ? from.x + from.w + MARGIN : from.x - MARGIN);

/** A part of a line: flat at a height, or upright at a distance. */
export interface PartAt { flat: boolean; at: number }
export const hasPart = (line: readonly Point[], p: PartAt) => line.some((q, i) => i > 0 && isFlat(line[i - 1]!, q) === p.flat && near(q[p.flat ? 1 : 0], p.at));

/**
 * The line that a person placed, with as many of its parts as its two ends allow. It always finds one. `held`: parts
 * that the person moves now, which count more than anything else; then the line rather makes one more step beside a
 * stage than give up a part. After a stage moved, it rather gives up the part beside that stage.
 */
export function kept(ends: Ends, places: readonly number[], held: readonly PartAt[] = []): { points: Point[]; cost: number } {
  const [first, last] = [besideStart(ends), besideEnd(ends)];
  const { from, to } = ends;
  const start = startOf(from, ends.exit, ends.leave);
  const end = endOf(to, ends.enter, ends.at);
  const flatEnd = entersFlat(ends.enter);
  const above = Math.min(from.y, to.y) - MARGIN;
  const below = Math.max(from.y + from.h, to.y + to.h) + MARGIN;
  const heads = [places, ...[from.y - MARGIN, from.y + from.h + MARGIN].map((y) => [first, y, ...places])];
  if (places.length) heads.push([first, ...places.slice(1)]);
  const round = flatEnd ? [to.y - MARGIN, to.y + to.h + MARGIN] : [to.x - MARGIN, to.x + to.w + MARGIN];
  const ways = heads.flatMap((head) => [head, [...head, last], head.slice(0, -1), [...head.slice(0, -1), last], ...round.map((side) => [...head, side, last])]);
  // The plain ways, for a line with no part that fits.
  if (flatEnd) ways.push([], [Math.round((start[0] + end[0]) / 2)], [first], [last], ...[above, below, Math.round((start[1] + end[1]) / 2), ...gapBetween(from, to)].map((y) => [first, y, last]));
  else ways.push([], [first, last], ...[to.x - MARGIN, to.x + to.w + MARGIN].flatMap((x) => [above, below].map((y) => [first, y, x, last])));
  // Two parts that a person brings level are one part, and the short part between them is gone. The line owes no way to it.
  const asPlaced = lineThrough(ends, places);
  const inOne = asPlaced && tidy(asPlaced);
  const wanted = places.map((at, i): PartAt => ({ flat: i % 2 === 1, at })).filter((p) => !inOne || hasPart(inOne, p));
  const lose = held.length ? 400 : 40;
  let best: { points: Point[]; cost: number } | null = null;
  for (const way of ways) {
    const raw = lineThrough(ends, way);
    if (!raw) continue;
    const points = withoutLoops(raw);
    if (points.length < 2 || !meetsEnds(points, ends)) continue;
    const cost = lineLength(points) / 10 + 30 * points.length + (overOwnStage(points, ends) ? 3000 : 0)
      + lose * wanted.filter((p) => !hasPart(points, p)).length + 5000 * held.filter((p) => !hasPart(points, p)).length;
    if (!best || cost < best.cost) best = { points, cost };
  }
  return best ?? { points: [start, [first, start[1]], [first, end[1]], end], cost: Infinity };
}
/** A line that a person placed, as it is on the map now: exactly as they left it, while its two ends allow that. */
export function settled(ends: Ends, places: readonly number[]): Point[] {
  const raw = lineThrough(ends, places);
  const line = raw && withoutLoops(raw);
  return line && line.length > 1 && meetsEnds(line, ends) ? line : kept(ends, places).points;
}
/** The height in the middle between two stages that lie over each other. */
function gapBetween(a: Box, b: Box): number[] {
  const [upper, lower] = a.y < b.y ? [a, b] : [b, a];
  return lower.y > upper.y + upper.h ? [Math.round((upper.y + upper.h + lower.y) / 2)] : [];
}

/**
 * The line with these places after one of its stages moved. The parts beside the stage get longer or shorter. When a
 * turn beside a stage has no room any more, only that turn moves. Null when that is not enough.
 */
export function stretched(ends: Ends, places: readonly number[], others: readonly Box[]): Point[] | null {
  const flatEnd = entersFlat(ends.enter);
  const end = endOf(ends.to, ends.enter, ends.at);
  const [first, last] = [besideStart(ends), besideEnd(ends)];
  if (!places.length && flatEnd) {
    // A straight line gets one turn in its middle.
    const start = startOf(ends.from, ends.exit, ends.leave);
    return fitting(ends, places, others) ?? fitting(ends, [Math.round((start[0] + end[0]) / 2)], others);
  }
  const withFirst = [first, ...places.slice(1)];
  const withLast = [...places.slice(0, -1), last];
  const withBoth = places.length > 1 ? [first, ...places.slice(1, -1), last] : withFirst;
  for (const wish of [places, withFirst, withLast, withBoth]) {
    const line = fitting(ends, wish, others);
    if (line) return line;
  }
  return null;
}

/** A corner that a person set while they draw a line, and whether the line goes to it flat first. */
export interface Corner { at: Point; flatFirst: boolean }

/** From one point to each corner in turn, with one turn between two of them. */
export function throughCorners(from: Point, corners: readonly Corner[]): Point[] {
  let last = from;
  return corners.flatMap(({ at, flatFirst }) => {
    const turn: Point = flatFirst ? [at[0], last[1]] : [last[0], at[1]];
    last = at;
    return [turn, at];
  });
}

/** The start of a line that a person draws: where it leaves the stage, and its first point outside. */
export function firstPoints(from: Box, exit: string, leave: 'left' | 'right'): [Point, Point] {
  const start = startOf(from, exit, leave);
  return [start, [start[0] + (leave === 'right' ? MARGIN : -MARGIN), start[1]]];
}

/** The line from an exit through a person's corners to a stage. */
export function joined(ends: Ends, corners: readonly Corner[], flatFirst: boolean): Point[] {
  const [start, out] = firstPoints(ends.from, ends.exit, ends.leave);
  const held = corners.flatMap(({ at }): PartAt[] => [{ flat: true, at: at[1] }, { flat: false, at: at[0] }]);
  const end = endOf(ends.to, ends.enter, ends.at);
  const before: Point = entersFlat(ends.enter) ? [besideEnd(ends), end[1]] : [end[0], besideEnd(ends)];
  const [one, other] = [flatFirst, !flatFirst].map((flat) => kept(ends, placesOf(withoutLoops([start, out, ...throughCorners(out, [...corners, { at: before, flatFirst: flat }]), end])), held));
  return (other!.cost < one!.cost ? other! : one!).points;
}

/** How far two lines lie on each other. */
export function together(a: readonly Point[], b: readonly Point[]): number {
  let sum = 0;
  for (let i = 1; i < a.length; i += 1) {
    for (let j = 1; j < b.length; j += 1) {
      const [p, q, r, s] = [a[i - 1]!, a[i]!, b[j - 1]!, b[j]!];
      const flat = isFlat(p, q);
      if (flat !== isFlat(r, s)) continue;
      const [across, along] = flat ? [1, 0] as const : [0, 1] as const;
      if (Math.abs(p[across] - r[across]) > 4) continue;
      const [lo, hi] = span(p[along], q[along]);
      const [lo2, hi2] = span(r[along], s[along]);
      sum += Math.max(0, Math.min(hi, hi2) - Math.max(lo, lo2));
    }
  }
  return sum;
}

/** Where lines to the same stage join: each point from which they go on in three directions or more. */
export function junctions(lines: readonly (readonly Point[])[]): Point[] {
  const found = new Map<string, Point>();
  for (const at of lines.flat()) {
    const directions = new Set<string>();
    for (const line of lines) {
      line.forEach((q, i) => {
        const p = line[i - 1];
        if (!p || !touches([p, q], { x: at[0], y: at[1], w: 0, h: 0 }, CLOSE)) return;
        for (const end of [p, q]) {
          const [dx, dy] = [end[0] - at[0], end[1] - at[1]];
          if (Math.abs(dx) + Math.abs(dy) > 2) directions.add(Math.abs(dx) > Math.abs(dy) ? `x${Math.sign(dx)}` : `y${Math.sign(dy)}`);
        }
      });
    }
    if (directions.size > 2) found.set(`${Math.round(at[0])},${Math.round(at[1])}`, at);
  }
  return [...found.values()];
}

/** A part of the map that lines to one stage share: a straight row of their parts, each on the next or at its end. */
export interface Trunk { flat: boolean; at: number; lo: number; hi: number; on: { key: string; parts: number[] }[] }

/**
 * Part `part` of the line `key`, with every part of the lines to the same stage that lies on it or goes on from it.
 * `along`: how far along it a person holds it. Then only the lines that go through that point are on it, so that a line
 * that is alone there can go away from the others.
 */
export function trunkOf(lines: ReadonlyMap<string, readonly Point[]>, key: string, part: number, along?: number): Trunk {
  const placeOf = (p: Point, q: Point) => {
    const flat = isFlat(p, q);
    const [lo, hi] = flat ? span(p[0], q[0]) : span(p[1], q[1]);
    return { flat, at: flat ? q[1] : q[0], lo, hi };
  };
  const held = lines.get(key)!;
  const trunk = placeOf(held[part - 1]!, held[part]!);
  const here = along === undefined ? 0 : Math.max(trunk.lo, Math.min(trunk.hi, along));
  const level = [...lines].flatMap(([k, points]) => points.slice(1).map((q, i) => ({ key: k, part: i + 1, ...placeOf(points[i]!, q) })))
    .filter((p) => p.flat === trunk.flat && Math.abs(p.at - trunk.at) < 1);
  const through = new Set([key, ...level.filter((p) => p.lo < here - 1 && p.hi > here + 1).map((p) => p.key)]);
  const left = along === undefined ? level : level.filter((p) => through.has(p.key));
  const on = new Map<string, number[]>();
  for (;;) {
    const next = left.findIndex((p) => p.lo <= trunk.hi + 1 && p.hi >= trunk.lo - 1);
    if (next < 0) break;
    const [p] = left.splice(next, 1);
    on.set(p!.key, [...(on.get(p!.key) ?? []), p!.part]);
    trunk.lo = Math.min(trunk.lo, p!.lo);
    trunk.hi = Math.max(trunk.hi, p!.hi);
  }
  return { ...trunk, on: [...on].map(([k, parts]) => ({ key: k, parts })) };
}

/** A line, and where a person moves some of its parts. */
export interface Moving { ends: Ends; points: readonly Point[]; moves: ReadonlyMap<number, number> }

/** The line with parts of it at other places. The first and the last part belong to the stages: there the line makes a step beside the stage. */
export function moveParts({ ends, points, moves }: Moving): Point[] {
  const start = points[0]!;
  const last = points.length - 1;
  const held = [...moves].map(([part, at]): PartAt => ({ flat: isFlat(points[part - 1]!, points[part]!), at }));
  if (last === 1) return kept(ends, [besideStart(ends), moves.get(1) ?? start[1], besideEnd(ends)], held).points;
  const places = placesOf(points).map((at, i) => moves.get(i + 2) ?? at);
  if (moves.has(last)) places.push(moves.get(last)!, besideEnd(ends));
  if (moves.has(1)) places.unshift(besideStart(ends), moves.get(1)!);
  return kept(ends, places, held).points;
}
/** Moves one part of one line. */
export const movePart = (ends: Ends, points: readonly Point[], part: number, place: number): Point[] => moveParts({ ends, points, moves: new Map([[part, place]]) });

/** The highest step between two parts that become one when a person brings the part beside a stage level with the next one. */
const STEP = 160;
/**
 * The line without its step, when a person brings the part beside a stage to the place of the next part in the same
 * direction. The end of that part stays at the stage, so the rest of the line comes to it: a line of three parts goes
 * straight, and its end moves along the side of the other stage. Null when that leaves the step.
 */
export function withoutStep(ends: Ends, points: readonly Point[], part: number, place: number): { ends: Ends; points: Point[] } | null {
  const last = points.length - 1;
  const next = part === 1 ? 3 : last - 2;
  if (last < 3 || (part !== 1 && part !== last) || next < 1 || next > last) return null;
  const axis = isFlat(points[part - 1]!, points[part]!) ? 1 : 0;
  const own = points[part]![axis];
  if (!near(place, points[next]![axis])) return null;
  if (last > 3) {
    if (Math.abs(place - own) > STEP) return null;
    const line = moveParts({ ends, points, moves: new Map([[next, own]]) });
    return line.length < points.length ? { ends, points: line } : null;
  }
  const [start, end] = [points[0]!, points[last]!];
  const ahead = ends.leave === 'right' ? end[0] - start[0] : start[0] - end[0];
  const at = ends.enter === ends.leave || ahead < TURN ? null : alongSide(ends.to, ends.enter, start[1]);
  if (at === null) return null;
  const { at: _, ...usual } = ends;
  const level = near(endOf(ends.to, ends.enter)[1], start[1]) ? usual : { ...usual, at };
  return { ends: level, points: [start, [end[0], start[1]]] };
}

/** The line with one half of a part at another place: the part breaks in its middle. `first`: the half nearer to the start moves. */
export function splitPart(ends: Ends, points: readonly Point[], part: number, first: boolean, place: number): Point[] {
  const [a, b] = [points[part - 1]!, points[part]!];
  const flat = isFlat(a, b);
  const at = flat ? a[1] : a[0];
  const middle = Math.round(flat ? (a[0] + b[0]) / 2 : (a[1] + b[1]) / 2);
  const last = points.length - 1;
  // At a stage the line keeps its end there, and makes a step beside it.
  const halves = first ? [...(part === 1 ? [besideStart(ends)] : []), place, middle, ...(part === last ? [] : [at])]
    : [...(part === 1 ? [] : [at]), middle, place, ...(part === last ? [besideEnd(ends)] : [])];
  const places = placesOf(points);
  if (part === 1) places.unshift(...halves);
  else if (part === last) places.push(...halves);
  else places.splice(part - 2, 1, ...halves);
  return kept(ends, places, [{ flat, at: place }]).points;
}

export const lineLength = (points: readonly Point[]) => points.reduce((sum, q, i) => (i ? sum + Math.abs(q[0] - points[i - 1]![0]) + Math.abs(q[1] - points[i - 1]![1]) : 0), 0);

/** The point `length` along a line. */
export function pointAt(points: readonly Point[], length: number): Point {
  let left = length;
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const size = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    if (left <= size) { const k = size ? Math.max(0, left) / size : 1; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; }
    left -= size;
  }
  return points[points.length - 1]!;
}

/** The nearest part of a line to a point: its number (part i ends at point i), and how far it is. */
export function nearestPart(points: readonly Point[], x: number, y: number): { part: number; distance: number } {
  let best = { part: 1, distance: Infinity };
  for (let i = 1; i < points.length; i += 1) {
    const [x0, x1] = span(points[i - 1]![0], points[i]![0]);
    const [y0, y1] = span(points[i - 1]![1], points[i]![1]);
    const distance = Math.max(x0 - x, 0, x - x1) + Math.max(y0 - y, 0, y - y1);
    if (distance < best.distance) best = { part: i, distance };
  }
  return best;
}

/** What to keep of a line a person placed. `areaAt`: the area at a height, and where it starts. */
export function shapeOf(points: readonly Point[], leave: 'left' | 'right', enter: Side, areaAt: (y: number) => { id: string; top: number }): Shape {
  return {
    leave, enter,
    bends: placesOf(points).map((at, i) => {
      if (i % 2 === 0) return { at: Math.round(at) };
      const area = areaAt(at);
      return { at: Math.round(at - area.top), area: area.id };
    })
  };
}
/** The places of a kept shape on the map now. */
export const placesFrom = (shape: Shape, tops: Record<string, number>): number[] => shape.bends.map((b) => b.at + (b.area ? tops[b.area] ?? 0 : 0));

/** The line's path, with round corners. A corner where lines join is sharp, so that they meet in the middle of the dot. */
export function pathOf(points: readonly Point[], round = 0, joints: readonly Point[] = []): string {
  let d = `M${points[0]![0]} ${points[0]![1]}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [a, b, c] = [points[i - 1]!, points[i]!, points[i + 1]!];
    const before = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    const after = Math.abs(c[0] - b[0]) + Math.abs(c[1] - b[1]);
    const r = joints.some((p) => Math.hypot(p[0] - b[0], p[1] - b[1]) < 1.5) ? 0 : Math.min(round, before / 2, after / 2);
    const from = [b[0] + ((a[0] - b[0]) / (before || 1)) * r, b[1] + ((a[1] - b[1]) / (before || 1)) * r];
    const to = [b[0] + ((c[0] - b[0]) / (after || 1)) * r, b[1] + ((c[1] - b[1]) / (after || 1)) * r];
    d += `L${from[0]} ${from[1]}Q${b[0]} ${b[1]} ${to[0]} ${to[1]}`;
  }
  const end = points[points.length - 1]!;
  return `${d}L${end[0]} ${end[1]}`;
}
