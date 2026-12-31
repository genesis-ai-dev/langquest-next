/**
 * Feedback on the tutorial videos (docs/tutorial-videos.md "Feedback",
 * decisions.md 186, migration *_tutorial_feedback.sql), as the comments job,
 * the app's Worker and the ops dashboard share it: what came in about a
 * video (a comment on YouTube, a code change merged into main, a note on
 * the dashboard), what Claude's nightly look suggests doing about it, and
 * the checks on what that look sends back. Pure: no database, no network.
 */

import { DISGUISE, parseChosenSteps, type ChosenSteps } from '../scripts/watch-model.mjs';

const INPUT_KINDS = ['comment', 'code', 'note'] as const;
type InputKind = (typeof INPUT_KINDS)[number];
/** script: what is said; screen: what is shown or tapped; voice: how it is said; code: the app itself; new: a video not made yet. */
const SUGGESTION_KINDS = ['script', 'screen', 'voice', 'code', 'new'] as const;
type SuggestionKind = (typeof SUGGESTION_KINDS)[number];
/** What an admin told Claude to do with a video, from a card on the ops dashboard: accepted as it is written, never the look's. */
type StoredSuggestionKind = SuggestionKind | 'instruction';

/** An input as `ops.tutorial_input_json` gives it. */
export interface FeedbackInput {
  id: string;
  kind: InputKind;
  tutorial: string | null;
  language: string | null;
  at: string;
  /** A comment's thread id on YouTube; a code change's commit on main. */
  ref: string | null;
  youtubeId: string | null;
  pr: number | null;
  /** A comment as written, a pull request's title, a note. */
  text: string;
  /** A comment in English, or what a code change changes in the video. */
  english: string | null;
  reply: string | null;
  replyEnglish: string | null;
  lookedAt: string | null;
  outcome: string | null;
  /**
   * What a person did with the suggested reply (migration *_tutorial_reply_done.sql): posted it on YouTube, or chose to
   * post none. Null or absent while the reply waits.
   */
  replyDone?: 'posted' | 'none' | null;
  replyDoneAt?: string | null;
}

/** A suggestion as `ops.tutorial_suggestion_json` gives it, with the inputs it answers. */
export interface Suggestion {
  id: string;
  kind: StoredSuggestionKind;
  tutorial: string | null;
  /** An instruction's film language (its log and pictures); null means English. */
  language?: string | null;
  title: string;
  detail: string;
  madeAt: string;
  editedAt: string | null;
  decision: 'accepted' | 'rejected' | null;
  decidedAt: string | null;
  reason: string | null;
  /**
   * Claude accepted it itself, as a clear fix (decisions.md 186, amended 2026-11-16): a change to a video's script,
   * screens or voice, or (2026-12-22) to the app's words of one language other than English, with one right answer
   * that Claude checked. `decidedAt` is when; no person decided it.
   */
  clear?: boolean;
  issue: string | null;
  issueUrl: string | null;
  /**
   * The suggestion this one repeats (its problem's lead): the same problem in another language's film, or seen again
   * on a later night. The dashboard draws a problem as one card, and its issue is the lead's (migration
   * 20261216011500_tutorial_problems.sql). Null for a lead.
   */
  problem?: string | null;
  /** Where Claude's draft pull request for an accepted change to a video is, or null before one is started. */
  fix?: Fix | null;
  /** What the suggestion is about, as the last film run showed it, picked by Claude (decisions.md 186, amended 2026-11-17). */
  pictures?: Picture[];
  /** The same places after its fix was merged and the video filmed again. */
  after?: Picture[];
  /**
   * The fault is no longer there (migration 20261222200000_tutorial_answers.sql): the nightly look saw it gone in a
   * newer film or in a change merged since, and why. The problem ended, and its issue closes as done.
   */
  gone?: { at: string; why: string } | null;
  /** Why it waits on a person, as the last nightly look says: what only a person can choose. Null once answered; also of a change that stopped. */
  waits?: { at: string; why: string } | null;
  /**
   * The change on main that already mended it, as the last look says, when no film shows that yet: nobody has to answer,
   * and the next look judges it against the new film (docs/decisions/2026-12-22-the-look-reads-every-waiting-problem-again.md).
   */
  mended?: { at: string; sha: string } | null;
  /** The languages whose film a look saw this same fault in, each with when. */
  seenIn?: Record<string, string>;
  /** Where the fix in the app is, once an admin said "Fix it" (`ops.tutorial_app_json`); null before. */
  app?: AppFix | null;
  inputs: FeedbackInput[];
}

