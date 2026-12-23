/**
 * "Arrange" on the map: each stage goes in a column after the stage that sends work to it, in the order that gives
 * the fewest crossings. So work goes from left to right, and from top to bottom, as in LabVIEW and in most node editors.
 * The usual way through the stages is a straight row, and the other ways are below or above it.
 */
import type { Stage } from './model';
import { COLUMN } from './steps';

/** Between two stages in a column: lines go through here side by side. */
const GAP = 60;
/** The first way out of a stage is the usual one: the stage after it stands beside it, so that this way is a straight row. */
const pullOf = (link: Link) => (link[2] === 0 ? 400 : 1);
type Link = [from: string, to: string, exit: number];

/** The places of the stages of one area, from its top left corner. */
export function arrange(stages: readonly Stage[], heights: Record<string, number>): Record<string, { x: number; y: number }> {
  const links = forwardLinks(stages);
  const column = columnsOf(stages, links);
  const columns: string[][] = [];
  for (const s of [...stages].sort((a, b) => a.y - b.y)) (columns[column[s.id]!] ??= []).push(s.id);
  for (let i = 0; i < columns.length; i += 1) columns[i] ??= [];
  const ordered = fewestCrossings(columns, links, column);
  const y = heightsNear(ordered, links, heights);
  const top = Math.min(...Object.values(y));
  return Object.fromEntries(ordered.flatMap((ids, i) => ids.map((id) => [id, { x: i * COLUMN, y: Math.round((y[id]! - top) / 6) * 6 }])));
}

/** The lines inside the area that lead on. A line that goes back in a circle does not count for the columns. */
function forwardLinks(stages: readonly Stage[]): Link[] {
  const ids = new Set(stages.map((s) => s.id));
  const links = stages.flatMap((s) => s.exits.flatMap((e, i): Link[] => (e.to && ids.has(e.to) && e.to !== s.id ? [[s.id, e.to, i]] : [])));
  const state = new Map<string, 'open' | 'done'>();
  const back = new Set<Link>();
  const visit = (id: string) => {
    state.set(id, 'open');
    for (const l of links) {
      if (l[0] !== id) continue;
      if (state.get(l[1]) === 'open') back.add(l);
      else if (!state.has(l[1])) visit(l[1]);
    }
    state.set(id, 'done');
  };
  const entered = (s: Stage) => (links.some((l) => l[1] === s.id) ? 1 : 0);
  for (const s of [...stages].sort((a, b) => entered(a) - entered(b) || a.x - b.x)) if (!state.has(s.id)) visit(s.id);
  return links.filter((l) => !back.has(l));
}

function columnsOf(stages: readonly Stage[], links: readonly Link[]): Record<string, number> {
  const column: Record<string, number> = Object.fromEntries(stages.map((s) => [s.id, 0]));
  for (let i = 0; i < stages.length; i += 1) for (const [a, b] of links) column[b] = Math.max(column[b]!, column[a]! + 1);
  // A stage that nothing comes to stands right before the stage it sends work to.
  for (const s of stages) {
    const next = links.filter((l) => l[0] === s.id).map((l) => column[l[1]]!);
    if (next.length && !links.some((l) => l[1] === s.id)) column[s.id] = Math.min(...next) - 1;
  }
  return column;
}

function fewestCrossings(columns: string[][], links: readonly Link[], column: Record<string, number>): string[][] {
  const at: Record<string, number> = {};
  const note = () => columns.forEach((ids) => ids.forEach((id, i) => { at[id] = i; }));
  const crossings = () => {
    let n = 0;
    links.forEach((a, i) => links.slice(i + 1).forEach((b) => {
      if (column[a[0]] !== column[b[0]] || column[a[1]] !== column[b[1]]) return;
      if (((at[a[0]]! - at[b[0]]!) || (a[2] - b[2])) * (at[a[1]]! - at[b[1]]!) < 0) n += 1;
    }));
    return n;
  };
  note();
  let best = columns.map((ids) => [...ids]);
  let least = crossings();
  // Sort each column by the middle of what it is joined to, from the left, then from the right, and keep the best order seen.
  for (let round = 0; round < 16; round += 1) {
    const back = round % 2 === 1;
    for (const ids of back ? [...columns].reverse() : columns) {
      const middle = Object.fromEntries(ids.map((id) => {
        const near = back ? links.filter((l) => l[0] === id).map((l) => at[l[1]]!) : links.filter((l) => l[1] === id).map((l) => at[l[0]]! + l[2] * 0.1);
        return [id, near.length ? near.reduce((a, b) => a + b, 0) / near.length : at[id]!];
      }));
      ids.sort((a, b) => middle[a]! - middle[b]!);
    }
    note();
    const now = crossings();
    if (now < least) { least = now; best = columns.map((ids) => [...ids]); }
  }
  return best;
}

/** How far down each stage goes: near the stages it is joined to, in its column's order, with space between. */
function heightsNear(columns: string[][], links: readonly Link[], heights: Record<string, number>): Record<string, number> {
  const room = (id: string) => (heights[id] ?? 150) + GAP;
  const y: Record<string, number> = {};
  for (const ids of columns) { let top = 0; for (const id of ids) { y[id] = top; top += room(id); } }
  for (let round = 0; round < 60; round += 1) {
    for (const ids of round % 2 ? [...columns].reverse() : columns) {
      const groups: { ids: string[]; wish: number; height: number; pull: number }[] = [];
      for (const id of ids) {
        const near = links.flatMap((l): [number, number][] => (l[1] === id ? [[y[l[0]]!, pullOf(l)]] : l[0] === id ? [[y[l[1]]!, pullOf(l)]] : []));
        const pull = near.reduce((sum, [, p]) => sum + p, 0);
        groups.push({ ids: [id], wish: pull ? near.reduce((sum, [at, p]) => sum + at * p, 0) / pull : y[id]!, height: room(id), pull: pull || 0.1 });
        // Two that want the same place share the way: they move together to the middle of what both want.
        while (groups.length > 1) {
          const [a, b] = [groups[groups.length - 2]!, groups[groups.length - 1]!];
          if (a.wish + a.height <= b.wish) break;
          a.wish = (a.wish * a.pull + (b.wish - a.height) * b.pull) / (a.pull + b.pull);
          a.pull += b.pull;
          a.ids.push(...b.ids);
          a.height += b.height;
          groups.pop();
        }
      }
      for (const g of groups) { let top = g.wish; for (const id of g.ids) { y[id] = top; top += room(id); } }
    }
  }
  // Almost on a row is on the row, if there is space.
  for (const ids of columns) for (const id of ids) {
    const before = links.find((l) => l[1] === id && l[2] === 0 && Math.abs(y[l[0]]! - y[id]!) < 15);
    const to = before ? y[before[0]]! : y[id]!;
    if (ids.every((o) => o === id || y[o]! + room(o) <= to + 4 || to + room(id) <= y[o]! + 4)) y[id] = to;
  }
  return y;
}
