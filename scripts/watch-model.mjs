// The rules the watches' scripts and the server share, in one place: the watch for user issues
// (scripts/user-issues.mjs and the files it is split into, scripts/agent-research.mjs), the nightly look
// at the tutorial videos (scripts/tutorial-review.mjs), and what the app's Worker checks of what they send
// (server/userIssues.ts, server/issues.ts, server/tutorialFeedback.ts import these). Plain Node with no
// import at all, as scripts/card-words.mjs is: the workflows copy it beside the scripts before Claude runs
// (.github/workflows/user-issues.yml, tutorial-review.yml), so the steps after Claude run a trusted copy.
// Types: watch-model.d.mts.

// ---- the watch for user issues -------------------------------------------------------------------

/**
 * Where a kind comes from: the first part of its key. `ops`: a line of the ops dashboard the records do
 * not hold (apps/admin/src/alertKinds.ts), which the app Worker reads from the dashboard's Worker for each watch.
 * `nightly`: a flow or test of the nightly tests that fails, which the watch takes from its issue in Linear
 * (scripts/user-issues-text.mjs agentIssuesToAdd), so the fix team takes it as any other issue. `found`: an issue
 * another agent of the dashboard found and filed with the label FOUND_LABEL (Ask Claude), taken the same way.
 */
export const FAMILIES = ['error', 'sync', 'transfer', 'auth', 'expected', 'audio', 'fill', 'device', 'slow', 'snapshot', 'job', 'worker', 'feedback', 'ops', 'nightly', 'found', 'email'];

/**
 * A kind of problem, as the database names it: its family, then the record's code-like tags
 * (`error:TypeError@sign in:-`, `transfer:down:source:failOther`, `job:projection:failing`, `feedback:<id>`).
 * Diagnostics tags are code-like tokens (packages/sync/src/diagnostics.ts DIAG_TOKEN), so a key never holds
 * what someone typed.
 */
export const KEY = new RegExp(`^(${FAMILIES.join('|')}):[A-Za-z0-9 _.:()/#@-]{1,290}$`);

/** The first words of the title of a Linear issue the watch files, so the team can tell them apart. */
export const ISSUE_PREFIX = 'User issue: ';
/** The Linear label every such issue carries (the watch makes it when missing). */
export const ISSUE_LABEL = 'User issue';
/**
 * The Linear label of an issue that an agent of the dashboard found and filed for the fix team (Ask Claude's
 * answers, scripts/card-questions.mjs): the watch takes each open one as a kind (`found:<issue>`).
 */
export const FOUND_LABEL = 'Found by Claude';

/** An address, as the Worker refuses one in what the watch sends: no address may ride along (docs/diagnostics.md). */
export const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
/**
 * Every address in some text, as the watch takes them out of what it writes: wider than a plain ASCII address
 * (any letter before the @), and stopping at what ends one in markdown or a log line.
 */
