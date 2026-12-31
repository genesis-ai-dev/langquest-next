/**
 * The numbers of the map of the videos and the issues (docs/stage-map.md, apps/admin/map): which stage each open issue
 * and each video is at now, how they moved in the last 72 hours, what Claude used at each stage, and how the stages did.
 * The database gives facts (diag.ops_stage_map); the rules that turn them into a stage are here, once for now and once
 * for the past. The stages' ids are the map's own (map/today.ts), and test/stageMapSource.test.ts holds them together.
 */
import type { IssueSource, Live } from '../../map/checks';
import type { Look, MapData, SharedDraft, Version } from '../../map/host';
import type { Move, Past } from '../../map/moves';
import { diagConnection, isMissing, withDiag } from '../db';
import type { Env } from '../env';
import { failed, off, ok, type Section } from '../section';
import type { FixPr } from './fixes';
import { waitsOf, type WaitFacts } from './stageWaits';
import type { Videos } from './videos';
import { partsOf, type StuckResult, type StuckWarning } from '../../../../server/stuckLook';
import { SETTING_DEFAULTS, SETTING_STAGE, type SettingKey, type TutorialSettings } from '../../../../server/tutorialStages';

/** One issue as diag.ops_stage_map() gives it. */
export interface IssueFacts {
  n: number;
  state: string;
  type: string;
  /** When it was made, in seconds. */
  made: number;
  /** The start of its title, when an agent wrote it. */
  title?: string;
  /** The kinds of the watch's keys that belong to it: `feedback` and `email` are words a person sent. */
  kinds?: string[];
  filed?: boolean;
  /** An admin told Claude what to do, and Claude did not answer yet. */
  asked?: boolean;
  tried?: boolean;
  /** Claude's research wants the fix team to take it. */
  research?: boolean;
  /** Claude planned a next try (`set`), or stopped after its last one (`never`). */
  next?: 'set' | 'never';
  decision?: string;
  pr?: number;
  film?: { decision?: string; fix?: string; waits?: boolean };
}
/** One thing that happened to an issue: `k` is the watch's kind of step, or `state` for a change of its state. */
export interface IssueStep { at: number; k: string; dec?: string; st?: string }
export interface StageFacts {
  issues: IssueFacts[];
  steps: Record<string, IssueStep[]>;
  used: Record<string, number>;
  did: { tries: number; tried: number; ready: number; nofix: number; back: number };
  live: number;
  mergeHours: number[];
}
/** diag.ops_tutorial_places(): every video's place at the start of the 72 hours, and each move after it. */
export interface PlaceFacts { from: number; start?: PlaceRow[] | null; moves?: PlaceRow[] | null }
type PlaceRow = [tutorial: string, language: string, at: number, places: string];

export const sourceOf = (i: Pick<IssueFacts, 'title' | 'kinds'>): IssueSource =>
  i.title === 'Tutorial feedback' ? 'film' : i.title === 'Nightly' ? 'night' : i.title === 'Research' ? 'research'
    : i.kinds?.some((k) => k === 'feedback' || k === 'email') ? 'sent' : i.kinds?.length || i.title === 'User issue' ? 'failure' : 'person';
/** The map's stage where an issue of each source starts. */
export const SOURCE_STAGE: Record<IssueSource, string> = { film: 'look', night: 's-night', research: 's-research', sent: 's-sent', failure: 's-fail', person: 's-person' };

const DONE = ['completed', 'canceled', 'duplicate'];
export const isOpen = (i: Pick<IssueFacts, 'type'>) => !DONE.includes(i.type);

/** Where an issue waits now: the first rule that is true. */
export function stageNow(i: IssueFacts, pr: Pick<FixPr, 'autoMerge' | 'mergesAt'> | undefined): string {
  if (!isOpen(i)) return i.type === 'completed' ? 'closed' : 'canceled';
  const film = sourceOf(i) === 'film';
  if (i.asked) return 'fix';
  if (pr) return pr.autoMerge ? 'merge' : pr.mergesAt ? 'day' : 'yes';
  if (i.state === 'Deploying' || i.state === 'Verifying') return 'live';
  if (film) {
    const { decision, fix, waits } = i.film ?? {};
    if (decision === 'accepted' && fix === 'merged') return 'live';
    return waits || !decision ? 'vperson' : 'change';
  }
  if (i.research) return 'fix';
  if (i.next) return i.next === 'never' ? 'answer' : 'fix';
  if (i.decision === 'none') return 'answer';
  return i.filed && !i.tried && !i.decision && i.state !== 'In Progress' ? 'fix' : 'start';
}

