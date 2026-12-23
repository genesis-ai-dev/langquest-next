#!/usr/bin/env node
// How much of this week's Frontier Claude plan is used
// (docs/decisions/2026-11-21-the-overview-shows-the-frontier-claude-plan.md).
// .github/workflows/claude-plan.yml runs this every hour with the agent
// team's token (AGENT_TEAM_CLAUDE_TOKEN, the Frontier account's
// `claude setup-token`) in CLAUDE_CODE_OAUTH_TOKEN: never as an argument.
//
// Claude's plans give no usage page that this token may read, but Claude Code
// reports the plan's windows with every answer, as a `rate_limit_event` in
// its stream-json output: the share of the week used and when the week
// starts again. So this asks Claude Code one tiny question (Haiku, no tools,
// a one-line system prompt: a few dozen tokens) and keeps only that event.
// It leaves one annotation titled "Claude plan" on the run, which the ops
// dashboard reads (apps/admin/src/sources/claudePlan.ts):
//   {"week":{"used":0.35,"resetsAt":"…"},"fiveHour":null,"status":"allowed","readAt":"…"}
// or, when there is no reading, a message that starts "No reading:". While a window of the plan is full, Claude
// Code refuses the question and says so (`status` "rejected", and when the window starts again): that is a
// reading too, with that window at 100% used, so the dashboard can say the plan is used up and until when
// (docs/decisions/2026-12-21-the-dashboard-says-when-claudes-plan-is-used-up.md).
//
// `node scripts/claude-plan.mjs gate` is the same question asked by a workflow before it starts Claude
// (docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md): it writes `full=true` and `until=<when>`
// to the step's outputs while a window of the plan is full, so the workflow takes nothing that waits and counts
// no try. No reading is not a full plan: the workflow goes on.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// A static import: a dynamic one inside main() waits for this file's own top-level await, which
// waits for main(), since claude-usage.mjs imports readingOf from here (exit 13, unsettled await).
import { annotation as usageNote, messagesOf, recordOf } from './claude-usage.mjs';

/**
 * Pinned: a new release cannot change what this reads without a pull request. The version every agent runs
 * (CLAUDE_VERSION in agent-sandbox.mjs, held by claudeVersion.test.ts), since tutorial-review-test.mjs asks Sonnet with it.
 */
export const CLAUDE_CODE = '@anthropic-ai/claude-code@2.1.354';
export const TITLE = 'Claude plan';
const ASK = 'Reply with the one word ok.';

/** The first object under `value` that has a `rate_limit_info`, at any depth. */
function infoIn(value) {
  if (!value || typeof value !== 'object') return null;
  if (value.rate_limit_info && typeof value.rate_limit_info === 'object') return value.rate_limit_info;
  for (const v of Object.values(value)) {
    const found = infoIn(v);
    if (found) return found;
  }
  return null;
}

/** One window as the dashboard takes it, or null when the event has no number for it. */
function windowOf(w) {
  const used = Number(w && w.utilization);
  const at = Number(w && w.resetsAt);
  if (!w || !Number.isFinite(used) || !Number.isFinite(at) || at <= 0) return null;
  return { used, resetsAt: new Date(at * 1000).toISOString() };
}

/** The window an event's `rateLimitType` names: the week (also a week of one model), the five hours, or null. */
const windowNamed = (type) => (/^seven_day/.test(String(type ?? '')) ? 'week' : type === 'five_hour' ? 'fiveHour' : null);

/** The two windows one event gives, each null where it has no number for it. */
function windowsOf(info) {
  const windows = info.unifiedWindows && typeof info.unifiedWindows === 'object' ? info.unifiedWindows : {};
  const named = windowNamed(info.rateLimitType);
  // An event that refuses the question names the full window and when it starts again, often with no share used.
  const refused = info.status === 'rejected' && !Number.isFinite(Number(info.utilization ?? NaN));
  const binding = windowOf({ utilization: refused ? 1 : info.utilization, resetsAt: info.resetsAt });
  const full = (w) => (w && info.status === 'rejected' ? { ...w, used: Math.max(1, w.used) } : w);
  return {
    week: windowOf(windows.seven_day) ?? (named === 'week' ? full(binding) : null),
    fiveHour: windowOf(windows.five_hour) ?? (named === 'fiveHour' ? full(binding) : null)
  };
}

/**
 * Pure: the newest plan reading in Claude Code's stream-json lines, or null.
 * The event names each window under `unifiedWindows`; an older shape gives
 * only the window that binds now, under `rateLimitType`. A session has more
 * than one event, and the last may carry no number (while the plan is full
 * it only says the question is refused): each window keeps the newest
 * number any event gave, and `status` is the newest event's.
 */
export function readingOf(lines, now = new Date()) {
  let week = null, fiveHour = null, status = null, any = false;
  for (const line of lines) {
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    const info = infoIn(m);
    if (!info) continue;
    any = true;
    const w = windowsOf(info);
    week = w.week ?? week;
    fiveHour = w.fiveHour ?? fiveHour;
    if (typeof info.status === 'string') status = info.status;
  }
  if (!any || (!week && !fiveHour)) return null;
  return { week, fiveHour, status, readAt: now.toISOString() };
}

/**
 * Pure: whether a reading says a window of the plan is full now, and until when: { until } with the time the
 * later full window starts again (null when Claude Code refused and named no time), or null while the plan has
 * room and when there is no reading.
 */
export function fullOf(reading, now = Date.now()) {
  if (!reading) return null;
  const at = (w) => (w && Number(w.used) >= 1 ? Date.parse(w.resetsAt) : NaN);
  const times = [at(reading.week), at(reading.fiveHour)].filter((t) => Number.isFinite(t) && t > now);
  if (times.length) return { until: new Date(Math.max(...times)).toISOString() };
  return reading.status === 'rejected' ? { until: null } : null;
}

