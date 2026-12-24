/**
 * What the map says to look at (docs/stage-map.md): work that can go round for ever, waits that never end, tokens
 * with no limit, and a change that could merge with no test. Worked out from the map and from what waits now.
 */
import { allExits, changesFiles, likeOf, listOf, mergesUnapproved, mergesUntested, numberIn, stageOf, type Stage, type StageMap } from './model';

/** Where an open issue came from, for its dot's colour group in the panel. */
export type IssueSource = 'failure' | 'sent' | 'film' | 'night' | 'research' | 'person';
/** What each stage has now (sources/stageMap.ts makes it), by the stage's id. A stage a person added has nothing. */
export interface Live {
  /** The open issues at a stage, by where they came from. */
  issues: Record<string, Partial<Record<IssueSource, number[]>>>;
  /** How many videos wait at a stage; `youtube`: how many are up. */
  videos: Record<string, number>;
  /** How many of them YouTube has no film of in their language: nobody can watch those at all. */
  notUp?: Record<string, number>;
  /** What YouTube has: the newest film, an older one, or none. */
  youtube: { now: number; old: number; none: number };
  /** Claude's use at a stage in the last `days` days, in dollars at API prices, and in all. */
  cost: Record<string, number>;
  used: number;
  days: number;
  /** Numbers of the flow that an admin set on the Tutorial videos page: they hold now, in place of the flow's. By stage. */
  set?: Record<string, { max: number }>;
  /** How a stage did, in short sentences. */
  facts: Record<string, string[]>;
  /** Issues that are done, but have a fix that is still open. */
  doneFixes?: number[];
}
export const NO_LIVE: Live = { issues: {}, videos: {}, youtube: { now: 0, old: 0, none: 0 }, cost: {}, used: 0, days: 0, facts: {} };

/** `bad`: the map cannot work like this. Otherwise it works, but people, time or tokens get lost. `ask`: what to ask Claude. */
export interface Finding { bad: boolean; stage: string; key: string; text: string; ask: string }

export const issueCount = (live: Live, id: string) => Object.values(live.issues[id] ?? {}).reduce((sum, list) => sum + (list?.length ?? 0), 0);
/** The videos on YouTube are done: they do not wait. */
const waitsAt = (live: Live, id: string) => Math.max(issueCount(live, id), id === 'youtube' ? 0 : live.videos[id] ?? 0);

/** Every stage work can come to from a source. */
function reached(map: StageMap): Set<string> {
  const todo = map.stages.filter((s) => likeOf(map, s) === 'source');
  const seen = new Set(todo.map((s) => s.id));
  for (let at = todo.pop(); at; at = todo.pop()) {
    for (const exit of at.exits) {
      const next = stageOf(map, exit.to);
      if (next && !seen.has(next.id)) { seen.add(next.id); todo.push(next); }
    }
  }
  return seen;
}

/** Every stage from which work can come to an end. */
function canEnd(map: StageMap): Set<string> {
  const ends = new Set(map.stages.filter((s) => likeOf(map, s) === 'end').map((s) => s.id));
  for (let grew = true; grew;) {
    grew = false;
    for (const { stage, exit } of allExits(map)) if (exit.to && ends.has(exit.to) && !ends.has(stage.id)) { ends.add(stage.id); grew = true; }
  }
  return ends;
}

/** The circles that neither a person nor a limit of tries can stop, each once. */
export function endlessCircles(map: StageMap): Stage[][] {
  const stops = (s: Stage) => likeOf(map, s) === 'person' || (likeOf(map, s) === 'claude' && numberIn(s.settings.tries) > 0);
  const done = new Set<string>();
  const path: Stage[] = [];
  const circles: Stage[][] = [];
  const visit = (stage: Stage) => {
    path.push(stage);
    for (const exit of stage.exits) {
      const next = stageOf(map, exit.to);
      if (!next || stops(next) || done.has(next.id)) continue;
      if (path.includes(next)) circles.push(path.slice(path.indexOf(next)));
      else visit(next);
    }
    path.pop();
    done.add(stage.id);
  };
  for (const s of map.stages) if (!stops(s) && !done.has(s.id)) visit(s);
  return circles;
}

