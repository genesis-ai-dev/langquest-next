#!/usr/bin/env node
// The words on an ops dashboard card (docs/card-words.md,
// docs/decisions/2026-11-24-every-dashboard-card-follows-one-word-standard.md).
// Plain Node, no packages and no imports but Node's own, so a workflow can copy this file next
// to its script and run it before `npm ci`.
//
//   node scripts/card-words.mjs <file.json> [field ...]
//       Reads the JSON file, finds each string under one of the fields (by default
//       CARD_FIELDS), and prints each line that breaks the standard, with where it
//       is. A line of PEOPLE_FIELDS (`problem`, `why`) must also start from the people. Exits 1 when one does. Claude runs it on what it wrote for a card, and
//       mends its words until it passes.
//
// The dashboard, the scripts that check what Claude wrote, and the tests import
// the same rules from here, so a card's text is checked in one way everywhere.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The most words in one sentence, and in the main text of one card line. */
export const LIMITS = { sentence: 25, line: 70 };

/**
 * Words a person who does not write code does not know. A card names the thing by what it does instead
 * ("the key that lets Claude read the database", not "the OIDC token"). Matched as whole words, any case.
 */
export const JARGON = ['oidc', 'sql', 'rpc', 'regex', 'payload', 'json', 'yaml', 'cron', 'endpoint', 'stdout', 'stderr', 'null', 'undefined',
  'boolean', 'enum', 'async', 'webhook', 'repo', 'typecheck', 'lint', 'schema', 'hyperdrive', 'tuple', 'tuples', 'autovacuum', 'dotenvx',
  'wrangler', 'token', 'patch', 'diff', 'stack trace', 'env var', 'refactor', 'mutex', 'fixture', 'regexp', 'stub', 'mock',
  'digest', 'dependabot', 'toolchain', 'debian', 'dockerfile'];

/** The fields of what Claude writes that a person reads on a card, which the command line checks by default. */
export const CARD_FIELDS = ['title', 'context', 'problem', 'known', 'also', 'solution', 'proven', 'notProven', 'causeProof', 'beforeSays', 'afterSays', 'plain', 'answer', 'caption'];

/**
 * The most words on the face of a user issue's card: Wrong, Cause, Also found, Next and Claude's choice together
 * (Caleb Koster, 2026-12-14, on LAN-380: "ideally the card shouldn't even be that long"). The card he approved had 130.
 */
export const CARD_FACE_WORDS = 150;

/**
 * The face of a card (docs/card-words.md "The face of a card", apps/admin/src/pageFace.ts FACE_LIMITS): the dashboard
 * shows the title and only the FIRST sentence of `problem`, `known` and `solution` (a research item: the first and the
 * last sentence of `why`), each as one line; the rest is under Details (Caleb Koster, 2026-12-16, on LAN-295: "max
 * digestibility"). Readers understand more than 90% of a 14-word sentence, and 25 words is hard (GOV.UK). `first`:
 * the most words in such a sentence; `title`: in a title; `line` and `face`: in one line and in the whole face as the
 * page draws it, with its own So far and What to do.
 */
export const FACE_LIMITS = { first: 20, title: 12, line: 25, soFar: 45, face: 110 };
/** The lines whose first sentence the face shows. */
export const FACE_FIELDS = ['problem', 'known', 'solution'];

/**
 * What in a line whose first sentence stands on the face breaks the standard: that sentence has more than
 * FACE_LIMITS.first words, or is too short to say the point. Empty when it keeps it.
 */
export function firstSentenceProblems(text, { which = 'first' } = {}) {
  const all = sentencesOf(text);
  const s = which === 'last' ? all.at(-1) : all[0];
  if (!s) return [];
  const n = wordsOf(s).length;
  const name = which === 'last' ? 'The last sentence' : 'The first sentence';
  if (n > FACE_LIMITS.first) return [`${name} has ${n} words, and the card's face shows only it. Use ${FACE_LIMITS.first} or fewer, and say the whole point in it; put the rest after it.`];
  if (n < 4) return [`${name} has ${n} words, and the card's face shows only it. Say the whole point in one sentence of 4 to ${FACE_LIMITS.first} words.`];
  return [];
}

/** The verdicts of a manager who found a cause, or no bug: its card says the cause (docs/card-words.md, "Find, prove and explain the cause"). */
const PROVEN = ['fix', 'review', 'decision', 'not_a_bug'];

/**
 * What the card of an issue manager lacks (docs/card-words.md, "Find, prove and explain the cause"): the card itself,
 * its cause line (`known`), the proof in numbers in it, a face short enough to read at once, and the proof of the
 * cause (`causeProof`) exactly when the manager proved it. The card says "Cause · proven" only with that proof, never
 * from the verdict (Caleb Koster, 2026-12-15, on LAN-322: the card said proven, and Claude on the card said not).
 */