export const ADDRESSES = /[^\s@<>()[\]`,;:"']+@[^\s@<>()[\]`,;:"']+\.[A-Za-z]{2,}/g;

/** How many steps an issue's small diagram has, and the longest of a step's words (docs/agent-team.md "An image on each card"). */
export const DIAGRAM = { min: 2, max: 6, text: 90, where: 20 };

/** The longest rule the manager may learn from an admin's answer (ops.agent_lessons.text). */
export const LESSON_MAX = 300;

/**
 * The longest of the words of a plan to prove a cause (docs/agent-team.md "When the cause is not proven yet"):
 * its next step, its steps, and the last characters its probe printed, where vitest says what passed and what failed.
 */
export const PLAN_TEXT = { next: 300, steps: 600, probe: 6000 };

// ---- the steps Claude chose for an admin's message ------------------------------------------------

/**
 * What a list of Claude's steps may hold, for a user issue, a question on a card and an instruction on a tutorial video
 * (docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md). `kind` is what Claude read the message as.
 */
export const STEPS_MAX = { steps: 12, words: 120, kind: 80 };
export const STEP_STATES = ['waiting', 'running', 'done', 'skipped'];

/** The kind and the steps in what a workflow sent, checked; `wrong` makes the error that its door knows. */
export function parseChosenSteps(input, wrong) {
  const kind = input.kind === undefined || input.kind === '' ? null : input.kind;
  if (kind !== null && (typeof kind !== 'string' || kind.length > STEPS_MAX.kind || EMAIL.test(kind))) throw wrong(`kind: at most ${STEPS_MAX.kind} characters, no address`);
  const raw = input.steps;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > STEPS_MAX.steps) throw wrong(`steps: a list of 1 to ${STEPS_MAX.steps}`);
  const steps = raw.map((x, n) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw wrong(`steps[${n}]: an object`);
    if (typeof x.words !== 'string' || !x.words.trim() || x.words.length > STEPS_MAX.words || EMAIL.test(x.words)) throw wrong(`steps[${n}].words: 1 to ${STEPS_MAX.words} characters, no address`);
    if (!STEP_STATES.includes(x.state)) throw wrong(`steps[${n}].state: one of ${STEP_STATES.join(', ')}`);
    return { words: x.words.trim(), state: x.state };
  });
  return { kind, steps };
}

const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const IPV6 = /\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi;
const PHONE_NUMBER = /\+\d[\d ().-]{6,}\d/g;

/**
 * A log line the watch keeps, with personal data taken out once more: the log gate already did it for
 * agent_reader (apps/admin/src/logsShared.ts redact), the watch does it before it sends the lines, and the
 * Worker again before the database keeps them 30 days. Addresses (any letter before the @, so wider than the
 * gate's), IP addresses, phone numbers, JWTs and bearer tokens go, in the gate's words. Ids, codes and times stay.
 */
export function maskLogLine(line) {
  return String(line ?? '')
    .replace(ADDRESSES, '[email]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[jwt]')
    .replace(/\bbearer\s+[^\s"',}]+/gi, 'Bearer [hidden]')
    .replace(IPV4, '[ip]').replace(IPV6, '[ip]')
    .replace(PHONE_NUMBER, '[number]');
}

/**
 * Whether a Linear status closes an issue for the watch: done (Live), canceled or a duplicate. Not Outage:
 * scripts/linear-sync.mjs moves an issue there when its deploy failed, so nothing is fixed.
 */
export const isClosedState = (state) => state?.type === 'completed' || ((state?.type === 'canceled' || state?.type === 'duplicate') && state?.name !== 'Outage');

// ---- the nightly look at the tutorial videos -----------------------------------------------------

/**
 * The phone's disguise (decisions.md 171): a calculator or notepad in front of the app that a code opens. No video,
 * reply or suggestion shows or explains it (Caleb, 2026-10-29): a public how-to teaches anyone to see through it.
 */
export const DISGUISE = /\b(disguis\w*|calculators?|notepads?)\b/i;

const TRIED_AGAIN = /^why=(filmHeld|checksFailed|tooSlow|broke)\b/;
/**
 * Whether Claude takes a video change that failed again by itself, as ops.tutorial_fix_retries says: fewer than `most`
 * tries (the approved flow's number: flow-code.mjs videoTries), in the last 3 days, and its film, checks, merge or job
 * stopped it, or a nightly look started it again (`again`,
 * docs/decisions/2026-12-22-the-look-reads-every-waiting-problem-again.md).
 */
export function triesAgain(fix, now, most) {
  if (fix?.state !== 'failed' || !((fix.tries ?? most) < most)) return false;
  const fresh = (at) => now - Date.parse(at) < 3 * 24 * 3600_000;
  return (!!fix.again && Date.parse(fix.again) >= Date.parse(fix.at) && fresh(fix.again)) || (TRIED_AGAIN.test(fix.note ?? '') && fresh(fix.at));
}
