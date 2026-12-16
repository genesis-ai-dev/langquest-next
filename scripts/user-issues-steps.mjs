#!/usr/bin/env node
// Claude's steps for an admin's message, live on the issue's card
// (docs/decisions/2026-12-14-claude-chooses-the-steps-for-each-message.md).
//
// The issue manager reads what the admin's message is (a question, a change to
// make, a fact, anything else) and writes the steps it takes to
// .user-issues/steps.json, and writes the file again as each step starts and
// ends. Claude cannot reach the Worker: claude-code-action takes the job's OIDC
// request variables out of Claude's shell. This process, started in a step
// before Claude, keeps them in its own environment (as prod-read-relay.mjs
// does), reads the file each few seconds and sends it to the Worker when it
// changed. It sends only the words of the steps and their states, checked and
// cut, for the run's own issue; the Worker keeps them only on the notes this
// run took.
//
//   node user-issues-steps.mjs start <steps.json> <LAN-1> <notes.json>
//                                    (<steps.json>: where Claude writes the file; STEPS_FILE in the workflow)
//                                    starts it in the background, when notes.json (FIX_NOTES) names an
//                                    admin's message: a run with none has no steps to show
//   node user-issues-steps.mjs stop                          sends the file a last time, and stops it
//
// It stops itself after STEPS_MINUTES (45: the fix job's limit is 40).
import { spawn } from 'node:child_process';
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { call } from './user-issues-evidence.mjs';
import { redact } from './user-issues-text.mjs';
import { runUrl } from './tutorial-review.mjs';

/** As server/userIssues.ts NOTE_STEPS_MAX and STEP_STATES hold them. */
export const STEPS_MAX = { steps: 12, words: 120, kind: 80 };
export const STEP_STATES = ['waiting', 'running', 'done', 'skipped'];
const ISSUE = /^[A-Z]{1,10}-[0-9]{1,7}$/;
const EVERY_MS = 3000;
const pidFile = () => join(process.env.RUNNER_TEMP ?? tmpdir(), 'user-issues-steps.pid');
const argsFile = () => join(process.env.RUNNER_TEMP ?? tmpdir(), 'user-issues-steps.json');

const oneLine = (v, max) => {
  const s = redact(typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim().replace(/@/g, ' at ');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/**
 * What Claude wrote in steps.json, as the Worker takes it: { kind, steps: [{ words, state }] }, or null when
 * there is nothing to send. A step with no words is left out; a state the Worker does not know is `waiting`.
 */
export function stepsOf(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const steps = (Array.isArray(raw.steps) ? raw.steps : [])
    .map((s) => ({ words: oneLine(s?.words, STEPS_MAX.words), state: STEP_STATES.includes(s?.state) ? s.state : 'waiting' }))
    .filter((s) => s.words)
    .slice(0, STEPS_MAX.steps);
  if (!steps.length) return null;
  return { kind: oneLine(raw.kind, STEPS_MAX.kind) || null, steps };
}

/** The most the file may hold: 12 steps of 120 characters, and room for JSON. */
export const STEPS_FILE_MAX = 16 * 1024;

/**
 * Reads the file; null when it is not there, is not a plain file (a link Claude made to a file of the runner's),
 * is too large, or does not read as JSON yet (Claude may be writing it). This process runs as the runner, so
 * it never follows a link: it opens the path with O_NOFOLLOW and checks what it opened.
 */
export function readSteps(path) {
  let fd = null;
  try {
    if (!lstatSync(path).isFile()) return null;
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > STEPS_FILE_MAX) return null;
    const buf = Buffer.alloc(st.size);
    readSync(fd, buf, 0, st.size, 0);
    return stepsOf(JSON.parse(buf.toString('utf8')));
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

/** Sends the steps when they changed since the last send; returns what was sent last. */
export async function sendIfChanged(path, issue, last, send = (body) => call('POST', body, '?steps=1')) {
  const now = readSteps(path);
  if (!now) return last;
  const key = JSON.stringify(now);
  if (key === last) return last;
  try {
    const done = await send({ runUrl: runUrl(process.env), issue, ...now });
    console.log(`${issue}: ${now.steps.length} steps on the card (${done?.kept ?? 0} notes)`);
    return key;
  } catch (e) {
    // The Worker's errors are fixed words. The next look tries again.
    console.log(`${issue}: the steps did not go to the card (${String(e instanceof Error ? e.message : e).slice(0, 200)})`);
    return last;
  }
}

async function serve(path, issue) {
  let last = null;
  setTimeout(() => process.exit(0), Number(process.env.STEPS_MINUTES ?? 45) * 60_000).unref();
  for (;;) {
    last = await sendIfChanged(path, issue, last);
    writeFileSync(argsFile(), JSON.stringify({ path, issue, last }));
    await new Promise((r) => setTimeout(r, EVERY_MS));
  }
}

/** Whether the run has an admin's message on the issue: FIX_NOTES names its ids (scripts/user-issues.mjs fix-context). */
export function hasMessage(notesPath) {
  try { return (JSON.parse(readFileSync(notesPath, 'utf8')).ids ?? []).length > 0; } catch { return false; }
}

function start(path, issue, notesPath) {
  if (!path || !ISSUE.test(issue ?? '')) throw new Error('usage: node user-issues-steps.mjs start <steps.json> <LAN-1> <notes.json>');
  if (!hasMessage(notesPath)) { console.log(`${issue}: no admin's message in this run, so no steps for a card`); return; }
  const full = resolve(path);
  writeFileSync(argsFile(), JSON.stringify({ path: full, issue, last: null }));
  const child = spawn(process.execPath, [new URL(import.meta.url).pathname, 'serve', full, issue], { detached: true, stdio: 'ignore', env: process.env });
  child.unref();
  writeFileSync(pidFile(), String(child.pid));
  console.log(`${issue}: Claude's steps go to the card while it works`);
}

async function stop() {
  try { process.kill(Number(readFileSync(pidFile(), 'utf8'))); } catch { /* already stopped */ }
  rmSync(pidFile(), { force: true });
  // The last change Claude made, sent once more when the process had not sent it yet.
  if (existsSync(argsFile())) {
    const { path, issue, last } = JSON.parse(readFileSync(argsFile(), 'utf8'));
    await sendIfChanged(path, issue, last);
    rmSync(argsFile(), { force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const cmd = process.argv[2];
  if (cmd === 'serve') serve(process.argv[3], process.argv[4]);
  else if (cmd === 'stop') stop().catch((e) => { console.log(`steps: ${e.message}`); });
  else if (cmd === 'start') { try { start(process.argv[3], process.argv[4], process.argv[5]); } catch (e) { console.error(`x ${e.message}`); process.exit(1); } }
  else { console.error('usage: node user-issues-steps.mjs start <steps.json> <LAN-1> <notes.json> | stop'); process.exit(2); }
}
