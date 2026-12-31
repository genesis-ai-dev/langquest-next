#!/usr/bin/env node
/**
 * The fix team's phone helper: the issue manager sees its change on an Android emulator and an iPhone
 * simulator, as a coding thread does when it starts the phone tests on GitHub
 * (docs/decisions/2026-12-14-the-fix-team-works-like-a-coding-thread.md, amended 2026-12-14).
 *
 * It runs as root beside the manager (scripts/agent-sandbox.mjs) and holds the fix job's GitHub token,
 * which may start a workflow and the manager never sees. The manager asks it with
 * `node /srv/agent/tools/phone.mjs` (scripts/agent-phone.mjs):
 *
 *   POST /checks {"phones": "android"|"ios"|"both", "flows": "<tags>", "room": <MB>, "before": true}   takes the manager's
 *        change from its copy of the repository (a git diff against the job's checkout of main, .user-issues
 *        left out, and what no phone runs), checks it (scripts/phone-change.mjs: the app's code and the phone
 *        flows only; and nothing of what people sent, since the run's inputs are public), and starts
 *        phone-tests.yml on main with it. `room`: an Android phone with only this much storage left.
 *        `before`: only the change's phone flows go, so the phones show the app as it is on main
 *   GET  /checks/<id>?wait=<seconds>   the check's state; when the run has ended, each phone's flows and
 *        where its pictures are (/srv/agent/phones/<id>/, which the manager reads and cannot change)
 *   GET  /ready   whether the change as it is now needs a phone, and whether a check showed it (phone-seen.mjs)
 *
 * What each check ran and gave is kept in /srv/agent/phones/checks.json, for the step that saves the fix.
 *
 *   node scripts/agent-phones.mjs serve | start    (start: serve in the background, its pid kept for `stop`)
 *
 * Env: GH_TOKEN (actions: write), PHONE_REPO (owner/name), PHONE_REF (main), PHONE_LABEL (the issue and
 * the fix run), BASE_GIT (the job's checkout's .git), AGENT_PRIVATE (private.json), RUNNER_TEMP.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENT_ROOT } from './agent-sandbox.mjs';
import { changeRefusal, encodeChange, PHONE_CHANGE_MAX, flowsPart, phoneDigest, phonePart } from './phone-change.mjs';
import { readyOf } from './phone-seen.mjs';
import { leaks } from './user-issues-evidence.mjs';

export const PHONE_PORT = 47618;
export const PHONE_URL = `http://127.0.0.1:${PHONE_PORT}`;
/** At most this many checks in one fix job, two at a time (the app before the fix, and with it); a check ends after this many minutes. */
export const PHONE_LIMITS = { checks: 4, together: 2, minutes: 130, waitSeconds: 9 * 60 };
const PHONES = new Set(['android', 'ios', 'both']);
const OUT = join(AGENT_ROOT, 'phones');
const API = 'https://api.github.com';

/** Why a request for a check is refused, or null. */
export function requestRefusal(body) {
  if (!body || typeof body !== 'object') return 'send {"phones": "android" | "ios" | "both", "flows": "<tags, or empty for all>"}';
  if (!PHONES.has(body.phones)) return 'phones must be "android", "ios" or "both"';
  if (body.flows != null && !/^[\w,-]{0,80}$/.test(String(body.flows))) return 'flows must be tags (letters, digits, - and ,), or empty for all';
  if (body.room != null && (body.phones !== 'android' || !Number.isInteger(body.room) || body.room < 100 || body.room > 4000)) return 'room is for android alone: the MB of storage left on the phone, 100 to 4000';
  return null;
}

/** What the manager reads of a run's report (phone-tests.mjs summary.json): each phone's flows, short. */
export function reportOf(summary, shotsDir) {
  const platforms = Array.isArray(summary?.platforms) ? summary.platforms : [];
  return platforms.map((p) => ({
    phone: String(p.label ?? p.platform ?? ''),
    passed: Number(p.passed) || 0,
    failed: Number(p.failed) || 0,
    notRun: Array.isArray(p.notRun) ? p.notRun.length : 0,
    ...(p.broke ? { broke: String(p.broke).slice(0, 500) } : {}),
    failures: (Array.isArray(p.flows) ? p.flows : []).filter((f) => !f.passed).slice(0, 30).map((f) => ({
      flow: String(f.name ?? ''), file: String(f.file ?? ''), error: String(f.error ?? '').slice(0, 1500),
      picture: f.shot ? join(shotsDir, String(f.shot)) : null
    }))
  }));
}

