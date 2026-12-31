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
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beside, readPlain, stepsOf } from './chosen-steps.mjs';
import { call } from './user-issues-evidence.mjs';
import { runUrl } from './tutorial-review.mjs';

const ISSUE = /^[A-Z]{1,10}-[0-9]{1,7}$/;

/** The most the file may hold: 12 steps of 120 characters, and room for JSON. */
export const STEPS_FILE_MAX = 16 * 1024;

/** Claude's steps from the file, or null (chosen-steps.mjs readPlain: never through a link). */
export const readSteps = (path) => stepsOf(readPlain(path, STEPS_FILE_MAX));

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

const sender = beside('user-issues-steps', fileURLToPath(import.meta.url), ([path, issue], last) => sendIfChanged(path, issue, last));

/** Whether the run has an admin's message on the issue: FIX_NOTES names its ids (scripts/user-issues.mjs fix-context). */
export function hasMessage(notesPath) {
  try { return (JSON.parse(readFileSync(notesPath, 'utf8')).ids ?? []).length > 0; } catch { return false; }
}

function start(path, issue, notesPath) {
  if (!path || !ISSUE.test(issue ?? '')) throw new Error('usage: node user-issues-steps.mjs start <steps.json> <LAN-1> <notes.json>');
  if (!hasMessage(notesPath)) { console.log(`${issue}: no admin's message in this run, so no steps for a card`); return; }
  sender.start([resolve(path), issue]);
  console.log(`${issue}: Claude's steps go to the card while it works`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const cmd = process.argv[2];
  if (cmd === 'serve') sender.serve(process.argv.slice(3));
  else if (cmd === 'stop') sender.stop().catch((e) => { console.log(`steps: ${e.message}`); });
  else if (cmd === 'start') { try { start(process.argv[3], process.argv[4], process.argv[5]); } catch (e) { console.error(`x ${e.message}`); process.exit(1); } }
  else { console.error('usage: node user-issues-steps.mjs start <steps.json> <LAN-1> <notes.json> | stop'); process.exit(2); }
}
