#!/usr/bin/env node
// How many tokens each Claude session of the agents used
// (docs/decisions/2026-12-16-each-claude-run-notes-its-tokens.md).
//
// The agents (the fix team, the proofs after a merge, the watch, the research team, the answers to the cards,
// the tutorial reviews, the release copies) all use the Frontier Claude plan. The plan shows only a share of
// the week (scripts/claude-plan.mjs), never which agent used it. Claude Code gives every session's own count
// in its last line (`result`: tokens and list price per model), and the plan's share of the week as it was
// then (`rate_limit_event`). Each place that starts Claude leaves one annotation on its job, titled
// "Claude usage", with those numbers only: never what Claude or a person wrote.
//
//   node scripts/claude-usage.mjs note --agent <name> [--task <words>] <file>
//        <file> is a session's messages: a JSON list (claude-code-action's execution_file, agent-sandbox's
//        AGENT_EXECUTION), stream-json lines, or the one `result` object of `--output-format json`.
//        Prints the annotation. Never fails the step: a missing file is a note that says so.
//
//   node scripts/claude-usage.mjs report [--since <ISO time>] [--until <ISO time>] [--out <file>]
//        Every job of the Claude workflows in that time (default: the last 7 days), with its annotation
//        (or none: the run came before this, and its tokens are not known), and the plan's hourly readings.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fullOf, readingOf } from './claude-plan.mjs';

export const TITLE = 'Claude usage';
export const REPO = 'genesis-ai-dev/langquest-next';
/** The workflows that start Claude (with the Frontier token), by file. */
export const WORKFLOWS = ['user-issues.yml', 'linear-sync.yml', 'card-questions.yml', 'tutorial-review.yml', 'tutorials.yml',
  'phone-tests.yml', 'release-copy-conflict.yml', 'agent-sandbox.yml', 'claude-plan.yml', 'map-chat.yml', 'flow.yml', 'stuck-look.yml', 'app-agents.yml', 'card-pictures.yml'];

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);
const KINDS = ['input', 'output', 'cacheRead', 'cacheWrite'];

/** A session's messages from what a file holds: a JSON list, one JSON object, or JSON lines. */
export function messagesOf(text) {
  const s = String(text ?? '').trim();
  if (!s) return [];
  try {
    const v = JSON.parse(s);
    if (Array.isArray(v)) return v.filter(isObj);
    if (isObj(v)) return [v];
  } catch { /* JSON lines */ }
  const out = [];
  for (const line of s.split('\n')) {
    try {
      const v = JSON.parse(line);
      if (isObj(v)) out.push(v);
    } catch { /* not a JSON line */ }
  }
  return out;
}

const empty = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 });

/**
 * Pure: the tokens of one session from its messages.
 * - With a `result` that has `modelUsage`: Claude Code's own count, for every model the session used (its helpers
 *   too). exact: true.
 * - With a `result` with only `usage`: that count, under the model of the session. exact: true.
 * - With no `result` (the session was stopped, or its time ran out): the sum of each answer's own `usage`, each
 *   answer once. exact: false, as an answer cut off before its usage line is not in it.
 * Returns null when the messages hold no count at all.
 */
export function tokensOf(messages) {
  const list = Array.isArray(messages) ? messages.filter(isObj) : [];
  const result = list.filter((m) => m.type === 'result').pop();
  const init = list.find((m) => m.type === 'system' && m.subtype === 'init');
  const models = {};
  let exact = false;
  const mu = isObj(result?.modelUsage) ? result.modelUsage : null;
  if (mu && Object.values(mu).some((u) => isObj(u) && ('inputTokens' in u || 'outputTokens' in u))) {
    exact = true;
    for (const [name, u] of Object.entries(mu)) {
      if (!isObj(u)) continue;
      models[name] = { input: num(u.inputTokens), output: num(u.outputTokens), cacheRead: num(u.cacheReadInputTokens),
        cacheWrite: num(u.cacheCreationInputTokens), usd: num(u.costUSD) };
    }
  } else if (isObj(result?.usage)) {
    exact = true;
    const u = result.usage;
    models[typeof init?.model === 'string' ? init.model : 'unknown'] = { input: num(u.input_tokens), output: num(u.output_tokens),
      cacheRead: num(u.cache_read_input_tokens), cacheWrite: num(u.cache_creation_input_tokens), usd: num(result.total_cost_usd) };
  } else {
    // One answer can come as several messages (one for each part) with the same id: count it once, at its largest.
    const byId = new Map();
    for (const m of list) {
      if (m.type !== 'assistant' || !isObj(m.message?.usage)) continue;
      const id = m.message.id ?? `${byId.size}`;
      const u = m.message.usage;
      const was = byId.get(id) ?? { model: m.message.model ?? 'unknown', ...empty() };
      byId.set(id, { model: was.model, input: Math.max(was.input, num(u.input_tokens)), output: Math.max(was.output, num(u.output_tokens)),
        cacheRead: Math.max(was.cacheRead, num(u.cache_read_input_tokens)), cacheWrite: Math.max(was.cacheWrite, num(u.cache_creation_input_tokens)), usd: 0 });
    }
    for (const a of byId.values()) {
      const t = (models[a.model] ??= empty());
      for (const k of KINDS) t[k] += a[k];
    }
  }
  if (!Object.keys(models).length) return null;
  const total = empty();
  for (const t of Object.values(models)) for (const k of [...KINDS, 'usd']) total[k] += t[k];
  const usd = result && Number.isFinite(Number(result.total_cost_usd)) ? Number(result.total_cost_usd) : exact ? total.usd : null;
  const round = (v) => Math.round(v * 10000) / 10000;
  for (const t of Object.values(models)) t.usd = round(t.usd);
  return {
    exact, ...Object.fromEntries(KINDS.map((k) => [k, total[k]])), tokens: KINDS.reduce((n, k) => n + total[k], 0),
    usd: usd == null ? null : round(usd), turns: num(result?.num_turns), minutes: result?.duration_ms ? Math.round(num(result.duration_ms) / 6000) / 10 : null,
    models
  };
}

