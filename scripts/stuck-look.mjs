#!/usr/bin/env node
// Claude's look for stuck work on the map of the videos and the issues (docs/stage-map.md, "Claude's warnings",
// docs/decisions/2026-12-24-claude-looks-for-stuck-work-each-night.md), run by .github/workflows/stuck-look.yml:
//
//   node scripts/stuck-look.mjs facts <dir>   the history of the issues and the videos that wait long or go round, into
//                                             <dir>/facts.json; go=1 and the words of advice.mjs to GITHUB_OUTPUT, or
//                                             full=1 while the plan is full
//   node scripts/stuck-look.mjs check <dir>   what `send` would leave out of Claude's two files, and why: Claude runs it
//   node scripts/stuck-look.mjs send <dir>    Claude's warnings from <dir>/warnings.json and what became of the earlier
//                                             ones from <dir>/earlier.json, checked, to the Worker
//
// Our own steps say that a fix merged only when its issue closed after it, so GitHub says where each pull request is.
// The facts come through the read gate (scripts/prod-read.mjs) and the warnings go to the Worker's door
// (apps/web/worker/stuckLook.ts); both let this workflow on main in by the job's OIDC token, which Claude does not get.
// Titles, plans and warnings stay in the database and on the runner: this public repository's log says only how many.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADVICE } from './advice.mjs';
import { fullOf, readPlan } from './claude-plan.mjs';
import { FLOW } from './flow.mjs';
import { oidcToken } from './gh.mjs';
import { ask } from './prod-read.mjs';

export const API = process.env.STUCK_LOOK_URL ?? 'https://next.langquest.org/api/stuck-look';
const AUDIENCE = 'https://next.langquest.org/api/stuck-look';
/** As server/stuckLook.ts: a longer list or text is refused there. */
export const WARNINGS_MAX = 12;
export const TEXT_MAX = 300;
/** The longest time of people, in minutes, that one warning can ask for in 30 days. */
export const MINUTES_MAX = 6000;
/** What became of an earlier warning. After "no help" the same advice does not come again. */
export const RESULTS = ['helped', 'no help', 'not done', 'too early'];
const REPOSITORY = 'genesis-ai-dev/langquest-next';
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;

const PRIORITY = "(array['none', 'Urgent', 'High', 'Medium', 'Low'])[i.priority + 1]";

/**
 * The open issues that can hurt a team (priority Urgent or High), and those that Claude tried most, that cost most or
 * that wait longest, each with its last steps. A step's words
 * are the agents' own; an issue's own text (`description`) is a person's, and agent_reader cannot read it.
 */
export const ISSUES_SQL = `
with open as (
  select i.issue, i.title, i.state, i.created_at, i.priority, ${PRIORITY} as priority_name from ops.issues i
  where i.state_type not in ('completed', 'canceled', 'duplicate') and i.archived_at is null
), told as (
  select o.*, s.tries, s.week, s.last, c.usd from open o
  left join lateral (
    select count(*) filter (where s.kind in ('handed', 'taken')) as tries,
      count(*) filter (where s.kind in ('handed', 'taken') and s.at > now() - interval '7 days') as week, max(s.at) as last
    from ops.user_issue_steps s where s.issue = o.issue
  ) s on true
  left join lateral (
    select round(sum(c.usd / greatest(cardinality(c.issues), 1)), 2) as usd from ops.claude_sessions c where o.issue = any (c.issues)
  ) c on true
), ranked as (
  select t.*, row_number() over (order by t.tries desc, t.created_at) as by_tries, row_number() over (order by t.usd desc nulls last, t.created_at) as by_usd,
    row_number() over (order by t.created_at) as by_age,
    row_number() over (order by t.priority = 0, t.priority, t.created_at) as by_priority from told t
)
select coalesce(jsonb_agg(jsonb_build_object(
  'issue', r.issue, 'title', left(r.title, 160), 'state', r.state, 'priority', r.priority_name, 'daysOld', extract(day from now() - r.created_at)::int,
  'daysSinceLastStep', extract(day from now() - r.last)::int, 'claudeTries', r.tries, 'claudeTriesThisWeek', r.week, 'usd', r.usd,
  'plan', (select jsonb_build_object('next', left(p.next, 400), 'at', nullif(p.next_at, 'infinity')) from ops.user_issue_plans p where p.issue = r.issue),
  'lastSteps', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('day', to_char(s.at, 'YYYY-MM-DD'), 'what', s.kind, 'ended', s.detail->>'decision', 'verdict', s.detail->>'verdict',
      'reason', left(s.detail->>'reason', 200), 'state', s.detail->>'state', 'pr', s.pr, 'causeProof', left(s.detail->>'causeProof', 200))) order by s.at)
    from (select * from ops.user_issue_steps x where x.issue = r.issue order by x.at desc limit 14) s)
) order by r.priority not in (1, 2), r.tries desc, r.created_at), '[]') as v
from ranked r where (r.by_priority <= 12 and r.priority in (1, 2)) or (r.by_tries <= 14 and r.tries > 2) or (r.by_usd <= 8 and r.usd > 3) or r.by_age <= 10`;