/**
 * "Fix it": the agent team changes the app for a suggestion, and the fix merges on the preset rules with no tap, then
 * the video is filmed again (docs/decisions/2026-11-21-fix-it-sends-a-video-suggestion-to-the-agent-team.md).
 * `askFirst`: the admin asked to see the change before it merges. `handed`: the video fix run handed it over (the
 * cause of an accepted change is in the app). The instructions on the suggestion's Linear issue, the newest first
 * (the first is "Fix it" itself, later ones "merge it" and the like); the agent team's record of the issue
 * (ops.user_issue_fixes) once it wrote one; when the video was sent to be filmed again after the merge, and when
 * its new film came in.
 */
export interface AppFix {
  askedAt: string;
  askFirst?: boolean;
  handed?: boolean;
  /** Claude's look, or the video fix run for a change Claude accepted itself, asked for it: no admin did (docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md). */
  byClaude?: boolean;
  notes: { at: string; text: string; takenAt: string | null; tries: number; answeredAt: string | null; result: 'changed' | 'answered' | 'none' | null; answer: string | null; pr: number | null }[];
  fix: {
    decision: 'merge' | 'waits' | 'none'; reason: string | null; why: string | null; pr: number | null; verdict: string | null;
    summary: string | null; cause: string | null; review: string | null; runUrl: string | null; at: string; before: boolean; beforeAfter: boolean;
  } | null;
  refilmAt?: string | null;
  refilmPr?: number | null;
  filmedAt?: string | null;
}

/**
 * A picture of what a suggestion is about (decisions.md 186, amended 2026-11-17), from the last film run in a
 * language (the `tutorials-<language>` artifact of tutorials.yml): a step's screen as the night's try saw it
 * (`step`, steps/NN.png), a still of the film the frame check found wrong (`still`, check/NN.jpg, `at` seconds
 * into the film), or the screen where a film stopped (`stopped`, failed-step-N.png). Claude picks it, says in
 * `caption` what to look at, and may ring that place: `ring` is x, y, width and height as parts of the picture,
 * from its top left. The file is kept by its bytes' hash (`picture`) and served at /api/tutorial-pictures/.
 */
const PICTURE_KINDS = ['step', 'still', 'stopped'] as const;
type PictureKind = (typeof PICTURE_KINDS)[number];
export interface Picture {
  picture: string;
  language: string;
  tutorial: string;
  kind: PictureKind;
  /** The step's number from 1, or the still's. */
  n: number;
  /** A still's time in the film, in seconds. */
  at?: number;
  caption: string;
  ring?: [number, number, number, number];
}
/** At most this many pictures for a suggestion, before or after; a caption's length; a picture's size. */
export const PICTURE_MAX = { pictures: 6, caption: 300, bytes: 3 * 1024 * 1024 } as const;
/** A picture's name: its bytes' SHA-256 and its kind of file. */
export const PICTURE_FILE = /^([0-9a-f]{64})\.(png|jpg)$/;

/**
 * Where Claude's fix for an accepted change to a video's script, screens or voice is (decisions.md 186,
 * amended 2026-11-13 and 2026-11-16): `working`, a run is writing it; `open`, its pull request runs its
 * checks and merges itself when they pass; `merged`, the film run after the merge films the video again;
 * `closed`, closed without a merge by a person; `failed`, Claude wrote no fix, the second check stopped it,
 * or its checks failed (the run closed it), and `note` says why; `unneeded`, the video already does what
 * the suggestion says, and `note` says how.
 */
const FIX_STATES = ['working', 'open', 'merged', 'closed', 'failed', 'unneeded'] as const;
type FixState = (typeof FIX_STATES)[number];
interface Fix {
  state: FixState;
  /** The pull request: null while working, and when no fix was opened. */
  pr: number | null;
  at: string;
  /** The Actions run that wrote it. */
  run: string | null;
  note: string | null;
  /** How many times Claude started it, and when a nightly look started it again after it stopped (scripts/watch-model.mjs triesAgain). */
  tries?: number;
  again?: string | null;
}
/**
 * The changes Claude makes once a person accepts them, and an admin's instruction (accepted as written); a code
 * change becomes an issue, unless Claude accepted it itself (`clearKind`), and a new video is made by a person.
 */
export const FIXABLE_KINDS: readonly StoredSuggestionKind[] = ['script', 'screen', 'voice', 'instruction'];

export const REPOSITORY = 'genesis-ai-dev/langquest-next';
/** A Linear issue's title starts with this, as the nightly's start with "Nightly: ". */
const ISSUE_PREFIX = 'Tutorial feedback: ';

