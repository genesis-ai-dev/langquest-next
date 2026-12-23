/**
 * How each line of the map finds its way (docs/stage-map.md): flat and upright parts only, round the stages, with few
 * turns and few crossings. Lines to the same stage go in at one place, and share their way. A line that has a shape keeps it, also when a stage
 * at its end moves (shape.ts stretched), and new lines go round it.
 *
 * The way is the cheapest one (A*) on a grid of only the places a line may turn: beside each stage, at its middle and
 * at each exit's height. Then spread.ts puts lines side by side where they share a space.
 */
import type { Shape, Side } from './model';
import { isFlat, MARGIN, placesFrom, stretched, tidy, withoutLoops, type Box, type Point } from './shape';
import { spread } from './spread';

/** A line to route. `to` is a stage, or `loose` a free point while a person pulls the line. */
export interface Edge { key: string; from: string; exit: string; to: string | null; loose?: Point; leave?: 'left' | 'right'; enter?: Side; shape?: Shape }
export interface Route {
  /** As drawn. */
  points: Point[];
  /** As found, before lines were put side by side. */
  base: Point[];
  leave: 'left' | 'right';
  enter: Side;
  /** Lines with the same number go to the same stage, and may lie on each other. */
  net: number;
  /** It has its own shape: nothing here moves it. */
  held: boolean;
}
export type Routes = Record<string, Route>;

/** What a way costs, in points of its length. */
const COST = { turn: 55, turnAtLine: 25, cross: 60, throughStage: 3000, leaveLeft: 55, enterTop: 85, enterRight: 70 };
/** A line along one to the same stage costs less, along another one more. */
const SHARED = 0.35;
const BESIDE = 0.5;

/** Right, down, left, up. */
const STEP: readonly (readonly [number, number])[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const half = (v: number) => Math.round(v * 2) / 2;

interface Start { i: number; j: number; dir: number; cost: number }

/** A queue that gives the cheapest entry first. */
class Queue {
  private heap: [cost: number, state: number][] = [];
  get size() { return this.heap.length; }
  push(cost: number, state: number) {
    const h = this.heap;
    let i = h.push([cost, state]) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (h[up]![0] <= h[i]![0]) break;
      [h[up], h[i]] = [h[i]!, h[up]!];
      i = up;
    }
  }
  pop(): [cost: number, state: number] {
    const h = this.heap;
    const first = h[0]!;
    const last = h.pop()!;
    if (h.length) {
      h[0] = last;
      for (let i = 0; ;) {
        let c = 2 * i + 1;
        if (c >= h.length) break;
        if (c + 1 < h.length && h[c + 1]![0] < h[c]![0]) c += 1;
        if (h[i]![0] <= h[c]![0]) break;
        [h[c], h[i]] = [h[i]!, h[c]!];
        i = c;
      }
    }
    return first;
  }
}

/** The places where lines may turn, which of its pieces a stage covers, and which lines already use a piece. */
class Grid {
  readonly xs: number[];
  readonly ys: number[];
  private readonly xAt: Map<number, number>;
  private readonly yAt: Map<number, number>;
  private readonly covered: { flat: Uint8Array; upright: Uint8Array };
  /** 0: no line. A net's number: only lines of that net. -1: lines of more than one. */
  private readonly used: { flat: Int32Array; upright: Int32Array; flatAt: Int32Array; uprightAt: Int32Array };
  private readonly size: number;

  constructor(boxes: readonly Box[], xs: number[], ys: number[]) {
    // One more way outside every stage, so that a line can also enter the last stage from its far side.
    const lines = (values: number[]) => {
      const all = [...new Set([...values, Math.min(...values) - 14, Math.max(...values) + 14].map(half))];
      return all.sort((a, b) => a - b);
    };
    this.xs = lines(xs);
    this.ys = lines(ys);
    this.xAt = new Map(this.xs.map((v, i) => [v, i]));
    this.yAt = new Map(this.ys.map((v, i) => [v, i]));
    this.size = this.xs.length * this.ys.length;
    this.covered = { flat: new Uint8Array(this.size), upright: new Uint8Array(this.size) };
    const none = () => new Int32Array(this.size);
    this.used = { flat: none(), upright: none(), flatAt: none(), uprightAt: none() };
    for (const b of boxes) this.cover(b);
  }

  private cover(b: Box) {
    const edge = MARGIN - 1;
    const [left, right, top, bottom] = [b.x - edge, b.x + b.w + edge, b.y - edge, b.y + b.h + edge];
    const { xs, ys } = this;
    for (let j = 0; j < ys.length; j += 1) {
      for (let i = 0; i < xs.length; i += 1) {
        const [x, y, at] = [xs[i]!, ys[j]!, j * xs.length + i];
        if (y > top && y < bottom && i + 1 < xs.length && xs[i + 1]! > left && x < right) this.covered.flat[at] = 1;
        if (x > left && x < right && j + 1 < ys.length && ys[j + 1]! > top && y < bottom) this.covered.upright[at] = 1;
      }
    }
  }

