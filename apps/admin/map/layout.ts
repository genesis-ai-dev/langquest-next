/**
 * The layout of a map: where its stages and lines are (docs/stage-map.md, "Layout and process"). It is for the eyes
 * only, so a person can change it on today's map too, for the whole team and at once. Everything else on a map is the
 * process, and a change to that starts a draft. Nothing here draws.
 */
import { copyOf, stageOf, type Exit, type StageMap } from './model';

/** Where the layout of today's map is kept: among the team's drafts, but never on the menu. */
export const LAYOUT_ID = '1a900700-0000-4000-8000-000000000001';

/** How a person placed a line. Undefined when nobody did. */
export const placedBy = ({ shape, enter, at, leave }: Exit) => (at !== undefined || (shape && !shape.auto) ? JSON.stringify([shape?.bends, enter, at, leave]) : undefined);

/** A map from the database has its keys in another order. */
const sorted = (_: string, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);

/** Whether two maps say the same process, whatever their layout. */
export function sameProcess(a: StageMap, b: StageMap): boolean {
  const process = ({ placedFrom: _, stages, ...map }: StageMap) => JSON.stringify({
    ...map,
    stages: stages.map(({ x: _x, y: _y, unplaced: _u, exits, ...stage }) => ({ ...stage, exits: exits.map(({ id, label, to }) => ({ id, label, to })).sort((e, f) => (e.id < f.id ? -1 : 1)) }))
      .sort((s, t) => (s.id < t.id ? -1 : 1))
  }, sorted);
  return process(a) === process(b);
}

/** The layout of a map: of each stage its place and the order of its exits, and of each line where it goes and how a person placed it. */
export function placesOf(map: StageMap): Record<string, string> {
  return Object.fromEntries(map.stages.flatMap((s) => [
    [s.id, JSON.stringify([s.area, s.x, s.y])], [`${s.id}/`, s.exits.map((e) => e.id).join(' ')],
    ...s.exits.map((e) => [`${s.id}/${e.id}`, `${e.to} ${placedBy(e) ?? ''}`])
  ]));
}

/** The approved flow with the numbers that an admin set on the Tutorial videos page (Live.set), which hold now. */
export function withNumbers(flow: StageMap, set: Record<string, { max: number }> = {}): StageMap {
  return { ...flow, stages: flow.stages.map((s) => {
    const n = set[s.id]?.max;
    if (n === undefined) return s;
    const max = String(s.settings['max'] ?? '').replace(/\d[\d,]*( \w+)?/, (_, word: string = '') => `${n}${n === 1 ? word.replace(/s$/, '') : word}`);
    return { ...s, settings: { ...s.settings, max } };
  }) };
}

/**
 * Today's map with the layout that the team gave it. A pull request can change the places in today.ts later: what it
 * changed counts, and the team's layout stays for all else.
 */
export function withLayout(today: StageMap, saved: StageMap | undefined): StageMap {
  const map = copyOf(today);
  if (!saved?.placedFrom) return map;
  const now = placesOf(today);
  const still = (key: string) => now[key] !== undefined && now[key] === saved.placedFrom![key];
  for (const s of map.stages) {
    const kept = stageOf(saved, s.id);
    if (!kept) continue;
    if (still(s.id)) { s.x = kept.x; s.y = kept.y; }
    for (const e of s.exits) {
      const was = kept.exits.find((k) => k.id === e.id);
      if (!was || !still(`${s.id}/${e.id}`)) continue;
      for (const key of ['shape', 'enter', 'at', 'leave'] as const) delete e[key];
      const { shape, enter, at, leave } = copyOf(was);
      Object.assign(e, { ...(shape && { shape }), ...(enter && { enter }), ...(at !== undefined && { at }), ...(leave && { leave }) });
    }
    if (still(`${s.id}/`)) { const place = (id: string) => kept.exits.findIndex((e) => e.id === id); s.exits.sort((a, b) => place(a.id) - place(b.id)); }
  }
  return map;
}

/** How many stages and lines have another place in `to`, and which stages those are about. */
export function layoutDifference(from: StageMap, to: StageMap): { words: string[]; stages: string[] } {
  const both = to.stages.flatMap((s) => { const was = stageOf(from, s.id); return was ? [{ s, was }] : []; });
  const moved = both.filter(({ s, was }) => s.x !== was.x || s.y !== was.y).map(({ s }) => s.id);
  const lines = both.flatMap(({ s, was }) => s.exits.filter((e) => { const p = placedBy(e); const old = was.exits.find((o) => o.id === e.id); return p !== undefined && !!e.to && p !== (old && placedBy(old)); }).map(() => s.id));
  const order = both.filter(({ s, was }) => {
    const ids = (a: Exit[], b: Exit[]) => a.map((e) => e.id).filter((id) => b.some((e) => e.id === id)).join(' ');
    return ids(s.exits, was.exits) !== ids(was.exits, s.exits);
  }).map(({ s }) => s.id);
  const count = (ids: string[], one: string, many = `${one}s`) => (ids.length ? [`${ids.length} ${ids.length === 1 ? one : many}`] : []);
  return { words: [...count(moved, 'stage'), ...count(lines, 'line'), ...count(order, 'list of exits', 'lists of exits')], stages: [...new Set([...moved, ...lines, ...order])] };
}
