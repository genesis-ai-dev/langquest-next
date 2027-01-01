#!/usr/bin/env node
// The agent team's rules (docs/agent-team.md,
// docs/decisions/2026-11-19-an-agent-team-fixes-user-issues.md), as pure
// functions, and the steps of .github/workflows/user-issues.yml that use them.
// Plain Node, no packages.
//
// The team: a coordinator (the watch's look) judges each problem and chooses
// the model and effort of the issue's manager; the manager owns one issue,
// starts workers and gives a verdict with its change; a reviewer reads only
// the change; then `gate` below decides, in code, whether the change merges
// without a person or waits for a developer. Where a change goes next, and the
// limits, are in the approved flow, scripts/flow.json, which the map on the ops
// dashboard draws (docs/stage-map.md). No agent can change that file or this one
// (scripts/user-issues-fix.mjs FIX_REFUSED).
//
//   node scripts/agent-team.mjs review-needed <dir>
//                                        writes yes=true|false to GITHUB_OUTPUT: whether the reviewer must read
//                                        the change in <dir>/fix (false when the gate says "waits" without it)
//   node scripts/agent-team.mjs vet-out <dir>
//                                        after the reviewer: its verdict.json, checked, in VET_OUT
//   node scripts/agent-team.mjs pictures <from> <to>
//                                        the two pictures of a display fix, for the reviewer: only real pictures
//   node scripts/agent-team.mjs follow   the team's open pull requests that merge without a person: for one in
//                                        trouble Claude takes a try (run failed jobs again, merge main, or a
//                                        change by the fix team: repairs=<issues> to GITHUB_OUTPUT); after TRIES
//                                        it becomes a draft that waits for a developer, and the Worker is told.
//                                        It also gives back what the daily check found (scripts/waiting-fixes.mjs)
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLOW, limit } from './flow.mjs';
import { decide, goesTo, limitOf, rulesTo, stageIn, walk } from './flow-code.mjs';
import { checkVet, runUrl } from './tutorial-review.mjs';
import { PLAN_TEXT } from './watch-model.mjs';
import { needsPhone } from './phone-change.mjs';
import { PHONE_SAID } from './phone-seen.mjs';

export { checkVet };

export const REPO = 'genesis-ai-dev/langquest-next';
/** The models and efforts the coordinator may choose for an issue's manager. Workers use what the skill says. */
export const MODELS = ['sonnet', 'opus'];
export const EFFORTS = ['low', 'medium', 'high'];
export const DEFAULT_PLAN = { model: 'opus', effort: 'high' };
/** A pull request that merges without a person and has not merged in this long is in trouble: the time limit of the flow's stage `merge`. */
export const OPEN_HOURS = limit('merge', 'limit');
/** A repair with no choice in it merges this long after its pull request opened, when nobody stops it: the time limit of the flow's stage `day`, or null in a flow without one. */
export const DAY_HOURS = stageIn(FLOW, 'day') ? limit('day', 'limit') : null;
/** Whether the team writes fixes: with 0 issues at each start in the flow's stage `fix`, it writes none and still files issues. */
export const TEAM_WORKS = limit('fix', 'max') > 0;
export const LABELS = { merge: 'agent-merge', waits: 'agent-waits' };

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const said = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
/**
 * A text cut to the most characters its column keeps. A card shows the words, so the cut ends at the last whole
 * sentence that fits, never in a word (LAN-380's card ended "3. Keep…"); only a text with no sentence end in it is
 * cut in a word. card-words.mjs tells Claude to shorten a line before it gets here.
 */
export function cut(t, max) {
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  const end = Math.max(...['. ', '! ', '? '].map((m) => head.lastIndexOf(m)));
  return end >= max / 3 ? head.slice(0, end + 1) : `${t.slice(0, max - 1)}…`;
}

/** The manager's model and effort as the coordinator chose them; anything else is the default. */
export function planOf(raw) {
  const o = isObj(raw) ? raw : {};
  return { model: MODELS.includes(o.model) ? o.model : DEFAULT_PLAN.model, effort: EFFORTS.includes(o.effort) ? o.effort : DEFAULT_PLAN.effort };
}

// ---- the manager's verdict ---------------------------------------------------------------------

/**
 * What the manager says about its issue (fix.json `verdict`):
 *   fix          a real bug, its cause proven, a small and local change, no product choice
 *   review       a real bug with a change that is bigger or riskier: a developer reads it
 *   decision     the fix needs a product choice (behaviour, look, words); the change, if any, is what it recommends
 *   not_a_bug    the app works as it is meant to
 *   unconfirmed  the cause is not proven yet: `next` says what the manager does next to prove it, and when
 *                (a change, when there is one, is the timing or the test the plan needs, and a developer reads it)
 *   approved     only with an admin's instruction that says to merge the draft fix as it is
 */
export const VERDICTS = ['fix', 'review', 'decision', 'not_a_bug', 'unconfirmed', 'approved'];
export const VERDICT_LIMITS = { cause: 600, proof: 400, why: 600, twins: 1000, noPhone: 300 };

/** The verdict in fix.json, checked and cut. One written before the team, or an odd one, is `review`: it waits. */
export function verdictOf(raw) {
  const o = isObj(raw) ? raw : {};
  return {
    verdict: VERDICTS.includes(o.verdict) ? o.verdict : 'review',
    cause: cut(said(o.cause), VERDICT_LIMITS.cause),
    proof: cut(said(o.proof), VERDICT_LIMITS.proof),
    why: cut(said(o.why), VERDICT_LIMITS.why),
    twins: cut(said(o.twins), VERDICT_LIMITS.twins),
    // A display fix: what a person sees is wrong (words cut off, parts that overlap), and nothing else changes.
    // Its proof is a picture of the screen before the fix and one after it, not a test.
    display: o.display === true,
    // The manager read the admin's instructions as "show me the change before it merges" (with `go`, below).
    askFirst: o.askFirst === true,
    // The change alters how a screen looks or works, or what words say, besides the fault going away: a person chooses that.
    looks: o.looks === true,
    // Only a phone shows the problem or the fix, as the manager says (code knows most such changes: needsPhone), and
    // why no simulated phone can show it, when none can (it has no microphone, no second phone, no calls).
    onPhone: o.onPhone === true,
    noPhone: cut(said(o.noPhone), VERDICT_LIMITS.noPhone),
    // What the manager does next to prove the cause, and when the watch hands the issue back (nextOf).
    next: nextOf(o.next)
  };
}

// ---- when the cause is not proven yet ------------------------------------------------------------

/** The longest of a plan's words (scripts/watch-model.mjs PLAN_TEXT, which server/userIssues.ts checks against). */
export const NEXT_LIMITS = { do: PLAN_TEXT.next, steps: PLAN_TEXT.steps };
/** In how many hours the watch hands the issue back: from the next run of the watch to a week (server/userIssues.ts PLAN_HOURS). */
export const NEXT_HOURS = { min: 0.25, max: 168 };
/**
 * After this many tries to prove the cause (each a hand-back of the issue to the fix jobs; a try from an admin's
 * instruction does not count) the watch stops handing it back on a timer: a new fact starts the next try (the
 * failure comes back, a merge may change it, an instruction). The tries of the flow's stage `fix`, as TRIES below;
 * docs/decisions/2026-12-17-prove-once-before-the-merge.md.
 */
export const PLAN_TRIES = limit('fix', 'tries');
/** The file of the manager's own test, beside fix.json: the job `check` runs it on main, and the next try reads what it printed. */
export const PROBE_TEST = 'probe.test.ts';
/** Where the probe may run: a folder of tests the repository's vitest reads. */
export const PROBE_DIRS = ['apps/mobile/test', 'apps/admin/test', 'apps/web/test', 'packages/core/test', 'packages/sync/test', 'scripts'];

/** The most production reads a plan may name, and the longest of each (server/userIssues.ts PLAN_READS holds the same). */
export const READS_LIMITS = { count: 6, sql: 1500 };

/**
 * The reads of production a plan names (fix.json `next.reads`): each one read-only statement, `select` or
 * `with`, cut to READS_LIMITS. The fix job runs them before the next try's Claude starts, through the read gate
 * as agent_reader, and gives Claude the answers in .user-issues/reads.json: Claude's own shell cannot get the
 * job's token (claude-code-action removes it), and the gate is what holds a read to reading.
 */
/** A log the plan reads: `--logs <source> name=value ...` (prod-read.mjs, docs/production-reads.md "Logs"). */
export const READS_LOGS = /^--logs [a-z][a-z-]{1,40}( [a-z_]{1,20}=[^\s;]{1,200}){0,8}$/;

export function readsOf(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r) => typeof r === 'string').map((r) => r.trim().replace(/;\s*$/, ''))
    .filter((r) => r && r.length <= READS_LIMITS.sql && (/^(select|with)\b/i.test(r) ? !r.includes(';') : READS_LOGS.test(r)))
    .slice(0, READS_LIMITS.count);
}

