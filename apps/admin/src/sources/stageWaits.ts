/**
 * What waits at each stage of the map of the videos and the issues (docs/stage-map.md "What waits at a stage"): since
 * when each issue and video is there, how many times Claude tried it, and which run takes it next. The times come from
 * the same records and rules as the replay (stageMap.ts); the order is the one the jobs themselves take
 * (diag.ops_user_issue_order, the lines of videoStages.ts). No text of an issue goes out.
 */
import { FLOW_LIMITS } from '../../../../server/flow';
import type { IssueWait, Waits } from '../../map/host';
import type { Past } from '../../map/moves';
import type { FixPr } from './fixes';
import type { LineStep } from './issueLine';
import { isOpen, sourceOf, stageAfter, type IssueFacts } from './stageMap';
import { usualDay } from './videoStages';
import type { Videos } from './videos';

/** One issue in the order that the fix team takes them (diag.ops_user_issue_order). */
export interface OrderRow { issue: string; sent?: boolean; priority?: number; group?: number | null; area?: string | null; held?: boolean }
export interface WaitFacts {
  /** Every kept step of each issue (diag.ops_user_issue_line). */
  line: Record<string, LineStep[]> | null;
  order: OrderRow[] | null;
  /** When Claude tries an issue again (diag.ops_user_issue_plans). */
  plans: Record<string, { nextAt: string }> | null;
}

/** A try that began this long ago, with no end in the records, still runs. */
const WORKS_S = 3 * 3600;
/** The map's name of each line of the videos. */
const LINES = { film: 'film', look: 'look', person: 'vperson', change: 'change', test: 'testfilm', tube: 'tube' } as const;

const seconds = (at: string) => Math.floor(Date.parse(at) / 1000);
/** What goes first, as goesFirst (scripts/user-issues-fix.mjs) says it: what a person sent, and what can hurt the teams (Urgent or High). */
const goesFirst = (o: OrderRow) => o.sent === true || o.priority === 1 || o.priority === 2;
const areaOf = (o: OrderRow) => (typeof o.area === 'string' ? o.area.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() : '') || null;

/**
 * The run that takes each issue, 1 for the next one, as orderToTake (scripts/user-issues-fix.mjs) chooses it each time:
 * first what an admin asked, then the order; one of a group and one of an area in a run. `group`: another issue of its
 * group is in work or goes before it. `fixes`: too many fixes wait for a yes, and Claude starts only what goes first.
 */
export function fixRuns(asked: readonly string[], order: readonly OrderRow[], fixesWait: number): Map<string, number | 'group' | 'fixes'> {
  const out = new Map<string, number | 'group' | 'fixes'>();
  const full = fixesWait > FLOW_LIMITS.waiting;
  let rows: OrderRow[] = [...asked.map((issue) => order.find((o) => o.issue === issue) ?? { issue }), ...order.filter((o) => !asked.includes(o.issue))];
  const groups = new Set<number>();
  for (const o of rows) {
    if (asked.includes(o.issue)) continue;
    if (full && !goesFirst(o)) out.set(o.issue, 'fixes'); else if (o.held) out.set(o.issue, 'group');
  }
  rows = rows.filter((o) => !out.has(o.issue));
  for (let run = 1; rows.length; run += 1) {
    const areas = new Set<string>();
    let room = FLOW_LIMITS.issues;
    for (const o of rows) {
      if (!room) break;
      const area = areaOf(o), group = o.group ?? null, wanted = asked.includes(o.issue);
      if (!wanted && group !== null && groups.has(group)) { out.set(o.issue, 'group'); continue; }
      if (!wanted && area && areas.has(area)) continue;
      out.set(o.issue, run);
      room -= 1;
      if (group !== null) groups.add(group);
      if (area) areas.add(area);
    }
    rows = rows.filter((o) => !out.has(o.issue));
  }
  return out;
}

/** The stages where work that comes a second time is work that was not good enough the first time. */
const ROUND = new Set(['fix', 'tests', 'may', 'yes', 'answer', 'merge', 'look', 'change', 'testfilm', 'vperson']);
/** The moves of the last days from stage to stage, and how many of them brought work back to a stage. */
export function flowOf(past: Past, line: WaitFacts['line']): Waits['flow'] {
  const been = new Map<number, Set<string>>();
  const at = (item: number) => {
    let set = been.get(item);
    if (!set) {
      been.set(item, set = new Set());
      // An issue's records go back further than the moves.
      if (item >= past.videos) for (const s of line?.[past.items[item]!] ?? []) { const to = seconds(s.at) < past.from ? stageAfter({ ...s, at: 0 }, false) : null; if (to) set.add(to); }
    }
    return set;
  };
  for (const [item, stage] of past.start) at(item).add(stage);
  const out = new Map<string, [from: string, to: string, all: number, again: number]>();
  for (const [, item, from, to] of past.moves) {
    const set = at(item);
    if (from && to) {
      const row = out.get(`${from}/${to}`) ?? [from, to, 0, 0];
      row[2] += 1;
      if (ROUND.has(to) && set.has(to)) row[3] += 1;
      out.set(`${from}/${to}`, row);
    }
    set.add(to);
  }
  return [...out.values()];
}