  clear() {
    for (const list of Object.values(this.used)) list.fill(0);
  }

  /** Notes that a line of this net goes along these points. */
  lay(points: readonly Point[], net: number) {
    const mark = (list: Int32Array, i: number) => { list[i] = list[i] === 0 || list[i] === net ? net : -1; };
    for (let q = 1; q < points.length; q += 1) {
      const [a, b] = [this.xAt.get(half(points[q - 1]![0])), this.xAt.get(half(points[q]![0]))];
      const [c, d] = [this.yAt.get(half(points[q - 1]![1])), this.yAt.get(half(points[q]![1]))];
      if (a === undefined || b === undefined || c === undefined || d === undefined) continue;
      const w = this.xs.length;
      if (c === d) {
        for (let i = Math.min(a, b); i <= Math.max(a, b); i += 1) { mark(this.used.flatAt, c * w + i); if (i < Math.max(a, b)) mark(this.used.flat, c * w + i); }
      } else if (a === b) {
        for (let j = Math.min(c, d); j <= Math.max(c, d); j += 1) { mark(this.used.uprightAt, j * w + a); if (j < Math.max(c, d)) mark(this.used.upright, j * w + a); }
      }
    }
  }

  start(x: number, y: number, dir: number, cost: number): Start { return { i: this.xAt.get(half(x))!, j: this.yAt.get(half(y))!, dir, cost }; }

  /** The cheapest way from a start to a goal. A state is a place on the grid and the direction the line came from. */
  find(starts: readonly Start[], goals: readonly Start[], net: number): { points: Point[]; dir: number; cost: number } | null {
    const { xs, ys } = this;
    const w = xs.length;
    const cost = new Float64Array(this.size * 4).fill(Infinity);
    const cameFrom = new Int32Array(this.size * 4).fill(-1);
    const done = new Uint8Array(this.size * 4);
    const state = (s: Start) => (s.j * w + s.i) * 4 + s.dir;
    const goalCost = new Map(goals.map((g) => [state(g), g.cost]));
    // Never more than the real cost: along its own net a line pays 1 - SHARED for each point.
    const atLeast = (i: number, j: number) => {
      let least = Infinity;
      for (const g of goals) {
        const all = Math.abs(xs[i]! - xs[g.i]!) + Math.abs(ys[j]! - ys[g.j]!) + g.cost;
        if (all < least) least = all;
      }
      return 0.6 * least;
    };
    const queue = new Queue();
    for (const s of starts) if (s.cost < cost[state(s)]!) { cost[state(s)] = s.cost; queue.push(s.cost + atLeast(s.i, s.j), state(s)); }
    let best = -1;
    let bestCost = Infinity;
    while (queue.size) {
      const [least, at] = queue.pop();
      if (least >= bestCost) break;
      if (done[at]) continue;
      done[at] = 1;
      const end = goalCost.get(at);
      if (end !== undefined && cost[at]! + end < bestCost) { bestCost = cost[at]! + end; best = at; }
      const dir = at & 3;
      const place = at >> 2;
      const i = place % w;
      const j = (place - i) / w;
      for (let next = 0; next < 4; next += 1) {
        if (next === ((dir + 2) & 3)) continue;
        const ni = i + STEP[next]![0];
        const nj = j + STEP[next]![1];
        if (ni < 0 || nj < 0 || ni >= w || nj >= ys.length) continue;
        const total = cost[at]! + this.stepCost(i, j, ni, nj, next !== dir, net);
        const to = (nj * w + ni) * 4 + next;
        if (total < cost[to]! - 1e-6) { cost[to] = total; cameFrom[to] = at; queue.push(total + atLeast(ni, nj), to); }
      }
    }
    if (best < 0) return null;
    const points: Point[] = [];
    for (let s = best; s >= 0; s = cameFrom[s]!) points.unshift([xs[(s >> 2) % w]!, ys[Math.floor((s >> 2) / w)]!]);
    return { points, dir: best & 3, cost: bestCost };
  }