/** The videos that came to the same place again and again in 14 days, and the changes that Claude tried more than once. */
export const VIDEOS_SQL = `
with moves as (
  select p.tutorial, p.language, p.at, p.places, coalesce((select b.places from ops.tutorial_places b
    where b.tutorial = p.tutorial and b.language = p.language and b.at < p.at order by b.at desc limit 1), '') as was
  from ops.tutorial_places p where p.seen and p.at > now() - interval '14 days'
), came as (
  select m.tutorial, m.language, l.place, count(*) as times from moves m
  cross join (values ('l', 'look'), ('p', 'vperson'), ('c', 'change'), ('t', 'testfilm')) l (letter, place)
  where position(l.letter in m.places) > 0 and position(l.letter in m.was) = 0 group by 1, 2, 3
), round as (
  select c.tutorial, c.language, max(c.times) as most, jsonb_object_agg(c.place, c.times) as came from came c group by 1, 2
  having max(c.times) > 2 order by 3 desc, 1, 2 limit 15
)
select jsonb_build_object(
  'round', coalesce((select jsonb_agg(jsonb_build_object('video', r.tutorial || '/' || r.language, 'timesItCameToEachStage', r.came) order by r.most desc) from round r), '[]'),
  'changes', coalesce((select jsonb_agg(jsonb_build_object('video', s.tutorial || '/' || s.language, 'problem', left(s.title, 160), 'changesTried', s.fix_tries, 'ended', s.fix_state, 'note', left(s.fix_note, 300)))
    from (select * from ops.tutorial_suggestions x where x.fix_tries > 1 and x.gone_at is null and x.issue_closed_at is null and x.language is not null and x.tutorial is not null order by x.fix_tries desc limit 15) s), '[]')) as v`;

/** What the whole process did in 7 days. */
export const PROCESS_SQL = `
select jsonb_build_object(
  'openIssuesByState', (select jsonb_object_agg(x.state, x.n) from (select i.state, count(*) n from ops.issues i where i.state_type not in ('completed', 'canceled', 'duplicate') and i.archived_at is null group by 1) x),
  'openIssuesByPriority', (select jsonb_object_agg(x.p, x.n) from (select ${PRIORITY} p, count(*) n from ops.issues i where i.state_type not in ('completed', 'canceled', 'duplicate') and i.archived_at is null group by 1) x),
  'triesThisWeek', (select count(*) from ops.user_issue_steps s where s.kind in ('handed', 'taken') and s.at > now() - interval '7 days'),
  'fixesThisWeek', (select jsonb_agg(jsonb_build_object('ended', x.d, 'verdict', x.v, 'reason', x.r, 'times', x.n) order by x.n desc) from (
    select s.detail->>'decision' d, s.detail->>'verdict' v, left(s.detail->>'reason', 60) r, count(*) n from ops.user_issue_steps s where s.kind = 'fix' and s.at > now() - interval '7 days' group by 1, 2, 3 order by 4 desc limit 20) x),
  'issuesClosedThisWeek', (select count(*) from ops.issues i where i.completed_at > now() - interval '7 days'),
  'issuesMadeThisWeek', (select count(*) from ops.issues i where i.created_at > now() - interval '7 days'),
  'fixesThatWaitForAYes', (select coalesce(jsonb_agg(jsonb_build_object('issue', x.issue, 'title', x.title, 'priority', x.priority, 'pr', x.pr, 'day', to_char(x.at, 'YYYY-MM-DD')) order by x.at), '[]')
    from (select distinct on (s.issue) s.issue, s.kind, s.detail, s.pr, s.at, left(i.title, 160) as title, ${PRIORITY} as priority from ops.user_issue_steps s join ops.issues i on i.issue = s.issue
    where i.state_type not in ('completed', 'canceled', 'duplicate') and s.kind in ('fix', 'merged', 'closed', 'handed', 'taken') order by s.issue, s.at desc) x where x.kind = 'fix' and x.detail->>'decision' = 'waits'),
  'usdByAgentIn3Days', (select jsonb_object_agg(x.agent, x.usd) from (select c.agent, round(sum(c.usd)) usd from ops.claude_sessions c where c.started_at > now() - interval '3 days' group by 1 having sum(c.usd) >= 1) x)
) as v`;

