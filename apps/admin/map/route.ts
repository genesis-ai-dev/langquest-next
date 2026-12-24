/**
 * How each line of the map finds its way (docs/stage-map.md): flat and upright parts only, round the stages, with few
 * turns and few crossings. Lines to the same stage go in at one place, and share their way. A line that has a shape keeps it, also when a stage
 * at its end moves (shape.ts stretched), and new lines go round it.
 *
 * The way is the cheapest one (A*) on a grid of only the places a line may turn: beside each stage, at its middle and
 * at each exit's height. Then spread.ts puts lines side by side where they share a space.
 */
import type { Shape, Side } from './model';
import { endOf, isFlat, MARGIN, settled, placesFrom, stretched, tidy, withoutLoops, type Box, type Point } from './shape';
import { spread } from './spread';

/** A line to route. `to` is a stage, or `loose` a free point while a person pulls the line. */
export interface Edge { key: string; from: string; exit: string; to: string | null; loose?: Point; leave?: 'left' | 'right'; enter?: Side; /** How far along the side it goes in (model.ts Exit). */ at?: number; shape?: Shape }
export interface Route {
  /** As drawn. */
  points: Point[];
  /** As found, before lines were put side by side. */
  base: Point[];
  leave: 'left' | 'right';
  enter: Side;
  /** Lines with the same number go into the same stage at the same place, and may lie on each other. */
  net: number;
  /** It has its own shape: nothing here moves it. */
  held: boolean;
}
export type Routes = Record<string, Route>;

/** What a way costs, in points of its length. */
const COST = { turn: 55, turnAtLine: 25, cross: 60, throughStage: 3000 };
/** A line along one to the same stage costs less, along another one more. */
const SHARED = 0.35;
const BESIDE = 0.5;