/** Where a step brings an issue; null: the step does not move it. */
export function stageAfter(step: IssueStep, film: boolean): string | null {
  switch (step.k) {
    case 'filed': case 'handed': case 'taken': case 'reopened': return film ? 'change' : 'fix';
    case 'fix': return step.dec === 'merge' ? 'merge' : step.dec === 'waits' ? 'yes' : step.dec === 'none' ? (film ? 'vperson' : 'answer') : null;
    case 'merged': return 'live';
    case 'closed': return 'closed';
    case 'state': return step.st === 'Live' ? 'closed' : step.st === 'Canceled' || step.st === 'Duplicate' ? 'canceled'
      : step.st === 'Deploying' || step.st === 'Verifying' ? 'live' : null;
    default: return null;
  }
}

export const HOURS = 72;

/** The moves of each issue since `from`, and where it was then. The last move ends where the issue is now. */
export function issueMoves(issues: readonly IssueFacts[], steps: StageFacts['steps'], now: ReadonlyMap<number, string>, from: number): { n: number; start: string | null; moves: [at: number, from: string, to: string][] }[] {
  return issues.flatMap((i) => {
    const film = sourceOf(i) === 'film';
    const here = now.get(i.n) ?? '';
    let start: string | null = null;
    const after: [number, string][] = [];
    for (const step of steps[`LAN-${i.n}`] ?? []) {
      const to = stageAfter(step, film);
      if (!to) continue;
      if (step.at < from) start = to;
      else if (to !== (after[after.length - 1]?.[1] ?? start)) after.push([step.at, to]);
    }
    const born = i.made >= from;
    if (born && after[0]?.[0] !== i.made && !after.some(([at]) => at < i.made)) {
      // A new issue goes from its source to its first stage; with no step yet, to where it is.
      if (after[0] && after[0][0] - i.made < 120) after[0][0] = i.made;
      else after.unshift([i.made, after.length ? (film ? 'vperson' : 'start') : here]);
    }
    if (!after.length) return isOpen(i) ? [{ n: i.n, start: here, moves: [] }] : [];
    after[after.length - 1]![1] = here;
    let at: string = born ? SOURCE_STAGE[sourceOf(i)] : start ?? (film ? 'vperson' : isOpen(i) || !i.kinds ? 'start' : 'fix');
    const first = at;
    const moves = after.flatMap(([when, to]): [number, string, string][] => { const was = at; at = to; return was === to ? [] : [[when, was, to]]; });
    return [{ n: i.n, start: born ? null : first, moves }];
  });
}

/** A video's letters (videoStages.ts placeCode) as the map's stages. */
const LETTER: Record<string, string> = { f: 'film', l: 'look', p: 'vperson', c: 'change', t: 'testfilm', y: 'tube', n: 'youtube', o: 'youtube' };
/** The stage a video most likely came from. */
const BEFORE: Record<string, string[]> = {
  film: ['vperson', 'change', 'look'], look: ['film', 'testfilm'], vperson: ['look', 'change', 'testfilm'], change: ['vperson', 'look'], testfilm: ['change'],
  tube: ['film', 'testfilm', 'look', 'vperson', 'change'], youtube: ['tube']
};
const stagesOf = (code: string) => [...new Set([...code].flatMap((c) => LETTER[c] ?? []))];
/** From one place to the next: each new stage from the old one that leads to it, and the rest leave the map's lines. */
export function videoMoves(was: string, is: string): [from: string, to: string][] {
  const old = stagesOf(was), next = stagesOf(is);
  const left = old.filter((s) => !next.includes(s));
  const out = next.filter((s) => !old.includes(s)).map((to): [string, string] => {
    const from = BEFORE[to]!.find((s) => left.includes(s));
    if (from) left.splice(left.indexOf(from), 1);
    // The film or the look that brought a video here ended at once: its dot still goes that way.
    return [from ?? (to === 'look' || to === 'tube' ? 'film' : to === 'vperson' ? 'look' : ''), to];
  });
  // A film that is right, and is on YouTube already, goes nowhere else.
  return [...out, ...left.map((from): [string, string] => [from, ''])];
}

/** How many of the videos in each line are not on YouTube at all. */
function notUpOf(s: NonNullable<Videos['stages']>): Record<string, number> {
  const none = new Set(s.up.none);
  const n = (line: readonly (readonly [number, ...unknown[]])[]) => line.filter(([i]) => none.has(i)).length;
  const { film, look, person, change, test, tube } = s.lines;
  return { film: n(film), look: n(look), vperson: n(person), change: n(change), testfilm: n(test), tube: n(tube) };
}

