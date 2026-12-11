// The logs of the moment (docs/agent-team.md "The logs of the moment"): what the watch reads of the Workers'
// and Supabase's logs for each kind it looks at, masked, and keeps on the Worker for the fix team
// (scripts/user-issues.mjs logs runs it). Plain Node with no packages, as every file the watch copies
// before Claude runs.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOGS_URL, post as postGate } from './prod-read.mjs';
import { runUrl } from './tutorial-review.mjs';
import { KEY, maskLogLine } from './watch-model.mjs';
import { cut, isObj, ISSUE_ID, plural, text, when } from './user-issues-text.mjs';
import { ask, call } from './user-issues-evidence.mjs';

// ---- the logs of the moment (docs/agent-team.md "The logs of the moment") ------------------------

/** How many kinds one run saves logs for (server/userIssues.ts SAVED_LOGS_MAX.kinds), and how many go in one POST (under 512 KB). */
export const LOGS_KINDS = 20;
export const LOGS_BATCH = 8;
/** How far back the reads of the moment look, in minutes; a kind's own search looks back the day the Worker logs keep. */
export const LOGS_MINUTES = 120;
export const LOGS_DAY = 1440;

/** The reads every kind of one run shares: the errors and warnings of every Worker, and Supabase's errors, of the last 2 hours. */
export const MOMENT_READS = [
  { source: 'worker-logs', level: 'error', minutes: LOGS_MINUTES, limit: 100 },
  { source: 'worker-logs', level: 'warn', minutes: LOGS_MINUTES, limit: 60 },
  { source: 'supabase-logs', query: 'postgres-errors', minutes: LOGS_MINUTES },
  { source: 'supabase-logs', query: 'http-errors', minutes: LOGS_MINUTES }
];

/** A word the Worker logs use for a kind, to search a day of them: a server job's name, a Worker route. Null for the rest. */
export function logsSearchOf(key) {
  const [family, first] = String(key ?? '').split(':');
  if (family === 'job' && /^[a-z0-9_]{2,60}$/i.test(first ?? '')) return first;
  if (family === 'worker' && /^[A-Za-z0-9_/.-]{2,80}$/.test(first ?? '')) return first;
  return null;
}

/**
 * Which kinds get their logs saved this run, and why: first the open issues whose failure is there again
 * (`back`, at most 10 a run, ops_user_issue_back), then the kinds the watch hands to Claude (`new`), while
 * LOGS_KINDS has room.
 */
export function logsPlan(watch) {
  const out = [];
  for (const b of Array.isArray(watch?.back) ? watch.back : []) {
    if (!isObj(b) || !KEY.test(text(b.key)) || out.some((o) => o.key === b.key)) continue;
    out.push({ key: b.key, why: 'back', issue: ISSUE_ID.test(text(b.issue)) ? b.issue : null, server: isObj(b.server) ? b.server : null });
  }
  for (const k of Array.isArray(watch?.look) ? watch.look : []) {
    if (!isObj(k) || !KEY.test(text(k.key)) || out.some((o) => o.key === k.key)) continue;
    // Handed again because it is there after its issue closed: the failure came back, and once Claude opens the
    // issue again the fix team takes it first, while its logs are fresh (ops_user_issue_order, 2026-11-26).
    const back = isObj(k.before) && k.before.verdict === 'fixed' && Boolean(k.before.closedAt) && ISSUE_ID.test(text(k.before.issue));
    out.push({ key: k.key, why: back ? 'back' : 'new', issue: back ? k.before.issue : null, server: isObj(k.server) ? k.server : null });
  }
  return out.slice(0, LOGS_KINDS);
}

/** A Workers Build line's key: its Worker's name (apps/admin/src/sources/cloudflare.ts worker-build-failed). */
export const BUILD_LINE = /^ops:worker-build-failed:([A-Za-z0-9_-]{1,63})$/;

/**
 * A failed Workers Build's own reads: the Worker's latest builds, then the log of the newest one when it failed.
 * The log says why (2026-11-26: "a build token that belongs to a user who has left your organization"), where no
 * Worker log does. `ask(read)` answers a saved read (savedRead). None for any other kind.
 */
export async function buildReads(key, ask) {
  const m = BUILD_LINE.exec(String(key ?? ''));
  if (!m) return [];
  const builds = await ask({ source: 'worker-builds', worker: m[1], limit: 5 });
  const newest = builds.lines.map((l) => String(l).split('\t')).find((c) => c[0] === m[1]);
  const id = newest && newest[2] === 'fail' && /^[0-9a-f-]{36}$/i.test(newest[5] ?? '') ? newest[5] : null;
  return id ? [builds, await ask({ source: 'worker-build-log', build: id })] : [builds];
}


/** A read as words a person reads in a saved log: `worker-logs level=error minutes=120`. */
export const askOf = (read) => Object.entries(read).map(([k, v]) => (k === 'source' ? v : `${k}=${v}`)).join(' ');

