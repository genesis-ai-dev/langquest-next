#!/usr/bin/env node
// A brief record of each session of the agents that use the app, for the ops dashboard's page "Agent sessions"
// (docs/app-agents.md, "Each session on the dashboard"): who the agent played, its goal, how it ended, what it did, and
// the issue it led to. Runs after findings.mjs, in the same job, through the app Worker's door
// (apps/web/worker/agentRuns.ts). Plain Node, no packages: the job that sends holds the OIDC token, and runs no Claude.
//
//   node scripts/app-agents/sessions.mjs send <dir>   <dir> as findings.mjs takes it, with the filed.json that one leaves.
//                                                     --dry-run reads and checks, and sends nothing.
//
// Claude wrote every word it reads, so code holds the rules here, and the door holds them again:
//   - each text is one line, cut to its length, with no email address and no link;
//   - nothing about the part of the app that agents leave alone (findings.mjs);
//   - a picture is a real JPEG or PNG of the group's own folder, and small.
// The log is public: it says how many, never a word of a session.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { oidcToken } from '../gh.mjs';
import { issuesDoor } from '../issues-door.mjs';
import { FILED_FILE, leftAlone, pictureOf } from './findings.mjs';
import { GROUPS } from './groups.mjs';

const API = process.env.AGENT_RUNS_URL ?? 'https://next.langquest.org/api/agent-runs';
const AUDIENCE = 'https://next.langquest.org/api/agent-runs';
/** What the door takes (apps/web/worker/agentRuns.ts); apps/web/test/agentRuns.test.ts holds the two together. */
export const MAX_SESSIONS = 60;
const MAX_FINDINGS_SENT = 10, MAX_FEATURES = 40;
const LENGTHS = { situation: 600, title: 200, who: 120, goal: 160, did: 300, feature: 60 };
const ENDS = ['done', 'stopped', 'failed'];
/** The pictures one group may keep: a phone's screen is about 100 KB, and the database holds them for 90 days. */
const MAX_PICTURES_BYTES = 6_000_000;

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** An agent's words as the dashboard keeps them: one line of at most `max`, with no email and no link; null when nothing is left. */
export function clean(v, max) {
  if (typeof v !== 'string') return null;
  // A full stop or a bracket after an address ends the sentence, and stays.
  const instead = (words) => (m) => words + (/[.,;:!?)\]]+$/.exec(m)?.[0] ?? '');
  const text = v.toWellFormed().replace(/[\p{Cc}\s]+/gu, ' ').replace(/(?:https?:|www\.)\S*/gi, instead('a link')).replace(/\/{2,}/g, '/')
    .replace(/\S*[^\s@]@[^\s@]+\.[^\s@]\S*/g, instead('an email address')).trim();
  if (!text || leftAlone(text)) return null;
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : undefined).replace(/[\p{Cs}\s.,;:]+$/u, '')}…`;
}

const count = (v) => (Number.isInteger(v) && v >= 0 && v <= 10_000 ? v : null);
/** A feature's id ("hear-the-bible") as words. */
const featureWords = (id) => (typeof id === 'string' && /^[a-z0-9][a-z0-9 -]*$/i.test(id) ? clean(id.replace(/-+/g, ' ').replace(/\bbible\b/g, 'Bible'), LENGTHS.feature) : null);

/**
 * One group's record from its findings.json: what the door takes, with each session's picture still as its file name.
 * `issues` are the ids findings.mjs gave each finding. `left` counts the sessions it could not read.
 */
export function recordOf(group, raw, issues = []) {
  const findings = [], places = new Map();
  for (const [i, f] of (Array.isArray(raw?.findings) ? raw.findings : []).entries()) {
    const title = isObj(f) ? clean(f.title, LENGTHS.title) : null;
    if (!title || findings.length >= MAX_FINDINGS_SENT) continue;
    places.set(i, findings.length);
    findings.push({ title, issue: /^LAN-[0-9]{1,9}$/.test(issues?.[i] ?? '') ? issues[i] : null });
  }
  const ran = Array.isArray(raw?.ran) ? raw.ran : [], sessions = [];
  for (const r of ran.slice(0, MAX_SESSIONS)) {
    const who = clean(r?.who, LENGTHS.who), goal = clean(r?.goal, LENGTHS.goal);
    if (!who || !goal || !ENDS.includes(r.ended)) continue;
    sessions.push({
      who, goal, ended: r.ended, steps: count(r.steps),
      minutes: typeof r.minutes === 'number' && r.minutes >= 0 && r.minutes <= 10_000 ? Math.round(r.minutes * 10) / 10 : null,
      did: clean(r.did, LENGTHS.did), features: [...new Set((Array.isArray(r.features) ? r.features : []).map(featureWords).filter(Boolean))].slice(0, MAX_FEATURES),
      finding: places.get(r.finding) ?? null, picture: typeof r.picture === 'string' && r.picture ? r.picture : null,
      look: typeof r.look === 'string' && r.look.length <= 200 && /^https:\/\/app\.langquest\.org\/ops-dashboard\/org\/[A-Za-z0-9-]+$/.test(r.look) ? r.look : null
    });
  }
  return { record: { group, situation: clean(raw?.situation, LENGTHS.situation), findings, sessions }, left: ran.length - sessions.length };
}

/**
 * Keeps the sessions' pictures through the issues door, and puts each one's path in its session. A picture that is not
 * a small JPEG or PNG of the folder, that comes after the room is full, or that the door refuses is left out: the
 * session is kept without it.
 */
export async function keepPictures(record, dir, door) {
  let bytes = 0, kept = 0, missed = 0;
  for (const [i, s] of record.sessions.entries()) {
    if (!s.picture) continue;
    const p = pictureOf(dir, s.picture);
    s.picture = null;
    if (!p || bytes + p.bytes.length > MAX_PICTURES_BYTES) { missed++; continue; }
    try {
      s.picture = (await door.file(`session-${record.group}-${i + 1}.${p.type === 'image/png' ? 'png' : 'jpg'}`, p.type, p.bytes)).replace(/^issue-file:/, '');
      bytes += p.bytes.length;
      kept++;
    } catch {
      missed++;
    }
  }
  return { kept, missed };
}

/** Sends one group's record; the same run sent again takes its own place, so a try that got no answer is safe to repeat. */
export async function send(record, { fetchImpl = fetch, token = null, waitMs = 5_000 } = {}) {
  for (let tries = 1; ; tries++) {
    const authorization = `Bearer ${token ?? await oidcToken(AUDIENCE, { workflow: 'app-agents.yml', keepMs: 4 * 60_000, fetchImpl })}`;
    const res = await fetchImpl(API, { method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body: JSON.stringify(record) }).catch(() => null);
    if (res?.ok) return Number((await res.json())?.kept) || 0;
    if (tries < 3 && (!res || res.status >= 500)) { await new Promise((r) => setTimeout(r, waitMs * tries)); continue; }
    // The door's reason names a field and a rule, never the words it refused.
    const why = res ? await res.json().then((j) => j?.error, () => null) : null;
    throw new Error(`the agent-runs door answered ${res?.status ?? 'nothing'}${why ? `: ${why}` : ''}`);
  }
}

const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** One line for the public log: how many, and nothing a session says. */
export function countsOf(record, left, pictures = null) {
  const by = ENDS.map((e) => [e, record.sessions.filter((s) => s.ended === e).length]).filter(([, n]) => n).map(([e, n]) => `${n} ${e}`);
  return `${GROUPS[record.group].name}: ${many(record.sessions.length, 'session')}${by.length ? ` (${by.join(', ')})` : ''}`
    + `${left ? `, ${left} left out: who, goal or ended is not as docs/app-agents.md says` : ''}`
    + `${pictures ? `, ${many(pictures.kept, 'picture')}${pictures.missed ? `, ${many(pictures.missed, 'picture')} left out` : ''}` : ''}`;
}

async function main([step, dir, ...rest]) {
  if (step !== 'send' || !dir) throw new Error('usage: node scripts/app-agents/sessions.mjs send <dir> [--dry-run]');
  const dry = rest.includes('--dry-run');
  const door = dry ? { file: async (name) => `issue-file:lan/dry/${name}` } : issuesDoor({ workflow: 'app-agents.yml', as: 'Claude (agents that use the app)' });
  const read = (path) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } };
  const filed = read(join(dir, FILED_FILE));
  const groups = Object.keys(GROUPS).filter((g) => existsSync(join(dir, g, 'findings.json')));
  if (!groups.length) console.log('No group left a record.');
  let wrong = 0;
  for (const group of groups) {
    const folder = join(dir, group);
    const raw = read(join(folder, 'findings.json'));
    if (!isObj(raw)) { console.log(`${GROUPS[group].name}: findings.json could not be read.`); wrong++; continue; }
    const { record, left } = recordOf(group, raw, filed?.[group]);
    const pictures = await keepPictures(record, folder, door);
    try {
      if (!dry) await send(record);
      console.log(`${countsOf(record, left, pictures)}, ${dry ? 'not sent (--dry-run)' : 'sent'}.`);
    } catch (e) {
      console.log(`${countsOf(record, left, pictures)}, not sent: ${String(e instanceof Error ? e.message : e).slice(0, 200)}.`);
      wrong++;
    }
  }
  if (wrong) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