/** Where an input is: a comment under its video, lit (`lc`), or YouTube Studio's comments when on no video; a code change's pull request or commit. */
export function inputLink(i: Pick<FeedbackInput, 'kind' | 'ref' | 'youtubeId' | 'pr'>): string | null {
  if (i.kind === 'comment') return i.youtubeId && i.ref ? `https://www.youtube.com/watch?v=${i.youtubeId}&lc=${i.ref}` : 'https://studio.youtube.com';
  if (i.kind === 'code') return i.pr ? `https://github.com/${REPOSITORY}/pull/${i.pr}` : i.ref ? `https://github.com/${REPOSITORY}/commit/${i.ref}` : null;
  return null;
}

/** The Linear issue for an accepted code change: what to change, what it answers and where. Never who wrote a comment. */
export function issueOf(s: Suggestion, languageName: (code: string) => string): { title: string; description: string } {
  const quote = (t: string) => t.split('\n').map((l) => `> ${l}`).join('\n');
  const answers = s.inputs.flatMap((i) => {
    const link = inputLink(i);
    const where = i.kind === 'comment' ? `A comment on the ${languageName(i.language ?? 'en')} channel, ${i.at.slice(0, 10)}`
      : i.kind === 'code' ? `A change merged into main, ${i.at.slice(0, 10)}` : `A note on the ops dashboard, ${i.at.slice(0, 10)}`;
    return [`${where}${link ? ` (${link})` : ''}:`, '', quote(i.english ?? i.text), ''];
  });
  return {
    title: `${ISSUE_PREFIX}${s.title}`.slice(0, 255),
    description: [
      s.detail, '',
      ...(s.tutorial ? [`Video: ${s.tutorial}`, ''] : []),
      ...(answers.length ? ['What it answers:', '', ...answers] : []),
      ...(s.reason && s.decision === 'accepted' ? [`Accepted with: ${s.reason}`, ''] : []),
      ...(s.fix?.state === 'failed' && s.fix.note ? [`When Claude tried to change the video: ${s.fix.note.replace(/^why=\w+\n/, '').trim()}`, ''] : []),
      ...(s.app ? [s.app.byClaude
        ? 'Claude\'s look at the films found this fault of the app: the agent team changes the app (docs/agent-team.md). The fix merges with no person when it keeps the agent team\'s rule, and then the video is filmed again. A choice about how the app looks or works waits for a developer, with the change ready.'
        : s.app.handed
        ? 'An admin accepted this change, and Claude found that its cause is in the app: the agent team changes the app (docs/agent-team.md). The fix merges with no person when it keeps the agent team\'s rule, and then the video is filmed again.'
        : `An admin said "Fix it" on the ops dashboard: the agent team changes the app (docs/agent-team.md). ${s.app.askFirst ? 'The admin asked to see the change before it merges.' : 'The fix merges with no person when it keeps the agent team\'s rule, and then the video is filmed again.'}`, ''] : []),
      s.app?.byClaude ? 'Found by Claude in its nightly look at the films (docs/tutorial-videos.md, decisions.md 186).'
        : s.decision === 'accepted' ? 'Suggested by Claude and accepted on the ops dashboard (docs/tutorial-videos.md, decisions.md 186).'
        : 'Claude found this problem in its nightly look at the films. It waits for an answer on the ops dashboard, on the Tutorial videos page: one card for this problem, with this issue\'s number (docs/tutorial-videos.md, decisions.md 186, amended 2026-12-16).'
    ].join('\n')
  };
}

// ---- what Claude's nightly look sends back (POST /api/tutorial-review) ------------------------------

const TUTORIAL = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{40}$/;
const KEY = /^[A-Za-z0-9_-]{1,40}$/;
const LANGUAGE = /^[a-z]{2,3}(-[A-Z][a-z]{3})?$/;
/**
 * Whether Claude may accept a suggestion itself as clear, and make it: a change to a video, or the app's words of ONE
 * language other than English (kind `code` with that `language`); never the rest of the app, or a new video
 * (docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md). As `ops.tutorial_clear_kind`.
 */
export function clearKind(kind: string, language: string | null | undefined): boolean {
  return ['script', 'screen', 'voice'].includes(kind) || (kind === 'code' && !!language && language !== 'en');
}
const RUN = new RegExp(`^https://github\\.com/${REPOSITORY.replace('/', '\\/')}/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$`);
/**
 * The phone's disguise (decisions.md 171, DISGUISE in scripts/watch-model.mjs, which the nightly look's script
 * reads too): no video, reply or suggestion shows or explains it. A look whose reply or suggestion names it is
 * refused whole; a person answers such a comment.
 */