/**
 * fix.json `next`: { do, steps, inHours, probeAt, reads }. `do` says in a sentence what the manager does next to
 * prove the cause (read production again, run its probe, wait for records a timing makes); `steps` the
 * whole plan; `inHours` when the watch hands the issue back (cut to NEXT_HOURS); `probeAt` the folder its
 * probe runs in (PROBE_DIRS). Null when there is no `do`.
 */
export function nextOf(raw) {
  const o = isObj(raw) ? raw : {};
  const what = cut(said(o.do), NEXT_LIMITS.do);
  if (!what) return null;
  const hours = Number(o.inHours);
  const inHours = Number.isFinite(hours) ? Math.min(NEXT_HOURS.max, Math.max(NEXT_HOURS.min, hours)) : 1;
  return { do: what, steps: cut(said(o.steps), NEXT_LIMITS.steps), inHours, probeAt: PROBE_DIRS.includes(o.probeAt) ? o.probeAt : null, reads: readsOf(o.reads) };
}

/**
 * The manager's run ended before it wrote fix.json (or its job failed): it gave no verdict, so it did not
 * find that the cause cannot be proven either. The card says so, and the watch runs the manager again.
 */
export const ENDED = {
  why: 'The manager\'s run ended before it wrote its verdict, so the cause is neither proven nor ruled out.',
  next: { do: 'Claude runs the manager again at the next run of the watch, to read production and prove the cause.', steps: '', inHours: 0.25, probeAt: null, reads: [] }
};

/**
 * What the manager does next when it did not prove the cause. A manager that wrote no plan never leaves
 * the issue at "not proven": it tries again at the next run, with the probe it wrote, if any.
 */
export function planNext(verdict) {
  if (verdict?.ended === true) return ENDED.next;
  if (!verdict || verdict.verdict !== 'unconfirmed') return verdict?.next ?? null;
  return verdict.next ?? { do: 'Claude tries again: it reads production and writes a test that runs the code, to prove the cause.', steps: '', inHours: 1, probeAt: null, reads: [] };
}

/** The manager named the cause and how a test proves it. The gate also wants that test in the change. */
export const causeProven = (v) => v.cause.length >= 20 && v.proof.length >= 10;

// ---- the gate ------------------------------------------------------------------------------------

/** A test file. A fix that merges without a person holds one: it proves the cause. */
export const isTest = (file) => /(^|\/)(test|tests|__tests__)\//.test(file) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(file);

/**
 * Where a fix that merges without a person may change code: the app's screens
 * and logic, the ops dashboard, and the pure core, with their tests
 * (MERGE_UI_TESTS, WEB_BUDGET), and our own tools (OWN_PATHS). DAY_PATHS too, but such a fix always waits one day
 * first. Everything else waits for a person: the database, packages, native code, build and store settings,
 * workflows, scripts and decisions.
 */