/** The looks of 30 days, the oldest first, with what each said. */
const LOOKS_SQL = `
select coalesce(jsonb_agg(jsonb_build_object('at', l.at, 'warnings', l.warnings) order by l.id), '[]') as v
from (select * from ops.stuck_looks x where x.at > now() - interval '30 days' order by x.id desc limit 40) l`;

/** What happened to each issue that the last look warned about, since the first look that did. $1: [{ issue, at }]. */
const SINCE_SQL = `
select coalesce(jsonb_object_agg(g.issue, jsonb_build_object('state', i.state, 'closed', i.state_type in ('completed', 'canceled', 'duplicate'),
  'steps', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('day', to_char(s.at, 'YYYY-MM-DD'), 'what', s.kind, 'ended', s.detail->>'decision', 'state', s.detail->>'state', 'pr', s.pr)) order by s.at), '[]')
    from (select * from ops.user_issue_steps x where x.issue = g.issue and x.at > g.at order by x.at desc limit 10) s))), '{}') as v
from jsonb_to_recordset($1::text::jsonb) as g(issue text, at timestamptz) join ops.issues i on i.issue = g.issue`;

const read = async (sql, params = []) => {
  const { ok, status, body } = await ask(sql, params);
  // The gate's errors name the statement, never a row.
  if (!ok) throw new Error(`the read gate answered ${status}: ${String(body.error ?? '').slice(0, 300)}`);
  return body.rows[0]?.[0] ?? null;
};

const dayOf = (at) => new Date(at).toISOString().slice(0, 10);

/**
 * Pure: what the earlier looks advised. `now` is the advice of the last look, which Claude judges tonight, with the day
 * it was first given and what it said then. `dropped` is the advice that did not help, which does not come again.
 */
export function earlierAdvice(looks) {
  let given = new Map();
  const dropped = [];
  for (const look of looks) {
    const day = dayOf(look.at), next = new Map();
    // What a look says of the earlier advice is about the look before it.
    for (const { about, result, shows } of look.warnings) {
      if (about && result === 'no help' && given.has(about)) dropped.push({ on: about, advice: given.get(about).advice, day, shows });
      if (about && given.has(about)) given.get(about).lastResult = result;
    }
    for (const w of look.warnings) {
      if (!w.on) continue;
      const old = given.get(w.on);
      const on = old && old.lastResult !== 'no help' ? old : { on: w.on, firstDay: day, firstAt: look.at, days: 0, lastDay: '', sawFirst: w.see, adviceFirst: w.do };
      next.set(w.on, { ...on, days: on.days + (on.lastDay === day ? 0 : 1), lastDay: day, sawLast: w.see, advice: w.do, ...(w.minutes === undefined ? {} : { minutes: w.minutes }) });
    }
    given = next;
  }
  return { now: [...given.values()], dropped };
}

