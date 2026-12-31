#!/usr/bin/env node
// The second look at a finding of the agents that use the app (docs/app-agents.md): a fresh Claude session, which knows
// only the finding, its pictures and the app's code, tries to show that the finding is wrong. Only a finding that stands
// is filed. It has no shell and no web: it reads. When the session fails or does not say, the finding falls, because a
// wrong issue costs a developer more than a problem that the next week finds again.
//
//   node scripts/app-agents/second-look.mjs <out-dir>    looks again at <out-dir>/findings.json and prints what stands
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atMost, claudeSession } from './session.mjs';
import { jsonOf } from './people.mjs';
import { STACK_ONLY } from './people-prompts.mjs';
import { workDir, sessionDir } from './people-work.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SECOND = { model: 'opus', effort: 'low', minutes: 8 };
/** What the second look may read of the repository. */
const CODE = ['apps/mobile/src', 'apps/mobile/App.tsx', 'packages/core/src', 'packages/sync/src', 'apps/web/worker', 'docs/decisions', 'docs/ui-test-suite'];

/** What the second look is told, once for all groups. */
export const SECOND_SYSTEM = `You take a second look at a problem that another Claude says it found in LangQuest, an app in which volunteers record Bible passages in their own language and check each other's work. Your job is to show that it is WRONG. A developer's hours go into each problem that you let through, so you let it through only when you tried to break it and could not.

You can read files (Read, Glob, Grep) and nothing else. The app is in apps/mobile/src (its English words in apps/mobile/src/i18n/en.json, one file for each language beside it), its rules in packages/core/src, its server in apps/web/worker, what each screen should do in docs/ui-test-suite, and the team's decisions in docs/decisions. These files are long, and each one that you read whole costs much: find the lines with Grep first (with a small head_limit), then Read only about 60 lines around them (offset, limit). Never read a file of words (i18n) whole. About 12 looks are enough for most findings.

Try each of these, in this order:
1. The pictures. Open each one. Do they show what the finding says? Is the thing that the person "could not find" in clear view, with a name the person can read? Then it falls.
2. The agent's own fault: a touch on the wrong thing, a wish that does not fit the role, a blurred or half-loaded picture, a step that the phone tool did not do, a person who gave up at once.
3. The test and not the app: odd data of the made-up team (made-up names, beeps for a voice, a few passages of Luke only), a browser in place of a phone, a slow test machine. Only the trial does this, and not the app: ${STACK_ONLY}. Blurred words in a picture are made by the phone tool, for a person who reads little: the app shows them sharp.
4. Already handled: read the code of that screen. Is there another way on the same screen that the finding does not name? Does the message exist, and did it show? Is what happened what the code means to do, for a reason that a comment, docs/ui-test-suite or a decision gives? A decision that chose exactly this lets the finding fall, and so does a change that would break one (for example: the app shows no explaining text on its screens).
5. A real team. Could this happen to a real translation team, in the way the steps say? If only a trial would do this, it falls.
6. The claim's size. If a smaller claim is true and still matters to a person, say the smaller one in "better".

It stands only if a person who does what the steps say meets this problem in the real app. When you are not sure, it falls.`;

/** One finding as the second look reads it. `notes` are the lines of what was done, as the phone tool wrote them. */
export function secondPrompt({ finding, pictures, code, notes = '' }) {
  return `The app's code and documents are in ${code}.

The finding:
title: ${finding.title}
problem: ${finding.problem}
what shows it: ${finding.shows}
recommended change: ${finding.change}
people who met it: ${finding.seen ?? 1}
steps:
${(finding.steps ?? []).map((s, i) => `${i + 1}. ${s}`).join('\n')}

The pictures (open each with Read; a red ring, when there is one, was drawn on it later to show the thing that is meant):
${pictures.length ? pictures.map((p) => `- ${p}`).join('\n') : '- none'}
${notes ? `\nWhat was done, step by step, as the phone tool wrote it down:\n${notes}\n` : ''}
Answer with one JSON object and nothing else:
{
  "verdict": "stands" or "falls",
  "why": "in 1 to 3 sentences, what you checked and what decided it",
  "code": ["file:line of what you read that decides it"],
  "rings": [true or false for each picture: does the red ring sit on the thing that is meant? true when there is no ring],
  "better": null, or { "title": "...", "problem": "...", "shows": "...", "change": "..." } with only the fields that must change to be exactly true
}`;
}

/** The answer as code uses it: `stands` only when the session said so in so many words. */
export function verdictOf(text) {
  const a = jsonOf(text);
  const words = (v) => (typeof v === 'string' ? v.trim() : '');
  const better = a?.better && typeof a.better === 'object' ? Object.fromEntries(['title', 'problem', 'shows', 'change'].filter((k) => words(a.better[k])).map((k) => [k, words(a.better[k])])) : {};
  return { stands: a?.verdict === 'stands', said: Boolean(a), why: words(a?.why) || 'The second look gave no answer.', code: (Array.isArray(a?.code) ? a.code : []).filter((c) => typeof c === 'string').slice(0, 6),
    rings: Array.isArray(a?.rings) ? a.rings.map((r) => r !== false) : [], better };
}

/**
 * The code that a second look reads. The job's Claude user cannot read the checkout, so it gets a copy of these folders
 * beside the group's folder, without the part of the app that agents leave alone. A developer's machine: the same.
 */
export function codeFor(dir) {
  const to = join(workDir(dir), 'code');
  if (existsSync(join(to, 'apps/mobile/src'))) return to;
  for (const path of CODE) {
    if (!existsSync(join(ROOT, path))) continue;
    mkdirSync(dirname(join(to, path)), { recursive: true });
    cpSync(join(ROOT, path), join(to, path), { recursive: true, filter: (from) => !/\/(disguise|node_modules)(\/|$)/.test(from) });
  }
  return to;
}

/**
 * Looks again at one finding. `dir` is the group's folder, `finding.pictures` are paths inside it, and `notes` the lines
 * of what was done. Resolves verdictOf's answer and what it cost. `run` is the session (a test gives its own).
 */
export async function secondLook({ finding, dir, notes, label = 'second look', group = 'app-agents', run = claudeSession, code = codeFor(dir), model = SECOND.model, effort = SECOND.effort, minutes = SECOND.minutes }) {
  const home = resolve(dir);
  const done = await run({ agent: `app-agents-${group}`, label, system: SECOND_SYSTEM, prompt: secondPrompt({ finding, notes, code, pictures: (finding.pictures ?? []).map((p) => resolve(home, p)) }),
    model, effort, minutes, tools: [`Read(/${home}/**)`, ...['Read', 'Glob', 'Grep'].map((t) => `${t}(/${code}/**)`)], cwd: sessionDir(home, label), addDirs: [code, home] });
  return { ...verdictOf(done.ok ? done.text : ''), usd: done.used?.usd ?? 0 };
}

/** Looks at many findings side by side: [{ finding, look }] in the same order. `notesOf(finding)` gives each one's lines. */
export const secondLooks = (findings, { notesOf, ...opts }) =>
  atMost(4, findings.map((finding, i) => async () => ({ finding, look: await secondLook({ ...opts, finding, notes: notesOf?.(finding), label: `second look ${i + 1}` }) })));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? '');
  const { findings = [], group } = JSON.parse(readFileSync(join(dir, 'findings.json'), 'utf8'));
  for (const { finding, look } of await secondLooks(findings, { dir, group })) console.log(`${look.stands ? 'STANDS' : 'falls'}: ${finding.title}\n  ${look.why}\n  ${look.code.join(', ')}`);
}