/** Every picture under a folder, at most `max`. */
function pictures(dir, max = 300) {
  const found = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (found.length >= max) return;
      const p = join(d, name);
      const s = statSync(p);
      if (s.isDirectory()) walk(p);
      else if (/\.png$/i.test(name)) found.push(p);
    }
  };
  try { walk(dir); } catch { /* none */ }
  return found;
}

const log = (line) => console.error(`[phones] ${line}`);

async function gh(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'langquest-fix-team' },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`GitHub ${method} ${path.split('?')[0]}: ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

/**
 * The manager's change: a diff of its copy against the job's checkout, with an index and an object folder of the
 * helper's own. This helper runs as root: an object it wrote into the checkout's .git would make a folder there
 * that the job's own user cannot write, and the step that saves the fix then failed and lost it (LAN-385,
 * 2026-12-14). It reads the checkout's objects and writes none.
 */
function managerChange(n) {
  const index = join(process.env.RUNNER_TEMP || '/tmp', `phone-index-${n}`);
  const objects = join(process.env.RUNNER_TEMP || '/tmp', `phone-objects-${n}`);
  mkdirSync(objects, { recursive: true });
  const env = { ...process.env, GIT_DIR: process.env.BASE_GIT, GIT_WORK_TREE: join(AGENT_ROOT, 'repo'), GIT_INDEX_FILE: index, GIT_OBJECT_DIRECTORY: objects, GIT_ALTERNATE_OBJECT_DIRECTORIES: join(process.env.BASE_GIT, 'objects') };
  const git = (args) => {
    const r = spawnSync('git', ['-c', 'safe.directory=*', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: join(AGENT_ROOT, 'repo'), env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) throw new Error(`git ${args[0]}: ${String(r.stderr).trim().slice(0, 200)}`);
    return r.stdout;
  };
  try {
    git(['read-tree', 'HEAD']);
    git(['add', '-A', '--', '.', ':(exclude).user-issues']);
    // Claude Code's command sandbox keeps an empty file at the top of the folder while the manager works
    // (sandboxLeftovers): new, empty and at the top is not the manager's change.
    const added = git(['diff', '--cached', '--name-only', '--diff-filter=A', 'HEAD']).split('\n').filter((f) => f && !f.includes('/'));
    const empty = added.filter((f) => { try { return statSync(join(AGENT_ROOT, 'repo', f)).size === 0; } catch { return false; } });
    if (empty.length) git(['rm', '-q', '--cached', '--', ...empty]);
    return git(['diff', '--cached', '--binary', 'HEAD']);
  } finally {
    rmSync(index, { force: true });
    rmSync(objects, { recursive: true, force: true });
  }
}

/** The run this helper started, by its name, when GitHub's answer to the dispatch named none. */
async function findRun(repo, label, since) {
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 10_000));
    const list = await gh('GET', `/repos/${repo}/actions/workflows/phone-tests.yml/runs?event=workflow_dispatch&per_page=30`);
    const run = (list?.workflow_runs ?? []).find((r) => r.display_title === `Phone check ${label}` && Date.parse(r.created_at) >= since - 60_000);
    if (run) return run.id;
  }
  throw new Error('GitHub started no run that this helper can find');
}

/** Downloads the run's report and each phone's results to OUT/<id>, as root, where the manager reads them. */
async function download(repo, runId, dir) {
  const list = await gh('GET', `/repos/${repo}/actions/runs/${runId}/artifacts?per_page=50`);
  for (const a of list?.artifacts ?? []) {
    if (!/^phone-tests-(report|android|ios)$/.test(a.name)) continue;
    const res = await fetch(a.archive_download_url, { headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, 'User-Agent': 'langquest-fix-team' } });
    if (!res.ok) { log(`${a.name}: ${res.status}`); continue; }
    const zip = join(process.env.RUNNER_TEMP || '/tmp', `${a.name}-${runId}.zip`);
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    const to = join(dir, a.name.replace(/^phone-tests-/, ''));
    mkdirSync(to, { recursive: true });
    spawnSync('unzip', ['-q', '-o', zip, '-d', to]);
    rmSync(zip, { force: true });
  }
  spawnSync('chmod', ['-R', 'a+rX,go-w', dir]);
}

function serve() {
  const repo = process.env.PHONE_REPO || '';
  const ref = process.env.PHONE_REF || 'main';
  const base = String(process.env.PHONE_LABEL || 'fix').replace(/[^\w-]/g, '').slice(0, 60);
  if (!process.env.GH_TOKEN || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !process.env.BASE_GIT) throw new Error('the phone helper needs GH_TOKEN, PHONE_REPO and BASE_GIT');
  let priv = null;
  try { priv = JSON.parse(readFileSync(process.env.AGENT_PRIVATE || '', 'utf8')); } catch { priv = null; }
  mkdirSync(OUT, { recursive: true, mode: 0o755 });
  const checks = new Map();
  const shown = (c) => Object.fromEntries(Object.entries(c).filter(([k]) => !['change', 'waiting'].includes(k)));
  /** The checks as they are now, for the step that saves the fix. Root's file: the manager reads it and cannot change it. */
  const keep = () => writeFileSync(join(OUT, 'checks.json'), JSON.stringify([...checks.values()].map(shown)), { mode: 0o644 });

  async function check(c) {
    try {
      const label = `${base}-${c.id}`;
      const since = Date.now();
      const answer = await gh('POST', `/repos/${repo}/actions/workflows/phone-tests.yml/dispatches`, {
        ref, inputs: { phones: c.phones, flows: c.flows, change: c.change, label, ...(c.room ? { room: String(c.room) } : {}) }, return_run_details: true
      });
      c.runId = answer?.workflow_run_id ?? await findRun(repo, label, since);
      c.url = `https://github.com/${repo}/actions/runs/${c.runId}`;
      log(`check ${c.id}: ${c.phones}, run ${c.runId}`);
      const end = Date.now() + PHONE_LIMITS.minutes * 60_000;
      let run = null;
      while (Date.now() < end) {
        await new Promise((r) => setTimeout(r, 60_000));
        run = await gh('GET', `/repos/${repo}/actions/runs/${c.runId}`);
        if (run?.status === 'completed') break;
      }
      if (run?.status !== 'completed') {
        await gh('POST', `/repos/${repo}/actions/runs/${c.runId}/cancel`).catch(() => null);
        throw new Error(`the phone tests did not end in ${PHONE_LIMITS.minutes} minutes`);
      }
      const dir = join(OUT, String(c.id));
      await download(repo, c.runId, dir);
      const summaryPath = join(dir, 'report', 'summary.json');
      const summary = existsSync(summaryPath) ? JSON.parse(readFileSync(summaryPath, 'utf8')) : null;
      Object.assign(c, {
        state: 'done', conclusion: run.conclusion, folder: dir,
        phones: reportOf(summary, join(dir, 'report', 'shots')),
        pictures: pictures(dir).map((p) => relative(dir, p))
      });
      if (!summary) c.note = 'the run left no report: open the run\'s page for why';
    } catch (e) {
      Object.assign(c, { state: 'failed', error: e instanceof Error ? e.message : String(e) });
    } finally {
      delete c.change;
      keep();
      for (const w of c.waiting.splice(0)) w();
    }
  }

  const server = createServer((req, res) => {
    const reply = (code, body) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const got = /^\/checks\/(\d+)(?:\?wait=(\d+))?$/.exec(req.url ?? '');
    if (req.method === 'GET' && got) {
      const c = checks.get(Number(got[1]));
      if (!c) return reply(404, { error: 'no such check' });
      if (c.state !== 'running') return reply(200, shown(c));
      const seconds = Math.min(Number(got[2]) || 0, PHONE_LIMITS.waitSeconds);
      let sent = false;
      const send = () => { if (!sent) { sent = true; clearTimeout(timer); reply(200, shown(c)); } };
      const timer = setTimeout(send, seconds * 1000);
      c.waiting.push(send);
      return;
    }
    if (req.method === 'GET' && req.url === '/checks') return reply(200, [...checks.values()].map(shown));
    if (req.method === 'GET' && req.url === '/ready') {
      try { return reply(200, readyOf(managerChange('ready'), [...checks.values()])); } catch (e) { return reply(500, { error: e instanceof Error ? e.message : String(e) }); }
    }
    if (req.method !== 'POST' || req.url !== '/checks') return reply(404, { error: 'POST /checks, GET /checks/<id> or GET /ready' });
    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 2000) req.destroy(); });
    req.on('end', () => {
      let ask = null;
      try { ask = JSON.parse(body); } catch { /* refused below */ }
      const refusal = requestRefusal(ask);
      if (refusal) return reply(400, { error: refusal });
      if ([...checks.values()].filter((c) => c.state === 'running').length >= PHONE_LIMITS.together) return reply(429, { error: 'two checks run now: wait for one to end' });
      if (checks.size >= PHONE_LIMITS.checks) return reply(429, { error: `this job has had its ${PHONE_LIMITS.checks} checks` });
      const id = checks.size + 1;
      let diff = '';
      try { diff = (ask.before === true ? flowsPart : phonePart)(managerChange(id)); } catch (e) { return reply(500, { error: e instanceof Error ? e.message : String(e) }); }
      if (ask.before === true && !diff) return reply(400, { error: 'a check of the app before the fix needs a phone flow of yours under apps/mobile/test/maestro/flows, which shows the problem and takes a picture' });
      const why = changeRefusal(diff);
      if (why) return reply(400, { error: `this change cannot go into the phone tests: ${why}` });
      // A run's inputs are public, as the repository is.
      if (priv && leaks(diff, priv)) return reply(400, { error: 'this change carries part of what people sent (their words or an id), and a run\'s inputs are public' });
      const change = encodeChange(diff);
      if (change.length > PHONE_CHANGE_MAX) return reply(400, { error: `this change is too large for the phone tests (${change.length} of ${PHONE_CHANGE_MAX} characters, packed)` });
      const c = { id, phones: ask.phones, flows: String(ask.flows ?? ''), ...(ask.room ? { room: ask.room } : {}), ...(ask.before === true ? { before: true } : {}), digest: phoneDigest(diff), state: 'running', started: new Date().toISOString(), change, waiting: [] };
      checks.set(id, c);
      keep();
      check(c);
      reply(202, { id, state: 'running', note: 'The phone tests take 40 to 70 minutes. Ask for the result with: node /srv/agent/tools/phone.mjs wait ' + id });
    });
  });
  server.on('error', (e) => { log(`could not start: ${e.message}`); process.exit(1); });
  // A check that went wrong ends as failed; nothing ends the helper while the manager works.
  process.on('uncaughtException', (e) => log(`kept going after: ${e instanceof Error ? e.message : String(e)}`));
  server.listen(PHONE_PORT, '127.0.0.1');
}

/** Starts the helper in the background (as root, from sudo), and keeps its pid for `stop`. */
function start() {
  // Its log in a file of the runner's: a background program that held the step's output would hold the step.
  const logFd = openSync(join(process.env.RUNNER_TEMP || '/tmp', 'agent-phones.log'), 'a', 0o600);
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve'], { detached: true, stdio: ['ignore', logFd, logFd], env: process.env });
  child.unref();
  writeFileSync(join(process.env.RUNNER_TEMP || '/tmp', 'agent-phones.pid'), String(child.pid));
  log(`listens on ${PHONE_URL}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const commands = { serve, start };
  const command = process.argv[2];
  if (!Object.hasOwn(commands, command)) {
    console.error('usage: node scripts/agent-phones.mjs serve | start');
    process.exit(2);
  }
  try { commands[command](); } catch (e) { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); }
}