/** Pure: the plan's share of the week (and of the five hours) at the session's first and last reading, or null. */
export function planOf(messages) {
  const lines = (Array.isArray(messages) ? messages : []).filter((m) => isObj(m) && JSON.stringify(m).includes('rate_limit_info')).map((m) => JSON.stringify(m));
  if (!lines.length) return null;
  const first = readingOf(lines.slice(0, 1));
  const last = readingOf(lines.slice(-1));
  if (!first && !last) return null;
  return { weekFrom: first?.week?.used ?? null, weekTo: last?.week?.used ?? null, fiveHourFrom: first?.fiveHour?.used ?? null, fiveHourTo: last?.fiveHour?.used ?? null };
}

/**
 * Pure: whether the plan refused a session before it did any work: no tool call in its messages, and a plan event
 * that says a window is full. { until } (fullOf) or null. Such a session is not a try: what it took waits for the
 * plan (docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md).
 */
export function refusedOf(messages, now = Date.now()) {
  const list = (Array.isArray(messages) ? messages : []).filter(isObj);
  if (!list.length) return null;
  if (list.some((m) => m.type === 'assistant' && Array.isArray(m.message?.content) && m.message.content.some((c) => c?.type === 'tool_use'))) return null;
  return fullOf(readingOf(list.map((m) => JSON.stringify(m)), new Date(now)), now);
}