  private stepCost(i: number, j: number, ni: number, nj: number, turns: boolean, net: number): number {
    const w = this.xs.length;
    const flat = j === nj;
    const piece = Math.min(j, nj) * w + Math.min(i, ni);
    const length = Math.abs(this.xs[ni]! - this.xs[i]!) + Math.abs(this.ys[nj]! - this.ys[j]!);
    let cost = length;
    if ((flat ? this.covered.flat : this.covered.upright)[piece]) cost += COST.throughStage + length * 20;
    const along = (flat ? this.used.flat : this.used.upright)[piece]!;
    if (along === net) cost -= length * SHARED;
    else if (along) cost += length * BESIDE + 10;
    const here = j * w + i;
    const across = (flat ? this.used.uprightAt : this.used.flatAt)[here]!;
    const same = (flat ? this.used.flatAt : this.used.uprightAt)[here]!;
    const others = (used: number) => used !== 0 && used !== net;
    if (turns) cost += COST.turn + (others(across) || others(same) ? COST.turnAtLine : 0);
    else if (others(across)) cost += COST.cross;
    return cost;
  }
}

const ENTER_BY_DIR: readonly Side[] = ['left', 'top', 'right', 'bottom'];

/** The side that most of these have; the left one first. */
const mostUsed = (sides: readonly Side[]): Side | undefined => ENTER_BY_DIR.filter((s) => sides.includes(s)).sort((a, b) => sides.filter((s) => s === b).length - sides.filter((s) => s === a).length)[0];
/** Where the lines to one stage go in: as a person chose, or as the lines that have a shape do. */
const sideOf = (into: readonly Edge[]): Side | undefined => mostUsed(into.flatMap((e) => e.enter ?? []))
  ?? mostUsed(into.flatMap((e) => (e.shape && !e.shape.auto ? e.shape.enter : [])))
  ?? mostUsed(into.flatMap((e) => e.shape?.enter ?? []));

/**
 * Every line's way. All lines to one stage go in at one place, as wires into a terminal do: lines that join and then
 * part again into the same stage say nothing. `tops`: where each area starts, for the lines that have a shape. A line whose shape cannot fit now
 * finds its own way, and is not `held`. `moving`: a stage on its way to another place. Lines that do not join it stay
 * as they are, also under it.
 */
export function routeLines(boxes: Record<string, Box>, edges: readonly Edge[], tops: Record<string, number>, moving?: string): Routes {
  const all = Object.values(boxes);
  const nets = new Map<string, number>();
  for (const e of edges) { const k = e.to ?? '?'; if (!nets.has(k)) nets.set(k, nets.size + 1); }
  const netOf = (e: Edge) => nets.get(e.to ?? '?')!;

  const into = new Map<string, Edge[]>();
  for (const e of edges) if (e.to) into.set(e.to, [...(into.get(e.to) ?? []), e]);
  const sides = new Map([...into].map(([to, lines]) => [to, sideOf(lines)]));

  const out: Routes = {};
  for (const e of edges) {
    if (e.shape && e.shape.enter !== sides.get(e.to ?? '')) continue;
    const passes = moving && e.from !== moving && e.to !== moving ? all.filter((b) => b !== boxes[moving]) : all;
    const held = heldRoute(e, boxes, passes, tops, netOf(e));
    if (held) out[e.key] = held;
  }

  const xs = all.flatMap((b) => [b.x - MARGIN, b.x + b.w / 2, b.x + b.w + MARGIN]);
  const ys = all.flatMap((b) => [b.y - MARGIN, b.enterY, b.y + b.h + MARGIN]);
  for (const e of edges) {
    ys.push(boxes[e.from]!.rows[e.exit] ?? boxes[e.from]!.enterY);
    if (e.loose) { xs.push(e.loose[0]); ys.push(e.loose[1]); }
  }
  for (const r of Object.values(out)) for (const [x, y] of r.base) { xs.push(x); ys.push(y); }
  const grid = new Grid(all, xs, ys);

  const find = (e: Edge, side = sides.get(e.to ?? '')) => findRoute(grid, e, boxes, netOf(e), side);
  const layAll = (without?: string) => {
    grid.clear();
    for (const e of edges) if (out[e.key] && e.key !== without) grid.lay(out[e.key]!.base, netOf(e));
  };
  // Short lines first: they have the least choice.
  const apart = (e: Edge) => {
    const a = boxes[e.from]!;
    const b = e.to ? boxes[e.to]! : null;
    return Math.abs((b?.x ?? e.loose![0]) - a.x - a.w) + Math.abs((b?.enterY ?? e.loose![1]) - (a.rows[e.exit] ?? a.enterY));
  };
  const todo = edges.filter((e) => !out[e.key]).sort((a, b) => apart(a) - apart(b));
  layAll();
  for (const e of todo) { const r = find(e); if (r) { out[e.key] = r.route; grid.lay(r.route.base, r.route.net); } }
  for (const [to, lines] of into) {
    const used = ENTER_BY_DIR.filter((side) => lines.some((e) => out[e.key]?.enter === side));
    if (sides.get(to) || used.length < 2) continue;
    // Each line alone would go in at another side. Work goes from left to right, so all take the left side if one of
    // them does. If none does, they take the side that costs least for all of them.
    const ways = (used.includes('left') ? used.slice(0, 1) : used).map((side) => {
      grid.clear();
      for (const e of edges) if (out[e.key] && e.to !== to) grid.lay(out[e.key]!.base, netOf(e));
      const found = lines.map((e) => { const r = find(e, side); if (r) grid.lay(r.route.base, r.route.net); return r; });
      return { side, found, cost: found.reduce((sum, r) => sum + (r?.cost ?? Infinity), 0) };
    });
    const best = ways.sort((a, b) => a.cost - b.cost)[0]!;
    sides.set(to, best.side);
    lines.forEach((e, i) => { const r = best.found[i]; if (r) out[e.key] = r.route; });
  }
  // A second look for each line, now that the others have a place.
  if (todo.length > 1) for (const e of todo) { layAll(e.key); const r = find(e, sides.get(e.to ?? '') ?? out[e.key]?.enter); if (r) out[e.key] = r.route; }

  spread(out, all);
  return out;
}