export function causeProblems(fix) {
  const card = fix.card && typeof fix.card === 'object' && !Array.isArray(fix.card) ? fix.card : null;
  const causeProof = String(card?.causeProof ?? '').trim();
  if (fix.verdict === 'unconfirmed') {
    return causeProof ? ['card.causeProof: Your verdict says that you did not prove the cause. Leave causeProof out, or prove the cause and give the verdict that follows.'] : [];
  }
  if (!PROVEN.includes(fix.verdict)) return [];
  if (!card) return ['card: Missing. You found the cause: write the card again, with the cause in `known`, as the skill\'s part "The card" says.'];
  const out = [];
  const known = String(card.known ?? '').trim();
  if (!known) out.push('card.known: Missing. Write the cause you found, then what the records or a test show, in numbers.');
  else if (fix.verdict !== 'not_a_bug' && !/\d/.test(known)) out.push('card.known: Gives no proof in numbers. Say how many records, people, phones or versions show the cause, and since when.');
  if (fix.verdict === 'fix' && String(card.notProven ?? '').trim()) out.push('card.notProven: The verdict fix needs a test that does what the person did. Give the verdict review, or write that test.');
  if (fix.verdict === 'fix' && !causeProof) out.push('card.causeProof: Missing. The verdict fix needs a proven cause: say what proves it, in numbers, or give the verdict review with a plan in next.');
  if (causeProof && !/\d/.test(causeProof)) out.push('card.causeProof: Gives no numbers. Say what you read or ran, and how many of the reported cases it explains.');
  const face = [card.problem, card.known, card.also, card.solution, fix.why].reduce((n, t) => n + wordsOf(String(t ?? '')).length, 0);
  if (face > CARD_FACE_WORDS) out.push(`card: The card shows ${face} words (problem, known, also, solution and why). Use ${CARD_FACE_WORDS} or fewer: keep one fact for each line, and put the rest under Details.`);
  return out;
}

/**
 * Figures of speech that Claude's cards used, which say one thing and mean another (docs/card-words.md "A new reader
 * follows the chain"). People who read in a second language understand figurative words more slowly, and a reader
 * may take them literally (Caleb Koster, 2026-12-21, on LAN-295: "a passage's page dropped the words").
 * Matched as whole words, any case.
 */
export const FIGURES = ['dropped the words', 'dropped its', 'stands out', 'gives away', 'gave away', 'under the hood', 'kicks in', 'blows up',
  'bubbles up', 'falls through', 'slips through', 'trips over', 'chokes on', 'goes silent', 'silently', 'swallows', 'swallowed', 'lands in',
  'a score can lie', 'behind the scenes', 'red flag', 'bottleneck', 'rabbit hole', 'on the fly', 'out of the box', 'in the wild'];

/** Words that are the names of things and look like code: allowed. */
const NAMES = /^(iPhone|iPad|iOS|iPadOS|macOS|eSIM|YouTube|LangQuest|GitHub|TestFlight|WhatsApp|PowerPoint|JavaScript|OpenAI)$/;

/** The sentences of a text: split after . ! ? and at line ends. */
export function sentencesOf(text) {
  return String(text ?? '').split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => /[A-Za-z0-9]/.test(s));
}
const wordsOf = (s) => s.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w));

/**
 * What in a text breaks the standard, each as a line that says what to do instead. Empty when the text keeps it.
 * `max`: the most words in the whole text (LIMITS.line by default; a title has fewer).
 */
