#!/usr/bin/env node
// Claude's look for stuck work on the map of the videos and the issues (docs/stage-map.md, "Claude's warnings",
// docs/decisions/2026-12-24-claude-looks-for-stuck-work-each-night.md), run by .github/workflows/stuck-look.yml:
//
//   node scripts/stuck-look.mjs facts <dir>   the history of the issues and the videos that wait long or go round, into
//                                             <dir>/facts.json; go=1 to GITHUB_OUTPUT, or full=1 while the plan is full
//   node scripts/stuck-look.mjs send <dir>    Claude's warnings from <dir>/warnings.json, checked, to the Worker
//
// The facts come through the read gate (scripts/prod-read.mjs) and the warnings go to the Worker's door
// (apps/web/worker/stuckLook.ts); both let this workflow on main in by the job's OIDC token, which Claude does not get.
// Titles, plans and warnings stay in the database and on the runner: this public repository's log says only how many.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fullOf, readPlan } from './claude-plan.mjs';
import { FLOW } from './flow.mjs';
import { oidcToken } from './gh.mjs';
import { ask } from './prod-read.mjs';

export const API = process.env.STUCK_LOOK_URL ?? 'https://next.langquest.org/api/stuck-look';
const AUDIENCE = 'https://next.langquest.org/api/stuck-look';
/** As server/stuckLook.ts: a longer list or text is refused there. */
export const WARNINGS_MAX = 12;
export const TEXT_MAX = 300;
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;

/**
 * The open issues that Claude tried most, that cost most or that wait longest, each with its last steps. A step's words
 * are the agents' own; an issue's own text (`description`) is a person's, and agent_reader cannot read it.
 */