export const MERGE_PATHS = [/^apps\/mobile\/src\//, /^apps\/admin\/src\//, /^packages\/core\/src\//];
/**
 * Our own tools, which no translator sees (docs/decisions/2026-12-31-a-fix-with-no-choice-merges-after-one-day.md):
 * the ops dashboard, the tests, the scripts of the tutorial videos, and the help documents.
 * Never a decision, a store answer or a licence: a person decides those.
 */
export const OWN_PATHS = [/^apps\/admin\/(src|map|test)\//, /^(apps|packages)\/[a-z0-9-]+\/test\//, /^e2e\/tutorials\//, /^docs\/(?!decisions\b|ui-test-suite\/|play-store|app-store|licensing)[\w./-]+\.md$/, /^scripts\/ci-[a-z0-9-]+\.sh$/, /^scripts\/video-copies\.ts$/, /^scripts\/(ciAndroidEmulator|videoCopies)\.test\.ts$/];
/** The files of the app's calls to the server that hold no sign-in, keys, roles or diagnostics. */
const APP_SERVER = /^apps\/mobile\/src\/server\/(backups|blobTransport|imports|languages|library\w*|ownContent|reachability|reference|stoppedRequests|sync|tutorialLinks)\.ts$/;
/**
 * The code that sends, keeps and serves the teams' work: sync, what a phone keeps, and the servers' own jobs. A fault
 * here can lose work, so a fix waits one day, also when it is small. In the folders where sign-in, keys and the agents'
 * doors also are, each file that may is named here: a new one waits for a person until someone adds it.
 */
export const DAY_PATHS = [
  /^packages\/sync\/src\//, /^apps\/mobile\/src\/(sync|storage)\//, APP_SERVER,
  /^server\/(aquifer\w*|arrivals|audioConvert|backupOpen\w*|bibleNumberings|blobReconciler|dbl\w*|ebible\w*|fia\w*|foldCanary\w*|importDocs|job(Crash|Runs)|languoidLink|librarySizes|lineResolves|mp3|orgExport\w*|projection\w*|publisherImport|reconcileJob|secondCopy\w*|snapshotWorker|v2\w*|youtube\w*)\.ts$/,
  /^apps\/web\/worker\/(apk|backups|batches|bible\w*|blobs|contentSources|contentZip|dbl|edgeCache|helpAudio|isolateCache|job\w*|language\w*|languoids|orgSnapshot|poke|r2|requestBody|requestTally|roadmap\w*|sourceAudio|sqlCache|storeReleases|timing\w*|videosPage)\.ts$/
];
/**
 * Inside the app's code and the core, what always waits for a person: sign-in and accounts, who may do what, privacy,
 * what an event is and how it folds (PLAN.md section 6: a shipped event's shape never changes), what phones give each
 * other, and what the app sends as diagnostics (the store declarations).
 */
export const MERGE_REFUSED = [
  /^apps\/mobile\/src\/(nearby|auth|session|account|invites|roles|appLock|disguise|diagnostics)\//,
  /^apps\/mobile\/src\/sync\/\w*(handOver|SignIn|firstContact)\w*\.tsx?$/i,
  // What an event is and how it folds, who may do what, and what phones sign and send each other.
  /^packages\/core\/src\/(accounts|events|license|org|orgCommands|record|reducer|reports|validate|passageParts|snapshot|hlc|nearby\w*)\.ts$/,
  /^packages\/sync\/src\/(nearby\w*|backupSign|device|diagnostics|backupDiag|sqliteDiagStore|handOver|server|supabaseTransport)\.ts$/,
  /^apps\/admin\/src\/(auth|jwt|env|worker|db)\.ts$/,
  // What Claude may do, and with which words.
  /^docs\/(agent-team|app-agents|card-words|stage-map)\.md$/
];
/** A line a change adds or takes out that alters the tables on a phone, or deletes what one saved. No fix of these merges alone. */
const KEPT_LINES = /^[+-](?![+-]{2} ).*\b(create|alter|drop)\s+(table|index)\b|^[+-](?![+-]{2} ).*\b(delete\s+from|user_version)\b/im;

/**
 * What a fix of a screen must change beside its code, so it may (docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md):
 * the web app's UI tests, and the list that names each of them (scripts/uiSuite.test.ts holds the two together).
 * Never the parts that every UI test runs on: how a test starts, signs in and gives an answer.
 */
export const MERGE_UI_TESTS = [/^e2e\/ui\/[0-9][a-z0-9-]*\.spec\.ts$/, /^e2e\/ui\/(?!auth-|account-)[a-z0-9-]+-helpers\.ts$/, /^docs\/ui-test-suite\/[a-zA-Z0-9-]+\.md$/];
/** The web app's size limit: a fix that adds a few lines may raise each number of it by this many bytes. */
export const WEB_BUDGET = 'apps/mobile/webBudget.json';
export const WEB_BUDGET_RAISE = 1000;

/** Whether a patch's change to the web app's size limit is only a raise of its numbers, each by WEB_BUDGET_RAISE at most. */
export function smallBudgetRaise(patch) {
  const part = String(patch).split(/^diff --git /m).find((p) => p.startsWith(`a/${WEB_BUDGET} b/${WEB_BUDGET}\n`));
  const lines = part?.split('\n') ?? [];
  const from = lines.findIndex((l) => l.startsWith('@@'));
  if (from < 0) return false;
  const numbers = (sign) => {
    const out = new Map();
    for (const line of lines.slice(from)) {
      if (!line.startsWith(sign)) continue;
      const m = /^\s*"(firstVisitBytes|allChunksBytes)": (\d{1,9}),?$/.exec(line.slice(1));
      if (!m || out.has(m[1])) return null;
      out.set(m[1], Number(m[2]));
    }
    return out;
  };
  const was = numbers('-'), now = numbers('+');
  return Boolean(was && now && now.size && was.size === now.size && [...now].every(([k, n]) => was.has(k) && n - was.get(k) <= WEB_BUDGET_RAISE));
}

const refusedAlways = (file) => MERGE_REFUSED.some((r) => r.test(file)) || (file.startsWith('apps/mobile/src/server/') && !APP_SERVER.test(file));
/** Why a file may not change in a fix that merges without a person, or null. `change`: its entry of changesOf, for the web app's size limit. */
export function pathRefusal(file, change = {}) {
  if (MERGE_UI_TESTS.some((r) => r.test(file))) return null;
  if (file === WEB_BUDGET) return change.smallRaise === true ? null : `${file} raises the web app's size limit by more than ${WEB_BUDGET_RAISE} bytes`;
  if (refusedAlways(file)) return `${file} holds sign-in, permissions, event shapes, privacy, diagnostics or what phones give each other`;
  if (OWN_PATHS.some((r) => r.test(file))) return null;
  if (isTest(file)) return `${file} is a test outside apps/*/test and packages/*/test`;
  if (change.keeps === true) return `${file} changes the tables on a phone, or deletes what a phone saved`;
  if (![...MERGE_PATHS, ...DAY_PATHS].some((r) => r.test(file))) return `${file} is outside the app, the servers' own code and our own tools`;
  return null;
}
/** Whether a fix changes only our own tools (OWN_PATHS): no translator can see a difference. */
export const onlyOwnTools = (changes) => changes.length > 0 && changes.every((c) => !refusedAlways(c.file) && [...OWN_PATHS, ...MERGE_UI_TESTS].some((r) => r.test(c.file)));
/** The first file of a fix that sends, keeps or serves the teams' work, or null: such a fix waits one day. */
export const keepsWork = (changes) => changes.map((c) => c.file).find((f) => !isTest(f) && DAY_PATHS.some((r) => r.test(f))) ?? null;
/** Whether a fix changes words that people read in the app: a person reads those first. */
export const changesWords = (changes) => changes.some((c) => /^apps\/mobile\/src\/i18n\/[\w-]+\.json$/.test(c.file));

/** The files of a patch, tests left out, with a line that alters a phone's tables or deletes what it saved (KEPT_LINES). */
function keptIn(patch) {
  const out = new Set();
  for (const part of String(patch).split(/^diff --git /m).slice(1)) {
    const file = /^a\/(\S+) b\/(\S+)\n/.exec(part)?.[2];
    if (file && !isTest(file) && KEPT_LINES.test(part)) out.add(file);
  }
  return out;
}

/** `git apply --numstat -z` output as changes: a binary file counts 999 lines. `patch` itself says how far it raises the web app's size limit. */
export function changesOf(numstatZ, patch = '') {
  const out = [];
  const parts = String(numstatZ).split('\0');
  for (let i = 0; i < parts.length; i += 1) {
    const m = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(parts[i]);
    if (!m) continue;
    const lines = m[1] === '-' || m[2] === '-' ? 999 : Number(m[1]) + Number(m[2]);
    if (m[3]) out.push({ file: m[3], lines });
    else {
      // A rename: both names count, so a file moved out of a place it may not leave is seen.
      out.push({ file: parts[i + 1], lines }, { file: parts[i + 2], lines: 0 });
      i += 2;
    }
  }
  const kept = keptIn(patch);
  return out.filter((c) => c.file).map((c) => (c.file === WEB_BUDGET && smallBudgetRaise(patch) ? { ...c, smallRaise: true } : kept.has(c.file) ? { ...c, keeps: true } : c));
}

/** Words in an instruction that can mean "merge it as it is". The manager decides; this only stops a guess. */
const MERGE_WORDS = /\b(merge|merged|merging|approve|approved|lgtm|ship it|go ahead|looks good)\b/i;
export const saysMerge = (texts) => (Array.isArray(texts) ? texts : []).some((t) => MERGE_WORDS.test(String(t ?? '')));
/**
 * Words in an instruction that ask to see the change before it merges ("ask me first", "wait for my yes",
 * "don't merge"). With `go`, they hold the fix for the admin. A miss is safe only one way, so the list is wide:
 * the manager can also say so in fix.json (`askFirst`).
 */
const ASK_FIRST_WORDS = /\b(ask me|check with me|wait for (me|my)|(my|your) (ok|okay|yes|input|approval|go)\b|show me|let me (see|look|check|read|review)|before (it |you |this )?(merge|merging|merges|goes in|ships)|(don'?t|do not|never) (auto-?)?merge|not (auto-?)?merge|hold (it|the (fix|change|merge)))/i;
export const saysAskFirst = (texts) => (Array.isArray(texts) ? texts : []).some((t) => ASK_FIRST_WORDS.test(String(t ?? '')));

/**
 * When a person last said "merge it" on the issue's card, and did not take it back later ("don't merge", "show me
 * first"); null when nobody did. It stays with the issue while Claude changes the fix to get it into main
 * (docs/decisions/2026-12-31-a-merge-it-stays-with-the-issue.md). `notes` are the card's instructions, in any order:
 * a Claude thread's words and Claude's own hand-over never count. The words only say that it can be so: the manager
 * reads what the person meant, and the reviewer whether the fix still does what they said yes to.
 */
export function mergeSaidAt(notes) {
  let at = null;
  const said = (Array.isArray(notes) ? notes : []).filter((n) => isObj(n) && !n.thread && n.claude !== true && Number.isFinite(Date.parse(n.at)));
  for (const n of said.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    if (saysAskFirst([n.text])) at = null;
    else if (saysMerge([n.text])) at = new Date(n.at).toISOString();
  }
  return at;
}

/** Why a fix waits on an issue a developer claimed (docs/decisions/2026-11-24-claim-issues-and-see-claudes-replies.md). */
export const CLAIMED_WHY = 'A developer claimed this issue on the ops dashboard. Claude\'s change is a suggestion: the developer reads it and merges it.';

/**
 * What holds a change, in the order its card says it: each a rule of the flow (scripts/flow.json, by `is`), the reason
 * (a fixed word, for the ops dashboard) and why (one line). `good` is the rule of the check `tests`, what Claude can
 * correct; `app` is no rule, but a job that cannot merge; each other one is a rule of the check `may`.
 */
function holdsOf({ verdict, changes, checks, vet, instructed, go, byClaude, askFirst, claimed, app, pictures, phone, day, asksLooks }) {
  const out = [];
  const hold = (rule, reason, why) => out.push({ rule, reason, why });
  const failed = checks.typecheck === 'failed' || checks.tests === 'failed';
  if (failed) hold('good', 'checks', `${checks.typecheck === 'failed' ? 'Typecheck' : 'A test'} fails with the change.`);
  // A fix that only a phone shows is seen on a simulated phone first, whoever says yes to it after that.
  const onPhone = verdict.onPhone === true || needsPhone(changes.map((c) => c.file));
  if (onPhone && !verdict.noPhone && !phone?.seen) hold('good', 'checks', `${phone?.why ?? 'Claude did not try the fix on a simulated phone.'} Only a phone shows this fix.`);
  else if (onPhone && phone?.seen && (!phone.picture || !(phone.before || pictures.before))) hold('good', 'checks', 'The fix worked on a simulated phone, but Claude did not give the two pictures: the screen before the fix, and with it.');
  if (!app) hold('app', 'app', 'The job has no token of LangQuest\'s GitHub App, which opens a pull request that merges.');
  // A developer works on it: Claude's change is a suggestion for them, never a merge of its own.
  if (claimed) hold('claimed', 'claimed', CLAIMED_WHY);
  if (askFirst || verdict.askFirst === true) {
    if (!go && askFirst) hold('ask-first', 'review', 'A person wrote about this fix on its card, so it waits for a yes.');
    else if (byClaude || !go) hold('ask-first', 'review', verdict.why || 'Claude asks a developer to read the change before it merges.');
    else hold('ask-first', 'instruction', 'The admin asked on the tutorial video\'s card to see the change before it merges. Say "merge it" on the card to merge it.');
  }
  if (instructed && !go) hold('told', 'instruction', 'It follows an instruction from the ops dashboard. The developer who sent it reads the change.');
  if (verdict.verdict === 'decision') hold('choice', 'decision', verdict.why || 'The fix needs a choice from a developer.');
  // What people see or do changes, besides the fault going away: as the manager or the second Claude says, or as the
  // words of the app in the change show. A fault of a film's words is one that a person or Claude's look named.
  if (verdict.looks || vet?.looks) hold('looks', 'review', (vet?.looks ? vet.why : verdict.why) || 'It changes how a screen looks or works. A person chooses that.');
  else if (!go && changesWords(changes)) hold('looks', 'review', verdict.why || 'It changes words that people read in the app. A person reads them first.');
  if (onPhone && verdict.noPhone && !phone?.seen) hold('real-phone', 'review', `No simulated phone can show this fix: ${verdict.noPhone}`);
  // `review` is a change with one right answer that is big or has a risk. Any other verdict proved nothing yet, so a person decides.
  if (!['fix', 'decision'].includes(verdict.verdict)) hold(verdict.verdict === 'review' ? 'review' : 'choice', 'review', verdict.why || 'The manager asks a developer to read the change.');
  if (!causeProven(verdict)) hold('good', 'cause', 'The manager did not say the cause and the test that proves it.');
  const refused = changes.map((c) => pathRefusal(c.file, c)).find(Boolean);
  if (refused) hold('paths', 'paths', `${refused}.`);
  const work = keepsWork(changes);
  // In a flow with no day to wait, a change to how the teams' work is sent, kept or served always waits for a person.
  if (work) hold(day ? 'deep' : 'paths', 'paths', `${work} sends, keeps or serves the teams' work.`);
  if (verdict.display) {
    // A display fix is proven by the two pictures, which the reviewer looks at. It needs no test, and none may fail.
    if (!pictures.before || !pictures.after) hold('good', 'cause', 'There is no picture of the screen before the fix and after it.');
    if (checks.typecheck !== 'passed' || !['passed', 'none'].includes(checks.tests)) hold('good', 'checks', 'Typecheck did not run and pass, or the tests near the change did not run.');
  } else {
    if (!changes.some((c) => isTest(c.file) && c.lines > 0)) hold('good', 'cause', 'The change has no test that proves the cause.');
    if (checks.typecheck !== 'passed' || checks.tests !== 'passed') hold('good', 'checks', 'Typecheck and the tests near the change did not both run and pass.');
  }
  if (!vet) hold('good', 'reviewer', 'The reviewer did not run.');
  else if (!vet.ok && !(vet.looks && asksLooks)) hold('good', 'reviewer', `The reviewer asks a developer to look: ${vet.why}`);
  return out;
}

/**
 * What happens to a change: it merges without a person, or it waits for a
 * developer, with the reason (a fixed word, for the ops dashboard) and why
 * (one line). Code finds which rules are true (holdsOf), and the approved flow
 * says where the change then goes: from its check `tests` to its stage `merge`,
 * or to any other. Never an agent's word alone.
 *
 *   verdict      verdictOf(fix.json)
 *   changes      changesOf(the patch), or [] when there is none
 *   checks       { typecheck, tests } as the job with no key said them (advisory: guardrails on the
 *                pull request and in the merge queue are what GitHub holds a merge to)
 *   vet          checkVet(the reviewer's verdict), or null when the reviewer did not run
 *   instructed   an admin's instruction came with this run
 *   go           the issue's fix was asked for with Fix it on a tutorial video's card (ops.user_issue_notes
 *                `go`), in this run or before it (a repair): the admin's word is the yes (the flow's rule
 *                `fix-it`), and every other part of the rule still holds
 *   byClaude     no person gave that `go`: Claude's look at the tutorial films found the fault and handed it over
 *                (the flow's rule `film`)
 *   askFirst     the admin asked to see the change before it merges (Fix it's box, the instruction's words, or
 *                the manager's reading of them): the fix waits for the admin
 *   approved     a developer said to merge the fix ("merge it" on the issue's card), the manager's verdict is
 *                `approved`, and the manager left the draft fix as it was, or `again`
 *   again        Claude changed the code after that "merge it": the word stays with the issue while the fix does the
 *                same thing for people, which the reviewer checks against the version the developer said yes to
 *   claimed      a developer claimed the issue on the ops dashboard: the team assists, and the fix waits for
 *                that developer (docs/decisions/2026-11-24-claim-issues-and-see-claudes-replies.md)
 *   app          the job holds LangQuest's GitHub App's token (it opens the pull request so its checks start)
 *   pictures     { before, after }: the picture job made a picture of the screen without the change and with it
 *   phone        { seen, picture, before, why }: whether a simulated phone showed the app's code as it is in this change,
 *                whether there is a picture of it and one of the app without the fix, and why nothing counts
 *                (scripts/phone-seen.mjs); null when the fix job said nothing
 *
 * A fix that the flow sends to its stage `day` gets `day: true`: its pull request opens with its checks, and merges
 * DAY_HOURS later when nobody stops it (the job `follow`).
 */
export function gate(input, flow = FLOW) {
  const { verdict, changes = [], checks = {}, vet = null, instructed = false, go = false, byClaude = false, askFirst = false, approved = false, again = false, claimed = false, app = true, pictures = {}, phone = null } = input;
  const wait = (reason, why) => ({ merge: false, reason, why: cut(said(why), 600) });
  if (!verdict) return wait('unconfirmed', 'The manager gave no verdict.');
  if (!changes.length) {
    if (verdict.verdict === 'not_a_bug') return wait('not_a_bug', verdict.why || 'The manager found that the app works as it is meant to.');
    if (verdict.verdict === 'decision') return wait('decision', verdict.why || 'The fix needs a choice from a developer.');
    return wait('unconfirmed', verdict.why || 'The cause is not proven yet. Claude carries out its plan to prove it.');
  }
  const holds = holdsOf({ verdict, changes, checks, vet, instructed, go, byClaude, askFirst, claimed, app, pictures, phone, day: stageIn(flow, 'day') !== null, asksLooks: rulesTo(flow, 'may', 'yes').includes('looks') });
  // A developer's own word: the draft fix they read merges as it is, on the flow's line from a person's yes. The paths
  // a draft fix may never change were refused before this, and guardrails still hold the merge.
  if (approved && goesTo(flow, 'yes', 'ok') === 'merge') {
    const stops = holds.find((h) => h.rule === 'app' || (h.reason === 'checks' && [checks.typecheck, checks.tests].includes('failed')));
    if (stops) return wait(stops.reason, stops.why);
    if (!again) return { merge: true, approved: true, reason: null, why: 'A developer said to merge it on the ops dashboard.' };
    // Nobody read the code as it is now, so its checks must have run and the reviewer must find the same fix in it.
    if (checks.typecheck !== 'passed' || !['passed', 'none'].includes(checks.tests)) return wait('checks', 'A developer said to merge it. Claude changed the code after that, and typecheck and the tests near the change did not both run and pass.');
    if (!vet?.ok) return wait('reviewer', `A developer said to merge it. Claude changed the code after that, and the second Claude did not agree that the fix still does the same thing${vet?.why ? `: ${vet.why}` : '.'}`);
    return { merge: true, approved: true, reason: null, why: `A developer said to merge it on the ops dashboard. Claude changed the code after that, and the fix still does the same thing: ${vet.why}` };
  }
  const isTrue = (rule) => holds.some((h) => h.rule === rule);
  const film = go && byClaude;
  const small = verdict.verdict === 'fix';
  const way = walk(flow, 'tests', {
    tests: { good: !isTrue('good') },
    may: {
      paths: isTrue('paths'), claimed: isTrue('claimed'), 'ask-first': isTrue('ask-first'), told: isTrue('told'), choice: isTrue('choice'), looks: isTrue('looks'), review: isTrue('review'), 'real-phone': isTrue('real-phone'),
      deep: isTrue('deep'), film, 'fix-it': go && !byClaude, own: small && onlyOwnTools(changes)
    }
  });
  const to = way.at(-1).to;
  // Whatever the flow says, two things never merge alone: a change to the paths that keep the teams' data safe, and one
  // that a job without the App's token would open.
  if (to === 'merge' && !isTrue('paths') && !isTrue('deep') && !isTrue('app')) {
    const said = {
      own: 'It changes only our own tools: the dashboard, the tests, the scripts of the videos or the help documents. ',
      film: 'Claude found this fault in a tutorial film, and the fix keeps every part of the rule. ',
      'fix-it': 'An admin said Fix it on a tutorial video\'s card, and the fix keeps every part of the rule. '
    };
    return { merge: true, reason: null, why: `${said[way.at(-1).rule] ?? ''}${vet.why}` };
  }
  // No choice in it: it merges after one day, and until then a person can stop it. The rules 'deep' and 'review' are
  // what the day is for, so they hold nothing here.
  if ((to === 'day' || (to === 'merge' && isTrue('deep'))) && !isTrue('paths') && !isTrue('app') && stageIn(flow, 'day')) {
    return { merge: false, day: true, reason: null, why: `The fix has only one correct answer. ${vet.why}` };
  }
  // Why: the first thing that holds it, of those that the flow sends to a person.
  const holding = new Set(['good', 'app', 'paths', ...rulesTo(flow, 'may', 'yes')]);
  const first = holds.find((h) => holding.has(h.rule)) ?? (to === 'yes' ? null : holds.find((h) => h.rule === 'deep'));
  if (first) return wait(first.reason, first.why);
  return wait('mode', `${film ? 'Claude found this fault in a tutorial film. ' : ''}The approved flow says that a developer reads this fix before it merges. The fix passed every other part of the rule.`);
}

/** The reasons a fix waits, as the gate says them (server/userIssues.ts FIX_REASONS holds the same list). */
export const REASONS = ['mode', 'review', 'decision', 'not_a_bug', 'unconfirmed', 'cause', 'paths', 'checks', 'reviewer', 'instruction', 'app', 'stalled', 'claimed'];

/** Whether the flow lets a good fix of a fault that Claude's look at the tutorial films found merge with no person. */
export const filmsMergeAlone = (flow = FLOW) => walk(flow, 'tests', { tests: { good: true }, may: { film: true } }).at(-1).to === 'merge';

/** Whether the reviewer must read the change: only when nothing else holds it, but the flow itself (reason `mode`). */
export function reviewNeeded(input, flow = FLOW) {
  const before = gate({ ...input, vet: { ok: true, why: '-' }, app: true }, flow);
  return (before.merge || before.day === true || before.reason === 'mode') && (!input.approved || input.again === true);
}

// ---- pull requests ---------------------------------------------------------------------------------

/** The hidden line that marks a pull request of the team that merges without a person. */
export const MERGE_MARK = '<!-- agent-team: merges without a person -->';

/**
 * The hidden line, right after MERGE_MARK, that marks one a developer said to merge on the ops dashboard
 * ("merge it" on the issue's card). A claim on its issue does not stop it (claimStops).
 */
export const APPROVED_MARK = '<!-- agent-team: a developer said to merge it -->';

/** The hidden line of a pull request that merges by itself after a time, when nobody stops it (the flow's stage `day`). The ops dashboard reads it (server/pulls.ts mergesAfter). */
export const dayMark = (at) => `<!-- agent-team: merges after ${at} -->`;
const DAY_MARK = /^<!-- agent-team: merges after (\d{4}-\d{2}-\d{2}T[\d:.]+Z) -->$/;
/** The hidden line of one that had its day: a repair of it on its way into main does not wait again. */
export const WAITED_MARK = '<!-- agent-team: waited its day -->';
/** The end of a pull request's day, from one of its body's first three lines: Claude's own words come further down. */
export function dayOf(body) {
  const m = String(body ?? '').split(/\r?\n/, 3).map((line) => DAY_MARK.exec(line.trim())).find(Boolean);
  return m && Number.isFinite(Date.parse(m[1])) ? new Date(m[1]).toISOString() : null;
}
/** The body with that line out. */
const withoutDay = (body) => (dayOf(body) ? String(body).replace(/^<!-- agent-team: merges after \S+ -->\r?\n?/m, '') : String(body ?? ''));
/** Whether a pull request had its day: the mark stands right after MERGE_MARK. */
export const waitedItsDay = (body) => {
  const [first, second] = String(body ?? '').split(/\r?\n/, 2).map((line) => line.trim());
  return first === MERGE_MARK && second === WAITED_MARK;
};
/** When a fix that starts its day now merges. */
export const dayEnd = (now = Date.now()) => new Date(now + DAY_HOURS * 3600_000).toISOString();
/** A time for a person who reads it in any place: "Jan 1, 05:00 UTC". */
export const saidWhen = (at) => `${new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' })} UTC`;

/** What the button Stop it on the ops dashboard sends (apps/admin/src/pageQuestions.ts): the job `follow` answers it, and Claude reads nothing. */
export const STOP_IT = 'Stop it. Wait for my yes.';
export const STOPPED_WHY = 'You stopped it. It waits for your yes.';
/**
 * What happens now to a pull request in its day (the flow's stage `day`), from its end (`at`) and the messages on its
 * issue's card (`notes`, null when the Worker did not answer):
 *   stop    a person asked to wait. `ids`: the messages that say only Stop it, which the job answers itself; any other
 *           message goes to the issue's manager as always
 *   hold    a message waits that can change the fix, or nobody knows if one does: it does not merge in this run
 *   merge   the day is over and nobody stopped it
 *   watch   the day goes on
 */
export function dayStep(at, notes, now = Date.now()) {
  if (!isObj(notes)) return { act: 'hold' };
  const waiting = (Array.isArray(notes.waiting) ? notes.waiting : []).filter((n) => isObj(n) && n.claude !== true);
  if (notes.claimed === true) return { act: 'stop', ids: [], why: CLAIMED_WHY, reason: 'claimed' };
  if (waiting.some((n) => saysAskFirst([n.text]))) return { act: 'stop', ids: waiting.filter((n) => said(n.text) === STOP_IT).map((n) => n.id), why: STOPPED_WHY, reason: 'instruction' };
  if (waiting.length) return { act: 'hold' };
  return { act: Date.parse(at) <= now ? 'merge' : 'watch' };
}
/** A draft that waits only because the flow sent every good fix to a person (reason `mode`): with a stage `day`, its day starts. */
export const waitsOnFlow = (body) => /^\*\*It waits for a developer\.\*\* (Claude found this fault in a tutorial film\. )?The approved flow says that a developer reads this fix/.test(String(body ?? ''));
/** The body of such a draft when its day starts. */
export const startedBody = (body, at) => `${decisionLines({ day: true, at, why: 'The fix has only one correct answer.' }).join('\n')}${String(body).replace(/^[^\n]*/, '')}`;

/** The first lines of the pull request's body: what happens to it, and why. */
export function decisionLines(decision) {
  if (decision.day) return [dayMark(decision.at), `**This pull request merges by itself after ${DAY_HOURS} hours, when its checks pass and nobody stops it** (docs/agent-team.md). ${decision.why}`, '', 'To stop it, tap Stop it on the ops dashboard, or make it a draft or close it.'];
  return decision.merge
    ? [MERGE_MARK, ...(decision.approved ? [APPROVED_MARK] : decision.waited ? [WAITED_MARK] : []), `**This pull request merges without a person when its checks pass** (docs/agent-team.md). ${decision.why}`, '', 'To stop it, make it a draft or close it.']
    : [`**It waits for a developer.** ${decision.why}`];
}

/**
 * Whether a claim on its issue stops a pull request of the team that merges (the job `follow`): it does,
 * unless a developer said to merge it. Then it merges by a person's word, not on its own
 * (docs/decisions/2026-11-24-claim-issues-and-see-claudes-replies.md). The mark counts only as the
 * body's second line, where decisionLines writes it: Claude's words come further down, and an agent's
 * word alone decides nothing.
 */
export function claimStops(body, claimed) {
  if (claimed !== true) return false;
  if (dayOf(body)) return true;
  const [first, second] = String(body ?? '').split(/\r?\n/, 2).map((line) => line.trim());
  return !(first === MERGE_MARK && second === APPROVED_MARK);
}

/** Claude writes a fix this many times at most: the tries of the flow's stage `fix`. */
export const TRIES = limit('fix', 'tries');
/** Claude tries this many times to get a pull request of the team into main; then it waits for a developer: the tries of the flow's stage `merge`. */
export const MERGE_TRIES = limit('merge', 'tries');
/**
 * The gate's reasons a new fix is written again for, before it waits for a developer: a test or typecheck
 * fails, the change has no test that proves the cause, or the reviewer refuses it. Claude writes it again with
 * the reasons, up to TRIES tries in all (Caleb Koster, 2026-12-11: a team that finds an issue keeps going until
 * it is fixed, or it used all its tries; docs/decisions/2026-12-11-a-team-that-finds-an-issue-fixes-it.md).
 */
export const RETRY_REASONS = ['checks', 'cause', 'reviewer'];
const RETRY_MARK = /^Claude writes the fix again \(try (\d+) of \d+\)/;

/** Which try of a new fix this run was: the issue's last plan names the try it asked for, else the first. */
export function fixTryOf(plan) {
  const m = RETRY_MARK.exec(String(plan?.next ?? ''));
  return m ? Math.min(Number(m[1]), 99) : 1;
}

/**
 * The next step of a new fix the gate refused, as a plan (nextOf's shape), when the flow's check `tests` sends it
 * back to the stage `fix`: the watch hands the issue back at the next run, and the manager writes the fix again with
 * `why`. Null when the fix waits for a developer now: it merges, or the flow sends it to a person. The flow's rule
 * `tried`: this was the TRIES-th try. Its rule `person-first`: another reason than RETRY_REASONS holds it, or a
 * developer is in it (an instruction, a claim, a fix that did not get into main). Only a fix the manager judged its
 * own to merge (`fix`), or one that merges after a day (`review`), is written again for the reviewer or the proof; a
 * failing check is fixed for any verdict.
 */
export function retryOf({ decision, verdict = null, instructed = false, claimed = false, repair = false, tryNo = 1 }, flow = FLOW) {
  if (decision.merge || !RETRY_REASONS.includes(decision.reason)) return null;
  const personFirst = instructed || claimed || repair || (decision.reason !== 'checks' && verdict?.verdict !== 'fix' && !(verdict?.verdict === 'review' && stageIn(flow, 'day')));
  if (decide(flow, 'tests', { good: false, tried: tryNo >= limitOf(flow, 'fix', 'tries'), 'person-first': personFirst }).to !== 'fix') return null;
  const what = { checks: 'a check failed', cause: 'the change had no test that proves the cause', reviewer: 'the reviewer refused it' }[decision.reason];
  return {
    do: `Claude writes the fix again (try ${tryNo + 1} of ${TRIES}): the last try did not merge, because ${what}.`,
    steps: cut(said(decision.why), NEXT_LIMITS.steps), inHours: 0.25, probeAt: null, reads: []
  };
}

/** At most this many pull requests a run go back to the fix team for a change. */
export const REPAIR_MAX = 2;
/**
 * What Claude does in a try. `rerun`: run the failed jobs again (a flaky test). `update`: merge main
 * into the branch and turn auto-merge on again (its checks failed on an older main, it left the merge
 * queue, or it waits too long). `fix`: the issue's manager reads the failure and changes the code (a
 * conflict with main, or checks that fail again after a rerun or with main merged in).
 */
export const ACTS = ['rerun', 'update', 'fix'];
const TRY_MARK = /<!-- agent-team: try (\d+) (rerun|update|fix) (\S+) -->/;

/** The tries a pull request's body records: how many, the last act, and when. */
export function triesOf(body) {
  const m = TRY_MARK.exec(String(body ?? ''));
  if (!m) return { count: 0, last: null, at: null };
  const at = Date.parse(m[3]);
  return { count: Math.min(Number(m[1]), 99), last: m[2], at: Number.isFinite(at) ? new Date(at).toISOString() : null };
}

/** The body with the record of a try: it takes the place of the one before. */
export function withTry(body, { count, last, at }) {
  const mark = `<!-- agent-team: try ${count} ${last} ${at} -->`;
  const text = String(body ?? '');
  return TRY_MARK.test(text) ? text.replace(TRY_MARK, mark) : `${text}\n\n${mark}`;
}

/**
 * What to do with an open pull request that merges without a person (docs/agent-team.md "When a fix
 * does not get into main"): nothing yet (null), a try (`act` from ACTS, with `count`), or `waits`: it
 * becomes a draft that waits for a developer. Each act is one try; after MERGE_TRIES it waits.
 *
 *   runs        its `gate` check runs (the newest counts)
 *   checking    a run of the checks on this commit has not ended. GitHub can start two for one commit, a second
 *               apart: the second cancels the first, whose `gate` then says failure though nothing failed. A rerun of the
 *               first cancels the second in its turn, and GitHub counts that one's `gate`, so the pull request stands
 *               still with all tests green (PR 1737, 2026-12-31)
 *   mergeable   GitHub's mergeable_state: `dirty` is a conflict with main
 *   behind      main has commits that the branch does not. A rerun tests the same old merge again, so
 *               failed checks can be main's of that day and not the fix's
 *   autoMerge   auto-merge is on (GitHub turns it off when the merge queue removes the pull request)
 *   tries       triesOf(its body)
 *   createdAt   when it was opened
 *   team        the fix team can write a change now (TEAM_WORKS, and its Claude token is there)
 */
export function nextStep({ runs = [], checking = false, mergeable = null, behind = false, autoMerge = true, tries = { count: 0, last: null, at: null }, createdAt = null, team = true }, now = Date.now()) {
  const newest = [...(runs ?? [])].sort((a, b) => String(b.started_at ?? '').localeCompare(String(a.started_at ?? '')))[0];
  const failed = newest?.status === 'completed' && !['success', 'neutral', 'skipped'].includes(newest.conclusion);
  const running = checking || (newest && newest.status !== 'completed');
  let trouble = null;
  let act = null;
  if (mergeable === 'dirty') [trouble, act] = ['It has a conflict with main.', 'fix'];
  else if (running) return null;
  else if (failed) {
    trouble = `Its checks failed (gate: ${newest.conclusion}).`;
    if (behind && tries.last !== 'update') act = 'update';
    else act = ['rerun', 'update'].includes(tries.last) ? 'fix' : 'rerun';
  }
  else if (!autoMerge) [trouble, act] = ['It left the merge queue and did not merge.', 'update'];
  else {
    const since = Date.parse(tries.at ?? createdAt ?? '');
    if (Number.isFinite(since) && now - since > OPEN_HOURS * 3600_000) [trouble, act] = [`It did not merge within ${OPEN_HOURS} hours.`, 'update'];
  }
  if (!trouble) return null;
  if (tries.count >= MERGE_TRIES) return { act: 'waits', why: `Claude tried ${MERGE_TRIES} times to get it into main. ${trouble}` };
  if (act === 'fix' && !team) return { act: 'waits', why: `${trouble} The agent team cannot change the code now (the flow starts no fix, or no AGENT_TEAM_CLAUDE_TOKEN).` };
  return { act, why: trouble, count: tries.count + 1 };
}

/** The last lines of a failed job's log, for the issue's manager: no time stamps, no colour codes. */
export const LOG_LINES = 120;
export function logTail(text, lines = LOG_LINES) {
  const clean = String(text ?? '')
    .split('\n')
    .map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z ?/, '').trimEnd())
    .filter((l) => l && !l.startsWith('##[group]') && !l.startsWith('##[endgroup]'));
  const tail = clean.slice(-lines).join('\n');
  return tail.length > 12_000 ? `…${tail.slice(-11_999)}` : tail;
}

// ---- the steps -------------------------------------------------------------------------------------

const readJson = (path) => {
  try {
    return existsSync(path) && readFileSync(path).length < 200_000 ? JSON.parse(readFileSync(path, 'utf8')) : null;
  } catch {
    return null;
  }
};
const output = (values) => {
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines}\n`);
  else console.log(lines);
};
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/**
 * The pictures of a display fix: the screen without the change and with it, as the picture job made
 * them (JPEG, so both fit in what the Worker takes). The job runs the change's code, so a file is
 * read only when it is a JPEG of a sane size.
 */
export const PICTURES = { before: 'before.jpg', after: 'after.jpg', maxBytes: 150_000 };
export const isJpeg = (bytes) => bytes.length > 100 && bytes.length <= PICTURES.maxBytes && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
/** The picture at a path, or null when there is none or it is not one. */
export function pictureOf(path) {
  try {
    const bytes = existsSync(path) ? readFileSync(path) : null;
    return bytes && isJpeg(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

/**
 * What the gate reads about a change, from the artifacts in <dir>: fix.json and
 * the manager's own patch (fix/), the checks' words (check/), the reviewer's
 * verdict (vet/). The patch is the one the fix job took, never the copy that
 * came back from the job where its code ran.
 */
export function gateInput(dir) {
  const fix = readJson(join(dir, 'fix', 'fix.json'));
  const patchPath = join(dir, 'fix', 'fix.patch');
  const changes = fix && !fix.noFix && existsSync(patchPath) ? changesOf(git('apply', '--numstat', '-z', patchPath), readFileSync(patchPath, 'utf8')) : [];
  const check = readJson(join(dir, 'check', 'check.json')) ?? {};
  const one = (v) => (['passed', 'failed', 'none'].includes(v) ? v : 'not run');
  const notes = readJson(join(dir, 'fix', 'notes.json'));
  const vetRaw = readJson(join(dir, 'vet', 'verdict.json'));
  const saw = readJson(join(dir, 'fix', PHONE_SAID.json));
  const phone = isObj(saw) ? { seen: isObj(saw.seen) ? saw.seen : null, picture: Boolean(pictureOf(join(dir, 'fix', PHONE_SAID.picture))), before: Boolean(pictureOf(join(dir, 'fix', PHONE_SAID.before))), why: said(saw.why) || null } : null;
  const pictures = { before: Boolean(pictureOf(join(dir, 'picture', PICTURES.before))), after: Boolean(pictureOf(join(dir, 'picture', PICTURES.after))) };
  return {
    pictures, phone,
    verdict: fix ? verdictOf(fix) : null, changes, checks: { typecheck: one(check.typecheck), tests: one(check.tests) },
    vet: vetRaw ? checkVet(vetRaw) : null, instructed: Array.isArray(notes?.ids) && notes.ids.length > 0, approved: notes?.approved === true, again: notes?.again === true,
    go: notes?.go === true, byClaude: notes?.byClaude === true, askFirst: notes?.askFirst === true, claimed: notes?.claimed === true
  };
}

/**
 * The two pictures of a display fix, and the two of a simulated phone, copied for the reviewer: only files that are
 * pictures, under their fixed names.
 */
function picturesStep(from, to) {
  mkdirSync(to, { recursive: true });
  for (const name of [PICTURES.before, PICTURES.after, PHONE_SAID.before, PHONE_SAID.picture]) {
    const bytes = pictureOf(join(from, name));
    if (bytes) writeFileSync(join(to, name), bytes);
  }
}

function reviewNeededStep(dir) {
  const yes = reviewNeeded(gateInput(dir));
  console.log(yes ? 'the reviewer reads the change' : 'no review: the change waits for a developer without it, or there is none');
  output({ yes });
}

/** After the reviewer: its verdict, checked, in VET_OUT. Runs nothing of the patch. */
function vetOut(dir) {
  const out = process.env.VET_OUT || join(dir, 'out');
  mkdirSync(out, { recursive: true });
  const vet = checkVet(readJson(join(dir, 'verdict.json')) ?? {});
  writeFileSync(join(out, 'verdict.json'), JSON.stringify(vet, null, 2));
  console.log(vet.ok ? 'the reviewer agrees' : 'the reviewer asks a developer to look');
}

export async function github(method, path, body, token = process.env.GITHUB_TOKEN) {
  if (!token) throw new Error('No GITHUB_TOKEN: this job needs it.');
  const res = await fetch(`${process.env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${REPO}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

export async function graphql(query, variables, token = process.env.GITHUB_TOKEN) {
  const res = await fetch(process.env.GITHUB_GRAPHQL_URL ?? 'https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables })
  });
  return (await res.json().catch(() => ({}))).data ?? null;
}

/** A pull request made a draft, so nothing merges it and Ready for review runs its checks again. False when GitHub refused. */
export async function toDraft(nodeId, token = process.env.GITHUB_TOKEN) {
  try {
    const data = await graphql('mutation($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { pullRequest { isDraft } } }', { id: nodeId }, token);
    return data?.convertPullRequestToDraft?.pullRequest?.isDraft === true;
  } catch {
    return false;
  }
}

/** A draft made ready, as LangQuest's GitHub App, so that its checks start. False when GitHub refused. */
export async function markReady(nodeId, token = process.env.PR_TOKEN) {
  const data = await graphql('mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }', { id: nodeId }, token).catch(() => null);
  return data?.markPullRequestReadyForReview?.pullRequest?.isDraft === false;
}

/** A text answer from GitHub (a job's log), or '' when GitHub refused. */
async function githubText(path, token = process.env.GITHUB_TOKEN) {
  try {
    const res = await fetch(`${process.env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${REPO}${path}`, { headers: { authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' } });
    return res.ok ? await res.text() : '';
  } catch {
    return '';
  }
}

/** The workflow run of a check run (its check suite), or null. */
async function runOf(checkRun) {
  const suite = checkRun?.check_suite?.id;
  if (!suite) return null;
  const got = await github('GET', `/actions/runs?check_suite_id=${suite}&per_page=1`);
  return got.status === 200 ? got.json.workflow_runs?.[0] ?? null : null;
}

/** The failed jobs of a workflow run, with the last lines of each log, for the issue's manager. At most 3. */
async function failuresOf(run) {
  if (!run) return [];
  const got = await github('GET', `/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
  const failed = (got.status === 200 ? got.json.jobs : []).filter((j) => j.conclusion === 'failure' && j.name !== 'gate').slice(0, 3);
  const out = [];
  for (const j of failed) {
    const steps = (j.steps ?? []).filter((st) => st.conclusion === 'failure').map((st) => st.name);
    out.push({ job: cut(said(j.name), 200), steps: steps.slice(0, 5).map((st) => cut(said(st), 200)), log: logTail(await githubText(`/actions/jobs/${j.id}/logs`)) });
  }
  return out;
}

/** The same for the last tests of a pull request. */
export async function failuresOfPull(pr) {
  const pull = await github('GET', `/pulls/${pr}`);
  const runs = pull.status === 200 ? await github('GET', `/commits/${pull.json.head.sha}/check-runs?check_name=gate&per_page=20`) : null;
  const newest = [...(runs?.status === 200 ? runs.json.check_runs : [])].sort((x, y) => String(y.started_at ?? '').localeCompare(String(x.started_at ?? '')))[0];
  return newest?.conclusion === 'failure' ? await failuresOf(await runOf(newest)) : [];
}

/** Auto-merge through the merge queue, as LangQuest's GitHub App. False when GitHub refused. */
export function autoMergeAs(pr, token) {
  if (!token) return false;
  try {
    execFileSync('gh', ['pr', 'merge', String(pr), '--auto', '-R', REPO], { env: { ...process.env, GH_TOKEN: token }, stdio: 'inherit' });
    return true;
  } catch {
    return false;
  }
}

/** The body of a pull request that now waits for a developer: the merge line and its mark out, the reason in. */
export function waitingBody(body, why) {
  return withoutDay(body).replace(APPROVED_MARK, '').replace(WAITED_MARK, '').replace(MERGE_MARK, '')
    .replace(/\*\*This pull request merges (without a person|by itself)[^\n]*\n\nTo stop it[^\n]*/, `**It waits for a developer.** ${why}`).replace(/^\n+/, '');
}

/** The body of a pull request whose day is over: it merges now. */
export function overBody(body) {
  const why = /\*\*This pull request merges by itself[^\n]*?\*\* \(docs\/agent-team\.md\)\. ([^\n]*)\n\nTo stop it[^\n]*/.exec(String(body ?? ''));
  const lines = decisionLines({ merge: true, waited: true, why: `Nobody stopped it for ${DAY_HOURS} hours. ${why?.[1] ?? ''}`.trim() }).join('\n');
  const rest = withoutDay(body).replace(why?.[0] ?? '', '').replace(/^\n+/, '');
  return `${lines}\n\n${rest}`;
}

/** A pull request of the team made a draft that waits for a developer, with labels and body. False when GitHub refused. */
export async function toWaiting(p, why, token = process.env.GITHUB_TOKEN) {
  if (!(await toDraft(p.node_id, token))) return false;
  await github('PATCH', `/pulls/${p.number}`, { body: waitingBody(p.body, why) }, token);
  await relabel(p.number, false, token);
  return true;
}
/** The label that says who acts on a pull request of the team: it merges without a person, or it waits. */
async function relabel(pr, merges, token = process.env.GITHUB_TOKEN) {
  const [on, off] = merges ? [LABELS.merge, LABELS.waits] : [LABELS.waits, LABELS.merge];
  await github('POST', `/issues/${pr}/labels`, { labels: [on] }, token).catch(() => null);
  await github('DELETE', `/issues/${pr}/labels/${off}`, undefined, token).catch(() => null);
}

/** Whether main has commits that this commit does not. False when GitHub does not say. */
async function behindMain(sha) {
  const got = await github('GET', `/compare/main...${sha}?per_page=1`);
  return got.status === 200 && Number(got.json.behind_by) > 0;
}

/**
 * The team's open pull requests that merge without a person (docs/agent-team.md "When a fix does not
 * get into main"). For each in trouble, Claude takes a try (nextStep): it runs the failed jobs again,
 * merges main into the branch and turns auto-merge on again (as LangQuest's GitHub App, PR_TOKEN, so
 * the checks start), or hands the pull request to the fix team with the failed jobs' logs (written to
 * REPAIR_DIR, their issues in the output `repairs`). After MERGE_TRIES it becomes a draft that waits for a
 * developer, and the Worker is told why. Runs nothing of any change.
 */
export async function follow() {
  const { call, ISSUE_OF_BRANCH } = await import('./user-issues.mjs');
  const { checkStops, handFound, stopFound } = await import('./waiting-fixes.mjs');
  const got = await github('GET', '/pulls?state=open&per_page=100');
  if (got.status !== 200) throw new Error(`GitHub answered ${got.status} to the list of open pull requests`);
  const team = TEAM_WORKS && process.env.HAS_TEAM_TOKEN === 'true';
  // While the team's Claude plan is full (the workflow's gate, scripts/claude-plan.mjs) no pull request goes back to
  // the fix team and none counts a try: it waits for the plan, and does not become a draft
  // (docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md).
  const planFull = process.env.CLAUDE_PLAN_FULL === 'true';
  const app = process.env.PR_TOKEN;
  const repairDir = process.env.REPAIR_DIR || '.user-issues/repairs';
  // What the daily check of the fixes that wait found: it stops one that would merge by itself, before anything merges.
  const fixes = await stopFound(got.json);
  const repairs = [];
  const answers = [];
  const record = (issue, pr, decision, reason, why) => fixes.push({ issue, decision, reason, why, pr, verdict: null, model: null, effort: null });
  for (const listed of got.json) {
    const issue = ISSUE_OF_BRANCH(listed.head?.ref);
    if (issue && listed.draft && app && DAY_HOURS && waitsOnFlow(listed.body) && !checkStops(listed.body)) {
      // It waited only on the old flow, which sent each good fix to a person: its day starts now.
      const notes = await call('GET', undefined, `?notes=${issue}`).catch(() => null);
      const at = dayEnd();
      if (dayStep(at, notes).act !== 'watch' || !(await markReady(listed.node_id, app))) continue;
      await github('PATCH', `/pulls/${listed.number}`, { body: startedBody(listed.body, at) });
      await relabel(listed.number, true);
      record(issue, listed.number, 'merge', null, `It merges by itself after ${saidWhen(at)} when nobody stops it.`);
      console.log(`PR ${listed.number} (${issue}) waited only on the flow; it merges after ${at} when nobody stops it`);
      continue;
    }
    const at = dayOf(listed.body);
    if (!issue || listed.draft || !(at || String(listed.body ?? '').includes(MERGE_MARK))) continue;
    const full = await github('GET', `/pulls/${listed.number}`);
    const p = full.status === 200 ? full.json : listed;
    if (at) {
      const day = dayStep(at, await call('GET', undefined, `?notes=${issue}`).catch(() => null));
      // The daily check found something, and GitHub did not make it a draft (stopFound): the next run tries again.
      if (day.act === 'hold' || (day.act === 'merge' && checkStops(p.body))) continue;
      if (day.act === 'stop') {
        if (!(await toWaiting(p, day.why))) {
          console.log(`::warning::PR ${p.number}: GitHub did not make it a draft`);
          continue;
        }
        record(issue, p.number, 'waits', day.reason, day.why);
        answers.push(...day.ids.map((id) => ({ id, result: 'answered', answer: 'Stopped. The repair stays as it is and waits for your yes.', pr: p.number })));
        console.log(`PR ${p.number} (${issue}) is stopped in its day`);
        continue;
      }
      if (day.act === 'merge' && p.mergeable_state !== 'dirty') {
        if (!autoMergeAs(p.number, app)) {
          console.log(`::warning::PR ${p.number}: its day is over, and auto-merge is not on; next run`);
          continue;
        }
        await github('PATCH', `/pulls/${p.number}`, { body: overBody(p.body) });
        record(issue, p.number, 'merge', null, `Nobody stopped it for ${DAY_HOURS} hours. It merges when its checks pass.`);
        console.log(`PR ${p.number} (${issue}): its day is over; it merges when its checks pass`);
        continue;
      }
    }
    // A developer claimed the issue after the fix was opened: it stops merging by itself and waits for them.
    // One a developer said to merge goes on: the claim never undoes their own "merge it" (claimStops).
    // An answer that does not come leaves the pull request as it is until the next run.
    const notes = await call('GET', undefined, `?notes=${issue}`).catch(() => null);
    if (claimStops(p.body, notes?.claimed)) {
      const why = CLAIMED_WHY;
      if (!(await toWaiting(p, why))) {
        console.log(`::warning::PR ${p.number}: GitHub did not make it a draft`);
        continue;
      }
      record(issue, p.number, 'waits', 'claimed', why);
      console.log(`PR ${p.number} (${issue}) waits for the developer who claimed the issue`);
      continue;
    }
    const runs = await github('GET', `/commits/${p.head.sha}/check-runs?check_name=gate&per_page=20`);
    const gateRuns = runs.status === 200 ? runs.json.check_runs : [];
    const checks = await github('GET', `/actions/workflows/guardrails.yml/runs?head_sha=${p.head.sha}&per_page=10`);
    const checking = checks.status === 200 && (checks.json.workflow_runs ?? []).some((r) => r.status !== 'completed');
    const tries = triesOf(p.body);
    // Only the App can merge main in so that the checks start, so without its token a rerun comes first.
    const behind = Boolean(app) && await behindMain(p.head.sha);
    // In its day no merge is late: only a failed check or a conflict is trouble, and Claude repairs it before the end.
    const step = nextStep({ runs: gateRuns, checking, mergeable: p.mergeable_state ?? null, behind, autoMerge: Boolean(at || p.auto_merge), tries: at ? { ...tries, at: null } : tries, createdAt: at ? null : p.created_at, team });
    if (!step) continue;
    if (step.act === 'fix' && planFull) {
      console.log(`PR ${p.number} (${issue}): the agent team's Claude plan is full; it waits for the plan`);
      continue;
    }
    if (step.act === 'fix' && repairs.length >= REPAIR_MAX) {
      console.log(`PR ${p.number} (${issue}): the fix team has no room this run; next run`);
      continue;
    }
    if (step.act === 'waits') {
      if (!(await toWaiting(p, step.why))) {
        console.log(`::warning::PR ${p.number}: GitHub did not make it a draft`);
        continue;
      }
      record(issue, p.number, 'waits', 'stalled', step.why);
      console.log(`PR ${p.number} (${issue}) waits for a developer: ${step.why}`);
      continue;
    }
    const newest = [...gateRuns].sort((x, y) => String(y.started_at ?? '').localeCompare(String(x.started_at ?? '')))[0];
    if (step.act === 'rerun') {
      const run = await runOf(newest);
      const again = run ? await github('POST', `/actions/runs/${run.id}/rerun-failed-jobs`) : { status: 0 };
      if (again.status !== 201) console.log(`::warning::PR ${p.number}: GitHub did not run the failed jobs again (${again.status})`);
    } else if (step.act === 'update') {
      // Main merged into the branch by the App, so the checks start; GitHub says 422 when there is nothing new on main.
      const upd = app ? await github('PUT', `/pulls/${p.number}/update-branch`, { expected_head_sha: p.head.sha }, app) : { status: 0 };
      if (![202, 422].includes(upd.status)) console.log(`::warning::PR ${p.number}: GitHub did not merge main into the branch (${upd.status})`);
      if (!at && !autoMergeAs(p.number, app)) console.log(`::warning::PR ${p.number}: auto-merge is not on again`);
    } else {
      const failures = p.mergeable_state === 'dirty' ? [] : await failuresOf(await runOf(newest));
      mkdirSync(repairDir, { recursive: true });
      writeFileSync(join(repairDir, `${issue}.json`), JSON.stringify({ issue, pr: p.number, why: step.why, failures }, null, 2));
      repairs.push(issue);
    }
    await github('PATCH', `/pulls/${p.number}`, { body: withTry(p.body, { count: step.count, last: step.act, at: new Date().toISOString() }) });
    console.log(`PR ${p.number} (${issue}): try ${step.count} of ${MERGE_TRIES}, ${step.act}: ${step.why}`);
  }
  // Then its faults and simpler ways go back to the fix team, in the room that is left.
  const found = await handFound(got.json, { room: REPAIR_MAX - repairs.length, can: team && !planFull, repairDir, notesOf: (issue) => call('GET', undefined, `?notes=${issue}`) })
    .catch((e) => (console.log(`::warning::the daily check's findings were not given back (${String(e instanceof Error ? e.message : e).slice(0, 160)})`), { repairs: [], fixes: [] }));
  repairs.push(...found.repairs);
  fixes.push(...found.fixes);
  output({ repairs: JSON.stringify(repairs) });
  if (fixes.length) await call('POST', { sha: git('rev-parse', 'HEAD').trim(), runUrl: runUrl(process.env), looked: [], grew: [], notes: answers, fixes });
  else console.log('no pull request of the team waits for a developer now');
}

// ---- how the manager's run ended -------------------------------------------------------------------

/**
 * How a Claude run ended, from the action's execution file (an array of messages): its end, its turns, the
 * names of the tools it was refused, and how many workers it started in the background and in the
 * foreground. Only names and numbers: never what Claude or people wrote, since the log is public.
 */
export function runEnd(messages, fixWritten) {
  const all = Array.isArray(messages) ? messages : [];
  const r = all.filter((m) => m && m.type === 'result').pop() || {};
  const names = [...new Set((r.permission_denials || []).map((d) => String(d.tool_name || '').replace(/[^A-Za-z_]/g, '').slice(0, 40)))];
  const ok = (v) => (typeof v === 'string' && /^[a-z_]{1,40}$/.test(v) ? v : 'unknown');
  let background = 0, foreground = 0;
  for (const m of all) {
    const content = m && m.type === 'assistant' && m.message && Array.isArray(m.message.content) ? m.message.content : [];
    for (const c of content) {
      if (!c || c.type !== 'tool_use' || !['Agent', 'Task'].includes(c.name)) continue;
      // A worker runs in the background unless the call says otherwise (Claude Code's default).
      if (c.input && c.input.run_in_background === false) foreground++;
      else background++;
    }
  }
  const fix = fixWritten ? 'written' : 'missing';
  return {
    fix,
    line: `end: ${ok(r.subtype)}; turns: ${Number(r.num_turns) || 0}; refused: ${(r.permission_denials || []).length} (${names.join(', ') || 'none'}); workers: ${foreground} waited for, ${background} in the background; fix.json: ${fix}`
  };
}

function runEndStep(out, fixPath) {
  let messages = [];
  try { messages = JSON.parse(readFileSync(out, 'utf8')); } catch { /* no execution file: the run did not start */ }
  const e = runEnd(messages, existsSync(fixPath));
  console.error(e.line);
  console.log(`fix=${e.fix}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, dir, to] = process.argv.slice(2);
  const commands = { 'review-needed': reviewNeededStep, 'vet-out': vetOut, pictures: () => picturesStep(dir, to ?? '.'), 'run-end': () => runEndStep(dir, to ?? '.user-issues/fix.json'), follow };
  if (!Object.hasOwn(commands, command) || (command !== 'follow' && !dir)) {
    console.error(`usage: node scripts/agent-team.mjs <${Object.keys(commands).join('|')}> [dir]`);
    process.exit(2);
  }
  // No top-level await: `follow` imports user-issues.mjs, which imports this
  // file. A module still in its top-level await never finishes loading, so
  // that import would wait for itself, and Node exits with code 13.
  Promise.resolve()
    .then(() => commands[command](dir))
    .catch((e) => {
      console.error(`::error::${e instanceof Error ? e.message : e}`);
      process.exit(1);
    });
}