export function pastOf(places: PlaceFacts | null, videos: Pick<Videos, 'videos' | 'stages'> | null, issues: ReturnType<typeof issueMoves>, from: number, now: number): Past {
  const items: string[] = [], start: Past['start'] = [], moves: Move[] = [];
  const known = new Map<string, number>(), code: string[] = [], upAt = new Map<number, number | null>();
  const add = (key: string, name: string, at: string) => {
    known.set(key, items.length);
    for (const s of stagesOf(at)) start.push([items.length, s]);
    if (at.endsWith('x')) upAt.set(items.length, null);
    items.push(name);
    code.push(at);
  };
  const rows = videos?.videos ?? [];
  const names = new Map(rows.map((v) => [`${v.tutorial}/${v.language}`, `${v.title} (${v.language})`]));
  for (const [t, l, , at] of places?.start ?? []) add(`${t}/${l}`, names.get(`${t}/${l}`) ?? `${t} (${l})`, at);
  const go = (key: string, at: number, to: string) => {
    const item = known.get(key)!;
    for (const [a, b] of videoMoves(code[item]!, to)) moves.push([at, item, a, b]);
    code[item] = to;
    if (upAt.get(item) === null && !to.endsWith('x')) upAt.set(item, at);
  };
  for (const [t, l, at, to] of places?.moves ?? []) {
    const key = `${t}/${l}`;
    if (known.has(key)) go(key, at, to); else add(key, names.get(key) ?? `${t} (${l})`, to);
  }
  // The last picture is the page's own now.
  rows.forEach((v, i) => {
    const key = `${v.tutorial}/${v.language}`, is = videos?.stages?.codes[i];
    if (!is) return;
    if (!known.has(key)) add(key, names.get(key)!, is); else if (code[known.get(key)!] !== is) go(key, now, is);
  });
  const count = items.length;
  for (const i of issues) {
    if (i.start) start.push([items.length, i.start]);
    for (const [at, a, b] of i.moves) moves.push([at, items.length, a, b]);
    items.push(`LAN-${i.n}`);
  }
  return { from, now, items, videos: count, start, moves: moves.sort((a, b) => a[0] - b[0]), notUp: [...upAt], note: 'Issues move at the times that Claude and the Issues page wrote down' };
}

/** The agents of Claude that work at each stage (ops.claude_sessions). */
export function agentStage(agent: string): string | null {
  if (agent === 'fix reviewer') return 'tests';
  if (/^(fix team|sandbox check|strategist|manager)/.test(agent)) return 'fix';
  if (/^merge /.test(agent)) return 'gone';
  if (/^research/.test(agent)) return 's-research';
  return agent === 'tutorial review' ? 'look' : agent === 'watch' ? 'real' : null;
}