export const ISSUES_SQL = `
with open as (
  select i.issue, i.title, i.state, i.created_at from ops.issues i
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
    row_number() over (order by t.created_at) as by_age from told t
)
select coalesce(jsonb_agg(jsonb_build_object(
  'issue', r.issue, 'title', left(r.title, 160), 'state', r.state, 'daysOld', extract(day from now() - r.created_at)::int,
  'daysSinceLastStep', extract(day from now() - r.last)::int, 'claudeTries', r.tries, 'claudeTriesThisWeek', r.week, 'usd', r.usd,
  'plan', (select jsonb_build_object('next', left(p.next, 400), 'at', nullif(p.next_at, 'infinity')) from ops.user_issue_plans p where p.issue = r.issue),
  'lastSteps', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('day', to_char(s.at, 'YYYY-MM-DD'), 'what', s.kind, 'ended', s.detail->>'decision', 'verdict', s.detail->>'verdict',
      'reason', left(s.detail->>'reason', 200), 'state', s.detail->>'state', 'pr', s.pr, 'causeProof', left(s.detail->>'causeProof', 200))) order by s.at)
    from (select * from ops.user_issue_steps x where x.issue = r.issue order by x.at desc limit 14) s)
) order by r.tries desc, r.created_at), '[]') as v
from ranked r where (r.by_tries <= 14 and r.tries > 2) or (r.by_usd <= 8 and r.usd > 3) or r.by_age <= 10`;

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
  'triesThisWeek', (select count(*) from ops.user_issue_steps s where s.kind in ('handed', 'taken') and s.at > now() - interval '7 days'),
  'fixesThisWeek', (select jsonb_agg(jsonb_build_object('ended', x.d, 'verdict', x.v, 'reason', x.r, 'times', x.n) order by x.n desc) from (
    select s.detail->>'decision' d, s.detail->>'verdict' v, left(s.detail->>'reason', 60) r, count(*) n from ops.user_issue_steps s where s.kind = 'fix' and s.at > now() - interval '7 days' group by 1, 2, 3 order by 4 desc limit 20) x),
  'issuesClosedThisWeek', (select count(*) from ops.issues i where i.completed_at > now() - interval '7 days'),
  'issuesMadeThisWeek', (select count(*) from ops.issues i where i.created_at > now() - interval '7 days'),
  'fixesThatWaitForAYes', (select count(*) from (select distinct on (s.issue) s.issue, s.kind, s.detail from ops.user_issue_steps s join ops.issues i on i.issue = s.issue
    where i.state_type not in ('completed', 'canceled', 'duplicate') and s.kind in ('fix', 'merged', 'closed', 'handed', 'taken') order by s.issue, s.at desc) x where x.kind = 'fix' and x.detail->>'decision' = 'waits'),
  'usdByAgentIn3Days', (select jsonb_object_agg(x.agent, x.usd) from (select c.agent, round(sum(c.usd)) usd from ops.claude_sessions c where c.started_at > now() - interval '3 days' group by 1 having sum(c.usd) >= 1) x)
) as v`;

const read = async (sql) => {
  const { ok, status, body } = await ask(sql);
  // The gate's errors name the statement, never a row.
  if (!ok) throw new Error(`the read gate answered ${status}: ${String(body.error ?? '').slice(0, 300)}`);
  return body.rows[0]?.[0] ?? null;
};

/** What Claude reads, beside the approved flow in scripts/flow.json. */
export async function readFacts() {
  const [issues, videos, process] = await Promise.all([read(ISSUES_SQL), read(VIDEOS_SQL), read(PROCESS_SQL)]);
  // The first look has none.
  const before = await read('select jsonb_build_object(\'at\', l.at, \'warnings\', l.warnings) as v from ops.stuck_looks l order by l.id desc limit 1').catch(() => null);
  return { today: new Date().toISOString().slice(0, 10), process, issues, videos, before };
}

/**
 * Claude's warnings as the door takes them: each about a stage of the flow, or about an issue or a video that the facts
 * name, once, with its two texts and no address. The rest is left out; `left` says how many.
 */
export function cleanWarnings(raw, facts, flow = FLOW) {
  if (!Array.isArray(raw)) throw new Error('warnings.json is not a list');
  const known = new Set([...flow.stages.map((s) => `stage:${s.id}`), ...facts.issues.map((i) => `issue:${i.issue}`),
    ...[...facts.videos.round, ...facts.videos.changes].map((v) => `video:${v.video}`)]);
  const seen = new Set();
  const good = raw.flatMap((w) => {
    const text = (v) => (typeof v === 'string' && v.trim() && v.trim().length <= TEXT_MAX && !EMAIL.test(v) ? v.trim() : null);
    const see = text(w?.see), does = text(w?.do);
    if (!see || !does || !known.has(w.on) || seen.has(w.on)) return [];
    seen.add(w.on);
    return [{ on: w.on, see, do: does, now: w.now === true }];
  });
  // What must not wait goes first; the order is Claude's own after that.
  const warnings = [...good.filter((w) => w.now), ...good.filter((w) => !w.now)].slice(0, WARNINGS_MAX);
  return { warnings, left: raw.length - warnings.length };
}

const output = (values) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join('')); };

async function main([what, dir]) {
  if (!dir || (what !== 'facts' && what !== 'send')) throw new Error('usage: node scripts/stuck-look.mjs facts|send <dir>');
  if (what === 'facts') {
    // While the team's Claude plan is full, the look waits for the next night (docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md).
    if (process.env.CLAUDE_CODE_OAUTH_TOKEN && fullOf((await readPlan()).reading)) { console.log('Claude\'s plan is full: no look now.'); output({ full: 1 }); return; }
    const facts = await readFacts();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'facts.json'), JSON.stringify(facts, null, 1));
    console.log(`${facts.issues.length} issues and ${facts.videos.round.length + facts.videos.changes.length} videos for Claude to look at.`);
    output({ go: 1 });
    return;
  }
  const json = (name) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  const { warnings, left } = cleanWarnings(json('warnings.json'), json('facts.json'));
  const runUrl = `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
  const res = await fetch(API, {
    method: 'POST', headers: { authorization: `Bearer ${await oidcToken(AUDIENCE, { workflow: 'stuck-look.yml' })}`, 'content-type': 'application/json' },
    body: JSON.stringify({ runUrl, warnings })
  });
  if (!res.ok) throw new Error(`POST ${API}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  console.log(`${warnings.length} warnings sent, ${left} left out.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).catch((e) => { console.error(`x ${e instanceof Error ? e.message : e}`); process.exit(1); });
}