/** Right, down, left, up. */
const STEP: readonly (readonly [number, number])[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
/** What a piece of line under a stage costs, more than its length. */
const underCost = (length: number) => COST.throughStage + length * 20;
const half = (v: number) => Math.round(v * 2) / 2;

/** The fewest turns from a place to a goal that is `di`, `dj` away, for a line that goes in `dir` and must arrive in `goal`. */
function turnsLeft(di: number, dj: number, dir: number, goal: number): number {
  if (dir === ((goal + 2) & 3)) return 2;
  if (dir === goal) return (goal & 1 ? di : dj) === 0 ? 0 : 2;
  // Across the goal's direction: one turn, or three if the line goes away from the goal.
  return di * STEP[dir]![0] + dj * STEP[dir]![1] < 0 ? 3 : 1;
}

interface Start { i: number; j: number; dir: number; cost: number }

/** A queue that gives the cheapest entry first. Two lists of numbers, not one of pairs: a search puts in 100,000. */
class Queue {
  private readonly costs: number[] = [];
  private readonly states: number[] = [];
  /** The cost of the entry that `pop` gave last. */
  cost = 0;
  get size() { return this.costs.length; }
  push(cost: number, state: number) {
    const { costs, states } = this;
    let i = costs.length;
    costs.push(cost);
    states.push(state);
    while (i > 0) {
      const up = (i - 1) >> 1;
      const above = costs[up]!;
      if (above <= cost) break;
      costs[i] = above;
      states[i] = states[up]!;
      i = up;
    }
    costs[i] = cost;
    states[i] = state;
  }
  /** The state of the cheapest entry. */
  pop(): number {
    const { costs, states } = this;
    const first = states[0]!;
    this.cost = costs[0]!;
    const cost = costs.pop()!;
    const state = states.pop()!;
    const size = costs.length;
    if (!size) return first;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      if (c + 1 < size && costs[c + 1]! < costs[c]!) c += 1;
      if (cost <= costs[c]!) break;
      costs[i] = costs[c]!;
      states[i] = states[c]!;
      i = c;
    }
    costs[i] = cost;
    states[i] = state;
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
  /** For each goal, what a line must pay at least from each place for its pieces under a stage. */
  private readonly unders = new Map<number, Float64Array>();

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

  /**
   * The least that any way from each place to this one pays for its pieces under a stage. Mostly 0. Where stages lie on
   * each other a line has to go under one, and without this the search tries every other place first.
   */
  private under(goal: number): Float64Array {
    const known = this.unders.get(goal);
    if (known) return known;
    const { xs, ys, size } = this;
    const w = xs.length;
    const least = new Float64Array(size).fill(Infinity);
    least[goal] = 0;
    // Most pieces cost nothing: those places wait in a list, and only the others in the queue.
    const free = [goal];
    const later = new Queue();
    while (free.length || later.size) {
      const fromFree = free.length > 0;
      const at = fromFree ? free.pop()! : later.pop();
      const cost = least[at]!;
      if (!fromFree && later.cost > cost) continue;
      const to = (next: number, covered: number, length: number) => {
        const all = cost + (covered ? underCost(length) : 0);
        if (all >= least[next]!) return;
        least[next] = all;
        if (covered) later.push(all, next); else free.push(next);
      };
      const [i, j] = [at % w, Math.floor(at / w)];
      if (i + 1 < w) to(at + 1, this.covered.flat[at]!, xs[i + 1]! - xs[i]!);
      if (i > 0) to(at - 1, this.covered.flat[at - 1]!, xs[i]! - xs[i - 1]!);
      if (j + 1 < ys.length) to(at + w, this.covered.upright[at]!, ys[j + 1]! - ys[j]!);
      if (j > 0) to(at - w, this.covered.upright[at - w]!, ys[j]! - ys[j - 1]!);
    }
    this.unders.set(goal, least);
    return least;
  }

  /** The cheapest way from a start to a goal. A state is a place on the grid and the direction the line came from. */
  find(starts: readonly Start[], goals: readonly Start[], net: number): { points: Point[]; dir: number } | null {
    const { xs, ys } = this;
    const w = xs.length;
    const cost = new Float64Array(this.size * 4).fill(Infinity);
    const cameFrom = new Int32Array(this.size * 4).fill(-1);
    const done = new Uint8Array(this.size * 4);
    const state = (s: Start) => (s.j * w + s.i) * 4 + s.dir;
    const goalCost = new Map(goals.map((g) => [state(g), g.cost]));
    const unders = goals.map((g) => this.under(g.j * w + g.i));
    // Never more than the real cost: along its own net a line pays 1 - SHARED for each point, and it pays each turn and
    // each piece under a stage.
    const atLeast = (i: number, j: number, dir: number) => {
      let least = Infinity;
      goals.forEach((g, n) => {
        const all = (1 - SHARED) * (Math.abs(xs[i]! - xs[g.i]!) + Math.abs(ys[j]! - ys[g.j]!))
          + COST.turn * turnsLeft(g.i - i, g.j - j, dir, g.dir) + unders[n]![j * w + i]! + g.cost;
        if (all < least) least = all;
      });
      return least;
    };
    const queue = new Queue();
    for (const s of starts) if (s.cost < cost[state(s)]!) { cost[state(s)] = s.cost; queue.push(s.cost + atLeast(s.i, s.j, s.dir), state(s)); }
    let best = -1;
    let bestCost = Infinity;
    while (queue.size) {
      const at = queue.pop();
      if (queue.cost >= bestCost) break;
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
        if (total < cost[to]! - 1e-6) { cost[to] = total; cameFrom[to] = at; queue.push(total + atLeast(ni, nj, next), to); }
      }
    }
    if (best < 0) return null;
    const points: Point[] = [];
    for (let s = best; s >= 0; s = cameFrom[s]!) points.unshift([xs[(s >> 2) % w]!, ys[Math.floor((s >> 2) / w)]!]);
    return { points, dir: best & 3 };
  }

  private stepCost(i: number, j: number, ni: number, nj: number, turns: boolean, net: number): number {
    const w = this.xs.length;
    const flat = j === nj;
    const piece = Math.min(j, nj) * w + Math.min(i, ni);
    const length = Math.abs(this.xs[ni]! - this.xs[i]!) + Math.abs(this.ys[nj]! - this.ys[j]!);
    let cost = length;
    if ((flat ? this.covered.flat : this.covered.upright)[piece]) cost += underCost(length);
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

/**
 * Where a line goes in: as a person chose, or as they placed it. If nobody chose, it is the left side, for all lines at
 * the same place, and a line leaves at the right side, as in LabVIEW: work goes from left to right.
 */
const sideOf = (e: Edge): Side => e.enter ?? (e.shape && !e.shape.auto ? e.shape.enter : 'left');
/** Whether a line can keep its shape: one that nobody placed must leave and go in where lines do now. */
const keeps = (e: Edge, side: Side) => !!e.shape && (!e.shape.auto || (e.shape.enter === side && e.shape.leave === (e.leave ?? 'right')));

/**
 * Every line's way. Lines to one stage that nobody placed go in at one place, as wires into a terminal do: lines that
 * join and then part again into the same stage say nothing. `tops`: where each area starts, for the lines that have a
 * shape. A line that found its own way and does not fit now finds another, and is not `held`; one that a person placed
 * always keeps its parts. `moving`: stages on their way to another place. Lines that do not join them
 * stay as they are, also under them.
 */
export function routeLines(boxes: Record<string, Box>, edges: readonly Edge[], tops: Record<string, number>, moving?: ReadonlySet<string>): Routes {
  const all = Object.values(boxes);
  const nets = new Map<string, number>();
  const place = (e: Edge) => (e.to ? `${sideOf(e)} ${e.at ?? ''} ${e.to}` : '?');
  for (const e of edges) { const k = place(e); if (!nets.has(k)) nets.set(k, nets.size + 1); }
  const netOf = (e: Edge) => nets.get(place(e))!;

  const out: Routes = {};
  const still = moving ? Object.entries(boxes).flatMap(([id, b]) => (moving.has(id) ? [] : [b])) : all;
  for (const e of edges) {
    if (!e.to || !keeps(e, sideOf(e))) continue;
    const passes = moving && !moving.has(e.from) && !moving.has(e.to) ? still : all;
    const held = heldRoute(e, boxes, passes, tops, netOf(e));
    if (held) out[e.key] = held;
  }

  const xs = all.flatMap((b) => [b.x - MARGIN, b.x + b.w / 2, b.x + b.w + MARGIN]);
  const ys = all.flatMap((b) => [b.y - MARGIN, b.enterY, b.y + b.h + MARGIN]);
  for (const e of edges) {
    ys.push(boxes[e.from]!.rows[e.exit] ?? boxes[e.from]!.enterY);
    if (e.loose) { xs.push(e.loose[0]); ys.push(e.loose[1]); }
    if (e.to) { const [x, y] = endOf(boxes[e.to]!, sideOf(e), e.at); xs.push(x); ys.push(y); }
  }
  for (const r of Object.values(out)) for (const [x, y] of r.base) { xs.push(x); ys.push(y); }
  const grid = new Grid(all, xs, ys);

  const find = (e: Edge) => findRoute(grid, e, boxes, netOf(e));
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
  for (const e of todo) { const r = find(e); if (r) { out[e.key] = r; grid.lay(r.base, r.net); } }
  // A second look for each line, now that the others have a place.
  if (todo.length > 1) for (const e of todo) { layAll(e.key); const r = find(e); if (r) out[e.key] = r; }

  spread(out, all);
  return out;
}

function heldRoute(e: Edge, boxes: Record<string, Box>, all: readonly Box[], tops: Record<string, number>, net: number): Route | null {
  const from = boxes[e.from];
  const to = e.to ? boxes[e.to] : undefined;
  if (!e.shape || !from || !to) return null;
  const { leave, enter } = e.shape;
  const ends = { from, to, exit: e.exit, leave: e.leave ?? leave, enter: e.enter ?? enter, ...(e.at === undefined ? {} : { at: e.at }) };
  const places = placesFrom(e.shape, tops);
  if (!e.shape.auto) { const points = settled(ends, places); return { points, base: points, leave: ends.leave, enter: ends.enter, net, held: true }; }
  const line = stretched(ends, places, all);
  return line ? { points: line, base: line, leave, enter, net, held: true } : null;
}

function findRoute(grid: Grid, e: Edge, boxes: Record<string, Box>, net: number): Route | null {
  const from = boxes[e.from]!;
  const to = e.to ? boxes[e.to]! : null;
  const row = from.rows[e.exit] ?? from.enterY;
  const starts: Start[] = [];
  if (e.leave === 'left') starts.push(grid.start(from.x - MARGIN, row, 2, 0));
  else starts.push(grid.start(from.x + from.w + MARGIN, row, 0, 0));
  const goals: Start[] = [];
  const side = sideOf(e);
  const end = to && endOf(to, side, e.at);
  if (end) {
    goals.push({
      left: grid.start(end[0] - MARGIN, end[1], 0, 0), top: grid.start(end[0], end[1] - MARGIN, 1, 0),
      right: grid.start(end[0] + MARGIN, end[1], 2, 0), bottom: grid.start(end[0], end[1] + MARGIN, 3, 0)
    }[side]);
  } else for (let dir = 0; dir < 4; dir += 1) goals.push(grid.start(e.loose![0], e.loose![1], dir, 0));

  const way = grid.find(starts, goals, net);
  if (!way) return null;
  const leave = way.points[0]![0] < from.x ? 'left' : 'right';
  const enter = to ? ENTER_BY_DIR[way.dir]! : 'left';
  const points: Point[] = [[leave === 'left' ? from.x : from.x + from.w, row], ...way.points];
  if (end) points.push(end);
  const base = withoutLoops(points);
  return { points: base, base, leave, enter, net, held: false };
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
