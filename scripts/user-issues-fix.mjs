// Draft fixes and an admin's instructions: what a fix may change, what Claude's fix.json says, the words on
// the pull request and the issue, and which issues Claude takes first (scripts/user-issues.mjs fix-context,
// fix-patch, fix-paths and fix-open run them). Plain Node with no packages, as every file the watch copies
// before Claude runs.
import { createHash } from 'node:crypto';
import { ask as askGate, LOGS_URL, parseArgs as readArgs, post as postGate } from './prod-read.mjs';
import { EMAIL, ISSUE_PREFIX, LESSON_MAX, PLAN_TEXT } from './watch-model.mjs';
import { FLOW, limit } from './flow.mjs';
import { dayOf, decisionLines, planNext, readsOf, REPAIR_MAX, saidWhen, TRIES, verdictOf } from './agent-team.mjs';
import { claudeTakes, cut, isObj, ISSUE_ID, LIMITS, lines, linesOf, redact, text, WATCH_SAW, whoFacts } from './user-issues-text.mjs';
import { SYNC_STATUSES } from './user-issues-linear.mjs';
import { othersOf } from './user-issues-others.mjs';

/** The steps to the screen of a display fix, as the manager writes them beside fix.json (never part of the change). */
export const PICTURE_SPEC = 'picture.spec.ts';

// ---- draft fixes (decisions.md 202, amended) ----------------------------------------------------
//
// Each new issue gets a draft pull request with Claude's fix, written in three jobs that trust
// each other less as they go (.github/workflows/user-issues.yml): Claude edits a checkout with
// no key and no shell; a job with no key applies the patch and runs the checks; a job that runs
// nothing of the patch pushes it and opens the pull request. Its checks run when a person marks
// it Ready for review, since what people wrote shaped the code.

/** At most this many issues get a fix in one run, the most at each start of the flow's stage `fix`; the rest wait. */
export const FIX_MAX = limit('fix', 'max');
/**
 * The watch's own scripts: every file the workflow copies before Claude runs (.github/workflows/user-issues.yml),
 * so the steps after Claude run trusted copies, and their types. A self-merging fix must never change them.
 * scripts/userIssues.test.ts holds every copied file to it.
 */
export const WATCH_SCRIPTS = /^scripts\/(user-issues(-[a-z]+)?|flow(-code)?|agent-team|agent-research|research-(team|run|topics|prompts|codemap|twins)|linear-sync|linear-client|issues-door|gh|tutorial-review(-[a-z]+)?|watch-model|chosen-steps|card-words|card-reader|prod-read|prod-read-relay|waiting-fixes|agent-sandbox|agent-web|fix-team|agent-phones?|agent-linear|phone-(change|seen)|repo-rules|claude-usage|claude-plan|nightly-report|film-still)\.(mjs|d\.mts)$/;
/**
 * What a draft fix may never change: how the repository builds, tests and deploys, its packages,
 * its secrets, its agents' instructions, and the watch itself; nor may it add a picture or a recording.
 */
export const FIX_REFUSED = [
  /^\.github\//, /^\.githooks\//, /(^|\/)\.env/, /(^|\/)package(-lock)?\.json$/, /(^|\/)\.npmrc$/,
  /^\.(agents|claude|hermes)\//, /^(AGENTS|CLAUDE)\.md$/, WATCH_SCRIPTS, /^scripts\/flow\.json$/, /^\.user-issues\//,
  /(^|\/)\.git(\/|$)/,
  // No pictures or recordings: a screenshot or voice note a person sent must never reach this public repository.
  /\.(jpe?g|png|webp|gif|heic|m4a|wav|mp3|mp4|mov)$/i
];
/**
 * The empty files Claude Code's own command sandbox leaves where it keeps commands from writing a file that is not
 * there (.env files, .npmrc, lockfiles, .gitmodules). agent-sandbox.mjs removes those at the top of the folder after
 * a session; this catches any left in another folder. Only an empty new file of one of these names is such a file.
 */
export const SANDBOX_STUB = /^(\.env(\..+)?|\.gitmodules|\.gitconfig|\.npmrc|\.yarnrc|\.yarnrc\.yml|bunfig\.toml|pnpm-lock\.yaml|yarn\.lock|\.bashrc|\.bash_profile|\.zshrc|\.zprofile|\.profile|\.ripgreprc|\.mcp\.json)$/;

/**
 * Of what Claude changed ({ path, status: A, M, D..., size }), the parts the patch leaves out, so a stray file never
 * costs the whole fix (LAN-385, 2026-12-14: an empty .env.development the sandbox left made the job refuse a good
 * fix). `stubs`: the sandbox's empty files, left out with no word. `refused`: a change to a path a fix may never
 * change (FIX_REFUSED); it never lands, the rest of the fix goes on, and the card says what was left out. A path
 * that is odd (absolute, `..`, a control character) is not here: fixRefusal still refuses the whole fix for it.
 */