export { DISGUISE };
const noDisguise = (s: string, where: string): string => {
  if (DISGUISE.test(s)) throw new ReviewError(`${where}: never the phone's disguise (decisions.md 171)`);
  return s;
};
/** More than a night could bring; a look past them is refused whole. */
const REVIEW_MAX = { code: 200, comments: 2000, looked: 4000, suggestions: 200, attach: 200, inputs: 100, pictures: 400, accept: 200, gone: 200, waits: 200, mended: 200, sameFault: 400 } as const;

/** A code change Claude found, under a key its suggestions can name. */
interface CodeInput { key: string; sha: string; tutorial: string; pr: number | null; title: string; english: string; at: string }

/** What one look made: checked here before the database checks it again (`ops_tutorial_reviewed`). */
export interface Review {
  sha: string;
  runUrl: string;
  code: CodeInput[];
  comments: { id: string; english: string; reply: string; replyEnglish: string }[];
  looked: { input: string; outcome: string | null }[];
  /**
   * `clear`: Claude accepts it itself (only what `clearKind` allows, about one video); `language`: the film
   * it is about, when that is not English (a film that fails or is held in one language); `same`: the open
   * suggestion of the same video this one repeats (the same problem in another language, or seen again), which
   * makes them one problem, with one card and one Linear issue. `app`: a fault of the app itself, which the agent
   * team fixes with no person's word first (only kind `code` about one video, never a repeat).
   */
  suggestions: { kind: SuggestionKind; tutorial: string | null; language: string | null; clear: boolean; app: boolean; title: string; detail: string; inputs: string[]; pictures: Picture[]; same: string | null }[];
  attach: { suggestion: string; inputs: string[] }[];
  /**
   * Pictures for a suggestion made before: `now`, for one that has none yet or still waits for a person; `after`,
   * for one whose fix was merged, from a film run after the merge. A `now` entry may also say a waiting
   * suggestion's `title` and `detail` again in plain words, which the database keeps unless an admin edited it.
   */
  pictures: { suggestion: string; when: 'now' | 'after'; pictures: Picture[]; title?: string; detail?: string }[];
  /**
   * Waiting suggestions the look now finds clear, and accepts itself (decisions.md 186, amended 2026-12-14): the
   * database takes only one about one video that `clearKind` allows, that no admin edited, and that no comment asked
   * for (`ops_tutorial_reviewed`). `language`: for a `code` suggestion that names none, whose words it changes.
   * `app`: the cause is in the app, so the agent team changes the app and not the video
   * (docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md). Also a change that stopped before its
   * third try, which starts again: `how` says what the next try does another way.
   */
  accept: { suggestion: string; language: string | null; app: boolean; how: string | null }[];
  /**
   * Suggestions whose fault is no longer there, and how the look saw it: the newest film shows it right, or the
   * change `sha` merged into main since mended it. The workflow checks each (`goneRefusal` in
   * scripts/tutorial-review.mjs) and leaves out one that nothing newer than the suggestion shows.
   */
  gone: { suggestion: string; why: string; sha: string | null }[];
  /** Why each other waiting suggestion needs a person: what only a person can choose, in plain words for its card. */
  waits: { suggestion: string; why: string }[];
  /** Suggestions that a change on main already mended, which no film shows yet, and when that change was made (the workflow says). */
  mended: { suggestion: string; sha: string; at: string }[];
  /** The films that show the fault of an older suggestion again. */
  sameFault: { suggestion: string; language: string }[];
}

export class ReviewError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReviewError';
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function text(o: Obj, field: string, where: string, max: number, min = 1): string {
  const v = o[field];
  if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw new ReviewError(`${where}.${field}: text of ${min} to ${max} characters`);
  return v.trim();
}

function list(o: Obj, field: string, max: number): unknown[] {
  const v = o[field] ?? [];
  if (!Array.isArray(v) || v.length > max) throw new ReviewError(`${field}: a list of at most ${max}`);
  return v;
}

const isPart = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

