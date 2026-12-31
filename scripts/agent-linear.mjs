#!/usr/bin/env node
/**
 * The fix team's read of the issues: the issue manager reads any issue of the team, with its comments, links,
 * relations and history, as a coding thread does, and changes nothing
 * (docs/decisions/2026-12-14-the-fix-team-works-like-a-coding-thread.md, amended 2026-12-14). The issues left
 * Linear for the database (docs/issues-plan.md); the file keeps its name, so the workflows that copy it did not change.
 *
 * As root beside the manager (scripts/agent-sandbox.mjs), it holds the job's GitHub OIDC token request, which the
 * manager never sees, and asks the issues door for the jobs (scripts/issues-door.mjs) for `get` and `list` only,
 * never a change. The door already answers with people's words and names as `[hidden]` (docs/production-reads.md,
 * "What people write"); this takes emails, IP addresses and phone numbers out of each answer once more.
 *
 *   node scripts/agent-linear.mjs serve | start     (start: serve in the background, its pid kept for `stop`)
 *   node scripts/agent-linear.mjs get LAN-12        the manager's side, installed as /srv/agent/tools/linear.mjs:
 *        one issue with its text, comments, links and relations
 *   node scripts/agent-linear.mjs list '<filters as JSON>'    issues by {issues, states, open, openOrSince, label,
 *        title, titleStarts, since, full, comments, links, limit}, the newest change first
 *
 * Env (serve): ACTIONS_ID_TOKEN_REQUEST_URL, ACTIONS_ID_TOKEN_REQUEST_TOKEN (the job's `id-token: write`), RUNNER_TEMP.
 */
import { spawn } from 'node:child_process';
import { openSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LINEAR_PORT = 47619;
const MAX_ANSWER = 400_000;
const FILTERS = ['issues', 'states', 'open', 'openOrSince', 'label', 'title', 'titleStarts', 'since', 'full', 'comments', 'links', 'limit'];

/** Why a read is refused, or null: `get` of one issue, or `list` with the door's filters only. */
export function askRefusal(ask) {
  if (!ask || typeof ask !== 'object') return 'send {"op": "get", "issue": "LAN-12"} or {"op": "list", "filter": {...}}';
  if (ask.op === 'get') return /^(LAN-)?[1-9][0-9]{0,8}$/i.test(String(ask.issue ?? '')) ? null : 'get takes an issue such as LAN-12';
  if (ask.op === 'list') {
    const f = ask.filter ?? {};
    if (typeof f !== 'object' || Array.isArray(f)) return 'list takes its filters as one JSON object';
    const other = Object.keys(f).filter((k) => !FILTERS.includes(k));
    return other.length ? `list takes only these filters: ${FILTERS.join(', ')} (not ${other.join(', ')})` : null;
  }
  return 'only get and list: this read changes no issue';
}

const EMAIL = /[^\s@<>()[\]`,;:"'\\]+@[^\s@<>()[\]`,;:"'\\]+\.[A-Za-z]{2,}/g;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const IPV6 = /\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi;
const PHONE = /\+\d[\d\s().-]{7,}\d|\(\d{3}\)\s?\d{3}[\s.-]\d{4}/g;

/** A text with emails, IP addresses and phone numbers taken out, as masked.personal does. */
export const masked = (text) => String(text).replace(EMAIL, '[email]').replace(IPV6, '[ip]').replace(IPV4, '[ip]').replace(PHONE, '[phone]');

/** Every string in an answer, masked. */
export function maskAnswer(value) {
  if (typeof value === 'string') return masked(value);
  if (Array.isArray(value)) return value.map(maskAnswer);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, /^(email|avatarUrl)$/i.test(k) ? null : maskAnswer(v)]));
  return value;
}

function serve() {
  const door = import('./issues-door.mjs').then(({ issuesDoor }) => issuesDoor({ workflow: 'the fix team\'s jobs' }));
  const server = createServer((req, res) => {
    const reply = (code, body) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (req.method !== 'POST' || req.url !== '/query') return reply(404, { error: 'POST /query only' });
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 60_000) req.destroy(); });
    req.on('end', async () => {
      let ask = null;
      try { ask = JSON.parse(body); } catch { /* refused below */ }
      const refusal = askRefusal(ask);
      if (refusal) return reply(400, { error: refusal });
      try {
        const d = await door;
        const result = ask.op === 'get' ? await d.get(String(ask.issue)) : await d.list({ ...ask.filter, limit: Math.min(Number(ask.filter?.limit) || 100, 300) });
        const answer = maskAnswer(result ?? { error: `no issue ${ask.issue}` });
        const out = JSON.stringify(answer);
        reply(result ? 200 : 404, out.length > MAX_ANSWER ? { error: `the answer is longer than ${MAX_ANSWER} characters: ask for fewer issues (limit) or leave out full and comments` } : answer);
      } catch (e) {
        reply(502, { error: e instanceof Error ? e.message : String(e) });
      }
    });
  });
  server.on('error', (e) => { console.error(`[issues] could not start: ${e.message}`); process.exit(1); });
  process.on('uncaughtException', (e) => console.error(`[issues] kept going after: ${e instanceof Error ? e.message : String(e)}`));
  server.listen(LINEAR_PORT, '127.0.0.1');
}

function start() {
  const logFd = openSync(join(process.env.RUNNER_TEMP || '/tmp', 'agent-linear.log'), 'a', 0o600);
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve'], { detached: true, stdio: ['ignore', logFd, logFd], env: process.env });
  child.unref();
  writeFileSync(join(process.env.RUNNER_TEMP || '/tmp', 'agent-linear.pid'), String(child.pid));
  console.error(`[issues] listens on http://127.0.0.1:${LINEAR_PORT}`);
}

function ask(op, arg) {
  let payload;
  if (op === 'get') payload = { op, issue: arg };
  else {
    let filter = {};
    try { filter = arg ? JSON.parse(arg) : {}; } catch { console.error('the filters must be JSON, such as \'{"open": true}\''); process.exit(2); }
    payload = { op, filter };
  }
  const req = request(`http://127.0.0.1:${LINEAR_PORT}/query`, { method: 'POST', headers: { 'content-type': 'application/json' }, timeout: 120_000 }, (res) => {
    let text = '';
    res.on('data', (c) => (text += c));
    res.on('end', () => {
      try { console.log(JSON.stringify(JSON.parse(text), null, 2)); } catch { console.log(text); }
      process.exit(res.statusCode && res.statusCode < 300 ? 0 : 1);
    });
  });
  req.on('timeout', () => req.destroy(new Error('no answer from the issues read')));
  req.on('error', (e) => { console.error(e.message); process.exit(1); });
  req.end(JSON.stringify(payload));
}

const USAGE = 'usage: linear.mjs get LAN-12 | list \'{"open": true, "titleStarts": "Nightly: "}\' (filters: ' + FILTERS.join(', ') + ')';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, a] = process.argv.slice(2);
  if (command === 'serve') serve();
  else if (command === 'start') start();
  else if ((command === 'get' && a) || command === 'list') ask(command, a);
  else {
    // `ask '<GraphQL>'` was the Linear read: the issues are no longer in Linear.
    console.error(command === 'ask' ? `The issues left Linear: there is no GraphQL here. ${USAGE}` : USAGE);
    process.exit(2);
  }
}