/** Pure: the numbers of the pull requests that a text names: "pull requests 1399, 1360 and 1362", "PR 12". */
export function pullsIn(text) {
  return [...String(text).matchAll(/\b(?:pull requests?|PRs?)\s+#?(\d{1,6}(?:(?:\s*,\s*(?:and\s+)?|\s+(?:and|or)\s+)#?\d{2,6}\b)*)/gi)].flatMap((m) => m[1].match(/\d+/g).map(Number));
}

/** Where each pull request is on GitHub now: open, merged or closed. One that GitHub does not know is left out. */
export async function readPulls(numbers, { token = process.env.GITHUB_TOKEN, fetchImpl = fetch } = {}) {
  const wait = [...new Set(numbers)], found = {};
  const one = async (n) => {
    const res = await fetchImpl(`https://api.github.com/repos/${REPOSITORY}/pulls/${n}`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'stuck-look', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    if (res.status === 404) return;
    // With no answer from GitHub there is no look: a warning about a pull request must be true.
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for a pull request`);
    const p = await res.json();
    found[n] = p.merged_at ? { state: 'merged', day: dayOf(p.merged_at) } : p.state === 'closed' ? { state: 'closed with no merge', day: dayOf(p.closed_at) }
      : { state: 'open', openSince: dayOf(p.created_at), ...(p.draft ? { draft: true } : {}), ...(p.mergeable_state === 'dirty' ? { conflictsWithMain: true } : {}) };
  };
  await Promise.all(Array.from({ length: 8 }, async () => { while (wait.length) await one(wait.pop()); }));
  return found;
}

/** What Claude reads, beside the approved flow in scripts/flow.json. */
export async function readFacts() {
  const [issues, videos, process, looks] = await Promise.all([read(ISSUES_SQL), read(VIDEOS_SQL), read(PROCESS_SQL), read(LOOKS_SQL)]);
  const earlier = earlierAdvice(looks);
  const about = earlier.now.filter((e) => e.on.startsWith('issue:')).map((e) => ({ issue: e.on.slice(6), at: e.firstAt }));
  const since = about.length ? await read(SINCE_SQL, [JSON.stringify(about)]) : {};
  for (const e of earlier.now) { delete e.firstAt; if (since[e.on.slice(6)]) e.since = since[e.on.slice(6)]; }
  const steps = [...issues.flatMap((i) => i.lastSteps ?? []), ...Object.values(since).flatMap((x) => x.steps), ...process.fixesThatWaitForAYes];
  const pullRequests = await readPulls([...steps.flatMap((s) => (s.pr ? [s.pr] : [])), ...earlier.now.flatMap((e) => pullsIn(`${e.sawLast} ${e.advice}`))]);
  // A fix waits for a person only while its pull request is open.
  process.fixesThatWaitForAYes = process.fixesThatWaitForAYes.filter((f) => pullRequests[f.pr]?.state === 'open');
  return { today: dayOf(Date.now()), process, issues, videos, pullRequests, earlier };
}

const textOf = (v) => (typeof v === 'string' && v.trim() && v.trim().length <= TEXT_MAX && !EMAIL.test(v) ? v.trim() : null);
const wordsOf = (text) => new Set(text.toLowerCase().match(/\p{L}{3,}/gu) ?? []);
/** Pure: whether two pieces of advice say the same: most of their words are equal, whatever their numbers. */
export function sameAdvice(a, b) {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  const both = [...x].filter((w) => y.has(w)).length;
  return both > 0 && both / (x.size + y.size - both) >= 0.6;
}

/** The advice that must not come again: what an earlier look dropped, and what Claude drops tonight. */
const droppedOf = (facts, earlier) => [...facts.earlier.dropped,
  ...facts.earlier.now.filter((e) => earlier.some((x) => x.about === e.on && x.result === 'no help'))];

/** Pure: why a warning does not go to the dashboard, in words for Claude, or ''. */
function faultOf(w, facts, earlier, flow) {
  const known = new Set([...flow.stages.map((s) => `stage:${s.id}`), ...facts.issues.map((i) => `issue:${i.issue}`),
    ...[...facts.videos.round, ...facts.videos.changes].map((v) => `video:${v.video}`)]);
  if (!known.has(w?.on)) return '"on" is not a stage of the flow, or an issue or a video of the facts';
  if (!textOf(w.see) || !textOf(w.do)) return `"see" and "do" must each have 1 to ${TEXT_MAX} characters and no email address`;
  if (!Number.isInteger(w.minutes) || w.minutes < 0 || w.minutes > MINUTES_MAX) return `"minutes" must be a whole number from 0 to ${MINUTES_MAX}`;
  for (const n of pullsIn(`${w.see} ${w.do}`)) if (!facts.pullRequests[n]) return `it names pull request ${n}, which is not in the facts`;
  for (const n of pullsIn(w.do)) {
    const { state, day } = facts.pullRequests[n];
    if (state !== 'open') return `"do" names pull request ${n}, but it is ${state} since ${day}`;
  }
  const old = droppedOf(facts, earlier).find((d) => d.on === w.on && sameAdvice(d.advice, w.do));
  return old ? 'this advice did not help before: find another way, or leave the warning out' : '';
}

/** What became of the advice of the last look, as the door takes it. */
export function cleanEarlier(raw, facts) {
  if (!Array.isArray(raw)) throw new Error('earlier.json is not a list');
  return facts.earlier.now.flatMap(({ on }) => {
    const e = raw.find((x) => x?.on === on);
    const shows = textOf(e?.shows);
    return shows && RESULTS.includes(e.result) ? [{ about: on, result: e.result, shows }] : [];
  });
}

/**
 * Claude's warnings as the door takes them: each about a stage of the flow, or about an issue or a video that the facts
 * name, once, with its two texts and no address, no pull request to act on that is merged or closed, and no advice that
 * did not help before. The rest is left out; `left` says how many.
 */
export function cleanWarnings(raw, facts, earlier = [], flow = FLOW) {
  if (!Array.isArray(raw)) throw new Error('warnings.json is not a list');
  const seen = new Set();
  const good = raw.flatMap((w) => {
    if (faultOf(w, facts, earlier, flow) || seen.has(w.on)) return [];
    seen.add(w.on);
    return [{ on: w.on, see: w.see.trim(), do: w.do.trim(), minutes: w.minutes, now: w.now === true }];
  });
  // What must not wait goes first; the order is Claude's own after that.
  const warnings = [...good.filter((w) => w.now), ...good.filter((w) => !w.now)].slice(0, WARNINGS_MAX);
  return { warnings, left: raw.length - warnings.length };
}

/** Pure: what Claude must mend in its two files, one line each. */
export function faultsOf(raw, rawEarlier, facts, flow = FLOW) {
  const earlier = cleanEarlier(rawEarlier, facts);
  if (!Array.isArray(raw)) throw new Error('warnings.json is not a list');
  const seen = new Set();
  return [
    ...raw.flatMap((w, n) => {
      const fault = faultOf(w, facts, earlier, flow) || (seen.has(w.on) ? 'a second warning about the same thing' : '');
      seen.add(w?.on);
      return fault ? [`warning ${n + 1} (${w?.on}): ${fault}`] : [];
    }),
    ...(raw.length > WARNINGS_MAX ? [`${raw.length} warnings: at most ${WARNINGS_MAX}`] : []),
    ...facts.earlier.now.filter((e) => !earlier.some((x) => x.about === e.on)).map((e) => `earlier.json does not say what became of ${e.on}: one of "${RESULTS.join('", "')}", with "shows" of at most ${TEXT_MAX} characters`)
  ];
}

const output = (values) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => (String(v).includes('\n') ? `${k}<<END_OF_${k}\n${v}\nEND_OF_${k}\n` : `${k}=${v}\n`)).join('')); };

async function main([what, dir]) {
  if (!dir || !['facts', 'check', 'send'].includes(what)) throw new Error('usage: node scripts/stuck-look.mjs facts|check|send <dir>');
  if (what === 'facts') {
    // While the team's Claude plan is full, the look waits for the next night (docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md).
    if (process.env.CLAUDE_CODE_OAUTH_TOKEN && fullOf((await readPlan()).reading)) { console.log('Claude\'s plan is full: no look now.'); output({ full: 1 }); return; }
    const facts = await readFacts();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'facts.json'), JSON.stringify(facts, null, 1));
    console.log(`${facts.issues.length} issues and ${facts.videos.round.length + facts.videos.changes.length} videos for Claude to look at.`);
    output({ go: 1, advice: ADVICE });
    return;
  }
  const json = (name) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  const facts = json('facts.json');
  if (what === 'check') {
    const faults = faultsOf(json('warnings.json'), json('earlier.json'), facts);
    console.log(faults.join('\n') || 'the warnings can go');
    if (faults.length) process.exitCode = 1;
    return;
  }
  // The warnings go also when Claude did not judge the earlier ones.
  const earlier = existsSync(join(dir, 'earlier.json')) ? cleanEarlier(json('earlier.json'), facts) : [];
  const { warnings, left } = cleanWarnings(json('warnings.json'), facts, earlier);
  const runUrl = `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
  const res = await fetch(API, {
    method: 'POST', headers: { authorization: `Bearer ${await oidcToken(AUDIENCE, { workflow: 'stuck-look.yml' })}`, 'content-type': 'application/json' },
    body: JSON.stringify({ runUrl, warnings, earlier })
  });
  if (!res.ok) throw new Error(`POST ${API}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  console.log(`${warnings.length} warnings sent, ${left} left out. Of the earlier ones: ${RESULTS.map((r) => `${earlier.filter((e) => e.result === r).length} ${r}`).join(', ')}.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).catch((e) => { console.error(`x ${e instanceof Error ? e.message : e}`); process.exit(1); });
}