/** A suggestion's pictures, as the workflow sends them (named by hash); a ReviewError says the first thing wrong. */
function parsePictures(o: Obj, where: string): Picture[] {
  return list(o, 'pictures', PICTURE_MAX.pictures).map((p, n) => {
    const at = `${where}.pictures[${n}]`;
    if (!isObj(p)) throw new ReviewError(`${at}: an object`);
    const picture = p['picture'];
    if (typeof picture !== 'string' || !PICTURE_FILE.test(picture)) throw new ReviewError(`${at}.picture: a picture's file from the last film run`);
    const language = p['language'];
    if (typeof language !== 'string' || !LANGUAGE.test(language)) throw new ReviewError(`${at}.language: an app language's code`);
    const tutorial = p['tutorial'];
    if (typeof tutorial !== 'string' || !TUTORIAL.test(tutorial) || tutorial.length > 80) throw new ReviewError(`${at}.tutorial: a video's id`);
    const kind = p['kind'];
    if (typeof kind !== 'string' || !(PICTURE_KINDS as readonly string[]).includes(kind)) throw new ReviewError(`${at}.kind: one of ${PICTURE_KINDS.join(', ')}`);
    const num = p['n'];
    if (!Number.isInteger(num) || (num as number) < 1 || (num as number) > 500) throw new ReviewError(`${at}.n: a step's or still's number`);
    const time = p['at'];
    if (time !== undefined && time !== null && !(typeof time === 'number' && Number.isFinite(time) && time >= 0 && time < 36_000)) throw new ReviewError(`${at}.at: seconds into the film`);
    const ring = p['ring'];
    if (ring !== undefined && ring !== null && !(Array.isArray(ring) && ring.length === 4 && ring.every(isPart)
      && (ring[2] as number) > 0 && (ring[3] as number) > 0 && (ring[0] as number) + (ring[2] as number) <= 1.001 && (ring[1] as number) + (ring[3] as number) <= 1.001)) {
      throw new ReviewError(`${at}.ring: x, y, width and height, each a part of the picture from 0 to 1, inside it`);
    }
    return {
      picture, language, tutorial, kind: kind as PictureKind, n: num as number,
      ...(typeof time === 'number' ? { at: Math.round(time * 100) / 100 } : {}),
      caption: noDisguise(text(p, 'caption', at, PICTURE_MAX.caption), `${at}.caption`),
      ...(Array.isArray(ring) ? { ring: ring.map((x) => Math.round((x as number) * 1000) / 1000) as [number, number, number, number] } : {})
    };
  });
}

