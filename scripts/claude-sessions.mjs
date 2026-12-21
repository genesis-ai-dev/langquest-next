#!/usr/bin/env node
// Keeps the tokens of each Claude session of the agents in the database, for the agents' drawing on each issue card
// (docs/decisions/2026-12-17-each-issue-card-shows-its-agents-and-tokens.md), and the hourly readings of the Frontier
// Claude plan, for the plan's line on every page of the dashboard
// (docs/decisions/2026-12-21-every-dashboard-page-shows-the-claude-plan-line.md).
//
// Each session leaves an annotation "Claude usage" on its GitHub job (scripts/claude-usage.mjs). This script reads
// the annotations of the jobs of the Claude workflows in a time, and sends them to the app Worker's door
// (apps/web/worker/claudeSessions.ts), which keeps them in ops.claude_sessions. claude-plan.yml's run leaves the
// annotation "Claude plan" (scripts/claude-plan.mjs), which the door keeps in ops.claude_plan_readings. The same job
// sent again changes only its numbers, so the hourly run reads a few hours back, and a missed hour is read by the next one.
//
//   node scripts/claude-sessions.mjs [--since <ISO time>] [--until <ISO time>] [--only <workflow file>] [--dry]
//        Default: the last 3 hours, every Claude workflow. --only reads one workflow (claude-plan.yml to fill in
//        the plan's readings of many days with few calls). --dry prints what it would send and sends nothing.
//
// It asks GitHub for each run's check runs once (they hold how many annotations each job has), and for the
// annotations of only the jobs that have some. Plain Node with two imports (claude-usage.mjs, gh.mjs), so the
// workflow needs no `npm ci`.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TITLE as PLAN_TITLE } from './claude-plan.mjs';
import { parseNote, REPO, TITLE, WORKFLOWS } from './claude-usage.mjs';
import { oidcToken } from './gh.mjs';

export const API = process.env.CLAUDE_SESSIONS_URL ?? 'https://next.langquest.org/api/claude-sessions';
export const AUDIENCE = 'https://next.langquest.org/api/claude-sessions';
/** Sessions in one call to the door; the door takes at most 1,000. */
export const BATCH = 400;

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : null);

/**
 * Pure: the sessions one job's annotations hold, as the door takes them. A note that is not "Claude usage", or has
 * no count of tokens, is left out. n is the session's place among the job's notes.
 */
export function sessionsOf({ run, attempt, workflow, job }, annotations) {
  const notes = (Array.isArray(annotations) ? annotations : []).filter((a) => isObj(a) && a.title === TITLE).map((a) => parseNote(a.message)).filter(Boolean);
  const out = [];
  notes.forEach((r, n) => {
    if (count(r.tokens) == null || n > 99) return;
    const models = {};
    for (const [name, t] of Object.entries(isObj(r.models) ? r.models : {}).slice(0, 12)) {
      if (!isObj(t)) continue;
      models[String(name).slice(0, 80)] = { input: count(t.input) ?? 0, output: count(t.output) ?? 0, cacheRead: count(t.cacheRead) ?? 0,
        cacheWrite: count(t.cacheWrite) ?? 0, usd: Number.isFinite(Number(t.usd)) ? Number(t.usd) : 0 };
    }
    out.push({
      job: job.id, n, run, attempt: attempt || 1, workflow: String(workflow).slice(0, 60), jobName: String(job.name ?? '').slice(0, 120) || 'job',
      agent: String(r.agent ?? 'unknown').slice(0, 60), task: r.task ? String(r.task).slice(0, 200) : null,
      startedAt: job.started_at, completedAt: job.completed_at ?? null,
      tokens: count(r.tokens), input: count(r.input), output: count(r.output), cacheRead: count(r.cacheRead), cacheWrite: count(r.cacheWrite),
      usd: r.usd == null || !Number.isFinite(Number(r.usd)) ? null : Number(r.usd), turns: count(r.turns),
      minutes: r.minutes == null || !Number.isFinite(Number(r.minutes)) ? null : Number(r.minutes), exact: r.exact !== false, models
    });
  });
  return out;
}

const share = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 2 ? Number(v) : null);
const when = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

/**
 * Pure: the plan reading one job of claude-plan.yml left (scripts/claude-plan.mjs `annotation`), as the door takes it,
 * or null. "No reading: …" is kept as a reading with no numbers (none: true): Claude Code stops so while the plan is
 * full. Its words are not kept.
 */
export function readingOf({ run, job }, annotations) {
  const note = (Array.isArray(annotations) ? annotations : []).find((a) => isObj(a) && a.title === PLAN_TITLE && typeof a.message === 'string');
  if (!note) return null;
  const readAt = when(job.completed_at) ?? when(job.started_at);
  if (/^\s*No reading:/.test(note.message)) return readAt ? { run, readAt, fiveUsed: null, fiveResets: null, weekUsed: null, weekResets: null, status: null, none: true } : null;
  let r;
  try { r = JSON.parse(note.message); } catch { return null; }
  if (!isObj(r)) return null;
  const five = isObj(r.fiveHour) ? r.fiveHour : {}, week = isObj(r.week) ? r.week : {};
  const out = { run, readAt: when(r.readAt) ?? readAt, fiveUsed: share(five.used), fiveResets: when(five.resetsAt), weekUsed: share(week.used),
    weekResets: when(week.resetsAt), status: typeof r.status === 'string' && /^[a-z_]{1,30}$/.test(r.status) ? r.status : null, none: false };
  return out.readAt && (out.fiveUsed != null || out.weekUsed != null) ? out : null;
}