export function cardWordProblems(text, { max = LIMITS.line } = {}) {
  const t = String(text ?? '').trim();
  if (!t) return [];
  const out = [];
  const found = (re) => { const m = re.exec(t); return m ? m[0].trim() : null; };
  const path = found(/(?:[\w.-]+\/){2,}[\w.-]+|\b[\w.-]+\/[\w-]+\.[a-z]{1,4}\b|\b[\w-]+\.(?:tsx?|mjs|cjs|jsx?|json|sql|ya?ml|sh|md|toml|lock)\b/);
  if (path) out.push(`Names a file ("${path}"). Say what the thing does for a person; put the file under Details.`);
  if (/`/.test(t)) out.push('Has code marks (`). Write plain words; put code under Details.');
  const code = t.match(/\b[A-Za-z]+_[A-Za-z0-9_]+\b|\b[a-z]+[A-Z][A-Za-z0-9]*\b|\b\w+\(\)/g)?.find((w) => !NAMES.test(w));
  if (code) out.push(`Has a code word ("${code}"). Name the thing by what it does.`);
  const jargon = JARGON.find((w) => new RegExp(`\\b${w}\\b`, 'i').test(t));
  if (jargon) out.push(`Uses "${jargon}", which only developers know. Say what it does in common words.`);
  const id = found(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*[0-9])[0-9a-f]{7,40}\b/);
  if (id) out.push(`Has an id or a commit ("${id}"). Put it under Details.`);
  const minute = found(/(?:^|[\s(]):[0-5]\d\b/);
  if (minute) out.push(`Says a time as minutes only ("${minute}"). Say when in words ("within 30 minutes", "at 10:00 UTC").`);
  const passive = found(/\b(?:is|are|was|were|be|been|being)\s+(?:\w+ly\s+)?\w+(?:ed|en|wn|lt|ne|ng)\s+by\b/i);
  if (passive) out.push(`Uses the passive voice ("${passive}"). Say who does the action first ("The filming draws the light").`);
  const figure = FIGURES.map((f) => new RegExp(`\\b${f}\\b`, 'i').exec(t)?.[0]).find(Boolean);
  if (figure) out.push(`Uses a figure of speech ("${figure}"). Say literally what happened ("no longer shows", "stops at step 3").`);
  const first = /^(it|this|that|these|those|they)\b/i.exec(t);
  if (first) out.push(`Starts with "${first[1]}". Start with the name of the thing, so a person who reads only this line knows what it is about.`);
  // "It" and "they" as the one who acts, past the first word: a reader cannot tell which thing it is (Caleb Koster,
  // 2026-12-04, LAN-381: "does 'it' mean the Swahili Bible or the team?"). As the object ("people see it") it may stay.
  const actor = sentencesOf(t).slice(first ? 1 : 0).map((s) => /^(it|they)\b/i.exec(s)?.[1] ?? /(?:,|;|\b(?:and|but|so|because|when|if|until|while|then|after|before))\s+(it|they)\b/i.exec(s)?.[1]).find(Boolean);
  if (actor) out.push(`Says "${actor}" for the thing that acts. Say its name again ("the Swahili Bible", "the team"), so a reader knows which thing it is.`);
  for (const [n, s] of sentencesOf(t).entries()) {
    const w = wordsOf(s).length;
    if (w > LIMITS.sentence) out.push(`Sentence ${n + 1} has ${w} words. Use ${LIMITS.sentence} or fewer: one fact in each sentence.`);
  }
  const all = wordsOf(t).length;
  if (all > max) out.push(`Has ${all} words. Use ${max} or fewer here; put the rest under Details.`);
  return out;
}

/**
 * The people a card starts from (Caleb Koster, 2026-12-14, on LAN-448: "It all comes back to the people and their
 * data. Every issue must be tied to this."). The roles of LangQuest and of the people around it, and the person who
 * wants to do harm, for a security card. "A person" alone names no role, so it does not count.
 * Matched as whole words, any case, with their plural.
 */
export const PEOPLE = ['translator', 'reviewer', 'consultant', 'checker', 'back translator', 'coordinator', 'admin', 'organization admin',
  'team', 'teammate', 'member', 'owner', 'viewer', 'listener', 'reader', 'partner', 'partner program', 'community', 'developer',
  'person who wants to do harm', 'someone who wants to do harm', 'stranger', 'thief', 'attacker'];

/**
 * What the people of LangQuest do and own each day: their work and data. A card says which of these a person
 * would see go wrong or lose. Matched as whole words, any case, with the ending of a plural or a verb ("record" finds "recordings").
 */
export const DAILY = ['record', 'recording', 'part', 'passage', 'verse', 'chapter', 'book', 'bible', 'translation', 'translate', 'review', 'check',
  'feedback', 'note', 'key word', 'question', 'work', 'download', 'upload', 'sync', 'share', 'play', 'listen', 'audio', 'video', 'tutorial',
  'language', 'project', 'invite', 'join', 'sign in', 'sign-in', 'account', 'password', 'email', 'name', 'phone', 'app', 'export', 'publish',
  'reference', 'study guide', 'screen', 'dashboard', 'issue', 'fix', 'release', 'update', 'store', 'data', 'privacy', 'notification', 'alert', 'inbox'];

/** The first word of `list` in `text`: whole words, any case, with the endings of a plural or a verb. */
const said = (list, text) => list.find((w) => new RegExp(`\\b${w.replace(/ /g, '\\s+')}(?:s|es|ed|d|ing|ings|'s|s')?\\b`, 'i').test(text));

/**
 * What in a card's people line breaks the rule "start from the people" (docs/card-words.md, "Start from the
 * people"). The first sentence names a role (PEOPLE) and the second at the latest what that person does or owns
 * each day (DAILY). `letsSay`: the line is a case, so it starts with "Let's say" (a risk that nobody hit yet).
 * Empty when the line keeps the rule.
 */