/** What Claude's look sent, checked; a ReviewError says the first thing wrong. */
export function parseReview(input: unknown): Review {
  const codeKeys = new Set<string>();
  if (!isObj(input)) throw new ReviewError('not an object');
  if (typeof input['sha'] !== 'string' || !SHA.test(input['sha'])) throw new ReviewError('sha: a commit on main');
  if (typeof input['runUrl'] !== 'string' || !RUN.test(input['runUrl'])) throw new ReviewError(`runUrl: a run of ${REPOSITORY}`);
  const ref = (v: unknown, where: string) => {
    if (typeof v !== 'string' || !(UUID.test(v) || codeKeys.has(v))) throw new ReviewError(`${where}: an input's id or a code change's key`);
    return v;
  };
  const code = list(input, 'code', REVIEW_MAX.code).map((c, n) => {
    const where = `code[${n}]`;
    if (!isObj(c)) throw new ReviewError(`${where}: an object`);
    const key = text(c, 'key', where, 40);
    const tutorial = text(c, 'tutorial', where, 80);
    const pr = c['pr'] ?? null;
    if (!KEY.test(key) || UUID.test(key) || codeKeys.has(key)) throw new ReviewError(`${where}.key: a new key of letters, digits, - and _`);
    if (typeof c['sha'] !== 'string' || !SHA.test(c['sha'])) throw new ReviewError(`${where}.sha: a commit`);
    if (!TUTORIAL.test(tutorial)) throw new ReviewError(`${where}.tutorial: a video's id`);
    if (pr !== null && !(Number.isInteger(pr) && (pr as number) > 0 && (pr as number) <= 10_000_000)) throw new ReviewError(`${where}.pr: a pull request's number or null`);
    const at = text(c, 'at', where, 40);
    if (Number.isNaN(Date.parse(at))) throw new ReviewError(`${where}.at: a time`);
    codeKeys.add(key);
    return { key, sha: c['sha'], tutorial, pr: pr as number | null, title: text(c, 'title', where, 1000), english: text(c, 'english', where, 5000), at };
  });
  const comments = list(input, 'comments', REVIEW_MAX.comments).map((c, n) => {
    const where = `comments[${n}]`;
    if (!isObj(c) || typeof c['id'] !== 'string' || !UUID.test(c['id'])) throw new ReviewError(`${where}.id: an input's id`);
    return {
      id: c['id'], english: text(c, 'english', where, 5000), reply: noDisguise(text(c, 'reply', where, 2000, 0), `${where}.reply`),
      replyEnglish: noDisguise(text(c, 'replyEnglish', where, 2000, 0), `${where}.replyEnglish`)
    };
  });
  const looked = list(input, 'looked', REVIEW_MAX.looked).map((l, n) => {
    const where = `looked[${n}]`;
    if (!isObj(l)) throw new ReviewError(`${where}: an object`);
    const outcome = l['outcome'] === null || l['outcome'] === undefined || l['outcome'] === '' ? null : text(l, 'outcome', where, 500);
    return { input: ref(l['input'], `${where}.input`), outcome };
  });
  const refs = (o: Obj, where: string) => list(o, 'inputs', REVIEW_MAX.inputs).map((r, k) => ref(r, `${where}.inputs[${k}]`));
  const suggestions = list(input, 'suggestions', REVIEW_MAX.suggestions).map((s, n) => {
    const where = `suggestions[${n}]`;
    if (!isObj(s)) throw new ReviewError(`${where}: an object`);
    const kind = s['kind'];
    if (typeof kind !== 'string' || !(SUGGESTION_KINDS as readonly string[]).includes(kind)) throw new ReviewError(`${where}.kind: one of ${SUGGESTION_KINDS.join(', ')}`);
    const tutorial = s['tutorial'] ?? null;
    if (kind === 'new' ? tutorial !== null : tutorial !== null && (typeof tutorial !== 'string' || !TUTORIAL.test(tutorial) || tutorial.length > 80)) {
      throw new ReviewError(`${where}.tutorial: ${kind === 'new' ? 'null for a new video' : "a video's id, or null"}`);
    }
    const clear = s['clear'] ?? false;
    if (typeof clear !== 'boolean') throw new ReviewError(`${where}.clear: true or false`);
    const language = s['language'] ?? null;
    if (clear && !(tutorial !== null && clearKind(kind, typeof language === 'string' ? language : null))) {
      throw new ReviewError(`${where}.clear: only a change to one video's script, screen or voice, or a code suggestion about the app's words in one language other than English`);
    }
    if (language !== null && (typeof language !== 'string' || !LANGUAGE.test(language) || tutorial === null)) throw new ReviewError(`${where}.language: an app language's code for the video's film, or null`);
    const app = s['app'] ?? false;
    if (typeof app !== 'boolean') throw new ReviewError(`${where}.app: true or false`);
    if (app && (kind !== 'code' || tutorial === null || clear)) throw new ReviewError(`${where}.app: only on a code suggestion about one video, and not with clear`);
    const pictures = parsePictures(s, where);
    if (pictures.length && tutorial === null) throw new ReviewError(`${where}.pictures: only for a suggestion about a video`);
    const same = s['same'] ?? null;
    if (same !== null && (typeof same !== 'string' || !UUID.test(same) || tutorial === null)) throw new ReviewError(`${where}.same: an open suggestion's id, of the same video, or null`);
    if (app && same !== null) throw new ReviewError(`${where}.app: not on a repeat; put the suggestion it repeats in accept with "app": true`);
    return {
      kind: kind as SuggestionKind, tutorial: tutorial as string | null, language: language as string | null, clear, app, same: same as string | null,
      title: noDisguise(text(s, 'title', where, 200), `${where}.title`),
      detail: noDisguise(text(s, 'detail', where, 4000), `${where}.detail`), inputs: refs(s, where), pictures
    };
  });
  const attach = list(input, 'attach', REVIEW_MAX.attach).map((a, n) => {
    const where = `attach[${n}]`;
    if (!isObj(a) || typeof a['suggestion'] !== 'string' || !UUID.test(a['suggestion'])) throw new ReviewError(`${where}.suggestion: an open suggestion's id`);
    return { suggestion: a['suggestion'], inputs: refs(a, where) };
  });
  const pictures = list(input, 'pictures', REVIEW_MAX.pictures).map((p, n) => {
    const where = `pictures[${n}]`;
    if (!isObj(p) || typeof p['suggestion'] !== 'string' || !UUID.test(p['suggestion'])) throw new ReviewError(`${where}.suggestion: a suggestion's id`);
    const when = p['when'] ?? 'now';
    if (when !== 'now' && when !== 'after') throw new ReviewError(`${where}.when: now or after`);
    const shown = parsePictures(p, where);
    const words = {
      ...(p['title'] === undefined ? {} : { title: noDisguise(text(p, 'title', where, 200), `${where}.title`) }),
      ...(p['detail'] === undefined ? {} : { detail: noDisguise(text(p, 'detail', where, 4000), `${where}.detail`) })
    };
    if (when === 'after' && Object.keys(words).length) throw new ReviewError(`${where}: new words only with when now`);
    if (!shown.length && !Object.keys(words).length) throw new ReviewError(`${where}.pictures: at least one, or new words`);
    return { suggestion: p['suggestion'], when: when as 'now' | 'after', pictures: shown, ...words };
  });
  const accept = (input['accept'] === undefined ? [] : list(input, 'accept', REVIEW_MAX.accept)).map((a, n) => {
    const where = `accept[${n}]`;
    if (!isObj(a) || typeof a['suggestion'] !== 'string' || !UUID.test(a['suggestion'])) throw new ReviewError(`${where}.suggestion: a waiting suggestion's id`);
    const language = a['language'] ?? null;
    if (language !== null && (typeof language !== 'string' || !LANGUAGE.test(language))) throw new ReviewError(`${where}.language: an app language's code, or leave it out`);
    const app = a['app'] ?? false;
    if (typeof app !== 'boolean') throw new ReviewError(`${where}.app: true or false`);
    // Of a change that stopped: what the next try does another way (docs/decisions/2026-12-22-the-look-reads-every-waiting-problem-again.md).
    const how = a['how'] === undefined || a['how'] === null ? null : noDisguise(text(a, 'how', where, 300), `${where}.how`);
    return { suggestion: a['suggestion'], language: language as string | null, app, how };
  });
  const answered = (field: 'gone' | 'waits', max: number) => list(input, field, REVIEW_MAX[field]).map((a, n) => {
    const where = `${field}[${n}]`;
    if (!isObj(a) || typeof a['suggestion'] !== 'string' || !UUID.test(a['suggestion'])) throw new ReviewError(`${where}.suggestion: a waiting suggestion's id`);
    return { suggestion: a['suggestion'], why: noDisguise(text(a, 'why', where, max), `${where}.why`), sha: a['sha'] ?? null };
  });
  const gone = answered('gone', 900).map((g, n) => {
    if (g.sha !== null && (typeof g.sha !== 'string' || !SHA.test(g.sha))) throw new ReviewError(`gone[${n}].sha: a commit on main, or leave it out`);
    return { ...g, sha: g.sha as string | null };
  });
  const waits = answered('waits', 300).map(({ suggestion, why }) => ({ suggestion, why }));
  // Those about a film alone (no `suggestion`) are the look's own check (scripts/tutorial-review.mjs filmProblems): nothing keeps them.
  const mended = list(input, 'mended', REVIEW_MAX.mended).flatMap((m, n) => {
    const where = `mended[${n}]`;
    if (!isObj(m) || typeof m['sha'] !== 'string' || !SHA.test(m['sha'])) throw new ReviewError(`${where}.sha: the change on main that mended it`);
    if (m['suggestion'] === undefined || m['suggestion'] === null) return [];
    if (typeof m['suggestion'] !== 'string' || !UUID.test(m['suggestion'])) throw new ReviewError(`${where}.suggestion: a waiting suggestion's id`);
    if (typeof m['at'] !== 'string' || Number.isNaN(Date.parse(m['at']))) return [];
    return [{ suggestion: m['suggestion'], sha: m['sha'], at: m['at'] }];
  });
  const sameFault = list(input, 'sameFault', REVIEW_MAX.sameFault).map((m, n) => {
    const where = `sameFault[${n}]`;
    if (!isObj(m) || typeof m['suggestion'] !== 'string' || !UUID.test(m['suggestion'])) throw new ReviewError(`${where}.suggestion: a waiting suggestion's id`);
    if (typeof m['language'] !== 'string' || !LANGUAGE.test(m['language'])) throw new ReviewError(`${where}.language: an app language's code`);
    return { suggestion: m['suggestion'], language: m['language'] };
  });
  return { sha: input['sha'], runUrl: input['runUrl'], code, comments, looked, suggestions, attach, pictures, accept, gone, waits, mended, sameFault };
}