/** Pure: the workflow's name from its file, as the database keeps it. */
export const workflowName = (file) => String(file).replace(/\.ya?ml$/, '');

const gh = (path) => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));

/** Every page of a list (per_page=100&page=N: --paginate can stop after the first page). */
function pages(path, key) {
  const out = [];
  for (let page = 1; page < 50; page++) {
    const got = gh(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`)[key] ?? [];
    out.push(...got);
    if (got.length < 100) break;
  }
  return out;
}

/** The sessions of every finished job of the Claude workflows whose run started in the time, and the plan's readings. */
export function collect({ since, until, only = null }) {
  const sessions = [], readings = [];
  let runs = 0, jobs = 0;
  for (const wf of only ? [only] : WORKFLOWS) {
    for (const run of pages(`repos/${REPO}/actions/workflows/${wf}/runs?created=${since.toISOString()}..${until.toISOString()}`, 'workflow_runs')) {
      runs++;
      // A job is a check run with the same id; the check run says how many annotations it has.
      for (const check of pages(`repos/${REPO}/check-suites/${run.check_suite_id}/check-runs?filter=all`, 'check_runs')) {
        if (!check.completed_at || !(check.output?.annotations_count > 0)) continue;
        jobs++;
        const annotations = gh(`repos/${REPO}/check-runs/${check.id}/annotations?per_page=100`);
        sessions.push(...sessionsOf({ run: run.id, attempt: run.run_attempt, workflow: workflowName(wf), job: check }, annotations));
        if (wf === PLAN_WORKFLOW) {
          const reading = readingOf({ run: run.id, job: check }, annotations);
          if (reading) readings.push(reading);
        }
      }
    }
  }
  return { sessions, readings, runs, jobs };
}

/** The workflow whose runs leave the plan's readings. */
export const PLAN_WORKFLOW = 'claude-plan.yml';

/**
 * Calls to the door, BATCH sessions and BATCH readings in each: how many of each it kept, or an error that names the
 * HTTP status and the door's own words.
 */
export async function send(sessions, readings = [], { fetchImpl = fetch } = {}) {
  let kept = 0, keptReadings = 0;
  for (let i = 0; i < Math.max(sessions.length, readings.length); i += BATCH) {
    const token = await oidcToken(AUDIENCE, { workflow: 'claude-sessions.yml', keepMs: 4 * 60_000 });
    const res = await fetchImpl(API, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ sessions: sessions.slice(i, i + BATCH), readings: readings.slice(i, i + BATCH) }) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* The door's 5xx page: its status says enough. */ }
    if (!res.ok) throw new Error(`the claude-sessions door answered ${res.status}${json?.error ? `: ${json.error}` : ''}`);
    kept += Number(json?.kept) || 0;
    keptReadings += Number(json?.readings) || 0;
  }
  return { kept, readings: keptReadings };
}

function flags(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    out[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const opt = flags(process.argv.slice(2));
  const until = opt.until ? new Date(opt.until) : new Date();
  const since = opt.since ? new Date(opt.since) : new Date(until.getTime() - 3 * 3_600_000);
  if (Number.isNaN(since.getTime()) || Number.isNaN(until.getTime()) || since >= until) {
    console.error('usage: claude-sessions.mjs [--since <ISO time>] [--until <ISO time>] [--only <workflow file>] [--dry]');
    process.exit(2);
  }
  const only = typeof opt.only === 'string' && opt.only ? opt.only : null;
  if (only && !WORKFLOWS.includes(only)) {
    console.error(`--only: one of ${WORKFLOWS.join(', ')}`);
    process.exit(2);
  }
  const { sessions, readings, runs, jobs } = collect({ since, until, only });
  console.log(`${runs} runs from ${since.toISOString()} to ${until.toISOString()}: ${jobs} jobs with notes, ${sessions.length} Claude sessions, ${readings.length} plan readings.`);
  if (opt.dry) {
    for (const s of sessions) console.log(`${s.startedAt} ${s.workflow} ${s.jobName} | ${s.agent} | ${s.task ?? ''} | ${s.tokens}`);
    for (const r of readings) console.log(`${r.readAt} plan | 5 h ${r.fiveUsed ?? '-'} | week ${r.weekUsed ?? '-'}${r.none ? ' | no reading' : ''}`);
  } else if (sessions.length || readings.length) {
    const got = await send(sessions, readings);
    console.log(`The database keeps ${got.kept} sessions and ${got.readings} plan readings.`);
  }
}