/** One answer of the log gate as a saved read: its lines masked, or the gate's error in `note`. */
export function savedRead(read, answer) {
  if (!answer?.ok || !Array.isArray(answer.body?.lines)) {
    return { source: read.source, ask: askOf(read), note: cut(`No lines: ${String(answer?.body?.error ?? `the gate answered ${answer?.status ?? '?'}`)}`, 300), lines: [] };
  }
  const lines = answer.body.lines.map(maskLogLine);
  const note = [answer.body.note, answer.body.truncated ? 'the newest only' : ''].filter(Boolean).join(' ');
  return { source: read.source, ask: askOf(read), note: note ? cut(note, 300) : null, lines };
}

/**
 * The saved logs of one kind: what the watch knows of its failure now (a server job's last run and error
 * class, an ops line's words: the error text), the reads every kind shares, and a day of the Worker logs that
 * name it.
 */
export function kindLogs(entry, shared, own) {
  const facts = entry.server ? [{ source: 'watch', ask: 'what the watch saw', note: null, lines: JSON.stringify(entry.server, null, 1).split('\n').map(maskLogLine) }] : [];
  return { key: entry.key, why: entry.why, logs: [...facts, ...shared, ...(Array.isArray(own) ? own : own ? [own] : [])] };
}

/**
 * Reads the logs of the moment through the log gate, as agent_reader, for each kind of logsPlan(watch), and
 * hands them to the Worker to keep with the kind (ops.user_issue_logs). The kinds Claude looks at now get
 * their file in <dir>/evidence. The job log says only counts and keys. `gate(url, read)` is prod-read.mjs post;
 * `send(batch)` the Worker's door.
 */
export async function saveLogs(dir, watch, { gate = postGate, send = (logs) => call('POST', { runUrl: runUrl(process.env), logs }, '?logs=1'), now = () => new Date() } = {}) {
  const plan = logsPlan(watch);
  if (!plan.length) return { watch, saved: 0, back: 0 };
  const ask = async (read) => {
    try {
      return savedRead(read, await gate(LOGS_URL, read));
    } catch (e) {
      return savedRead(read, { ok: false, status: 0, body: { error: e instanceof Error ? e.message : String(e) } });
    }
  };
  const shared = [];
  for (const read of MOMENT_READS) shared.push(await ask(read));
  const at = now().toISOString();
  const out = join(dir, 'evidence');
  mkdirSync(out, { recursive: true });
  const kept = [];
  for (const [n, entry] of plan.entries()) {
    const word = logsSearchOf(entry.key);
    const own = [...(word ? [await ask({ source: 'worker-logs', search: word, minutes: LOGS_DAY, limit: 100 })] : []), ...await buildReads(entry.key, ask)];
    const logs = kindLogs(entry, shared, own);
    const path = join(out, `logs-${n}.json`);
    writeFileSync(path, JSON.stringify({ ...logs, at }, null, 2));
    kept.push({ ...logs, path });
  }
  let saved = 0;
  for (let i = 0; i < kept.length; i += LOGS_BATCH) {
    try {
      const done = await send(kept.slice(i, i + LOGS_BATCH).map(({ path, ...l }) => l));
      saved += Number(done?.saved) || 0;
    } catch (e) {
      console.log(`::warning::logs not kept for ${kept.slice(i, i + LOGS_BATCH).map((l) => l.key).join(', ')} (${String(e instanceof Error ? e.message : e).slice(0, 160)})`);
    }
  }
  const lines = shared.reduce((a, r) => a + r.lines.length, 0);
  console.log(`logs of the moment: ${lines} shared lines from ${shared.filter((r) => r.lines.length).length} of ${shared.length} reads; kept for ${saved} of ${kept.length} kinds`);
  for (const l of kept) console.log(`logs kept: ${l.key} (${l.why}${l.why === 'back' ? `, ${plan.find((p) => p.key === l.key)?.issue ?? '?'}` : ''})`);
  const paths = new Map(kept.map((l) => [l.key, l.path]));
  const back = kept.filter((l) => l.why === 'back').length;
  const look = (watch.look ?? []).map((k) => (paths.has(k.key) ? { ...k, evidence: { ...(k.evidence ?? {}), logs: paths.get(k.key) } } : k));
  return { watch: { ...watch, look, logsBack: saved && back ? back : 0 }, saved, back };
}

/** The logs the watch kept for an issue's kinds, in <dir>/evidence/logs-kept.json for Claude; the path, or null when there are none. */
export async function keptLogs(dir, id) {
  const kept = await ask(`?logs=${id}`).catch((e) => {
    console.log(`${id}: no kept logs read (${String(e instanceof Error ? e.message : e).slice(0, 80)})`);
    return null;
  });
  if (!Array.isArray(kept) || !kept.length) {
    console.log(`${id}: the watch kept no logs for it`);
    return null;
  }
  const out = join(dir, 'evidence');
  mkdirSync(out, { recursive: true });
  const path = join(out, 'logs-kept.json');
  writeFileSync(path, JSON.stringify(kept, null, 2));
  console.log(`${id}: ${plural(kept.length, 'save')} of the logs of the moment, the newest ${when(kept[0]?.at)}, in logs-kept.json for Claude`);
  return path;
}
