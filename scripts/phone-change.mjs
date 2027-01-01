#!/usr/bin/env node
/**
 * A fix team's change, carried into the phone tests (.github/workflows/phone-tests.yml), so the issue
 * manager sees its change on an Android emulator and an iPhone simulator as a coding thread does
 * (docs/decisions/2026-12-14-the-fix-team-works-like-a-coding-thread.md, amended 2026-12-14).
 *
 * The phone helper (scripts/agent-sandbox.mjs `phones`) takes the manager's change as a git diff,
 * checks it here, and starts the phone tests on main with it as the input `change` (gzip, then base64).
 * Each phone job of that run checks it here again, with main's copy of this file, and applies it.
 *
 * Only the app's own code and the phone flows may change: the phone tests' jobs run scripts, installs
 * and builds, and a change there would run with what those jobs hold. So: apps/mobile/src,
 * apps/mobile/test/maestro, packages/<name>/src, and the source files of the app's own native modules
 * (never what builds them). No link, no file mode but a plain file's.
 *
 * It also says which changes only a phone can show (needsPhone), and gives a change's app code a
 * digest (phoneDigest), so the gate knows that a phone showed this very change
 * (docs/decisions/2026-12-31-a-simulated-phone-shows-a-phone-fix-first.md).
 *
 *   node scripts/phone-change.mjs apply     applies PHONE_CHANGE (the input) to the checkout, or exits 1 saying why
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

/** The paths a change may touch. */
export const PHONE_PATHS = [
  /^apps\/mobile\/src\//, /^apps\/mobile\/test\/maestro\//, /^packages\/[\w-]+\/src\//,
  /^apps\/mobile\/modules\/[\w-]+\/(index\.ts|src\/[\w./-]+\.tsx?|android\/src\/[\w./-]+\.(kt|java)|ios\/[\w./-]+\.(swift|h|mm?))$/
];
/** What a fix may change beside the app, and no phone runs: it stays out of the phone tests, and the rest goes. */
const NOT_ON_PHONE = [/(^|\/)(test|tests|__tests__)\//, /\.(test|spec)\.[cm]?[jt]sx?$/, /^docs\//, /^e2e\//, /^apps\/admin\//, /^apps\/mobile\/webBudget\.json$/];
/**
 * The app's code that only a phone runs, or that works in another way in a browser: files of a phone's own, native
 * code, and what records, plays, keeps, backs up, shares between phones, alerts and updates. A part that only computes
 * (a `...Model.ts`) is not here: a unit test shows all of it.
 */
export const PHONE_ONLY = [
  /^apps\/mobile\/src\/.*\.(native|android|ios)\.tsx?$/, /^apps\/mobile\/(modules|plugins)\//,
  /^apps\/mobile\/src\/(appVersion|audio|backup|nearby|notifications|recording|storage)\/(?!.*(\.web\.tsx?|Model\.ts|\.json)$)/
];
/** Whether only a phone can show what a change to these files does. */
export const needsPhone = (files) => files.some((f) => PHONE_ONLY.some((p) => p.test(f)));

/** The longest change, encoded: GitHub takes a dispatch's inputs up to 65,535 characters in all. */
export const PHONE_CHANGE_MAX = 60_000;

/** Each file a git diff names, before and after, and any mode it sets. */
export function changeFiles(diff) {
  const files = [];
  const modes = [];
  for (const line of String(diff).split('\n')) {
    const head = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (head) files.push(head[1], head[2]);
    const rename = /^(?:rename|copy) (?:from|to) (.+)$/.exec(line);
    if (rename) files.push(rename[1]);
    const mode = /^(?:new file mode|new mode|old mode|deleted file mode) (\d+)$/.exec(line);
    if (mode) modes.push(mode[1]);
  }
  return { files: [...new Set(files)], modes };
}

/** A diff as its parts, one for each file. */
const partsOf = (diff) => String(diff ?? '').split(/^(?=diff --git )/m).filter((p) => p.startsWith('diff --git '));
const all = (part, paths) => changeFiles(part).files.every((f) => !f.includes('..') && paths.some((p) => p.test(f)));

/** A change without the parts that no phone runs (its unit tests, its documents), so the rest can go into the phone tests. */
export const phonePart = (diff) => partsOf(diff).filter((p) => all(p, PHONE_PATHS) || !all(p, NOT_ON_PHONE)).join('');

/** Only the phone flows of a change: with them alone, the phone tests show the app on main, before the fix. */
export const flowsPart = (diff) => partsOf(diff).filter((p) => changeFiles(p).files.every((f) => !f.includes('..') && f.startsWith('apps/mobile/test/maestro/'))).join('');

/**
 * What the app's own code in a change is, as one short word: the same for the diff that went into the phone tests and
 * for the patch that a pull request gets, whatever tests, flows and documents changed beside it. Null with no app code.
 */
export function phoneDigest(diff) {
  const code = partsOf(diff).filter((p) => all(p, PHONE_PATHS) && !changeFiles(p).files.every((f) => f.startsWith('apps/mobile/test/')))
    .map((p) => p.split('\n').filter((l) => !l.startsWith('index ')).join('\n').trimEnd()).sort();
  return code.length ? createHash('sha256').update(code.join('\n')).digest('hex').slice(0, 16) : null;
}

/** Why a change may not go into the phone tests, or null when it may. */
export function changeRefusal(diff) {
  const text = String(diff ?? '');
  if (!text.trim()) return 'there is no change';
  const { files, modes } = changeFiles(text);
  if (!files.length) return 'it is not a git diff';
  const outside = files.filter((f) => f.includes('..') || !PHONE_PATHS.some((p) => p.test(f)));
  if (outside.length) return `it changes files outside the app's code and the phone flows: ${outside.slice(0, 10).join(', ')}`;
  const odd = modes.filter((m) => m !== '100644');
  if (odd.length) return `it sets a file mode other than a plain file's (${odd[0]}): no link, no program`;
  return null;
}

/** The change as the input carries it. */
export const encodeChange = (diff) => gzipSync(Buffer.from(String(diff), 'utf8')).toString('base64');

/** The change from the input. */
export const decodeChange = (input) => gunzipSync(Buffer.from(String(input ?? ''), 'base64')).toString('utf8');

function apply() {
  const input = process.env.PHONE_CHANGE ?? '';
  if (input.length > PHONE_CHANGE_MAX) throw new Error(`the change is longer than ${PHONE_CHANGE_MAX} characters`);
  const diff = decodeChange(input);
  const why = changeRefusal(diff);
  if (why) {
    console.error(`::error::The fix team's change was not applied: ${why}.`);
    process.exit(1);
  }
  try {
    execFileSync('git', ['apply', '--whitespace=nowarn', '-'], { input: diff, stdio: ['pipe', 'inherit', 'inherit'] });
  } catch {
    console.error('::error::The fix team\'s change does not apply to main as it is now.');
    process.exit(1);
  }
  console.log(`The fix team's change, on main: ${changeFiles(diff).files.join(', ')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (command === 'apply') apply();
  else {
    console.error('usage: phone-change.mjs apply (see the file\'s header)');
    process.exit(2);
  }
}