/** Pure: the lines the gate leaves: the step's outputs, and what the run's log says. */
export function gateLines(reading, why, now = Date.now()) {
  const full = fullOf(reading, now);
  return {
    outputs: { full: full ? 'true' : 'false', until: full?.until ?? '' },
    said: full ? `::notice title=Claude plan full::The Claude plan is used up${full.until ? ` until ${full.until}` : ''}. Claude starts nothing in this run: what waits is taken when the plan starts again, and no try is counted.`
      : reading ? 'The Claude plan has room.'
      : `::warning::The Claude plan gave no reading (${String(why ?? 'no reason').replace(/[\r\n%]+/g, ' ').slice(0, 200)}): the run goes on as if it had room.`
  };
}

/** Pure: the errors Claude Code's result line gives, joined, else the words of a result that is an error, or ''. */
export function errorsOf(lines) {
  let said = '';
  for (const line of lines) {
    try {
      const m = JSON.parse(line);
      if (!m || m.type !== 'result') continue;
      if (Array.isArray(m.errors) && m.errors.length) said = m.errors.map(String).join(' ');
      else if (m.is_error === true && typeof m.result === 'string' && m.result.trim()) said = m.result.trim();
    } catch { /* not a JSON line */ }
  }
  return said;
}

/**
 * Pure: what kinds of lines Claude Code printed, for the run's log when they gave no reading: each line's type, and
 * for a plan event the names of its fields and its status. Names only, so a new shape of the event can be read here.
 */
export function shapeOf(lines) {
  const kinds = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    let m;
    try { m = JSON.parse(line); } catch { kinds.push('text'); continue; }
    const info = infoIn(m);
    const type = [m && m.type, m && m.subtype].filter((x) => typeof x === 'string').join(':') || 'json';
    kinds.push(info ? `${type}{${Object.keys(info).sort().join(',')}${typeof info.status === 'string' ? `;status=${info.status}` : ''}}` : type);
  }
  return kinds.slice(0, 40).join(' ').slice(0, 1500);
}

/** The workflow command that leaves the annotation; the message is one line of JSON, or "No reading: …". */
export function annotation(reading, why) {
  if (reading) return `::notice title=${TITLE}::${JSON.stringify(reading)}`;
  return `::warning title=${TITLE}::No reading: ${String(why).replace(/[\r\n%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)}`;
}

function runClaude() {
  // In a new empty folder: a workflow asks from a whole checkout (the gate), and Claude Code must load neither the
  // repository's settings nor its instructions for a one-word answer.
  const cwd = mkdtempSync(join(tmpdir(), 'claude-plan-'));
  return new Promise((resolve) => {
    const args = ['-y', CLAUDE_CODE, '-p', ASK, '--model', 'haiku', '--output-format', 'stream-json', '--verbose',
      '--max-turns', '1', '--tools', '', '--system-prompt', ASK, '--strict-mcp-config'];
    // Only what npx and Claude Code need: a workflow's gate runs in a step that may hold other tokens.
    const env = Object.fromEntries(['PATH', 'HOME', 'LANG', 'TMPDIR', 'CLAUDE_CODE_OAUTH_TOKEN'].flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : [])));
    const child = spawn('npx', args, { cwd, env: { ...env, CI: '1', DISABLE_AUTOUPDATER: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const done = (r) => { try { rmSync(cwd, { recursive: true, force: true }); } catch { /* the runner removes it */ } resolve(r); };
    const timer = setTimeout(() => child.kill('SIGKILL'), 180_000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); done({ code: 127, out, err: String(e.message) }); });
    child.on('close', (code) => { clearTimeout(timer); done({ code, out, err }); });
  });
}

/**
 * The plan's numbers now, with the token in CLAUDE_CODE_OAUTH_TOKEN: { reading } or { reading: null, why }.
 * While a window of the plan is full Claude Code stops (exit 1), and its events still say which window and
 * when it starts again: that is a reading (readingOf). With no event at all there is none.
 */
export async function readPlan() {
  if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) return { reading: null, why: 'the workflow has no AGENT_TEAM_CLAUDE_TOKEN.' };
  const { code, out, err } = await runClaude();
  const reading = readingOf(out.split('\n'));
  if (reading) return { reading, out };
  // Claude Code's own error, without the token: it never prints the token, and the runner masks secrets too.
  const said = (errorsOf(out.split('\n')) || err.trim().split('\n').pop() || 'no error given').slice(0, 200);
  return { reading: null, why: code === 0 ? 'Claude Code answered without the plan\'s numbers.' : `Claude Code stopped (exit ${code}): ${said}`, shape: shapeOf(out.split('\n')) };
}

async function main() {
  const { reading, why, out, shape } = await readPlan();
  // Its own few tokens too, as every Claude session of the agents notes them (scripts/claude-usage.mjs).
  if (out) {
    const used = recordOf({ agent: 'plan reading', messages: messagesOf(out) });
    if (used.tokens != null) console.log(usageNote(used));
  }
  if (process.argv[2] === 'gate') {
    const g = gateLines(reading, why);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(g.outputs).map(([k, v]) => `${k}=${v}\n`).join(''));
    else console.log(Object.entries(g.outputs).map(([k, v]) => `${k}=${v}`).join('\n'));
    if (!reading && shape) console.log(`Claude Code printed: ${shape}`);
    return console.log(g.said);
  }
  if (reading) console.log(`week: ${reading.week ? Math.round(reading.week.used * 100) + '% used, starts again ' + reading.week.resetsAt : 'no number'}${reading.status ? `; ${reading.status}` : ''}`);
  else if (shape) console.log(`Claude Code printed: ${shape}`);
  console.log(annotation(reading, why));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
