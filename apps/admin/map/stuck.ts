/**
 * What waits at a stage and what is stuck (docs/stage-map.md "What waits at a stage", "Show throughput"), worked out
 * from the numbers of the server (src/sources/stageWaits.ts). Nothing here draws: waits.ts has the list of a stage,
 * and signs.ts the signs on the map.
 */
import type { IssueWait, Waits } from './host';
import type { StageMap } from './model';
import { wayBetween } from './moves';

export const DAY = 86_400;
/** A time that is long or short at a glance: "5 h", "83 days". */
export const short = (seconds: number) => (seconds < 2 * DAY ? `${Math.max(1, Math.round(seconds / 3600))} h` : `${Math.round(seconds / DAY)} days`);

export type Order = 'old' | 'tries' | 'next';
/** One row of the list. `run`: the run that takes it, 1 is the next one; a video's is worked out from its place in the line. */
export interface Row {
  key: string;
  /** An issue's number, or a video's place in Past.items. */
  issue?: number; video?: number;
  /** Since when it is here, in seconds; null: no record says. */
  since: number | null;
  tries: number; run: number | null;
  wait?: IssueWait;
}

/** What waits at a stage, in the order that the stage takes it. */
export function rowsOf(stage: string, issues: readonly number[], waits: Waits | null): Row[] {
  const each = waits?.each[stage]?.n;
  return [
    ...issues.map((n): Row => { const wait = waits?.issues[n]; return { key: `issue ${n}`, issue: n, since: wait?.since ?? null, tries: wait?.tries ?? 0, run: wait?.now ? 0 : wait?.run ?? null, ...(wait ? { wait } : {}) }; }),
    ...(waits?.videos[stage] ?? []).map(([item, since], i): Row => ({ key: `video ${item}`, video: item, since, tries: waits!.tries[item] ?? 0, run: each ? Math.floor(i / each) + 1 : null }))
  ];
}
/** The rows as a person wants them. Rows that are equal keep the order of the stage. */
export function inOrder(rows: readonly Row[], order: Order): Row[] {
  const age = (r: Row) => r.since ?? Infinity;
  const at = (r: Row) => r.run ?? r.wait?.next ?? (r.wait?.held === 'group' ? 1e11 : r.wait?.held ? 1e12 : Infinity);
  const by = (a: number, b: number) => (a === b ? 0 : a - b);
  return [...rows].sort((a, b) => (order === 'old' ? by(age(a), age(b)) : order === 'tries' ? b.tries - a.tries || by(age(a), age(b)) : by(at(a), at(b))));
}

/** The next runs in numbers, and a sentence when something stops them. A stage where no run comes has none. */
export function runsOf(stage: string, rows: readonly Row[], waits: Waits, clock: string): { counts: [n: number, words: string][]; stopped: string } {
  const each = waits.each[stage];
  const count = (test: (r: Row) => boolean) => rows.filter(test).length;
  const some = (counts: [number, string][]) => counts.filter(([n]) => n);
  if (stage !== 'fix') {
    const videos = count((r) => r.video !== undefined);
    if (!videos || !each) return { counts: [], stopped: '' };
    const runs = Math.ceil(videos / each.n), about = each.about ? 'about ' : '';
    return { counts: some([[Math.min(each.n, videos), `${about}in the next run${clock ? `, ${clock}` : ''}`], [runs > 1 ? runs : 0, `runs for all, ${each.about || !clock ? 'about ' : ''}one a day`]]), stopped: '' };
  }
  const full = count((r) => r.wait?.held === 'fixes');
  return {
    counts: some([
      [count((r) => r.run === 0), 'Claude works on now'], [count((r) => r.run === 1), 'in the next run'], [count((r) => (r.run ?? 0) > 1), 'in later runs'],
      [count((r) => !!r.wait?.next), 'at a set time'], [count((r) => r.wait?.held === 'group'), 'after their group'], [full, 'stopped']
    ]),
    stopped: full ? `${waits.fixes.wait} fixes wait for a yes, and the limit is ${waits.fixes.most}. Until then, Claude starts only what a person sent or asked, and issues with priority Urgent or High.` : ''
  };
}

/** 0: under 2 days, 1: 2 to 7 days, 2: 1 to 4 weeks, 3: more. */
export type Band = 0 | 1 | 2 | 3;
export const bandOf = (seconds: number): Band => (seconds < 2 * DAY ? 0 : seconds < 7 * DAY ? 1 : seconds < 28 * DAY ? 2 : 3);
/** How much of the work on a line came back. */
export const shareBand = (share: number): Band => (share < 0.2 ? 0 : share < 0.4 ? 1 : share < 0.7 ? 2 : 3);
/** Fewer moves than this on a line say nothing. */
const LEAST = 3;
/** The longest way between two records that is still a way that the work can have gone. */
const MOST_LINES = 6;

export interface Alarm { stage: string; words: string; band: Band }
/** The stages to look at first, the worst first: work that waits long, work that comes back, and more work than some days can do. */
export function alarmsOf(rows: ReadonlyMap<string, readonly Row[]>, waits: Waits, now: number): Alarm[] {
  const out: (Alarm & { score: number })[] = [];
  for (const [stage, list] of rows) {
    const known = list.filter((r) => r.since !== null);
    const old = known.filter((r) => now - r.since! >= 7 * DAY).length;
    const into = waits.flow.filter(([, to]) => to === stage), came = into.reduce((n, f) => n + f[2], 0), again = into.reduce((n, f) => n + f[3], 0);
    const left = waits.flow.reduce((n, f) => n + (f[0] === stage ? f[2] : 0), 0) / waits.days;
    const worst = [...list].sort((a, b) => b.tries - a.tries)[0];
    const add = (score: number, words: string) => out.push({ stage, words, score, band: 1 });
    if (old >= 5 && old / list.length >= 0.25) add(old * 10 * (old / list.length), `${old} of ${list.length} wait more than 7 days`);
    if (came >= 15 && again / came >= 0.5) add(200 * (again / came), `${Math.round((again / came) * 10)} of 10 came back${worst?.issue && worst.tries >= 5 ? `. LAN-${worst.issue}: ${worst.tries} tries` : ''}`);
    if (list.length >= 100 && left && list.length / left >= 5) add(12 * Math.min(12, list.length / left), `${list.length} wait: about ${Math.round(list.length / left)} days of work`);
  }
  const seen = new Set<string>();
  return out.sort((a, b) => b.score - a.score).filter((a) => !seen.has(a.stage) && seen.add(a.stage)).slice(0, 4)
    .map(({ stage, words }, i) => ({ stage, words, band: i === 0 ? 3 : i === 1 ? 2 : 1 }));
}

/** How much work went along each line of the map, by the line's key, and how much of it came back. */
export function trafficOf(map: StageMap, flow: Waits['flow']): Map<string, { all: number; again: number }> {
  const out = new Map<string, { all: number; again: number }>();
  for (const [from, to, all, again] of flow) {
    // A problem that comes back after its end does so from "Is the problem gone?".
    const way = wayBetween(map, from === 'closed' ? 'gone' : from, to);
    if (!way || way.length > MOST_LINES) continue;
    for (const line of way) { const f = out.get(line) ?? { all: 0, again: 0 }; f.all += all; f.again += again; out.set(line, f); }
  }
  for (const [line, f] of out) if (f.all < LEAST) out.delete(line);
  return out;
}
