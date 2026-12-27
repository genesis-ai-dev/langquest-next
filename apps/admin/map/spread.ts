/**
 * Puts the lines of the map in the middle of the space between stages, and side by side where lines to different
 * stages share it (route.ts). Lines to the same stage stay on each other, so that they read as one line that gathers.
 * A line that has its own shape does not move.
 */
import type { Routes } from './route';
import { tidy, withoutLoops, type Box, type Point } from './shape';

/** The most space between two lines side by side. */
const APART = 11;
/** A space between stages wider than this is open ground: a line there stays where it was found. */
const CORRIDOR = 150;

interface Part {
  line: Point[];
  /** It ends at point `end` of the line. */
  end: number;
  /** Where it is, across its own direction, and how far along it reaches. */
  at: number;
  lo: number;
  hi: number;
  net: number;
  fixed: boolean;
  /** The free space it may move in. */
  least: number;
  most: number;
}
interface Track { net: number; parts: Part[]; order: number }

const CLOSE = 0.6;

export function spread(routes: Routes, boxes: readonly Box[]): void {
  const all = Object.values(routes);
  for (const r of all) r.points = r.base.map(([x, y]): Point => [x, y]);
  // Upright parts move left and right, then flat parts up and down; twice, because each changes how far the others reach.
  for (let pass = 0; pass < 4; pass += 1) {
    const across = pass % 2 === 0 ? 0 : 1;
    const parts = partsOf(routes, boxes, across);
    if (pass < 2) for (const p of parts) if (!p.fixed && p.most > p.least && p.most - p.least <= CORRIDOR) p.at = (p.least + p.most) / 2;
    for (const group of groupsOf(parts)) placeGroup(group, across);
    for (const p of parts) if (!p.fixed) { p.line[p.end]![across] = p.at; p.line[p.end - 1]![across] = p.at; }
  }
  // Two parts of one line can change places on the way: that would be a small loop.
  for (const r of all) r.points = r.held ? tidy(r.points) : withoutLoops(r.points);
}

/** The parts that lie across this axis: 0, the upright ones; 1, the flat ones. */
function partsOf(routes: Routes, boxes: readonly Box[], across: 0 | 1): Part[] {
  const along = across === 0 ? 1 : 0;
  const parts: Part[] = [];
  for (const r of Object.values(routes)) {
    const line = r.points;
    for (let i = 1; i < line.length; i += 1) {
      const [p, q] = [line[i - 1]!, line[i]!];
      if (Math.abs(p[across] - q[across]) >= CLOSE || Math.abs(p[along] - q[along]) < CLOSE) continue;
      const part: Part = {
        line, end: i, at: q[across], lo: Math.min(p[along], q[along]), hi: Math.max(p[along], q[along]), net: r.net,
        fixed: r.held || i === 1 || i === line.length - 1, least: -Infinity, most: Infinity
      };
      for (const b of boxes) {
        const [start, size, sideStart, sideSize] = across === 0 ? [b.x, b.w, b.y, b.h] : [b.y, b.h, b.x, b.w];
        if (sideStart + sideSize <= part.lo - 6 || sideStart >= part.hi + 6) continue;
        if (start + size <= part.at + 1) part.least = Math.max(part.least, start + size + 9);
        // An arrow's head needs more room before a stage's left side than a line below another needs.
        if (start >= part.at - 1) part.most = Math.min(part.most, start - (across === 0 ? 17 : 9));
      }
      parts.push(part);
    }
  }
  return parts;
}

/** Parts that lie on or right beside each other, together. */
function groupsOf(parts: Part[]): Part[][] {
  const left = new Set([...parts].sort((a, b) => a.at - b.at || a.lo - b.lo));
  const groups: Part[][] = [];
  for (const first of left) {
    left.delete(first);
    const group = [first];
    for (const g of group) {
      for (const p of left) if (Math.abs(p.at - g.at) < 9 && p.lo < g.hi + 4 && p.hi > g.lo - 4) { left.delete(p); group.push(p); }
    }
    if (group.length > 1) groups.push(group);
  }
  return groups;
}

function placeGroup(group: Part[], across: 0 | 1): void {
  const tracks: Track[] = [];
  for (const p of group) {
    const track = tracks.find((l) => l.net === p.net);
    if (track) track.parts.push(p); else tracks.push({ net: p.net, parts: [p], order: 0 });
  }
  const middle = group.reduce((sum, p) => sum + p.at, 0) / group.length;
  if (tracks.length < 2) {
    const at = group.find((p) => p.fixed)?.at ?? middle;
    for (const p of group) if (!p.fixed) p.at = at;
    return;
  }
  for (const a of tracks) a.order = tracks.reduce((sum, b) => sum + (a === b ? 0 : Math.sign(goesAfter(a, b, across))), 0);
  tracks.sort((a, b) => a.order - b.order || a.parts[0]!.at - b.parts[0]!.at);

  const least = Math.max(...group.map((p) => p.least));
  const most = Math.min(...group.map((p) => p.most));
  const gap = Math.min(APART, (most > least ? most - least : 40) / Math.max(1, tracks.length - 1));
  const width = gap * (tracks.length - 1);
  const held = tracks.findIndex((l) => l.parts.some((p) => p.fixed));
  let first = middle - width / 2;
  if (held >= 0) first = tracks[held]!.parts.find((p) => p.fixed)!.at - held * gap;
  else if (most > least) first = Math.max(least, Math.min(first, most - width));
  tracks.forEach((l, i) => { for (const p of l.parts) if (!p.fixed) p.at = first + i * gap; });
}

/** Which of two tracks goes first: the one whose lines turn that way inside the space they share, so that they cross less. */
function goesAfter(a: Track, b: Track, across: 0 | 1): number {
  let vote = 0;
  for (const s of a.parts) {
    for (const t of b.parts) {
      if (s.lo > t.hi || t.lo > s.hi) continue;
      if (s.lo > t.lo + 1) vote += turnOf(s, 'lo', across);
      else if (t.lo > s.lo + 1) vote -= turnOf(t, 'lo', across);
      else vote += (turnOf(s, 'lo', across) - turnOf(t, 'lo', across)) / 2;
      if (s.hi < t.hi - 1) vote += turnOf(s, 'hi', across);
      else if (t.hi < s.hi - 1) vote -= turnOf(t, 'hi', across);
      else vote += (turnOf(s, 'hi', across) - turnOf(t, 'hi', across)) / 2;
    }
  }
  return vote;
}

/** Which way a line goes on at an end of a part: -1, 1, or 0 when the line ends there. */
function turnOf(p: Part, at: 'lo' | 'hi', across: 0 | 1): number {
  const along = across === 0 ? 1 : 0;
  const startsLow = p.line[p.end - 1]![along] < p.line[p.end]![along];
  const here = (at === 'lo') === startsLow ? p.end - 1 : p.end;
  const next = here === p.end ? p.line[p.end + 1] : p.line[p.end - 2];
  return next ? Math.sign(next[across] - p.line[here]![across]) : 0;
}