const count = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const hoursSaid = (h: number) => (h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`);

function factsOf(f: StageFacts, waiting: number): Live['facts'] {
  const out: Live['facts'] = {};
  const { tries, tried, ready, nofix, back } = f.did;
  if (tries) out['fix'] = [`${count(tries, 'try', 'tries')} on ${count(tried, 'issue', 'issues')} in 7 days.`, `${count(ready, 'try', 'tries')} ended with a fix.`, `${count(nofix, 'try', 'tries')} ended with no fix.`];
  const at = (part: number) => f.mergeHours[Math.min(f.mergeHours.length - 1, Math.floor(f.mergeHours.length * part))]!;
  out['yes'] = [
    ...(f.mergeHours.length >= 5 ? [`From the first fix to its merge, half took more than ${hoursSaid(at(0.5))}, and one in ten more than ${hoursSaid(at(0.9))} (${f.mergeHours.length} fixes, 14 days).`] : []),
    ...(waiting ? [`${count(waiting, 'fix waits', 'fixes wait')} for issues that are done.`] : [])
  ];
  if (back) out['gone'] = [`${count(back, 'issue', 'issues')} opened again in 7 days.`];
  if (f.live) out['closed'] = [`${count(f.live, 'issue', 'issues')} went Live in 7 days.`];
  return Object.fromEntries(Object.entries(out).filter(([, lines]) => lines.length));
}

/** The numbers that an admin set, where they are not the approved flow's: the map shows what runs. */
function setOf(settings: TutorialSettings): Pick<Live, 'set'> {
  const keys = (Object.keys(SETTING_STAGE) as SettingKey[]).filter((key) => settings[key] !== SETTING_DEFAULTS[key]);
  return keys.length ? { set: Object.fromEntries(keys.map((key) => [SETTING_STAGE[key], { max: settings[key] }])) } : {};
}

export function stageMapData(f: StageFacts, prs: readonly FixPr[], videos: Videos | null, places: PlaceFacts | null, nowMs = Date.now(), waits: WaitFacts | null = null): MapData {
  const now = Math.floor(nowMs / 1000), from = Math.max(now - HOURS * 3600, places?.from ?? 0);
  const open = prs.filter((p) => p.state === 'open');
  const issues: Live['issues'] = {};
  const at = new Map<number, string>();
  for (const i of f.issues) {
    const stage = stageNow(i, open.find((p) => p.issues.includes(`LAN-${i.n}`)));
    at.set(i.n, stage);
    if (isOpen(i)) ((issues[stage] ??= {})[sourceOf(i)] ??= []).push(i.n);
  }
  const numbers = new Set(open.map((p) => p.number));
  const doneFixes = f.issues.filter((i) => !isOpen(i) && i.pr && numbers.has(i.pr)).map((i) => i.n);
  const cost: Live['cost'] = {};
  let used = 0;
  for (const [agent, usd] of Object.entries(f.used)) {
    used += usd;
    const stage = agentStage(agent);
    if (stage) cost[stage] = Math.round(((cost[stage] ?? 0) + usd) * 100) / 100;
  }
  const s = videos?.stages;
  const up = { now: s?.up.now.length ?? 0, old: s?.up.old.length ?? 0, none: s?.up.none.length ?? 0 };
  const live: Live = {
    issues,
    videos: s ? { film: s.lines.film.length, look: s.lines.look.length, vperson: s.lines.person.length, change: s.lines.change.length, testfilm: s.lines.test.length, tube: s.lines.tube.length, youtube: up.now + up.old } : {},
    ...(s ? { notUp: notUpOf(s) } : {}),
    youtube: up,
    cost, used: Math.round(used), days: 3,
    facts: factsOf(f, doneFixes.length),
    ...(doneFixes.length ? { doneFixes } : {}),
    ...(s ? setOf(s.settings) : {})
  };
  const past = pastOf(places, videos, issueMoves(f.issues, f.steps, at, from), from, now);
  return { live, past, ...(waits ? { waits: waitsOf(f.issues, at, waits, prs, videos, past, now) } : {}), at: nowMs };
}

export const STAGE_MAP_MIGRATION = 'Needs migration 20261223180000_stage_map.sql on this database.';

/** `fixes` and `videos` are the page's own reads, which a minute's memory keeps (index.ts); either can fail and the rest still shows. */
export async function stageMapSection(env: Pick<Env, 'DIAG'>, fixes: Promise<Section>, videos: Promise<Section>): Promise<Section> {
  try {
    const read = withDiag(diagConnection(env), async (query) => ({
      facts: await query<StageFacts>('select diag.ops_stage_map() as v'),
      places: await query<PlaceFacts | null>('select diag.ops_tutorial_places() as v'),
      waits: {
        line: await query<WaitFacts['line']>('select diag.ops_user_issue_line() as v'),
        order: await query<WaitFacts['order']>('select diag.ops_user_issue_order() as v'),
        plans: await query<WaitFacts['plans']>('select diag.ops_user_issue_plans() as v')
      }
    }));
    // Claude's last look for stuck work. The map works on a database that does not keep it yet.
    const look = withDiag(diagConnection(env), (query) => query<{ at: number; warnings: (StuckWarning | StuckResult)[] } | null>('select diag.ops_stuck_look() as v'))
      .then((kept): Look | null => kept && { at: kept.at, ...partsOf(kept.warnings) }).catch((e: unknown) => { if (isMissing(e)) return undefined; throw e; });
    const [{ facts, places, waits }, prs, films, seen] = await Promise.all([read, fixes, videos, look]);
    return ok({ ...stageMapData(facts, (prs.data as { prs?: FixPr[] } | undefined)?.prs ?? [], films.state === 'ok' ? films.data as Videos : null, places, Date.now(), waits), look: seen }, []);
  } catch (e) {
    return isMissing(e) ? off(STAGE_MAP_MIGRATION) : failed(e instanceof Error ? e.message : String(e));
  }
}

const ms = (at: unknown) => Date.parse(String(at)) || 0;
type Row<T> = Omit<T, 'at'> & { at: string };
/** The team's drafts, each with its last version, and the versions of one, as the map's page takes them. */
export async function mapDrafts(env: Pick<Env, 'DIAG'>, me: string): Promise<SharedDraft[]> {
  const rows = await withDiag(diagConnection(env), (query) => query<Row<SharedDraft>[]>('select diag.ops_map_drafts($1::uuid) as v', [me]));
  return rows.map((d) => ({ ...d, at: ms(d.at) }));
}
export async function mapVersions(env: Pick<Env, 'DIAG'>, draft: string, me: string): Promise<Version[]> {
  const rows = await withDiag(diagConnection(env), (query) => query<Row<Version>[]>('select diag.ops_map_versions($1::uuid, $2::uuid) as v', [draft, me]));
  return rows.map((v) => ({ ...v, at: ms(v.at) }));
}