export function partsLeftOut(changes) {
  const stubs = [];
  const refused = [];
  for (const c of Array.isArray(changes) ? changes : []) {
    const path = String(c?.path ?? '');
    if (!path || path.startsWith('/') || /["\\\x00-\x1f]/.test(path) || path.split('/').includes('..')) continue;
    if (c.status === 'A' && c.size === 0 && SANDBOX_STUB.test(path.split('/').pop() ?? '')) stubs.push(path);
    else if (FIX_REFUSED.some((r) => r.test(path))) refused.push(path);
  }
  return { stubs, refused };
}

/** The card's words for the parts left out: by the kind of file, never its path (docs/card-words.md). */
export function leftOutSaid(refused) {
  if (!refused.length) return '';
  const kinds = [...new Set(refused.map(fileKind))];
  return `The system kept Claude's fix but left out ${refused.length > 1 ? 'some changes' : 'one change'}. ${kinds.map((k) => `Claude changed ${k}.`).join(' ')} Claude may not change such files.`;
}

export const FIX_LIMITS = { files: 30, bytes: 300_000, summary: 3000, tests: 1000, noFix: 1000, answer: 1000, offer: 300 };
/** The checks the job with no key ran, as it may say them; anything else is "not run". */
const CHECK_RESULTS = ['passed', 'failed', 'none'];
export const REPO = 'genesis-ai-dev/langquest-next';
export const FIX_BOT = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' };

/** The branch a draft fix goes on, and the issue of such a branch (null for any other). */
export const fixBranch = (issue) => `user-issue/${issue.toLowerCase()}`;
export const ISSUE_OF_BRANCH = (ref) => {
  const id = /^user-issue\/([a-z]{1,10}-[0-9]{1,7})$/.exec(String(ref ?? ''))?.[1]?.toUpperCase() ?? '';
  return ISSUE_ID.test(id) ? id : null;
};

// pathsOf and oldPathsOf are tutorial-review.mjs's, whose fix jobs read patches the same way.

/** Why a draft fix may not go on, or null: a path it may never change, or too much to review. */
export function fixRefusal(paths, bytes) {
  if (!paths.length) return 'it changes nothing';
  const odd = (p) => p.startsWith('/') || /["\\\x00-\x1f]/.test(p) || p.split('/').includes('..');
  const bad = paths.find((p) => odd(p) || FIX_REFUSED.some((r) => r.test(p)));
  if (bad !== undefined) return `it changes ${bad}, which a draft fix may not`;
  if (paths.length > FIX_LIMITS.files) return `it changes ${paths.length} files, more than ${FIX_LIMITS.files}`;
  if (bytes > FIX_LIMITS.bytes) return `it is ${Math.round(bytes / 1000)} KB, more than ${FIX_LIMITS.bytes / 1000}`;
  return null;
}

/**
 * What the card says when the workflow did not keep the fix Claude wrote, for a person who did not watch the run
 * (docs/card-words.md; Caleb Koster, 2026-12-14: "what sandbox? ... Why is the throwing out of empty files removing
 * the fix?"). It says that a fix was written, that no pull request came of it, why in a person's words, and what
 * happens next. The workflow's own words (`refused the draft fix: ...`) stay in the run's log.
 */
export function refusalSaid(reason, again = false) {
  const r = String(reason ?? '').replace(/^refused the draft fix: /, '').trim();
  const file = /^it changes (\S+), which a draft fix may not$/.exec(r)?.[1];
  const why = file
    ? `The fix also changed ${fileKind(file)}. Claude may not change such a file, so the system did not keep any part of the fix.`
    : /^it changes nothing$/.test(r) ? 'The fix changed no file.'
    : /^it changes \d+ files/.test(r) ? `The fix changed too many files for one fix (${r.replace(/^it changes /, '')}).`
    : /^it is \d+ KB/.test(r) ? `The fix was too big for one fix (${r.replace(/^it is /, '')}).`
    : 'The system did not keep the fix.';
  const next = again ? 'Claude now writes the fix again by itself, with this reason, in the next 15 minutes.' : 'Send a new message on this card to make Claude write the fix again.';
  return `Claude wrote a fix, but no pull request was made. ${why} ${next}`;
}

/**
 * The card's words for a try whose work the workflow lost after Claude wrote it: the fix job stopped before it saved
 * the change, or a later step could not save it on GitHub (LAN-385, 2026-12-14: lost three times, and the card said
 * "a person must decide" and "Claude wrote no answer"). It was not Claude's mistake, and nobody must act.
 */
export function lostSaid(again) {
  return `Claude worked on the fix, but the system lost Claude's work. No pull request was made. Claude did nothing wrong. ${again ? 'Claude now writes the fix again by itself, in the next 15 minutes.' : `Claude tried ${TRIES} times. Send a new message on this card to make Claude try again.`}`;
}

/** The next step of a try whose work the workflow lost (lostSaid): Claude writes the fix again, up to TRIES tries. */
export function lostAgainOf(tryNo = 1) {
  if (tryNo >= TRIES) return null;
  return {
    do: `Claude writes the fix again (try ${tryNo + 1} of ${TRIES}): the workflow lost the last fix before it made a pull request.`,
    steps: 'Write the same change again. The last try was not wrong: a step of the workflow failed after it.',
    inHours: 0.25, probeAt: null, reads: []
  };
}

/** The fix job's result when it stopped before it saved Claude's change (fixLost): it says so, and names the instructions it took. */
export const LOST_NOFIX = 'The fix job stopped before it saved Claude\'s change.';

/**
 * The fix job's result when the Claude plan refused the manager before it did any work (scripts/claude-usage.mjs
 * refusedOf): the plan filled between the watch's gate and the manager's start. It is not a try of the issue: the
 * issue keeps its try number and the instruction stays unanswered, and the watch hands both back when the plan has
 * room (docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md). The instruction was taken once by
 * then, which is one of its two takes (ops._user_issue_note_tries); the gate keeps that to these few minutes.
 */
export const NO_START_NOFIX = 'Claude could not start: its plan is used up.';
/** The card's words for such a run. */
export const NO_START_SAID = 'Claude could not start, because its plan is used up. Nothing was done and nothing is lost. Claude starts on it by itself when the plan starts again.';
/** Its next step: the same try again (fixTryOf reads the number back), as soon as the watch may hand it out. */
export function noStartAgainOf(tryNo = 1) {
  return {
    do: `Claude writes the fix again (try ${Math.max(1, Math.min(tryNo, TRIES))} of ${TRIES}): its plan was used up before it could start.`,
    steps: 'Start from the beginning: the last run did no work.',
    inHours: 0.25, probeAt: null, reads: []
  };
}

/**
 * The next step of a fix the workflow did not keep (fixPaths refused it): the watch hands the issue back at its next
 * run, and the manager writes the fix again with the reason, up to TRIES tries, as for a check that failed (retryOf).
 * Before, a refused fix waited for an admin's new message (LAN-385, 2026-12-14). Null after the TRIES-th try.
 */
export function refusedAgainOf(reason, tryNo = 1) {
  if (tryNo >= TRIES) return null;
  const r = String(reason ?? '').replace(/^refused the draft fix: /, '').trim().slice(0, 300);
  return {
    do: `Claude writes the fix again (try ${tryNo + 1} of ${TRIES}): the workflow did not keep the last fix, because ${r}.`,
    steps: 'Change only the files that a fix may change, and keep the fix small. Do not add or change files that the fix does not need.',
    inHours: 0.25, probeAt: null, reads: []
  };
}

/** A file a fix may not change, by what it does for a person: the card names no file (docs/card-words.md). */
function fileKind(file) {
  const name = file.split('/').pop() ?? '';
  if (/^\.env/.test(name)) return 'a settings file of the app';
  if (file.startsWith('.github/')) return 'a file of the automatic jobs on GitHub';
  if (/^(package\.json|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|\.npmrc)$/.test(name)) return 'the list of packages that the app uses';
  if (/^(\.agents|\.claude|\.hermes)\//.test(file) || /^(AGENTS|CLAUDE)\.md$/.test(file)) return 'the instructions for Claude';
  if (WATCH_SCRIPTS.test(file)) return 'the programs of Claude\'s own fix team';
  if (/\.(jpe?g|png|webp|gif|heic|m4a|wav|mp3|mp4|mov)$/i.test(file)) return 'a picture or a recording';
  return 'a file that controls how the app is built, tested or released';
}

/** At most this many changes to an issue in Linear from one instruction, and their words' lengths. */
export const LINEAR_CHANGES = { max: 5, comment: 1000, title: 120, status: 40 };

/**
 * The changes to the issue in Linear that the issue manager chose from an admin's instruction (`linear` in
 * fix.json): its status by the team's name for it, its priority (0 none, 1 urgent, 2 high, 3 medium, 4 low),
 * its title, a comment, or the issue it duplicates. Claude reads what the admin meant; no list of words
 * decides it. Only these kinds, on this issue only, and fixOpen makes them only in a run with an admin's
 * instruction. Anything else is dropped.
 */
export function linearChanges(raw) {
  const out = [];
  for (const c of Array.isArray(raw) ? raw : []) {
    if (!isObj(c)) continue;
    if (typeof c.status === 'string' && c.status.trim()) {
      // The deploy's statuses belong to linear-sync.mjs, which sets them from what shipped.
      if (!SYNC_STATUSES.includes(c.status.trim().toLowerCase())) out.push({ status: cut(c.status.trim(), LINEAR_CHANGES.status) });
    }
    else if (Number.isInteger(c.priority) && c.priority >= 0 && c.priority <= 4) out.push({ priority: c.priority });
    else if (typeof c.title === 'string' && c.title.trim()) out.push({ title: cut(redact(c.title.trim()), LINEAR_CHANGES.title) });
    else if (typeof c.comment === 'string' && c.comment.trim()) out.push({ comment: cut(redact(lines(c.comment)), LINEAR_CHANGES.comment) });
    else if (typeof c.duplicateOf === 'string' && ISSUE_ID.test(c.duplicateOf)) out.push({ duplicateOf: c.duplicateOf });
  }
  return out.slice(0, LINEAR_CHANGES.max);
}

/** The picture of a simulated phone that the manager names: a path in the folder of a check, or null (phone-seen.mjs reads it). */
const phonePath = (v) => (typeof v === 'string' && v.length < 400 && !/[\0-\x1f]/.test(v) ? v : null);

/**
 * fix.json as Claude wrote it: what the change does and how it is tested, or why there is no
 * fix. It goes into a public pull request, so addresses are taken out.
 */
export function checkFix(raw) {
  const o = isObj(raw) ? raw : {};
  const noFix = cut(text(o.noFix), FIX_LIMITS.noFix);
  const summary = cut(text(o.summary), FIX_LIMITS.summary);
  // The manager's verdict and reasoning (scripts/agent-team.mjs verdictOf), addresses out.
  const v = verdictOf(o);
  const next = v.next ? { ...v.next, do: redact(v.next.do), steps: redact(v.next.steps) } : null;
  const team = { verdict: v.verdict, cause: redact(v.cause), proof: redact(v.proof), why: redact(v.why), twins: redact(v.twins), display: v.display, looks: v.looks, askFirst: v.askFirst, next };
  // `ended`: the manager wrote no fix.json, or one that does not read (fixPatch), so it gave no verdict (ENDED).
  // `linear`: the changes to the issue in Linear that Claude chose from an admin's instruction (linearChanges).
  const linear = linearChanges(o.linear);
  return { summary, tests: cut(text(o.tests), FIX_LIMITS.tests), noFix: noFix || (summary ? '' : 'Claude wrote no summary of a change.'), answer: cut(lines(text(o.answer)), FIX_LIMITS.answer), linear, ...team, card: cardOf(o.card), lesson: lessonOf(o.lesson), offer: offerOf(o.offer), closeDraft: o.closeDraft === true, others: othersOf(o.others), onPhone: v.onPhone, noPhone: redact(v.noPhone), phonePicture: phonePath(o.phonePicture), phoneBefore: phonePath(o.phoneBefore), ended: o.ended === true };
}

/**
 * A change Claude's answer found and did not make (`offer` in fix.json; 2026-12-14): one line, addresses out, cut
 * to FIX_LIMITS.offer. The card shows "Make this change" under the answer; the admin's tap sends it back as an
 * instruction (docs/decisions/2026-12-14-claude-chooses-the-steps-for-each-message.md).
 */
export function offerOf(raw) {
  const one = redact(text(raw)).replace(/\s+/g, ' ').trim();
  return one ? cut(one, FIX_LIMITS.offer).replace(/@/g, ' at ') : null;
}

/**
 * What the workflow adds to Claude's answer when an admin's message asks to take the draft fix back (`closeDraft` in
 * fix.json; 2026-12-22, LAN-539: the offer was to undo the draft's change, and an empty change leaves the draft as it
 * is). `pr`: the open draft fix; `closed`: whether GitHub closed it.
 */
export function closedSaid(pr, closed) {
  if (!pr) return 'There is no open draft fix to close.';
  return closed ? `I closed the draft fix, pull request ${pr}. Nothing in the app changed.` : `GitHub did not close the draft fix, pull request ${pr}. The draft fix is still open.`;
}

/**
 * The one general rule the manager learned from an admin's instruction (`lesson` in fix.json; 2026-12-04): one
 * line, addresses out, cut to LESSON_MAX. Kept only in a run with an instruction (fixOpen), for later runs.
 */
export function lessonOf(raw) {
  const one = redact(text(raw)).replace(/\s+/g, ' ').trim();
  return one ? cut(one, LESSON_MAX) : null;
}

/** How many of each the manager starts with (migration 20261204180000 ops_agent_choices holds the same). */
export const CHOICES = { lessons: 40, answers: 12, handled: 12 };

/**
 * How the admins decide, for issue.json `choices` (docs/decisions/2026-12-04-the-agent-team-learns-from-the-admins-answers.md):
 * the rules the manager learned from their answers, their last instructions on any issue with Claude's answers,
 * and the issues they closed on the dashboard with what the team had said. Words redacted. Null when there are none.
 */
export function choicesOf(raw) {
  const o = isObj(raw) ? raw : {};
  const list = (v, n) => (Array.isArray(v) ? v.filter(isObj).slice(0, n) : []);
  const word = (v, max) => cut(redact(text(v)).replace(/\s+/g, ' ').trim(), max) || null;
  const lessons = list(o.lessons, CHOICES.lessons).map((l) => ({ rule: word(l.text, LESSON_MAX), issue: ISSUE_ID.test(text(l.issue)) ? l.issue : null })).filter((l) => l.rule);
  const answers = list(o.answers, CHOICES.answers).map((a) => ({ issue: ISSUE_ID.test(text(a.issue)) ? a.issue : null, at: text(a.at) || null, admin: word(a.text, 600), claude: word(a.answer, 600) })).filter((a) => a.admin);
  const handled = list(o.handled, CHOICES.handled).filter((h) => ISSUE_ID.test(text(h.issue)))
    .map((h) => ({ issue: h.issue, at: text(h.at) || null, closedAs: text(h.closed).replace(/^state:/, '') || null, teamSaid: [text(h.verdict), text(h.reason)].filter(Boolean).join(', ') || null }));
  return lessons.length || answers.length || handled.length ? { lessons, answers, handled } : null;
}

/**
 * The issue's card as the manager writes it once it knows the cause (`card` in fix.json; 2026-12-04, LAN-381):
 * a title and the four lines in the order of a report (who saw what and where, what is wrong, the cause, the fix),
 * each cut to its limit, addresses out. It replaces the card the watch wrote before anyone read the code, on the
 * dashboard and in Linear. Null when the manager wrote none, or one without what is wrong and what fixes it.
 */
export function cardOf(raw) {
  if (!isObj(raw)) return null;
  const also = cut(redact(text(raw.also)).replace(/\s+/g, ' ').trim(), LIMITS.line) || null;
  // How Claude knows the fix works, in plain words (2026-12-15, LAN-378): the card's "Fix · proven" line.
  const proven = cut(redact(text(raw.proven)).replace(/\s+/g, ' ').trim(), LIMITS.line) || null;
  // How Claude proved the cause (2026-12-15, LAN-322): the card says "Cause · proven" only with it.
  const causeProof = cut(redact(text(raw.causeProof)).replace(/\s+/g, ' ').trim(), LIMITS.line) || null;
  // What the fix's test does not prove (LAN-378): the card says "Fix · not proven" with it.
  const notProven = cut(redact(text(raw.notProven)).replace(/\s+/g, ' ').trim(), LIMITS.line) || null;
  // What each picture shows, in one sentence, beside it on the card (Caleb Koster, 2026-12-21, on LAN-295: "This is
  // what users see in the videos now... this is what they should see since the UI was changed on ___").
  const beforeSays = cut(redact(text(raw.beforeSays)).replace(/\s+/g, ' ').trim(), LIMITS.line) || null;
  const afterSays = cut(redact(text(raw.afterSays)).replace(/\s+/g, ' ').trim(), LIMITS.line) || null;
  const card = { title: cut(redact(text(raw.title)).replace(/\s+/g, ' ').trim(), LIMITS.title - ISSUE_PREFIX.length) || null, ...linesOf(raw), ...(causeProof ? { causeProof } : {}), ...(proven ? { proven } : {}), ...(notProven ? { notProven } : {}), ...(also ? { also } : {}),
    ...(beforeSays ? { beforeSays } : {}), ...(afterSays ? { afterSays } : {}) };
  return card.problem && card.solution ? card : null;
}

/** The card as the top of the issue's description in Linear: the same four lines, each under its name. */
export function cardText(card) {
  return [['Who and where', card.context], ['What is wrong', card.problem], [card.causeProof ? 'The cause (proven)' : 'The cause (not proven yet)', card.known], ['How Claude proved the cause', card.causeProof],
    ['Also found', card.also], ['The fix', card.solution], ['How Claude knows the fix works', card.proven], ['What the test does not prove', card.notProven]]
    .filter(([, v]) => v).map(([k, v]) => `**${k}:** ${v}`).join('\n\n');
}

/**
 * The changes that put the manager's card on an issue the watch filed: the title, and the card in place of the
 * summary the watch wrote above its facts (`top`; the job reads the facts with people's words hidden, so it never
 * sends them back). An issue a person filed keeps the person's words (null).
 */
export function cardInLinear(issue, card) {
  const d = String(issue?.description ?? '');
  const at = d.indexOf(WATCH_SAW);
  if (!card || at < 0 || !String(issue?.title ?? '').startsWith(ISSUE_PREFIX)) return null;
  const out = { top: cardText(card) };
  if (card.title && `${ISSUE_PREFIX}${card.title}` !== issue.title) out.title = `${ISSUE_PREFIX}${card.title}`;
  return out.top === d.slice(0, at).trimEnd() && !out.title ? null : out;
}

/** check.json from the job with no key: only its fixed words, since the patch's own code ran there. */
export function checkResults(raw) {
  const o = isObj(raw) ? raw : {};
  const one = (v) => (CHECK_RESULTS.includes(v) ? v : 'not run');
  return { typecheck: one(o.typecheck), tests: one(o.tests) };
}

const said = (r, what) => ({ passed: `${what} passed`, failed: `${what} **failed**`, none: `no ${what} near the change`, 'not run': `${what} did not run` })[r];

/**
 * The pull request's body: what happens to it and why (the gate's words), then Claude's words about
 * the code and the team's reasoning, never what people wrote (they stay in Linear).
 */
export function fixBody(issue, fix, checks, run, team = null) {
  const merge = team?.decision?.merge === true || team?.decision?.day === true;
  return [
    ...(team?.decision ? [...decisionLines(team.decision), ''] : []),
    `A ${merge ? 'fix' : 'draft fix'} for [${issue.identifier}](${issue.url}), written by Claude for the watch for user issues (docs/agent-team.md, decisions.md 202). What people reported is on the issue in Linear.`,
    '',
    fix.summary,
    ...(fix.cause ? ['', `**Cause:** ${fix.cause}`] : []),
    ...(fix.proof ? ['', `**Proof:** ${fix.proof}`] : []),
    ...(fix.tests ? ['', `**Tests:** ${fix.tests}`] : []),
    ...(fix.twins ? ['', `**The same mistake in other places:** ${fix.twins}`] : []),
    ...(team?.phone?.seen ? ['', `**On a simulated phone:** ${team.phone.seen.phones.join(' and ')} showed the fix${team.phone.seen.run ? ` ([run](${team.phone.seen.run}))` : ''}.`]
      : fix.noPhone ? ['', `**No simulated phone can show it:** ${fix.noPhone}`] : []),
    '',
    `**In the workflow:** ${said(checks.typecheck, 'typecheck')}; ${said(checks.tests, 'tests')} ([run](${run})).`,
    ...(team?.vet ? ['', `**The reviewer** (a second Claude that read only this change): ${team.vet.why}`] : []),
    ...(merge ? [] : ['', 'CI runs when a person marks this pull request Ready for review. Read the change first: it was written from what people reported.'])
  ].join('\n');
}

/** What the issue is told: the fix, its checks and what happens next; or why there is none. */
export function fixComment(pr, checks, decision = null) {
  const alone = decision?.merge || decision?.day;
  const next = decision?.day ? `It merges by itself after ${saidWhen(decision.at)}, when its checks pass and nobody stops it (docs/agent-team.md). To stop it, tap Stop it on the ops dashboard.`
    : decision?.merge ? 'It merges without a person when its checks pass (docs/agent-team.md). To stop it, make the pull request a draft.'
    : `${decision?.why ? `It waits for a developer. ${decision.why} ` : ''}Review it, then mark it Ready for review on GitHub to run CI and merge it.`;
  return [`**Claude wrote a ${alone ? 'fix' : 'draft fix'}:** [PR ${pr.number}](${pr.url}).`, '', `${said(checks.typecheck, 'Typecheck')}; ${said(checks.tests, 'tests')}.`, '', next].join('\n');
}
export function noFixComment(reason, run, next = null, now = Date.now()) {
  if (!next) return [`**Claude looked for a fix and wrote none.** ${reason}`, '', `The watch for user issues: ${run}`].join('\n');
  const at = new Date(now + next.inHours * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
  return [`**The cause is not proven yet. Claude goes on.** ${reason}`, '', `**Next (at about ${at} UTC):** ${next.do}`, ...(next.steps ? ['', `The plan: ${next.steps}`] : []), '', `The watch for user issues: ${run}`].join('\n');
}
/**
 * What the issue is told when the workflow did not keep Claude's fix (refusalSaid) or lost it (lostSaid): no
 * "the cause is not proven" (noFixComment), which was not true then. `next` null: Claude tried TRIES times.
 */
export function againComment(said, run, next = null, now = Date.now()) {
  if (!next) return [`**Claude's fix was not kept.** ${said}`, '', `The watch for user issues: ${run}`].join('\n');
  const at = new Date(now + next.inHours * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
  return [`**Claude's fix was not kept. Claude writes it again.** ${said}`, '', `**Next (at about ${at} UTC):** ${next.do}`, '', `The watch for user issues: ${run}`].join('\n');
}
/** What the issue is told when a new fix did not pass the gate and Claude writes it again (agent-team.mjs retryOf). */
export function retryComment(why, run, next, checks, now = Date.now()) {
  const at = new Date(now + next.inHours * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
  return [`**Claude's fix did not pass its checks yet. Claude writes it again.** ${why}`, '', `${said(checks.typecheck, 'Typecheck')}; ${said(checks.tests, 'tests')}.`, '', `**Next (at about ${at} UTC):** ${next.do}`, '', `The watch for user issues: ${run}`].join('\n');
}
export function branchComment(branch, run) {
  return [`**Claude wrote a draft fix**, on the branch \`${branch}\`, but GitHub did not let the workflow open its pull request.`, '', `[Open it](https://github.com/${REPO}/compare/main...${branch}?expand=1) as a draft, or turn on Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests" (\`npm run github:rules -- --apply\`).`, '', `The watch for user issues: ${run}`].join('\n');
}

/**
 * What Claude does next when it wrote a fix and GitHub did not let the workflow open its pull request: a new
 * try, whose fix takes the branch's place, and the workflow tries to open the pull request again.
 */
export const OPEN_AGAIN = { do: 'Claude tries again, and the workflow tries again to open the pull request of its fix.', steps: '', inHours: 6, probeAt: null, reads: [] };

/** Why a fix has no pull request: GitHub refused to open it (its answer), and when Claude tries again. */
export function refusedWhy(branch, status, message) {
  return `Claude wrote a fix, on the branch ${branch}. GitHub did not let the workflow open its pull request (${status}${message ? `: ${String(message).slice(0, 160)}` : ''}). Claude tries again in ${OPEN_AGAIN.inHours} hours.`;
}

export function updateComment(pr, checks, instructed = true, daily = false) {
  return [`**Claude changed the draft fix** ([PR ${pr.number}](${pr.url})) ${daily ? 'after the daily check of the fixes that wait' : instructed ? 'after an instruction from the ops dashboard' : 'in a new try'}.`, '', `${said(checks.typecheck, 'Typecheck')}; ${said(checks.tests, 'tests')}.`, '', 'Review it, then mark it Ready for review on GitHub to run CI and merge it.'].join('\n');
}

// ---- an admin's instructions (docs/decisions/2026-11-18-an-admin-tells-claude-what-to-do-with-a-user-issue.md) ----
//
// An issue's card on the ops dashboard has a box, "Tell Claude what to do". The watch hands what an
// admin wrote there to the same three jobs that write a draft fix: Claude starts from the draft fix
// the issue has, answers, and may change it. The answer goes back to the card through the Worker.

export const NOTE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The ids in a list of instructions' ids, as the script wrote them; anything else is left out. */
/**
 * The agent team's record of an issue's fix for the Worker (server/userIssues.ts FixRecord): the gate's
 * decision, and the reasoning in Claude's words, each cut to what the Worker takes.
 */
export function fixRecord(issue, { decision, reason = null, why = null, pr = null }, fix = {}, plan = {}, vet = null, pictures = null) {
  const word = (v, max) => cut(String(v ?? '').replace(/\s+/g, ' '), max).replace(EMAIL, '[address]') || null;
  return {
    // The screen without the change and, when there is a change, with it (base64 JPEG), as the picture job made them.
    ...(pictures?.before ? { before: pictures.before.toString('base64'), ...(pictures.after ? { after: pictures.after.toString('base64') } : {}) } : {}),
    issue, decision, reason, why: word(why, 600), pr, verdict: fix.ended ? null : fix.verdict ?? null, model: plan.model ?? null, effort: plan.effort ?? null,
    summary: word(fix.summary, 1000), cause: word(fix.cause, 600), proof: word(fix.proof, 400), review: word(vet?.why, 1000), twins: word(fix.twins, 1000),
    // The manager's card replaces the watch's first words on the dashboard (cardOf); a run with none keeps them.
    ...(fix.card && !fix.ended ? { card: fix.card } : {})
  };
}

/**
 * The pull requests of this repository that an issue's links in Linear name, as numbers, newest first, without
 * `skip` (the branch's own closed draft fix). Another pull request can fix an issue: on 2026-12-17 the manager proved
 * LAN-387's fix, merged as PR 975 while its draft fix (PR 942) was closed, and the card stayed "not proven".
 */
export function linkedPulls(urls, skip = null) {
  const re = new RegExp(`^https://github\\.com/${REPO.replace('/', '\\/')}/pull/(\\d+)(?:[/?#].*)?$`);
  const out = new Set();
  for (const u of urls ?? []) {
    const n = Number(re.exec(String(u ?? '').trim())?.[1]);
    if (n > 0 && n !== skip) out.add(n);
  }
  return [...out].sort((a, b) => b - a);
}

/**
 * The record of an answer that proved the cause or the fix and changed nothing: the draft fix that waits (`open`),
 * or the fix a person already merged (`merged`), with the manager's new card, so the card says what it proved.
 * Before, such an answer reached only the note: on 2026-12-16 the manager proved LAN-414's merged fix, and its
 * card still said "not proven". Null when the answer proved nothing (the card stays as it was).
 */
export function provedRecord(issue, { open = null, merged = null }, fix = {}, plan = {}, vet = null, pictures = null) {
  const card = fix?.card;
  if (fix?.ended || !card || !(card.causeProof || card.proven)) return null;
  if (merged) return fixRecord(issue, { decision: 'merge', why: `The fix is on main: pull request ${merged} merged.`, pr: merged }, fix, plan, vet, pictures);
  if (!open) return null;
  const reason = ['decision', 'not_a_bug'].includes(fix.verdict) ? fix.verdict : 'review';
  return fixRecord(issue, { decision: 'waits', reason, why: 'The draft fix did not change. It waits for a developer to read it.', pr: open }, fix, plan, vet, pictures);
}

/**
 * What the manager does next on an issue whose cause it did not prove yet, for the Worker (server/userIssues.ts
 * PlanRecord): `next: null` removes the plan, when the verdict is not `unconfirmed` and names no next step.
 * `probe` is what the manager's own test printed on main, in the local test world, its last PLAN_TEXT.probe characters (scripts/watch-model.mjs).
 */
export function planRecord(issue, fix, probe = '', reason = null) {
  // A record that waits because the cause is not proven (also when the manager's job failed) always has a next step.
  const next = planNext(reason === 'unconfirmed' ? { ...fix, verdict: 'unconfirmed' } : fix);
  if (!next) return { issue, next: null };
  const out = String(probe ?? '').replace(new RegExp(EMAIL.source, 'g'), '[address]').trim();
  const reads = readsOf(next.reads);
  return { issue, next: next.do, steps: next.steps || null, inHours: next.inHours, probe: out ? out.slice(-PLAN_TEXT.probe) : null, reads: reads.length ? reads : null };
}

/** The most rows of each read Claude gets in reads.json, and the longest a cell may be. */
export const READ_ROWS = 200;
export const READ_CELL = 500;

/**
 * Runs the reads the manager's last plan named, through the read gate, before Claude starts: this step holds the
 * job's OIDC token, which Claude's shell never gets (docs/production-reads.md, "The fix team's reads"). The gate
 * answers as agent_reader, read only. The answers go to Claude in <dir>/reads.json, never to the public job log,
 * which says only how many reads answered. `asker(read)` is the gate: a statement, or a log as `--logs <source>
 * name=value ...` (prod-read.mjs ask and post).
 */
export async function planReads(reads, asker = askRead) {
  const out = [];
  const cell = (v) => (typeof v === 'string' && v.length > READ_CELL ? v.slice(0, READ_CELL) + '…' : v);
  for (const sql of readsOf(reads)) {
    try {
      const a = await asker(sql);
      if (!a.ok) { out.push({ sql, error: cut(String(a.body?.error ?? `the gate answered ${a.status}`), 500) }); continue; }
      if (Array.isArray(a.body.lines)) {
        // A log: its newest lines.
        const lines = a.body.lines.slice(-READ_ROWS).map(cell);
        out.push({ sql, lines, cut: a.body.lines.length > READ_ROWS || a.body.truncated === true, login: a.body.login ?? null });
        continue;
      }
      const rows = (a.body.rows ?? []).slice(0, READ_ROWS).map((r) => r.map(cell));
      out.push({ sql, columns: a.body.columns ?? [], rows, cut: (a.body.rows ?? []).length > READ_ROWS || a.body.truncated === true, login: a.body.login ?? null });
    } catch (e) {
      out.push({ sql, error: cut(e instanceof Error ? e.message : String(e), 500) });
    }
  }
  return out;
}

/** One read of a plan through the gate: a statement, or a log (`--logs <source> name=value ...`). */
function askRead(read) {
  if (!read.startsWith('--logs ')) return askGate(read);
  return postGate(LOGS_URL, readArgs(read.split(' ')).logs);
}

/**
 * Which issues whose plan's time has come get a run of the fix jobs (docs/agent-team.md "When the cause is
 * not proven yet"): after the new issues and the instructions, before the research and the issues never
 * tried, the oldest time first, while FIX_MAX has room.
 */
export function dueToTake(due, fixes) {
  return researchToTake(due, fixes);
}

export const noteIdsOf = (raw) => (Array.isArray(raw?.ids) ? [...new Set(raw.ids.filter((i) => typeof i === 'string' && NOTE_ID.test(i)))].slice(0, 20) : []);

/**
 * At most this many faults that Claude's look at the tutorial films handed over get a run at a time, so a night that
 * finds many never takes the places of what people sent (docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md).
 */
export const FILM_FAULTS_MAX = 1;

/**
 * Which issues with an admin's instruction get a run of the fix jobs: after the new issues, the
 * oldest instruction first, while FIX_MAX has room. Returns the issues to run and the ids of the
 * instructions those runs take; the rest wait for the next run. The faults that Claude's look at the
 * films handed over (`claude`) come later: filmsToTake.
 */
export function notesToTake(notes, fixes) {
  return takeNotes((Array.isArray(notes) ? notes : []).filter((n) => isObj(n) && n.claude !== true), fixes, FIX_MAX);
}

/**
 * Which faults of the app that Claude's look at the tutorial films handed over get a run, after what people asked and
 * what can hurt the teams (hurtsTeams): the oldest first, at most FILM_FAULTS_MAX, while FIX_MAX has room, and none
 * while more than FIX_PULLS_MAX fixes wait (docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md).
 */
export function filmsToTake(notes, fixes, waiting) {
  if (Number(waiting) > FIX_PULLS_MAX) return { fixes: [...fixes], taken: [] };
  return takeNotes((Array.isArray(notes) ? notes : []).filter((n) => isObj(n) && n.claude === true), fixes, FILM_FAULTS_MAX);
}

function takeNotes(rows, fixes, most) {
  const out = { fixes: [...fixes], taken: [] };
  for (const n of rows) {
    if (!ISSUE_ID.test(text(n.issue)) || out.fixes.includes(n.issue)) continue;
    const ids = noteIdsOf(n);
    if (!ids.length || out.fixes.length >= FIX_MAX || out.fixes.length - fixes.length >= most) continue;
    out.fixes.push(n.issue);
    out.taken.push(...ids);
  }
  return out;
}

/**
 * Which issues the research recommends a fix for get a run of the fix jobs: after the new issues
 * and the issues with an instruction, the oldest first, while FIX_MAX has room. The rest wait.
 */
export function researchToTake(research, fixes) {
  const out = [];
  for (const id of Array.isArray(research) ? research : []) {
    if (typeof id !== 'string' || !ISSUE_ID.test(id) || fixes.includes(id) || out.includes(id)) continue;
    if (fixes.length + out.length >= FIX_MAX) break;
    out.push(id);
  }
  return out;
}

/**
 * Which open issues Claude never tried get a run of the fix jobs (docs/agent-team.md "Issues Claude
 * never tried"): last, after the new issues, the instructions and the research, the oldest first,
 * while FIX_MAX has room. The rest wait for a later run, in the same order.
 */
export function untriedToTake(untried, fixes) {
  return researchToTake(untried, fixes);
}

/** Linear's priority numbers as Linear names them. 0 is none, which the order counts as Medium. */
export const PRIORITY_NAMES = ['No priority', 'Urgent', 'High', 'Medium', 'Low'];

/**
 * Which issues that wait for the fix team get a run of the fix jobs (docs/agent-team.md "Which issue
 * Claude takes first"): the Worker's order (`ops_user_issue_order`), the most important first, after
 * the issues with an admin's instruction, while FIX_MAX has room. The rest wait for a later run, in the
 * same order. Returns the issues to run and, of them, the research's (`handed`).
 */
export function orderToTake(order, fixes) {
  const rows = (Array.isArray(order) ? order : []).filter((o) => isObj(o) && ISSUE_ID.test(text(o.issue)));
  // The strategist's plan (scripts/user-issues-plan.mjs): one issue of a group and one of an area in a run, so two
  // fixes do not change the same files, and none of a group while another of it is in work (`held`).
  const groups = new Set(), areas = new Set(), kept = [];
  // An issue this run takes already (a new one, an admin's instruction) holds its group and area first.
  for (const o of [...rows.filter((r) => fixes.includes(r.issue)), ...rows.filter((r) => !fixes.includes(r.issue))]) {
    if (o.held === true) continue;
    const group = Number.isInteger(o.group) ? o.group : null;
    const area = typeof o.area === 'string' ? o.area.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() || null : null;
    if ((group !== null && groups.has(group)) || (area && areas.has(area))) continue;
    kept.push(o.issue);
    if (group !== null) groups.add(group);
    if (area) areas.add(area);
  }
  const take = researchToTake(kept, fixes);
  const handed = take.filter((id) => rows.find((o) => o.issue === id)?.from === 'research');
  return { take, handed };
}

/**
 * The instructions and hand-overs that the flow's check "Who takes it?" gives to Claude: what an admin told Claude,
 * and the faults of the app that Claude's look at the tutorial films found.
 */
export function notesForClaude(notes, flow = FLOW) {
  return (Array.isArray(notes) ? notes : []).filter((n) => isObj(n) && claudeTakes(n.claude === true ? { film: true } : { told: true }, flow));
}

/**
 * The rows of the order that the flow's check "Who takes it?" gives to Claude, by where each issue came from
 * (`families`: the first part of the keys of its kinds). An issue whose plan's time came is Claude's already.
 */
export function orderForClaude(order, flow = FLOW) {
  return (Array.isArray(order) ? order : []).filter((o) => isObj(o) && (o.from === 'plan' || claudeTakes(whoFacts(o), flow)));
}

/**
 * The fix team's pull requests that wait for a developer before new fixes start (Caleb Koster, 2026-12-21, yes to
 * "Stop new fix jobs while more than 10 fix pull requests wait"): from 18 to 20 December the team opened 25 draft
 * fixes while none of its fixes merged, and each new fix used the Claude plan for work no one could take yet. The
 * number is in the flow's stage `fix`.
 */
export const FIX_PULLS_MAX = limit('fix', 'pauseMax');
const FIX_BRANCH = /^user-issue\/lan-[0-9]{1,7}$/i;

/**
 * The issues of the fix team's open pull requests (a branch user-issue/lan-N), from GitHub's list of open ones: one
 * for each that waits. A pull request whose issue is in `closed` waits for no one, and one in its day (dayOf) merges by
 * itself, so neither counts.
 */
export function fixPullsWaiting(pulls, closed = []) {
  return (Array.isArray(pulls) ? pulls : []).filter((p) => isObj(p) && p.state === 'open' && FIX_BRANCH.test(text(p.head?.ref)) && (p.draft === true || !dayOf(p.body)))
    .map((p) => ISSUE_OF_BRANCH(p.head.ref.toLowerCase())).filter((id) => !closed.includes(id));
}

/**
 * Whether an issue can hurt the teams: people can lose work, cannot work, or a stranger can see or change their data.
 * Its priority says so, Urgent or High: the watch and the research set it when they file the issue, the strategist
 * raises the ones they set too low (user-issues-plan.mjs), and a person can change it on the Issues page.
 */
export const hurtsTeams = (o) => o?.priority === 1 || o?.priority === 2;

/** The rows of the order that go before a film's fault: what a person sent, and what can hurt the teams. */
export const goesFirst = (o) => isObj(o) && (o.sent === true || hurtsTeams(o));

/**
 * The order the fix jobs may take from while `waiting` fix pull requests wait: all of it at FIX_PULLS_MAX or fewer;
 * above it only what goes first (goesFirst). An admin's instruction and a pull request handed back to get into main
 * are not in the order: they go on.
 */
export function orderWhilePullsWait(order, waiting) {
  const rows = Array.isArray(order) ? order : [];
  return Number(waiting) > FIX_PULLS_MAX ? rows.filter(goesFirst) : rows;
}

/** Why an issue has its place in the order, in a few words: "High · 12 people · 3 kinds · 40 times". */
export function whyInOrder(o) {
  const n = (v, one, many) => (Number(v) > 0 ? `${Number(v)} ${Number(v) === 1 ? one : many}` : '');
  return [o?.sent ? 'A person sent it' : '', o?.back ? 'The failure came back' : '', PRIORITY_NAMES[Number(o?.priority)] ?? PRIORITY_NAMES[0], n(o?.people, 'person', 'people'), n(o?.kinds, 'kind', 'kinds'), n(o?.places, 'place with the same mistake', 'places with the same mistake'), n(o?.times, 'time', 'times')].filter(Boolean).join(' · ');
}

/** The issues the job `follow` hands back to the fix team (its output `repairs`): ids only, at most REPAIR_MAX. */
export function repairsOf(raw) {
  let list = [];
  try {
    list = JSON.parse(String(raw ?? '[]'));
  } catch {
    return [];
  }
  return Array.isArray(list) ? [...new Set(list.filter((id) => typeof id === 'string' && ISSUE_ID.test(id)))].slice(0, REPAIR_MAX) : [];
}

/**
 * What the job `follow` wrote for an issue it hands back: the pull request, why it did not get into
 * main, and the failed jobs with the last lines of their logs; or what the daily check found in a fix that waits
 * (`waits`). Null when there is none for the issue.
 */
export function repairOf(raw, id) {
  if (!isObj(raw) || raw.issue !== id || !Number.isInteger(raw.pr) || raw.pr < 1) return null;
  const failures = (Array.isArray(raw.failures) ? raw.failures : []).filter(isObj).slice(0, 3).map((f) => ({
    job: cut(text(f.job), 200), steps: (Array.isArray(f.steps) ? f.steps : []).map((st) => cut(text(st), 200)).slice(0, 5), log: cut(text(f.log), 12_000)
  }));
  // `waits`: the daily check found it in a fix that waits for a person (scripts/waiting-fixes.mjs).
  const waits = ['repair', 'simpler'].includes(raw.waits) ? raw.waits : null;
  return { pr: raw.pr, why: cut(text(raw.why), 600), failures, ...(waits ? { waits } : {}) };
}

/**
 * What the card shows under the admin's words: Claude's answer, or fixed words when it wrote none,
 * then what the workflow adds (why a change did not go on). At most the Worker's limit, no address.
 */
/**
 * Why a draft fix does not merge though the admin said "merge it", for the end of the answer on the card: '' when
 * the admin did not say it, or it merges. On LAN-220 the claimer said "merge it", Claude's answer said the fix merges
 * when its checks pass, and nothing merged: a claimed issue never merges by itself (decision of 2026-11-24).
 */
export function notMerging(notes) {
  if (notes?.saysMerge !== true || notes?.approved === true) return '';
  if (notes?.claimed === true) return 'A developer claimed this issue, so the draft fix does not merge by itself. Merge it on GitHub.';
  if (notes?.changed === true) return 'The draft fix did not merge. Claude changed it, and did not confirm that it still does what you said yes to. Read the answer above. To merge the new version, say "merge it" again.';
  return 'The draft fix did not merge, because Claude did not find it ready to merge as it is. Read the answer above.';
}

/**
 * The version of the fix a person said "merge it" to: the change on its branch (`ref`) at that moment, as a patch
 * against the main it was written on. Null when the branch had no commit of the fix then, or when that commit is in
 * main already: a "merge it" is for one fix, and that one merged. `git` runs git with a list of arguments.
 */
export function approvedVersion(git, ref, at) {
  const commit = git(['rev-list', '-1', '--first-parent', `--before=${at.replace(/\.\d+/, '')}`, ref]).trim();
  if (!commit) return null;
  // The branch's own commits have main as a parent (a new version) or before them (the first): with none of them since
  // it left main, the commit is main's.
  const base = git(['merge-base', 'HEAD', commit]).trim();
  if (!base || base === commit) return null;
  return git(['diff', '--binary', base, commit]) || null;
}

/** Claude's answer without each sentence that says the fix merges: kept only when it does (notMerging). */
export function dropMergeClaims(answer) {
  return String(answer ?? '').split('\n').map((line) => line.split(/(?<=[.!?])\s+/).filter((x) => !/\b(merges?|merging|will merge)\b/i.test(x) || /\b(not|never|cannot|does not|did not)\b/i.test(x)).join(' '))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function noteAnswer(fix, result, extra = '') {
  const own = fix.answer || (result === 'changed' ? 'Claude changed the draft fix.' : result === 'answered' ? 'Claude changed nothing.' : '');
  const all = cut([own, redact(extra).replace(/\s+/g, ' ').trim()].filter(Boolean).join('\n\n'), FIX_LIMITS.answer);
  return EMAIL.test(all) ? all.replace(/@/g, ' at ') : all;
}

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
