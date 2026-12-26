#!/usr/bin/env node
// Claude's steps for a question asked on a card or a page of the ops dashboard, live under the question
// (docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md).
//
// Claude writes what it reads each question as, and its steps, to .questions/steps.json, and writes the file again as
// each step starts and ends (the skill card-questions). This process, started before Claude, keeps the job's OIDC
// variables, which claude-code-action takes out of Claude's shell, and sends the file to the Worker when it changed
// (chosen-steps.mjs beside). The Worker keeps the steps only on the questions this run took.
//
//   node card-questions-steps.mjs start <dir>   <dir>/questions.json: the run's questions; <dir>/steps.json: Claude's file
//   node card-questions-steps.mjs stop          sends the file a last time, and stops the process
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beside, readPlain, stepsOf } from './chosen-steps.mjs';
import { call, runUrl } from './card-questions.mjs';

/** Five questions of 12 steps, and room for JSON. */
const FILE_MAX = 64 * 1024;

/** The steps of each question the run took, from Claude's file: [{ id, kind, steps }]. */
export function questionSteps(raw, ids) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).flatMap((x) => {
    const plan = stepsOf(x);
    if (!plan || !ids.includes(x.id) || seen.has(x.id)) return [];
    seen.add(x.id);
    return [{ id: x.id, ...plan }];
  });
}

/** Sends the steps when they changed since the last send; returns what was sent last. The log says only how many. */
export async function sendIfChanged(dir, ids, last, send = (body) => call('POST', body)) {
  const steps = questionSteps(readPlain(join(dir, 'steps.json'), FILE_MAX), ids);
  const key = JSON.stringify(steps);
  if (!steps.length || key === last) return last;
  try {
    const done = await send({ runUrl: runUrl(), steps });
    console.log(`the steps of ${done?.kept ?? 0} question(s) are on the page`);
    return key;
  } catch (e) {
    console.log(`the steps did not go to the page (${String(e instanceof Error ? e.message : e).slice(0, 200)})`);
    return last;
  }
}

// The ids come as arguments, read before Claude could write in the folder.
const self = fileURLToPath(import.meta.url);
const sender = beside('card-questions-steps', self, ([dir, ...ids], last) => sendIfChanged(dir, ids, last));

if (process.argv[1] === self) {
  const [cmd, dir] = process.argv.slice(2);
  if (cmd === 'serve') sender.serve(process.argv.slice(3));
  else if (cmd === 'stop') sender.stop().catch((e) => { console.log(`steps: ${e.message}`); });
  else if (cmd === 'start' && dir) sender.start([resolve(dir), ...JSON.parse(readFileSync(join(dir, 'questions.json'), 'utf8')).map((q) => q.id)]);
  else { console.error('usage: node card-questions-steps.mjs start <dir> | stop'); process.exit(2); }
}