function heldRoute(e: Edge, boxes: Record<string, Box>, all: readonly Box[], tops: Record<string, number>, net: number): Route | null {
  const from = boxes[e.from];
  const to = e.to ? boxes[e.to] : undefined;
  if (!e.shape || !from || !to) return null;
  const { leave, enter } = e.shape;
  const line = stretched({ from, to, exit: e.exit, leave, enter }, placesFrom(e.shape, tops), all);
  return line ? { points: line, base: line, leave, enter, net, held: true } : null;
}

function findRoute(grid: Grid, e: Edge, boxes: Record<string, Box>, net: number, side?: Side): { route: Route; cost: number } | null {
  const from = boxes[e.from]!;
  const to = e.to ? boxes[e.to]! : null;
  const row = from.rows[e.exit] ?? from.enterY;
  const starts: Start[] = [];
  if (e.leave !== 'left') starts.push(grid.start(from.x + from.w + MARGIN, row, 0, 0));
  if (e.leave !== 'right') starts.push(grid.start(from.x - MARGIN, row, 2, COST.leaveLeft));
  const goals: Start[] = [];
  if (to) {
    const at: Record<Side, Start> = {
      left: grid.start(to.x - MARGIN, to.enterY, 0, 0),
      top: grid.start(to.x + to.w / 2, to.y - MARGIN, 1, COST.enterTop),
      bottom: grid.start(to.x + to.w / 2, to.y + to.h + MARGIN, 3, COST.enterTop),
      right: grid.start(to.x + to.w + MARGIN, to.enterY, 2, COST.enterRight)
    };
    goals.push(...(side ? [at[side]] : Object.values(at)));
  } else for (let dir = 0; dir < 4; dir += 1) goals.push(grid.start(e.loose![0], e.loose![1], dir, 0));

  const way = grid.find(starts, goals, net);
  if (!way) return null;
  const leave = way.points[0]![0] < from.x ? 'left' : 'right';
  const enter = to ? ENTER_BY_DIR[way.dir]! : 'left';
  const points: Point[] = [[leave === 'left' ? from.x : from.x + from.w, row], ...way.points];
  if (to) points.push({ left: [to.x, to.enterY], right: [to.x + to.w, to.enterY], top: [to.x + to.w / 2, to.y], bottom: [to.x + to.w / 2, to.y + to.h] }[enter] as Point);
  const base = withoutLoops(points);
  return { route: { points: base, base, leave, enter, net, held: false }, cost: way.cost };
}

/** How often lines to different stages cross, how far they lie on each other, and how much line there is: for tests and for "Arrange". */
export function lineScore(routes: Routes): { length: number; turns: number; crossings: number; together: number } {
  const parts = Object.values(routes).flatMap((r) => tidy(r.points).flatMap((q, i, line) => {
    const p = line[i - 1];
    if (!p) return [];
    const flat = isFlat(p, q);
    const [lo, hi] = flat ? [p[0], q[0]].sort((a, b) => a - b) : [p[1], q[1]].sort((a, b) => a - b);
    return [{ flat, at: flat ? p[1] : p[0], lo: lo!, hi: hi!, net: r.net }];
  }));
  let crossings = 0;
  let together = 0;
  parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
    if (a.net === b.net) return;
    if (a.flat === b.flat) { if (Math.abs(a.at - b.at) < 3) together += Math.max(0, Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo)); }
    else if (a.at > b.lo + 1 && a.at < b.hi - 1 && b.at > a.lo + 1 && b.at < a.hi - 1) crossings += 1;
  }));
  return { length: Math.round(parts.reduce((s, p) => s + p.hi - p.lo, 0)), turns: Object.values(routes).reduce((s, r) => s + r.points.length - 2, 0), crossings, together: Math.round(together) };
}