/** Since when an issue is at its stage, and how many times Claude took it. */
export function issueWait(i: IssueFacts, stage: string, steps: readonly LineStep[]): IssueWait {
  const film = sourceOf(i) === 'film';
  let here: string | null = null, since = i.made, tries = 0;
  for (const s of steps) {
    if (s.k === 'handed' || s.k === 'taken') tries += 1;
    const to = stageAfter({ ...s, at: seconds(s.at) }, film);
    if (to && to !== here) { here = to; since = seconds(s.at); }
  }
  // The records put it at another stage: it came to this one after its last step, at a time that nobody wrote down.
  return { made: i.made, since, tries, ...(here && here !== stage ? { after: true } : {}) };
}

export function waitsOf(issues: readonly IssueFacts[], at: ReadonlyMap<number, string>, facts: WaitFacts, prs: readonly FixPr[], videos: Pick<Videos, 'videos' | 'stages'> | null, past: Past, now: number): Waits {
  const open = issues.filter(isOpen), inFix = open.filter((i) => at.get(i.n) === 'fix');
  // A fix whose issue is closed waits for no one, as fixPullsWaiting (scripts/user-issues-fix.mjs) counts them.
  const closed = new Set(issues.filter((i) => !isOpen(i)).map((i) => `LAN-${i.n}`));
  const fixesWait = prs.filter((p) => p.state === 'open' && p.team && !(p.issues[0] && closed.has(p.issues[0]))).length;
  const runs = facts.order && fixRuns(inFix.filter((i) => i.asked).map((i) => `LAN-${i.n}`), facts.order, fixesWait);
  const out: Waits = { issues: {}, videos: {}, ids: [], tries: {}, each: { fix: { n: FLOW_LIMITS.issues } }, fixes: { wait: fixesWait, most: FLOW_LIMITS.waiting },
    flow: flowOf(past, facts.line), days: Math.max(1, (now - past.from) / 86_400) };
  for (const i of open) {
    const id = `LAN-${i.n}`, stage = at.get(i.n) ?? '', steps = facts.line?.[id] ?? [], wait = issueWait(i, stage, steps);
    if (stage === 'fix') {
      const last = steps[steps.length - 1], run = runs?.get(id), next = facts.plans?.[id] && seconds(facts.plans[id].nextAt);
      if (last && (last.k === 'handed' || last.k === 'taken') && now - seconds(last.at) < WORKS_S) wait.now = true;
      else if (typeof run === 'number') wait.run = run;
      else if (run) wait.held = run;
      // A plan with no next time is written as infinity, which is no date.
      else if (next && next > now) wait.next = next;
    }
    out.issues[i.n] = wait;
  }

  const s = videos?.stages;
  if (!s) return out;
  const rows = videos.videos, items = new Map(past.items.slice(0, past.videos).map((name, item) => [name, item]));
  const itemOf = rows.map((v) => items.get(`${v.title} (${v.language})`));
  // The page's own words for a video's wait begin at its film. A record of the last 72 hours knows when it came here.
  const came = new Map(past.moves.map(([when, item, , to]) => [`${item}/${to}`, when]));
  for (const [line, stage] of Object.entries(LINES) as [keyof typeof LINES, string][]) {
    out.videos[stage] = s.lines[line].flatMap(([i, since]): [number, number | null][] => {
      const item = itemOf[i];
      if (item === undefined) return [];
      const times = [since ? seconds(since) : 0, came.get(`${item}/${stage}`) ?? 0].filter((t) => t > 0);
      return [[item, times.length ? Math.max(...times) : null]];
    });
  }
  rows.forEach((v, i) => {
    const item = itemOf[i];
    if (item === undefined) return;
    out.ids[item] = `${v.tutorial}/${v.language}`;
    if (s.tries[i]) out.tries[item] = s.tries[i];
  });
  out.each['look'] = { n: s.settings.lookFilms };
  out.each['change'] = { n: s.settings.fixChanges };
  for (const line of ['film', 'tube'] as const) {
    const n = usualDay(s.done[line].ok);
    if (n) out.each[line] = { n, about: true };
  }
  return out;
}
