#!/usr/bin/env node
/**
 * The fix team's read of Linear: the issue manager reads any issue, comment, project or cycle of the
 * team's Linear, as a coding thread does with its Linear connector, and changes nothing
 * (docs/decisions/2026-12-14-the-fix-team-works-like-a-coding-thread.md, amended 2026-12-14).
 *
 * As root beside the manager (scripts/agent-sandbox.mjs), it holds the job's Linear key, which the
 * manager never sees, and takes a GraphQL query, never a mutation or a subscription. As agent_reader's
 * views do for production, it takes emails, IP addresses and phone numbers out of each answer.
 *
 *   node scripts/agent-linear.mjs serve | start     (start: serve in the background, its pid kept for `stop`)
 *   node scripts/agent-linear.mjs ask '<query>' ['<variables as JSON>']    the manager's side, installed as
 *        /srv/agent/tools/linear.mjs (prints Linear's answer)
 *
 * Env (serve): LINEAR_API_KEY, RUNNER_TEMP.
 */
import { spawn } from 'node:child_process';
import { openSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LINEAR_PORT = 47619;
const LINEAR_GRAPHQL = 'https://api.linear.app/graphql';
const MAX_ANSWER = 400_000;

/** Why a query is refused, or null: a read only. */
export function queryRefusal(query) {
  const q = String(query ?? '');
  if (!q.trim()) return 'send {"query": "<a GraphQL query>", "variables": {...}}';
  if (q.length > 20_000) return 'the query is longer than 20,000 characters';
  if (/\b(mutation|subscription)\b/i.test(q)) return 'only a query: no mutation and no subscription (this read changes nothing in Linear)';
  return null;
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
  const key = process.env.LINEAR_API_KEY;
  if (!key) throw new Error('no LINEAR_API_KEY: the Linear read cannot start');
  const server = createServer((req, res) => {
    const reply = (code, body) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (req.method !== 'POST' || req.url !== '/query') return reply(404, { error: 'POST /query only' });
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 60_000) req.destroy(); });
    req.on('end', async () => {
      let ask = null;
      try { ask = JSON.parse(body); } catch { /* refused below */ }
      const refusal = queryRefusal(ask?.query);
      if (refusal) return reply(400, { error: refusal });
      try {
        const r = await fetch(LINEAR_GRAPHQL, { method: 'POST', headers: { Authorization: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: ask.query, variables: ask.variables ?? {} }) });
        const text = await r.text();
        let answer;
        try { answer = maskAnswer(JSON.parse(text)); } catch { answer = { error: `Linear answered ${r.status} with no JSON` }; }
        const out = JSON.stringify(answer);
        reply(r.ok ? 200 : 502, out.length > MAX_ANSWER ? { error: `the answer is longer than ${MAX_ANSWER} characters: ask for fewer fields or fewer nodes (first: 20)` } : answer);
      } catch (e) {
        reply(502, { error: e instanceof Error ? e.message : String(e) });
      }
    });
  });
  server.on('error', (e) => { console.error(`[linear] could not start: ${e.message}`); process.exit(1); });
  process.on('uncaughtException', (e) => console.error(`[linear] kept going after: ${e instanceof Error ? e.message : String(e)}`));
  server.listen(LINEAR_PORT, '127.0.0.1');
}

function start() {
  const logFd = openSync(join(process.env.RUNNER_TEMP || '/tmp', 'agent-linear.log'), 'a', 0o600);
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve'], { detached: true, stdio: ['ignore', logFd, logFd], env: process.env });
  child.unref();
  writeFileSync(join(process.env.RUNNER_TEMP || '/tmp', 'agent-linear.pid'), String(child.pid));
  console.error(`[linear] listens on http://127.0.0.1:${LINEAR_PORT}`);
}

function ask(query, variables) {
  let vars = {};
  try { vars = variables ? JSON.parse(variables) : {}; } catch { console.error('the variables must be JSON'); process.exit(2); }
  const req = request(`http://127.0.0.1:${LINEAR_PORT}/query`, { method: 'POST', headers: { 'content-type': 'application/json' }, timeout: 120_000 }, (res) => {
    let text = '';
    res.on('data', (c) => (text += c));
    res.on('end', () => {
      try { console.log(JSON.stringify(JSON.parse(text), null, 2)); } catch { console.log(text); }
      process.exit(res.statusCode && res.statusCode < 300 ? 0 : 1);
    });
  });
  req.on('timeout', () => req.destroy(new Error('no answer from the Linear read')));
  req.on('error', (e) => { console.error(e.message); process.exit(1); });
  req.end(JSON.stringify({ query, variables: vars }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, a, b] = process.argv.slice(2);
  if (command === 'serve') serve();
  else if (command === 'start') start();
  else if (command === 'ask' && a) ask(a, b);
  else {
    console.error('usage: agent-linear.mjs serve | start | ask \'<query>\' [\'<variables>\']');
    process.exit(2);
  }
}