// ---- where each fix is, as the fix jobs say it (POST /api/tutorial-review/fixes) -------------------

/** A fix's move, as the fix jobs send it and `ops_tutorial_fixed` takes it. */
/**
 * A suggestion's move. `app`: with `failed`, Claude found that the cause is in the app, not the video, and the
 * change goes to the agent team (ops_tutorial_fix_to_app; docs/decisions/2026-11-21-fix-it-sends-a-video-suggestion-to-the-agent-team.md).
 */
export interface FixUpdate { id: string; state: FixState; pr: number | null; note: string | null; app?: boolean }
/** A fix in the app whose pull request merged, and whose video the run sent to be filmed again. */
export interface Refilmed { id: string; pr: number }
/**
 * A change whose fix failed, that a pull request of its own fixed later: the pull request, when it merged, and the
 * file Claude named as the cause that it changed (null when it names the suggestion). `ops_tutorial_fixed_elsewhere`.
 */
export interface FixedElsewhere { id: string; pr: number; mergedAt: string; file: string | null }
/** A file in the repository, as GitHub names it. */
const FILE = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+){0,15}$/;
/** More than a run could send; a list past it is refused whole. */
export const FIX_UPDATES_MAX = 50;

/**
 * What Claude reads an admin's instruction as and the steps it chose, before the change begins
 * (docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md).
 */