export function findingsOf(map: StageMap, live: Live = NO_LIVE): Finding[] {
  const found: Finding[] = [];
  const add = (bad: boolean, stage: Stage, key: string, text: string, ask: string) => {
    if (!found.some((f) => f.key === `${stage.id}:${key}`)) found.push({ bad, stage: stage.id, key: `${stage.id}:${key}`, text, ask });
  };

  for (const circle of endlessCircles(map)) {
    const claude = circle.some((s) => likeOf(map, s) === 'claude' || s.settings.by === 'Claude');
    add(true, circle[0]!, 'circle', `Work can go round for ever: ${[...circle, circle[0]!].map((s) => s.name).join(' → ')}.${claude ? ' Claude uses tokens each time round.' : ''}`,
      'Stop this endless circle. Add a limit of tries or a person.');
  }

  const comes = reached(map);
  const ends = canEnd(map);
  for (const s of map.stages) {
    const like = likeOf(map, s);
    const name = `"${s.name}"`;
    for (const e of s.exits) if (!e.to) add(true, s, `open-${e.id}`, `${name}: "${e.label}" goes nowhere.`, `Connect "${e.label}" of ${name} to the right stage.`);
    if (like !== 'end' && !s.exits.length) add(true, s, 'no-exit', `${name} has no exit.`, 'Give this stage an exit.');
    if (!comes.has(s.id)) add(true, s, 'alone', `Nothing comes to ${name}.`, `Connect ${name} or remove it.`);
    else if (!ends.has(s.id) && s.exits.length && s.exits.every((e) => e.to)) add(true, s, 'stuck', `Work that comes to ${name} can never finish.`, `Give the work at ${name} a way to an end.`);
    if (map.stages.some((o) => o !== s && o.name === s.name && o.area === s.area && o.id < s.id)) add(false, s, 'twin', `Two stages have the name ${name}.`, 'Give these two stages different names.');
    if (like === 'check') lookAtCheck(s, add);
    if (like === 'claude') lookAtClaude(map, live, s, add);
    if (like === 'source' && !String(s.settings.watches ?? '').trim()) add(true, s, 'watches', `${name} does not say what it watches.`, 'Say what this source watches.');
    lookAtWait(map, live, s, add);
    if (changesFiles(map, s)) {
      if (mergesUntested(map, s)) add(true, s, 'untested', `${name}: the change can merge with no test.`, 'Put a check with tests before the merge.');
      if (mergesUnapproved(map, s)) add(true, s, 'unapproved', `${name}: the change can merge with no person and no merge rule.`, 'Put a person or a merge rule before the merge.');
    }
  }
  const hidden = listOf(map.hidden);
  return found.filter((f) => f.bad || !hidden.includes(f.key)).sort((a, b) => Number(b.bad) - Number(a.bad));
}

type Add = (bad: boolean, stage: Stage, key: string, text: string, ask: string) => void;

function lookAtCheck(s: Stage, add: Add): void {
  const name = `"${s.name}"`;
  const rules = s.rules ?? [];
  if (!s.exits.some((e) => e.id === s.otherwise)) add(true, s, 'otherwise', `${name} does not say where work goes when no rule is true.`, 'Choose where this work goes.');
  if (rules.some((g) => !g.any.length || g.any.some((r) => !r.text.trim()))) add(true, s, 'empty-rule', `${name} has an empty rule.`, `Suggest the missing rules for ${name}.`);
  for (const e of s.exits) {
    if (e.id !== s.otherwise && !rules.some((g) => g.to === e.id)) add(true, s, `no-rule-${e.id}`, `${name}: no rule sends work to "${e.label}".`, `Write the rules for "${e.label}" in ${name}.`);
  }
  if (s.settings.by === 'Claude' && !s.settings.max && !/night|day/i.test(String(s.settings.when ?? ''))) {
    add(false, s, 'no-limit', `${name} has no limit. Claude reads each item, however many come.`, `Set a sensible limit for ${name}.`);
  }
}

function lookAtClaude(map: StageMap, live: Live, s: Stage, add: Add): void {
  const name = `"${s.name}"`;
  const tries = numberIn(s.settings.tries);
  if (!String(s.settings.job ?? '').trim()) add(true, s, 'job', `${name} has no instructions.`, `Write the instructions for ${name}.`);
  if (!(tries > 0)) add(true, s, 'tries', `${name} has no limit of tries. Claude can use tokens for ever.`, 'Set a limit of tries.');
  else if (tries > 5) add(false, s, 'many-tries', `${name} tries ${tries} times. After 3 tries, a person usually helps more than another try.`, 'Set 3 tries and send the rest to a person.');
  if (!numberIn(s.settings.max)) add(false, s, 'no-limit', `${name} has no limit for each start. A busy day can use all the tokens.`, 'Set a limit for each start.');
  const pause = stageOf(map, String(s.settings.pauseAt ?? ''));
  if (pause && waitsAt(live, pause.id) > numberIn(s.settings.pauseMax)) {
    add(false, s, 'pause', `${name} stops while more than ${numberIn(s.settings.pauseMax)} items wait at "${pause.name}". ${waitsAt(live, pause.id)} wait there now, so the ${waitsAt(live, s.id)} items at ${name} wait too.`,
      `Suggest how the work at ${name} can move again.`);
  }
}

function lookAtWait(map: StageMap, live: Live, s: Stage, add: Add): void {
  const name = `"${s.name}"`;
  const waits = waitsAt(live, s.id);
  const perDay = numberIn(s.settings.perDay);
  if (likeOf(map, s) === 'person' && !s.settings.remind && waits >= 10) {
    add(false, s, 'reminder', `${waits} items wait at ${name}, and no reminder is set.`, `Add a reminder to ${name}, and suggest how fewer items come here.`);
  }
  if (perDay && waits > perDay * 3) {
    add(false, s, 'slow', `${waits} items wait at ${name}. At ${perDay} each day, that is ${Math.ceil(waits / perDay)} days of work.`, `Suggest how the queue at ${name} gets shorter.`);
  }
  const cost = live.cost[s.id] ?? 0;
  if (likeOf(map, s) === 'check' && live.used && cost / live.used > 0.25) {
    add(false, s, 'cost', `${name} used $${Math.round(cost)} of tokens in ${live.days} days: ${Math.round(100 * cost / live.used)}% of all of Claude's work.`, `Suggest how ${name} can use fewer tokens.`);
  }
}
