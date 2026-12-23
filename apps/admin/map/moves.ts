/**
 * How work went over the map in the last days, for the replay (docs/stage-map.md): who was where, which way a dot
 * goes, and how much moved in each hour. sources/stageMap.ts makes the past; nothing here draws.
 */
import { stageOf, type StageMap } from './model';

/** One move: when (seconds), which item, the stage it left and the stage it came to. '' is no stage of the map. */
export type Move = [at: number, item: number, from: string, to: string];
export interface Past {
  /** The first and the last second. */
  from: number;
  now: number;
  /** Each item's name for a person. The first `videos` are videos, the others issues. */
  items: string[];
  videos: number;
  /** Where each item was at the start: an item can be at two stages, such as on YouTube and in the line for a film. */
  start: [item: number, stage: string][];
  /** In time order. */
  moves: Move[];
  /** The videos that YouTube had no film of at the start, each with the second when its first film was up, or null. */
  notUp?: [item: number, until: number | null][];
  /** What a person must know about how sure the past is. */
  note?: string;
}

/** How many videos and issues each stage had at one time, and how many of the videos were not on YouTube at all. */
export type Counts = Record<string, { videos: number; issues: number; notUp?: number }>;

/** Follows the moves to a time. Going back starts again from the start: a few thousand moves take a millisecond. */
export class Places {
  private at: Set<string>[] = [];
  private next = 0;
  private time = -Infinity;
  private readonly upFrom: Map<number, number>;
  constructor(private readonly past: Past) {
    this.upFrom = new Map((past.notUp ?? []).map(([item, until]) => [item, until ?? Infinity]));
    this.reset();
  }
  private reset() {
    this.at = this.past.items.map(() => new Set<string>());
    for (const [item, stage] of this.past.start) this.at[item]?.add(stage);
    this.next = 0;
    this.time = this.past.from;
  }
  /** Goes to a time, and gives the moves on the way there, none when it went back. */
  goTo(time: number): Move[] {
    const back = time < this.time;
    if (back) this.reset();
    const passed: Move[] = [];
    for (; this.next < this.past.moves.length && this.past.moves[this.next]![0] <= time; this.next += 1) {
      const move = this.past.moves[this.next]!;
      const [, item, from, to] = move;
      if (from) this.at[item]?.delete(from);
      if (to) this.at[item]?.add(to);
      passed.push(move);
    }
    this.time = time;
    return back ? [] : passed;
  }
  /** Whether YouTube had no film of this item at a time. */
  isNotUp(item: number, time = this.time): boolean { return time < (this.upFrom.get(item) ?? -Infinity); }
  /** How many videos YouTube had no film of at this time. */
  get notUp(): number { return [...this.upFrom.values()].filter((until) => this.time < until).length; }
  counts(): Counts {
    const out: Counts = {};
    this.at.forEach((stages, item) => {
      for (const s of stages) {
        const c = (out[s] ??= { videos: 0, issues: 0 });
        if (item < this.past.videos) c.videos += 1; else c.issues += 1;
        if (this.isNotUp(item)) c.notUp = (c.notUp ?? 0) + 1;
      }
    });
    return out;
  }
}

/** How many items moved in each hour, the oldest first. */
export function movesPerHour(past: Past): number[] {
  const hours = Array.from({ length: Math.max(1, Math.ceil((past.now - past.from) / 3600)) }, () => 0);
  for (const [at] of past.moves) {
    const i = Math.min(hours.length - 1, Math.floor((at - past.from) / 3600));
    if (i >= 0) hours[i]! += 1;
  }
  return hours;
}

/** The lines from one stage to another, by key: the fewest that the map has. Null when no lines lead there. */
export function wayBetween(map: StageMap, from: string, to: string): string[] | null {
  const came = new Map<string, { stage: string; line: string }>([[from, { stage: '', line: '' }]]);
  const todo = [from];
  for (const id of todo) {
    for (const exit of stageOf(map, id)?.exits ?? []) {
      if (!exit.to || (came.has(exit.to) && !(exit.to === to && to === from))) continue;
      came.set(exit.to, { stage: id, line: `${id}/${exit.id}` });
      if (exit.to === to) return linesTo(came, from, to);
      todo.push(exit.to);
    }
  }
  return null;
}
function linesTo(came: Map<string, { stage: string; line: string }>, from: string, to: string): string[] {
  const lines: string[] = [];
  let at = to;
  do {
    const step = came.get(at)!;
    lines.unshift(step.line);
    at = step.stage;
  } while (at !== from);
  return lines;
}