/** Pure: the record one annotation holds. Names and numbers only. */
export function recordOf({ agent, task, messages }) {
  const clean = (s, n) => String(s ?? '').replace(/[\r\n%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  return { v: 1, agent: clean(agent, 60) || 'unknown', task: clean(task, 200) || null, ...(tokensOf(messages) ?? { tokens: null }), plan: planOf(messages) };
}

/** The workflow command that leaves the annotation: one line of JSON. */
export function annotation(record) {
  return `::notice title=${TITLE}::${JSON.stringify(record).replace(/%/g, '%25')}`;
}

/** Pure: a record from an annotation's message, or null. */
export function parseNote(message) {
  try {
    const v = JSON.parse(String(message ?? ''));
    return isObj(v) && v.v === 1 ? v : null;
  } catch {
    return null;
  }
}

/** Pure: the sum of several records' tokens, for a step that ran more than one session (the research team). */
export function sumRecords(records) {
  const got = records.filter((r) => isObj(r) && Number.isFinite(r.tokens));
  if (!got.length) return null;
  const out = { exact: got.every((r) => r.exact), ...empty(), tokens: 0, turns: 0, models: {} };
  let usd = 0, usdKnown = true;
  for (const r of got) {
    for (const k of [...KINDS, 'tokens', 'turns']) out[k] += num(r[k]);
    if (r.usd == null) usdKnown = false; else usd += r.usd;
    for (const [name, t] of Object.entries(r.models ?? {})) {
      const m = (out.models[name] ??= empty());
      for (const k of [...KINDS, 'usd']) m[k] += num(t[k]);
    }
  }
  delete out.usd;
  return { ...out, usd: usdKnown ? Math.round(usd * 10000) / 10000 : null };
}

// ------------------------------------------------------------------------------------------ the report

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

/** The agent a job is, from its workflow and its name, for jobs that came before the annotations. */
export function agentOfJob(workflow, job) {
  const w = String(workflow ?? ''), j = String(job ?? '');
  if (w === 'user-issues') {
    if (j.startsWith('fix')) return 'fix team';
    if (j.startsWith('vet')) return 'fix reviewer';
    if (j.startsWith('research')) return 'research team';
    if (j.startsWith('watch')) return 'watch';
    return `user-issues ${j.split(' ')[0]}`;
  }
  if (w === 'linear-sync') return j.startsWith('prove') ? 'merge proofs' : j.startsWith('affected') ? 'merge first look' : j.startsWith('waiting-look') ? 'waiting fixes' : `linear-sync ${j}`;
  if (w === 'card-questions') return 'card answers';
  if (w === 'tutorial-review') return 'tutorial review';
  if (w === 'tutorials') return 'tutorial films';
  if (w === 'phone-tests') return 'phone tests';
  if (w === 'release-copy-conflict') return 'release copies';
  if (w === 'agent-sandbox') return 'sandbox check';
  if (w === 'claude-plan') return 'plan reading';
  if (w === 'map-chat') return 'map chat';
  if (w === 'flow') return 'flow check';
  if (w === 'stuck-look') return 'stuck work look';
  if (w === 'card-pictures') return 'card pictures';
  if (w === 'app-agents') return 'agents that use the app';
  return w;
}

async function report(opt) {
  const until = opt.until ? new Date(opt.until) : new Date();
  const since = opt.since ? new Date(opt.since) : new Date(until.getTime() - 7 * 86_400_000);
  const jobs = [], plan = [];
  for (const wf of WORKFLOWS) {
    const runs = pages(`repos/${REPO}/actions/workflows/${wf}/runs?created=${since.toISOString()}..${until.toISOString()}`, 'workflow_runs');
    for (const run of runs) {
      for (const job of pages(`repos/${REPO}/actions/runs/${run.id}/jobs?filter=all`, 'jobs')) {
        if (!job.started_at || job.conclusion === 'skipped') continue;
        const notes = job.conclusion ? gh(`repos/${REPO}/check-runs/${job.id}/annotations`) : [];
        if (wf === 'claude-plan.yml') {
          for (const a of notes) if (a.title === 'Claude plan') { try { plan.push(JSON.parse(a.message)); } catch { /* No reading */ } }
        }
        const records = notes.filter((a) => a.title === TITLE).map((a) => parseNote(a.message)).filter(Boolean);
        // The file's name, not run.name: a workflow with a run-name gives each run its own.
        const workflow = wf.replace(/\.ya?ml$/, '');
        jobs.push({ workflow, run: run.id, attempt: run.run_attempt, job: job.id, name: job.name, event: run.event,
          started: job.started_at, completed: job.completed_at, conclusion: job.conclusion,
          agent: records[0]?.agent ?? agentOfJob(workflow, job.name), records, tokensKnown: records.length > 0 });
      }
    }
  }
  const out = { since: since.toISOString(), until: until.toISOString(), jobs, plan };
  if (opt.out) writeFileSync(opt.out, JSON.stringify(out, null, 1));
  const known = jobs.filter((j) => j.tokensKnown);
  console.log(`${jobs.length} jobs, ${known.length} with their tokens noted; ${plan.length} plan readings.`);
  const by = {};
  for (const j of known) for (const r of j.records) {
    const a = (by[r.agent] ??= { sessions: 0, tokens: 0, usd: 0 });
    a.sessions += 1; a.tokens += num(r.tokens); a.usd += num(r.usd);
  }
  for (const [agent, a] of Object.entries(by).sort((x, y) => y[1].tokens - x[1].tokens)) {
    console.log(`${agent}: ${a.sessions} sessions, ${a.tokens.toLocaleString('en')} tokens, $${a.usd.toFixed(2)} at list price`);
  }
}

function flags(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    else out._.push(argv[i]);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  const opt = flags(rest);
  if (command === 'note') {
    // Never fails the step: the count is for the dashboard, not a check of the work.
    let messages = [];
    try { messages = messagesOf(readFileSync(String(opt._[0] ?? ''), 'utf8')); } catch { /* no file: no session */ }
    const record = recordOf({ agent: opt.agent, task: opt.task, messages });
    console.log(record.tokens == null ? `no Claude session in ${String(opt._[0] ?? 'no file').slice(0, 200)}: no tokens to note` : annotation(record));
  } else if (command === 'report') {
    await report(opt);
  } else {
    console.error('usage: claude-usage.mjs note --agent <name> [--task <words>] <file> | report [--since <ISO>] [--until <ISO>] [--out <file>]');
    process.exit(2);
  }
}