export function peopleProblems(text, { letsSay = false } = {}) {
  const t = String(text ?? '').trim();
  if (!t) return [];
  const out = [];
  const [first = '', second = ''] = sentencesOf(t);
  if (letsSay && !/^let['’]s\s+say\b/i.test(t)) out.push('Does not start with "Let\'s say". Start with a case: "Let\'s say a translator records 30 verses offline..."');
  if (!said(PEOPLE, first)) out.push(`Names no person in its first sentence. Start from a role: a translator, a reviewer, an admin, a partner, a developer, or a person who wants to do harm.`);
  if (!said(DAILY, `${first} ${second}`)) out.push('Does not say what the person does or owns in LangQuest. Name the work or the data: recordings, passages, reviews, feedback, a download.');
  return out;
}

/** What in a card's title breaks "start from the people": a title names a person, or what people do or own. */
export function titlePeopleProblems(title) {
  const t = String(title ?? '').trim();
  if (!t || said(PEOPLE, t) || said(DAILY, t) || /\bpeople\b|\bperson\b/i.test(t)) return [];
  return [`Names no person and none of their work. Say what people see or lose ("Translators' recordings ...", "An admin cannot ...").`];
}

/**
 * The lines of a card that start from the people, and how: the field, and whether it is a case ("Let's say").
 * `problem`: a user issue's Wrong line, as the watch and the issue manager write it. `why`: a research item's
 * "What it means for people" line (a `why` of one word is a reason of WHY_STOPPED, not a line).
 */
export const PEOPLE_FIELDS = { problem: { letsSay: false }, why: { letsSay: true } };

/** Words in the fix line that say how the fix gets in, which the card already says beside it. */
const MERGE_TALK = /\b(merges?|merged|merging|pull request|draft fix|reviews? the change|reads? the change|waits? (for|on) a developer)\b/i;
/**
 * What in the fix line of the issue manager's card (fix.json card.solution) breaks the rule: the line is "What the fix
 * changes" beside the button that merges the fix (Caleb Koster, 2026-12-15, on LAN-295). It starts from the people, as
 * `problem` does, and says what they see after the merge, never how the fix gets in. Only for a verdict with a change.
 */
export function fixWordsProblems(text) {
  const t = String(text ?? '').trim();
  if (!t) return ['Is empty. Say what your fix changes for the people once it merges.'];
  const out = peopleProblems(t);
  if (MERGE_TALK.test(t)) out.push('Says how the fix gets in (a merge, a review, a wait). The card says that beside it: say only what changes for the people.');
  return out;
}
/** The verdicts of fix.json that come with a change, whose card.solution is "What the fix changes". */
const CHANGE_VERDICTS = ['fix', 'review', 'approved'];

/** Words that join a change to what it does: the link of a cause line. */
const LINK = /\b(so|because|which|therefore|and then|so that|as a result)\b/i;
/** The roles (PEOPLE) a text names, as the words of the list. */
const rolesIn = (text) => PEOPLE.filter((w) => new RegExp(`\\b${w.replace(/ /g, '\\s+')}(?:s|es|'s|s')?\\b`, 'i').test(text));

/**
 * What in the face of the issue manager's card breaks the chain from cause to effect (docs/card-words.md "A new reader
 * follows the chain"). Caleb Koster, 2026-12-21, on LAN-295: the card said that admins see the nightly filming fail,
 * that a page dropped some words, and that translators get new films; he could not tell how the three joined, or
 * whether all films failed or one. Two rules a program can check:
 * - The Why line (the first sentence of `known`, for a proven cause) says what changed AND what that change did, joined
 *   by a word such as "so" or "because". A change alone leaves the reader to guess the link.
 * - The Fix line names the same people as the What you see line: the first sentence of `solution` names a role that the
 *   first sentence of `problem` names too. Else the fix answers a problem that the face never said.
 * The rest of the chain (how much, a name taught before it is used, one problem on a card) only a reader can judge:
 * the fresh reader says the card back (scripts/card-reader.mjs).
 */
export function chainProblems(fix) {
  if (!fix || typeof fix !== 'object' || !fix.card || typeof fix.card !== 'object') return [];
  const card = fix.card;
  const out = [];
  const why = sentencesOf(card.known)[0] ?? '';
  if (why && String(card.causeProof ?? '').trim() && fix.verdict !== 'not_a_bug' && !LINK.test(why)) {
    out.push('card.known: The first sentence says what changed, but not what that change did. Join the two with "so" or "because": "The passage page no longer shows \'Then ask for the peer check\', so the film test stops at that step."');
  }
  // The words under the two pictures (Caleb Koster, 2026-12-21, on LAN-295: "This is what users see in the videos
  // now... this is what they should see since the UI was changed on ___"): a pair, each saying whose screen it is.
  const before = String(card.beforeSays ?? '').trim(), after = String(card.afterSays ?? '').trim();
  if (Boolean(before) !== Boolean(after)) {
    out.push(`card.${before ? 'afterSays' : 'beforeSays'}: Missing. Write the words under both pictures or under neither: "What translators see in the video now." and "What the app shows since Dec 18."`);
  }
  for (const [field, words] of [['beforeSays', before], ['afterSays', after]]) {
    if (words && !rolesIn(words).length && !/\b(app|page|screen|video|film)\b/i.test(words)) {
      out.push(`card.${field}: Say whose screen the picture is: what a person sees now, or what the app or video shows.`);
    }
  }
  if (CHANGE_VERDICTS.includes(fix.verdict)) {
    const fixed = rolesIn(sentencesOf(card.solution)[0] ?? '');
    const seen = rolesIn(sentencesOf(card.problem)[0] ?? '');
    if (fixed.length && !fixed.some((r) => seen.includes(r))) {
      out.push(`card.solution: Names ${fixed[0]}s, but the first sentence of card.problem does not. Say in problem what ${fixed[0]}s see or lose now, so a reader sees what the fix changes for them.`);
    }
  }
  return out;
}

/** Whether a text keeps the standard. */
export const plainEnough = (text, opts) => cardWordProblems(text, opts).length === 0;

/**
 * Why Claude stopped before it made a change, as a person reads it on a card: a short label, what happened in
 * plain words, what the person can do, and the one action the card recommends (its main button):
 * `tell` (tell Claude what to do), `retry` (Try again) or `app` (Fix it in the app).
 * A card that says Claude could not act always says one of these, never only "Claude could not make the change"
 * (Caleb Koster, 2026-11-24).
 */
export const WHY_STOPPED = {
  needsChoice: { label: 'A person must choose', says: 'There is more than one good way to make this change. Claude does not choose for you.',
    youCan: 'Tell Claude which way to take.', act: 'tell' },
  needsApp: { label: 'The cause is in the app', says: 'The problem comes from the app, not from the video. A video change can change only the steps and the words of a video.',
    youCan: 'Press "Fix it in the app". Claude then changes the app and films the video again.', act: 'app' },
  needsSetup: { label: 'The video needs new test data', says: 'The change needs new test data or a new tool for the filming. A video change cannot add those.',
    youCan: 'Ask Claude in a project thread to add what the video needs. Then press "Try again".', act: 'retry' },
  notSeen: { label: 'Claude did not see the problem', says: 'Claude looked at the newest film and did not see the problem.',
    youCan: 'Watch the film. Then tell Claude the time where you see the problem.', act: 'tell' },
  unclear: { label: 'Claude did not understand the request', says: 'Claude did not understand what to change.',
    youCan: 'Tell Claude again in other words. Say what a viewer must see.', act: 'tell' },
  checksFailed: { label: 'The tests failed', says: 'Claude made the change, but the tests on the change failed. Claude closed the change.',
    youCan: 'Press "Try again". Claude then writes the change again.', act: 'retry' },
  filmHeld: { label: 'The test film failed', says: 'Claude made the change and filmed the video as a test. The fault was still there, or the change made a new one. Claude closed the change.',
    youCan: 'Press "Try again", or tell Claude what to do. Claude does not try again by itself.', act: 'tell' },
  tooSlow: { label: 'The change did not merge in time', says: 'Claude made the change, but the change did not merge within a day. Claude closed the change.',
    youCan: 'Press "Try again".', act: 'retry' },
  safety: { label: 'A safety check stopped it', says: 'Claude made the change, but a safety check stopped the change before the merge.',
    youCan: 'Read Details. Then press "Try again", or tell Claude what to do instead.', act: 'retry' },
  noAccess: { label: 'Claude did not have access', says: 'Claude made the change, but GitHub did not let Claude open the pull request. A key or a permission is missing.',
    youCan: 'Ask Claude in a project thread to repair the access. Then press "Try again".', act: 'retry' },
  broke: { label: 'The job stopped with an error', says: 'The job that writes the change stopped with an error before the end.',
    youCan: 'Press "Try again". If the job stops again, ask Claude in a project thread to look at the job.', act: 'retry' },
  unknown: { label: 'No reason recorded', says: 'Claude did not record why it stopped. Its last note is under Details.',
    youCan: 'Read Details. Then press "Try again", or tell Claude what to do instead.', act: 'retry' }
};
/** The reasons Claude itself may give for no change (fix.json `why`); the rest come from the workflow. */
export const CLAUDE_WHY = ['needsChoice', 'needsApp', 'needsSetup', 'notSeen', 'unclear'];

/**
 * A fix's note as the database keeps it (one text, at most 1000 characters): the reason, Claude's plain words for
 * the card, then the technical part for Details. `why=<reason>` on the first line marks the new form.
 */
export function fixNote(why, plain, technical) {
  const p = String(plain ?? '').trim(), x = String(technical ?? '').trim();
  return `why=${why in WHY_STOPPED ? why : 'unknown'}\n${p}\n\n${x}`.slice(0, 1000).trim();
}

/**
 * A fix's note in its parts. A note written before the new form has no reason and no plain words: its reason is
 * read from its words (`whyOfNote`), and all of it goes under Details.
 */
export function fixNoteParts(note, app = false) {
  const t = String(note ?? '').trim();
  const m = /^why=(\w+)\n([^\n]*)\n?\n?([\s\S]*)$/.exec(t);
  if (m && m[1] in WHY_STOPPED) return { why: m[1], plain: m[2].trim(), technical: m[3].trim() };
  return { why: whyOfNote(t, app), plain: '', technical: t };
}

/** The reason in a note written before the reason was kept: what its words say, else `unknown`. */
export function whyOfNote(note, app = false) {
  const t = String(note ?? '');
  if (app) return 'needsApp';
  if (/checks? failed/i.test(t)) return 'checksFailed';
  if (/did not merge within/i.test(t)) return 'tooSlow';
  if (/second check stopped|refused the fix|disguise/i.test(t)) return 'safety';
  if (/GitHub did not let|No token|permission|not allowed/i.test(t)) return 'noAccess';
  if (/wrote no fix\.json|is not JSON|job that writes it failed|patch is missing|changed no file|wrote no summary|branch \S+ is there already/i.test(t)) return 'broke';
  if (/person must (decide|choose)|a person's choice|decide whether|needs a person|a person makes/i.test(t)) return 'needsChoice';
  if (/new setup|fixture|seeded|test data/i.test(t)) return 'needsSetup';
  if (/could not (see|find|reproduce)|did not see|no problem (was )?found/i.test(t)) return 'notSeen';
  if (/not clear|unclear|did not understand/i.test(t)) return 'unclear';
  return 'unknown';
}

/**
 * What in a research item's words (scripts/agent-research.mjs, .agents/skills/research-team/SKILL.md) breaks the
 * standard, each as "<tag>.<field>: what to do". The title and "What it means for people" (`why`) start from the
 * people; `why` is a "Let's say" case, then how it happens. The choice a developer makes (`ask`) says what people
 * see with each choice. `found` is for a developer and may name files, so it is not checked. A rejected item's
 * `why` says why it does not touch us: only its words are checked.
 */
export function researchItemProblems(item) {
  if (!item || typeof item !== 'object') return [];
  const at = (f) => `${item.tag ?? 'item'}.${f}`;
  const out = [];
  const add = (f, list) => out.push(...list.map((p) => `${at(f)}: ${p}`));
  add('title', [...cardWordProblems(item.title, { max: FACE_LIMITS.title }), ...titlePeopleProblems(item.title)]);
  add('why', cardWordProblems(item.why, { max: 100 }));
  // The face shows the case (the first sentence) and what the person sees or loses (the last).
  add('why', [...firstSentenceProblems(item.why), ...(sentencesOf(item.why).length > 1 ? firstSentenceProblems(item.why, { which: 'last' }) : [])]);
  if (item.decision !== 'reject') add('why', peopleProblems(item.why, { letsSay: true }));
  const ask = item.ask && typeof item.ask === 'object' ? item.ask : null;
  if (ask) {
    add('ask.why', cardWordProblems(ask.why));
    for (const [n, c] of (Array.isArray(ask.choices) ? ask.choices : []).entries()) {
      if (!c || typeof c !== 'object') continue;
      add(`ask.choices[${n}].label`, cardWordProblems(c.label, { max: 15 }));
      add(`ask.choices[${n}].then`, cardWordProblems(c.then));
    }
  }
  return out;
}

/**
 * The prose of a long answer (Ask Claude, the card-questions skill): its paragraphs, with blocks of code,
 * the rows of a table and the code marks inside a sentence taken out, as a person reads past those.
 */
export function answerProse(text) {
  return String(text ?? '').replace(/```[\s\S]*?(```|$)/g, '\n\n').split(/\n\s*\n/)
    .map((p) => p.split('\n').filter((l) => !/^\s*\|/.test(l) && !/^ {4}/.test(l)).join('\n').replace(/`[^`\n]*`/g, 'code').trim())
    .filter((p) => /[A-Za-z0-9]/.test(p));
}

/**
 * What in a long answer to an admin's question breaks the standard (the card-questions skill, "What you write";
 * docs/card-words.md). An answer may run long, with steps, code and a table, so only this is checked: the first
 * paragraph says the result in card words; the first two paragraphs name the people (PEOPLE) and their daily work
 * (DAILY); and no sentence of the prose has more than LIMITS.sentence words. Empty when the answer keeps it.
 */
export function answerProblems(text) {
  const paragraphs = answerProse(text);
  if (!paragraphs.length) return [];
  const out = cardWordProblems(paragraphs[0]).map((p) => `The first paragraph: ${p}`);
  const top = paragraphs.slice(0, 2).join(' ');
  if (!said(PEOPLE, top)) out.push('Names no person in its first two paragraphs. After the result, say who it touches: a translator, a reviewer, an admin, a partner, a developer.');
  if (!said(DAILY, top)) out.push('Names no daily work in its first two paragraphs. Say what that person does or owns that goes wrong: recordings, reviews, a download, an account.');
  const long = paragraphs.slice(1).flatMap(sentencesOf).map((s) => [s, wordsOf(s).length]).filter(([, n]) => n > LIMITS.sentence);
  for (const [s, n] of long.slice(0, 5)) out.push(`A sentence has ${n} words ("${s.slice(0, 60)}..."). Use ${LIMITS.sentence} or fewer: one fact in each sentence.`);
  if (long.length > 5) out.push(`${long.length - 5} more sentences have more than ${LIMITS.sentence} words.`);
  return out;
}

/**
 * What in a change Claude found and sends to the fix team (`fix` in an answer of the card-questions skill) breaks
 * the standard: a title of an issue that names the people, and a problem that starts from them.
 */
export function foundFixProblems(fix) {
  if (!fix || typeof fix !== 'object' || Array.isArray(fix)) return ['Is not an object with a title and a problem.'];
  const out = [];
  if (!String(fix.title ?? '').trim()) out.push('title: Missing.');
  else out.push(...[...cardWordProblems(fix.title, { max: FACE_LIMITS.title }), ...titlePeopleProblems(fix.title)].map((p) => `title: ${p}`));
  if (!String(fix.problem ?? '').trim()) out.push('problem: Missing.');
  else out.push(...[...cardWordProblems(fix.problem), ...peopleProblems(fix.problem)].map((p) => `problem: ${p}`));
  return out;
}

/**
 * A reply of the issue manager in "Talk with Claude" (fix.json `answer`) and the change it offers beside the button
 * "Make this change" (`offer`): the most words of each, and the sentences of an offer (docs/card-words.md "A reply in
 * Talk with Claude"). The Worker keeps at most 1000 and 300 characters.
 */
export const CHAT_LIMITS = { answer: 100, offer: 45, offerSentences: 3 };
/** "main" as a developer says it, for the newest code: "main's steps", "today's main", "on main". */
const MAIN_TALK = /\bmain['’]s\b|\b(?:on|today['’]s)\s+main\b|\b(?:of|from)\s+main\b(?!\s+[a-z])/i;

/**
 * What in a reply of Talk with Claude, or in the offer beside its button, breaks the standard. Caleb Koster,
 * 2026-12-22, on LAN-539: "I have no idea what it's talking about. Is it just saying that it could not reproduce the
 * issue? The recommended action at the bottom is indecipherable to me." The offer said "Put back main's steps in the
 * microphone test, so that the test keeps no wait that was made for the wrong reason." A command the admin must run
 * stays: code blocks, tables and the code marks inside a sentence are not read.
 */
export function chatProblems(answer, offer = null) {
  const out = [];
  const main = (t) => { const m = MAIN_TALK.exec(t)?.[0]; return m ? [`Says "${m}", which only developers know. Say "the newest code" or "the app now".`] : []; };
  const paragraphs = answerProse(answer);
  if (paragraphs.length) {
    const prose = paragraphs.join('\n');
    out.push(...[...cardWordProblems(prose, { max: CHAT_LIMITS.answer }), ...main(prose)].map((p) => `answer: ${p}`));
    if (paragraphs.length === 1 && wordsOf(prose).length < 4) out.push('answer: Has no subject. Say in a whole sentence what the yes or no is about.');
  }
  const o = String(offer ?? '').trim();
  if (o) {
    out.push(...[...cardWordProblems(o, { max: CHAT_LIMITS.offer }), ...main(o)].map((p) => `offer: ${p}`));
    const n = sentencesOf(o).length;
    if (n < 2) out.push('offer: Says only what Claude does. Add a sentence on what is different after it, for whom, or that the problem stays.');
    if (n > CHAT_LIMITS.offerSentences) out.push(`offer: Has ${n} sentences. Use ${CHAT_LIMITS.offerSentences} or fewer.`);
    if (!said(PEOPLE, o) && !/\bpeople\b/i.test(o)) out.push('offer: Names no person. Say for whom something changes, or does not: a translator, a reviewer, an admin, a developer.');
  }
  return out;
}

/** The answers of the card-questions skill (answers.json, web-answers.json): a list of { id, answer }. */
export const isAnswersFile = (value) => Array.isArray(value) && value.length > 0
  && value.every((a) => !!a && typeof a === 'object' && typeof a.id === 'string' && typeof a.answer === 'string');

/** Every string in a JSON value under one of the fields, with its place ("file[0].problem"). */
export function cardTexts(value, fields = CARD_FIELDS, at = '') {
  if (Array.isArray(value)) return value.flatMap((v, i) => cardTexts(v, fields, `${at}[${i}]`));
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => {
    const where = at ? `${at}.${k}` : k;
    if (typeof v === 'string' && fields.includes(k)) return [{ where, text: v, max: k === 'title' ? FACE_LIMITS.title : LIMITS.line, face: FACE_FIELDS.includes(k) }];
    return cardTexts(v, fields, where);
  });
}

/** The issue manager's fix.json (the user-issues skill, "Writing a draft fix"): its verdict is a word of the team's. */
export const isFixFile = (value) => !!value && typeof value === 'object' && !Array.isArray(value) && typeof value.verdict === 'string';

/**
 * The problems in a JSON value's card texts, each as one line: where, then what to do. With the people rule (the
 * default), each line of PEOPLE_FIELDS starts from the people too.
 */
export function fileProblems(value, fields = CARD_FIELDS, { people = true } = {}) {
  // Ask Claude's answers are long: answerProblems checks them, and the change each sends to the fix team.
  if (isAnswersFile(value)) {
    return value.flatMap((a, i) => [...answerProblems(a.answer).map((p) => `[${i}].answer: ${p}`),
      ...(a.fix == null ? [] : foundFixProblems(a.fix).map((p) => `[${i}].fix.${p}`))]);
  }
  const fix = isFixFile(value);
  // The issue manager's `why` stands on the card under "Claude needs your choice" or the reason it waits: card words,
  // short enough that the card shows all of it (LAN-380's ran past the 600 characters it is kept in, and was cut).
  const decision = fix && typeof value.why === 'string' && wordsOf(value.why).length > 2
    ? cardWordProblems(value.why).map((p) => `why: ${p}`) : [];
  // Its reply in Talk with Claude, and the change beside the button there, have rules of their own (chatProblems).
  const chat = fix && fields.includes('answer') ? chatProblems(value.answer, value.offer) : [];
  // The other problems it found, each filed as an issue of its own (scripts/user-issues-others.mjs), with the words of one.
  const others = fix && Array.isArray(value.others) ? value.others.flatMap((o, i) => [...foundFixProblems(o), ...(String(o?.seen ?? '').trim() ? [] : ['seen: Missing. Say what you read or ran that shows the problem.'])].map((p) => `others[${i}].${p}`)) : [];
  const words = [...cardTexts(value, fields).filter(({ where }) => !(fix && where === 'answer')).flatMap(({ where, text, max, face }) => [...cardWordProblems(text, { max }), ...(face ? firstSentenceProblems(text) : [])].map((p) => `${where}: ${p}`)), ...chat, ...decision, ...others, ...(fix ? [...causeProblems(value), ...chainProblems(value)] : [])];
  if (!people) return [...new Set(words)];
  // The fix line of a change (fixWordsProblems): what changes for the people, never how the fix gets in.
  // And how Claude knows the fix works (Caleb Koster, 2026-12-15, on LAN-378: the card said only "Claude wrote the fix").
  const fixLine = fix && CHANGE_VERDICTS.includes(value.verdict) && value.card && typeof value.card === 'object'
    ? [...fixWordsProblems(value.card.solution).map((p) => `card.solution: ${p}`),
      ...(String(value.card.proven ?? '').trim() || String(value.card.notProven ?? '').trim() ? [] : ['card.proven: Missing. Say how you know the fix works, in plain words: what your test does as the person did, and that it fails without the fix and passes with it, or what the two pictures show. When your test does less than the person did, write notProven in its place: what it proves and what it does not.']),
      ...(String(value.card.proven ?? '').trim() && String(value.card.notProven ?? '').trim() ? ['card.notProven: Write proven or notProven, not both. The card shows one of them.'] : [])] : [];
  // A research item's `why` is a people line; the issue manager's is the choice, which `card.problem` starts from the people for.
  const lines = cardTexts(value, Object.keys(PEOPLE_FIELDS)).filter(({ where, text }) => wordsOf(text).length > 2 && !(fix && where === 'why'));
  return [...new Set([...words, ...fixLine, ...lines.flatMap(({ where, text }) => peopleProblems(text, PEOPLE_FIELDS[where.split('.').at(-1)]).map((p) => `${where}: ${p}`))])];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [file, ...fields] = process.argv.slice(2);
  if (!file) {
    console.error('usage: node scripts/card-words.mjs <file.json> [field ...]');
    process.exit(2);
  }
  let problems;
  try {
    problems = fileProblems(JSON.parse(readFileSync(file, 'utf8')), fields.length ? fields : CARD_FIELDS);
  } catch (e) {
    console.error(`${file} could not be read: ${e instanceof Error ? e.message : e}`);
    process.exit(2);
  }
  for (const p of problems) console.log(p);
  console.log(problems.length ? `${problems.length} line${problems.length === 1 ? '' : 's'} to mend (docs/card-words.md)` : 'the words keep the standard');
  process.exit(problems.length ? 1 : 0);
}