export type FixPlan = { id: string } & ChosenSteps;

/** What a fix run sent: the run it is, and each suggestion's move. A ReviewError says the first thing wrong. */
export function parseFixUpdates(input: unknown): { runUrl: string; updates: FixUpdate[]; refilmed: Refilmed[]; fixedElsewhere: FixedElsewhere[]; plans: FixPlan[] } {
  if (!isObj(input)) throw new ReviewError('not an object');
  if (typeof input['runUrl'] !== 'string' || !RUN.test(input['runUrl'])) throw new ReviewError(`runUrl: a run of ${REPOSITORY}`);
  const updates = list(input, 'updates', FIX_UPDATES_MAX).map((u, n) => {
    const where = `updates[${n}]`;
    if (!isObj(u) || typeof u['id'] !== 'string' || !UUID.test(u['id'])) throw new ReviewError(`${where}.id: a suggestion's id`);
    const state = u['state'];
    if (typeof state !== 'string' || !(FIX_STATES as readonly string[]).includes(state)) throw new ReviewError(`${where}.state: one of ${FIX_STATES.join(', ')}`);
    const pr = u['pr'] ?? null;
    if (pr !== null && !(Number.isInteger(pr) && (pr as number) > 0 && (pr as number) <= 10_000_000)) throw new ReviewError(`${where}.pr: a pull request's number or null`);
    if (pr === null && ['open', 'merged', 'closed'].includes(state)) throw new ReviewError(`${where}.pr: the pull request, for ${state}`);
    // Why there is no fix: only for the dashboard, which is private.
    const note = u['note'] === null || u['note'] === undefined || u['note'] === '' ? null : text(u, 'note', where, 1000);
    const app = u['app'] ?? false;
    if (typeof app !== 'boolean' || (app && state !== 'failed')) throw new ReviewError(`${where}.app: true only with failed`);
    return { id: u['id'], state: state as FixState, pr: pr as number | null, note, ...(app ? { app: true } : {}) };
  });
  const refilmed = (input['refilmed'] === undefined ? [] : list(input, 'refilmed', FIX_UPDATES_MAX)).map((r, n) => {
    const where = `refilmed[${n}]`;
    if (!isObj(r) || typeof r['id'] !== 'string' || !UUID.test(r['id'])) throw new ReviewError(`${where}.id: a suggestion's id`);
    const pr = r['pr'];
    if (!(Number.isInteger(pr) && (pr as number) > 0 && (pr as number) <= 10_000_000)) throw new ReviewError(`${where}.pr: the pull request that merged`);
    return { id: r['id'], pr: pr as number };
  });
  const fixedElsewhere = (input['fixedElsewhere'] === undefined ? [] : list(input, 'fixedElsewhere', FIX_UPDATES_MAX)).map((r, n) => {
    const where = `fixedElsewhere[${n}]`;
    if (!isObj(r) || typeof r['id'] !== 'string' || !UUID.test(r['id'])) throw new ReviewError(`${where}.id: a suggestion's id`);
    const pr = r['pr'];
    if (!(Number.isInteger(pr) && (pr as number) > 0 && (pr as number) <= 10_000_000)) throw new ReviewError(`${where}.pr: the pull request that merged`);
    const mergedAt = r['mergedAt'];
    if (typeof mergedAt !== 'string' || mergedAt.length > 40 || !Number.isFinite(Date.parse(mergedAt))) throw new ReviewError(`${where}.mergedAt: when it merged`);
    const file = r['file'] === null || r['file'] === undefined ? null : r['file'];
    if (file !== null && (typeof file !== 'string' || !FILE.test(file) || file.split('/').some((x) => x === '.' || x === '..'))) throw new ReviewError(`${where}.file: a path in the repository, or null`);
    return { id: r['id'], pr: pr as number, mergedAt, file: file as string | null };
  });
  const plans = (input['plans'] === undefined ? [] : list(input, 'plans', FIX_UPDATES_MAX)).map((p, n) => {
    const where = `plans[${n}]`;
    if (!isObj(p) || typeof p['id'] !== 'string' || !UUID.test(p['id'])) throw new ReviewError(`${where}.id: a suggestion's id`);
    return { id: p['id'], ...parseChosenSteps(p, (m) => new ReviewError(`${where}.${m}`)) };
  });
  return { runUrl: input['runUrl'], updates, refilmed, fixedElsewhere, plans };
}
