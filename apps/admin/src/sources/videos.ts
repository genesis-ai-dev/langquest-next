import { UI_LANGUAGES, type UiLanguage } from '@langquest-next/core';
import { CHANNELS, type ChannelLanguage } from '../../../../server/youtube';
import type { AppFix, FeedbackInput, Picture, Suggestion } from '../../../../server/tutorialFeedback';
import type { HeldFilm, StoppedFilm } from '../../../../server/tutorialIntakeModel';
import { filmAnswer, filmAt, mergesBeforeFilms, settingsOf } from '../../../../server/tutorialStages';
import { claudeNext, newFilmOf, type FilmAnswer, type FilmFile } from '../../../../server/tutorialRefilm';
import { diagConnection, withDiag, type Query } from '../db';
import { failed, ok, type Section } from '../section';
import type { NotePlan } from './claudeRun';
import { filmingSection, type Filming } from './filming';
import { changeLine, type LineChange } from './videoLine';
import { youtubeUse, type YouTubeRun, type YouTubeUse } from './youtubeUse';
import { videoStages, type ReviewRun, type ReviewRuns, type StageRead, type VideoStages } from './videoStages';
import { fixesSection, type FixPr } from './fixes';
import { githubApi, type GitHubEnv } from './githubApi';
import { waysOf, type IssueFacts, type Ways, type Why } from '../../../../server/issueWay';
import { WAY_WORDS } from '../wayWords';
import { tutorialsOf, type CardRecord, type Feedback, type Tutorials } from './ops';
import { fixNoteParts, plainEnough, sentencesOf, WHY_STOPPED, type WhyStopped } from '../../../../scripts/card-words.mjs';
import { FLOW_LIMITS } from '../../../../server/flow';
import { VIDEO_TRIES } from '../../../../server/tutorialStages';
import { triesAgain } from '../../../../scripts/watch-model.mjs';

/**
 * The tutorial videos as three lists (docs/tutorial-videos.md "On the ops
 * dashboard", decisions.md 186 amended 2026-11-13 and 2026-11-16): every video
 * in each app language with its state and a timeline of what happened to it;
 * what an admin must do (answer a suggestion, say what to do when Claude could
 * not make a change, post a suggested reply and say so, publish, connect a
 * channel); and what
 * the workers do now or tonight (filming, checks of slotted videos, fixes being
 * written or merging themselves, comments to read, uploads). A fourth list is
 * the record of every change Claude made to a video, with its pull request:
 * a clear fix merges itself, so no person sees it except here. The page draws them as four tabs
 * (pageVideos.ts, docs/decisions/2026-11-19-the-tutorial-videos-page-opens-on-what-waits-on-you.md).
 * Read from four places: the database
 * (diag.ops_tutorial_films, ops_tutorial_feedback, ops_tutorials), each
 * language's status-<language>.json in the public `tutorials` release (the
 * nightly writes it, e2e/tutorials/nightly.ts), the filming run on GitHub
 * (sources/filming.ts), and the languages filmed each night (the dashboard's switches, else tutorials.yml).
 * It raises no alerts: the parts it draws on already raise theirs.
 */

// ---- what it reads ------------------------------------------------------------------------------

/** One film from diag.ops_tutorial_films(). */
export interface FilmRow {
  tutorial: string; language: string; sha256: string; madeAt: string;
  chosenAt: string | null; publishedAt: string | null; youtubeId: string | null; failed: string | null; failedAt: string | null;
}

/**
 * A film's place in the upload order, and what its score is made of, from diag.ops_tutorial_queue()
 * (docs/decisions/2026-12-28-the-upload-order-is-a-score.md). `place`: null when it uses no upload; `first`: YouTube has
 * no film of the video in this language; `wrong`: 3, 1 or 0, null with `first`; `rated`: Claude compared the two films.
 */
export interface UploadScore { place: number | null; first: boolean; wrong: 0 | 1 | 3 | null; why: string | null; rated: boolean; views: number; score: number | null }
type QueueRow = UploadScore & { tutorial: string; language: string; sha256: string };

/** A change a cause or a slot names (e2e/tutorials/why.ts Ref). */
interface Ref { sha: string; pr: number | null; subject: string }
/** Why a film was made (e2e/tutorials/why.ts Cause). */
type Cause =
  | { kind: 'new' | 'asked' | 'frame' }
  | { kind: 'script'; changes: Ref[] }
  | { kind: 'screen'; steps: number[]; screens: string[]; changes: Ref[]; shared?: true };

/** status-<language>.json, as the nightly writes it (e2e/tutorials/nightly.ts). */
export interface StatusFile {
  language: string; commit: string | null; at: string;
  videos: {
    tutorial: string; title: string;
    tonight: 'filmed' | 'held' | 'failed' | 'same' | 'waits' | 'not tried';
    /** `waits`: the changes to its screens collect until this day, and one film then has them all (e2e/tutorials/collect.ts). */
    until?: string;
    film: { sha256: string; filmedAt: string | null; commit: string | null; why: Cause[] | null } | null;
    why: Cause[]; slots: (Ref & { screens: string[] })[]; checked: (Ref & { screens: string[] })[];
    held?: string[];
    /** The held film and the stills the frame check found wrong in it, in R2 for the card (nightly.ts, tutorialIntake.ts). */
    heldFilm?: HeldFilm;
    /** The screen where a film stopped, kept the same way. */
    stopped?: StoppedFilm;
    /** When a fix's test film came in as this video's newest film, after the file's own run, and which pull request made it. */
    at?: string; testFilm?: { pr: number; filmedAt?: string };
    /** What the newest film shows of the problems that waited for an answer when it was made (server/tutorialRefilm.ts). */
    open?: { at: string; answers: FilmAnswer[] };
  }[];
}

/**
 * A suggestion's fix (server/tutorialFeedback.ts FIX_STATES): Claude writes it as a pull request that merges itself when
 * its checks pass (`open` until then), or finds the video already does it (`unneeded`).
 */
/** `tries`: how many times Claude started the change (decisions.md 186, amended 2026-12-14: up to 3 on its own). `again`: when a nightly look started it again after it stopped. */
export interface Fix {
  state: 'working' | 'open' | 'merged' | 'closed' | 'failed' | 'unneeded'; pr: number | null; at: string; run: string | null; note: string | null; tries?: number; again?: string | null;
  /** What Claude reads an admin's instruction as, and the steps it chose for it, from the run that has it now. */
  kind?: string | null; steps?: NotePlan['steps'] | null;
}
/** A suggestion with its fix; an admin's instruction is a suggestion of kind 'instruction', with the language of the film it is about. */
/**
 * A pull request of its own fixed a change whose fix failed, and a film of the video came in after its merge
 * (migration 20261121233000_tutorial_fixed_elsewhere.sql). `file`: the file Claude named as the cause that it
 * changed, or null when the pull request names the suggestion. `at`: when the video fix run found it.
 */
interface FixedBy { pr: number; mergedAt: string; file: string | null; filmedAt: string; at: string }
export type FixedSuggestion = Omit<Suggestion, 'kind'> & { kind: Suggestion['kind'] | 'instruction'; language?: string | null; fix?: Fix | null; fixedBy?: FixedBy | null };

export interface VideosInput {
  films: FilmRow[] | null;
  feedback: (Omit<Feedback, 'suggestions'> & { suggestions: FixedSuggestion[] }) | null;
  tutorials: Tutorials | null;
  status: Partial<Record<string, StatusFile>>;
  filming: Filming | null;
  /** The app languages tutorials.yml films each night; null when it could not be read. */
  nightly: string[] | null;
  /** The pull requests that name a Linear issue (sources/fixes.ts): where a fix in the app is on GitHub. */
  prs?: FixPr[] | null;
  /** The one rule's answer for each open issue (server/issueWay.ts), for a fix in the app. */
  ways?: Ways | null;
  /** How much each stage does at a time and Claude's looks (diag.ops_tutorial_stages), and the newest look an admin started, for the queues. */
  stages?: StageRead | null;
  review?: ReviewRuns | null;
  /** The films that wait for YouTube, each with its score, in the upload order (diag.ops_tutorial_queue). */
  queue?: QueueRow[] | null;
  /** The runs of the jobs that spend YouTube's day (diag.ops_youtube_runs), for the tab YouTube use. */
  runs?: YouTubeRun[] | null;
}

// ---- what it says -------------------------------------------------------------------------------

/**
 * A video's state, most urgent first. Several can be true at once; the first is its state, the rest show beside it.
 * `level`: bad, an admin must act; warn, it waits on someone; info, a worker has it; good, nothing to do.
 */
type StateKey = 'fails' | 'held' | 'fixFailed' | 'approve' | 'look' | 'merge' | 'fixing' | 'toFix' | 'filming' | 'tonight' | 'slotted' | 'collects'
  | 'comment' | 'reply' | 'publish' | 'upload' | 'new' | 'paused' | 'current';
interface VideoState { key: StateKey; text: string; level: 'bad' | 'warn' | 'info' | 'good'; link?: string }

/** One thing on a video's timeline. */
export interface Mark {
  at: string;
  kind: 'film' | 'up' | 'comment' | 'suggested' | 'decided' | 'fix' | 'held' | 'failed';
  /** For a film: its causes, in words ('app change', 'script', 'film tool', 'new', 'asked'); else what happened. */
  text: string;
  /** For a film: what made it ('app' | 'script' | 'tool' | 'new' | 'asked' | 'unknown'). For a decision: 'accepted' or 'rejected'. For a fix: its state. */
  cause?: string;
  link?: string;
  /** What a click on the mark opens: lines to read, what was written as written, links, and films to watch side by side. */
  detail: MarkDetail;
}

interface MarkDetail {
  title: string;
  lines: string[];
  /** A comment as written, in its own language. */
  quote?: string;
  links: { text: string; href: string }[];
  /** Films to play: this film, and the one before it to compare. */
  films: { label: string; href: string }[];
  /** What a suggestion is about, as Claude picked it from the last film run, and the same places after its fix. */
  pictures?: Picture[];
  after?: Picture[];
}

/** One cause of a film, for the page: the mark it has on the timeline, what happened in words, and the changes that did it. */
interface FilmCause { mark: string; text: string; links: { text: string; href: string }[] }

export interface VideoRow {
  tutorial: string; language: string; title: string;
  states: VideoState[];
  /** The newest film: when it was made and why (in a line, and cause by cause for the page), and whether YouTube has it. */
  film: { madeAt: string; why: string | null; causes: FilmCause[]; up: boolean } | null;
  /** The video on YouTube now in this language (https://youtu.be/…), or null when no film of it went up. Every place the page names the video links to it. */
  youtube: string | null;
  /** When YouTube has an older film than the newest one: when that older film was made, and the newest film on LangQuest. Each link to YouTube says so. */
  older?: { madeAt: string; newest: string; newestAt: string };
  /** The upload score of the newest film while YouTube does not have it (ops.tutorial_queue; pageScore.ts says what it is). */
  score?: UploadScore;
  marks: Mark[];
  /** The newest instruction to Claude on this video in this language, and how it goes: the talk in the video's own window. */
  told?: { at: string; text: string; looked: boolean; fix: Fix | null };
}

/**
 * Where to watch the film a card is about, at the times it is about (a held film's wrong stills); with no times,
 * from the start. `held`: the film the frame check held, which is not on YouTube; `langquest`: the newest film
 * LangQuest keeps; `youtube`: the film on YouTube now. Each says in its label which film it is.
 */
interface Watch { film: 'held' | 'langquest' | 'youtube'; label: string; links: { text: string; href: string }[] }

export interface AdminItem {
  kind: 'approve' | 'appFix' | 'fixFailed' | 'fixed' | 'held' | 'fails' | 'reply' | 'comment' | 'screen' | 'publish' | 'connect' | 'empty' | 'paused';
  /** The suggestion the card is about (the timeline opens it). */
  sid?: string;
  /** The problem, in a line. */
  title: string;
  /** What is wrong, as found. */
  detail: string;
  at: string | null;
  /** Who acts next: an admin, Claude (at its next run), or nobody: `done` (a change that failed, which a pull request of its own fixed). */
  who: 'you' | 'claude' | 'done';
  /** The languages of the card in which YouTube has no film of the video at all: the card comes first, and says so. */
  notUp?: string[];
  /** What happens next, and what happens if the admin does nothing. */
  next: string;
  /**
   * What the card is about, from high up, for a person who opens it fresh: the video and the language, and what
   * happened to it, in one or two plain sentences (docs/card-words.md). Every card about a video has one.
   */
  about?: string;
  /**
   * For `fixFailed`: why Claude stopped, as one of the reasons in scripts/card-words.mjs WHY_STOPPED (what happened
   * and what the admin can do, with the one action the card recommends), Claude's own plain words when they keep
   * the standard, and the technical note for Details. Never only "Claude could not make the change".
   */
  stopped?: { why: WhyStopped; label: string; says: string; plain: string; youCan: string; act: 'tell' | 'retry' | 'app'; technical: string };
  tutorial?: string; language?: string; link?: string;
  /** For `approve`: the suggestion, for its Accept, Edit and Reject. */
  suggestion?: FixedSuggestion;
  /**
   * What the card is about, as pictures Claude picked from the last film run (decisions.md 186, amended 2026-11-17),
   * or, for `held`, the stills the frame check found wrong, ringed where it saw each problem.
   */
  pictures?: Picture[];
  /** Where to watch the video, at the problem's times when the card has them. */
  watch?: Watch[];
  /** Where "Tell Claude what to do" applies: the words that start the note, so Claude knows the problem it answers. */
  instruct?: string;
  /** The admin's newest instruction for this video since the problem began. */
  instructed?: { at: string; text: string; looked: boolean; fix: Fix | null };
  /** The comment or change inputs the card shows, sent with an instruction so the look does not suggest them again. */
  inputIds?: string[];
  /** The video's title, for a card that is one video's. */
  video?: string;
  /** For `empty`: the language's Film each night switch, and how many videos its first night films. */
  filming?: { language: string; on: boolean; videos: number };
  /**
   * For `reply`: the comment (in English, and as written when that differs), the reply Claude suggests in the comment's
   * language (and in English when that differs), and the comment on YouTube. The page copies the reply; a person posts it.
   */
  reply?: { id: string; comment: string; original: string | null; text: string; english: string | null; link: string };
  /** For `fixFailed`: the instruction "Try again" sends, which names the change in full. */
  retry?: string;
  /** For `fixFailed`: the suggestion "Keep the video as it is" ends, with no change. */
  keep?: string;
  /** "Fix it" on this suggestion: the agent team changes the app (on a code suggestion, or a change to the video that failed). */
  fixApp?: string;
  /**
   * For `appFix`: the fix in the app, from Fix it to the new film, as one card that stays until a day after the film
   * (docs/decisions/2026-11-21-fix-it-sends-a-video-suggestion-to-the-agent-team.md). `issue` takes the admin's
   * instructions ("ask me first", "merge it"); `pr` is the agent team's pull request; `why` says why it waits on the
   * admin (stage `yours` or `none`); `before` and `after` say whether the agent team kept the screen before and after
   * its change; `answer` is the team's newest answer to an instruction; `byClaude`: Claude's look at the films found
   * the fault and asked for the fix, no admin did.
   */
  app?: { issue: string | null; stage: AppStage; pr: number | null; summary: string | null; answer: string | null; why: string | null; before: boolean; after: boolean; askFirst: boolean; byClaude?: boolean };
  /**
   * A video's problem as one card (docs/decisions/2026-12-16-one-card-and-one-issue-for-each-video-problem.md): the
   * card that leads it, with every other card about the same problem folded in. Set on each card about a video.
   */
  problem?: ProblemFacts;
}

/**
 * What a problem's card says, in the order a person reads it: its Linear issue; what the video teaches; why it was
 * filmed again; what went wrong, in each film it was seen in; and where its fix is, proven or not, and how.
 */
export interface ProblemFacts {
  /** The suggestion that leads the problem, or `film:<video>` for a film that failed or was held before any look. */
  key: string;
  issue: string | null; issueUrl: string | null;
  /** "How to choose the language LangQuest speaks to you in.", from the first line of its English description. */
  teaches: string | null;
  /** Why the film this card is about was made, in a sentence; null when no film says so. */
  refilmed: string | null;
  /** The app languages the problem was seen in, by code; `*` for a suggestion about the video in every language. */
  languages: string[];
  /** The problem in its own words (the suggestion that leads it), and the admin's instruction when the card is its fix. */
  said: string; asked: string | null;
  /** The other cards folded into this one: what each was, in which language (by code), and when. */
  also: { kind: AdminItem['kind']; language: string | null; at: string | null; title: string }[];
  /**
   * The film made after the problem was found, what the filming saw of the problem in it (null: nobody looked for it),
   * and whether Claude answers the problem next, so that no person has to
   * (docs/decisions/2026-12-26-each-filming-answers-the-open-problems.md).
   */
  newFilm: { language: string; at: string; state: FilmAnswer['state'] | null; why: string; decides: boolean } | null;
  /** Where the fix is: its pull request, whether Claude proved it fixes the problem, and how. Null: no fix yet. */
  fix: { pr: number; proven: boolean; how: string } | null;
}

interface WorkerItem {
  /** `now`: running; `next`: waits its turn or tonight's run. */
  when: 'now' | 'next';
  kind: 'filming' | 'check' | 'fixing' | 'merging' | 'toFix' | 'comments' | 'upload';
  title: string; detail: string; link?: string; at?: string | null;
}

/** One change Claude made, or tried to make, to a video: the record (decisions.md 186, amended 2026-11-16). Newest first. */
interface ChangeItem {
  /** When a person or Claude asked for the change, and when the fix last moved: for a merged one, how long it took. */
  asked: string; at: string;
  tutorial: string; language: string;
  /** The video's title, and the change in a line. */
  video: string; change: string;
  /** Who said yes: Claude itself (a clear fix), an admin (an accepted suggestion), or an admin's instruction. */
  by: 'claude' | 'admin' | 'instruction';
  state: Fix['state'];
  pr: number | null; link: string | null;
  /** Why it failed, or why no change was needed. */
  note: string | null;
  /** The change failed, and a pull request of its own fixed it later; the video was filmed again after it. */
  fixedBy?: FixedBy | null;
  /** What the change is about, before it, and the same places once the video was filmed again. */
  pictures: Picture[];
  after: Picture[];
}

export interface Videos {
  /** Each app language: filmed each night or paused, its last status file, and how many of its videos need a person (a bad or warn state, not counting the pause). */
  languages: { language: string; nightly: boolean; statusAt: string | null; issues: number }[];
  videos: VideoRow[];
  admin: AdminItem[];
  worker: WorkerItem[];
  changes: ChangeItem[];
  /** Each change asked of a video, for the timeline (sources/videoLine.ts). */
  line?: LineChange[];
  /** Each of YouTube's days: what Google allows, what went up and why it stopped, and what waits (sources/youtubeUse.ts). */
  youtube?: YouTubeUse;
  /** The queues: what waits before each stage, how much each does, and what it did (sources/videoStages.ts). */
  stages?: VideoStages;
  /** Whether each source answered: a list built without one says so on the page. */
  missing: string[];
  /** diag.ops_card_record('video'): who did what on each video's cards, and what Claude did; newest first. Absent before migration 20261121213000_ops_card_record.sql. */
  records?: CardRecord[];
}

// ---- how ----------------------------------------------------------------------------------------

const REPO = 'https://github.com/genesis-ai-dev/langquest-next';
/** The English name the dashboard gives a language where it is said in a sentence; Intl calls tl Filipino, the team says Tagalog. */
/** The names the cards give these app languages where core's English name (UI_LANGUAGES) is not the one they use. */
const CARD_NAMES: Partial<Record<UiLanguage, string>> = { pt: 'Portuguese', bn: 'Bangla', 'zh-Hans': 'Simplified Chinese' };
/** Each app language's name on a card: core's English name, or the cards' own where it differs (CARD_NAMES). */
export const LANGUAGE_NAMES: Record<string, string> = Object.fromEntries(UI_LANGUAGES.map((l) => [l.code, CARD_NAMES[l.code] ?? l.english]));
const pr = (n: number) => `${REPO}/pull/${n}`;
/**
 * Why a fix stopped, for its card and its record: the reason and what to do (WHY_STOPPED), Claude's plain words when
 * they keep the standard (else they go under Details with the rest), and the technical note.
 */
function stoppedOf(note: string | null | undefined, app = false): NonNullable<AdminItem['stopped']> {
  const parts = fixNoteParts(note, app);
  const words = WHY_STOPPED[parts.why];
  // A note from before the reason was kept has no plain words: for a choice, the sentence that names it, when it is plain.
  const choice = !parts.plain && parts.why === 'needsChoice' ? sentencesOf(parts.technical).find((x) => /\b(decide|choose)\b/i.test(x) && plainEnough(x)) ?? '' : '';
  const plain = parts.plain && plainEnough(parts.plain) ? parts.plain : choice;
  const technical = [parts.plain && !plain ? parts.plain : '', parts.technical].filter(Boolean).join('\n\n');
  return { why: parts.why, ...words, plain, technical };
}
/** A stopped fix in one plain paragraph: where a card's talk or the record says what Claude did. */
const stoppedSaid = (x: NonNullable<AdminItem['stopped']>) => `Claude stopped: ${x.label.toLowerCase()}. ${x.says}${x.plain ? ` ${x.plain}` : ''} ${x.youCan}`;
/** The day a film was made, as the page writes a day: "Oct 30". */
const dayMade = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** A language's English name, as the dashboard says it in a sentence. */
const langName = (l: string) => LANGUAGE_NAMES[l] ?? l;
/**
 * The first line of a card: which tutorial video, in which language, and what happened, for a person who knows
 * nothing about it yet (docs/card-words.md). Plain words only; the test checks each against the standard.
 */
export function aboutOf(kind: AdminItem['kind'], video: string | null, language: string | null, extra = ''): string {
  const v = video ? `the "${video}" tutorial video${language ? `, in ${language}` : ''}` : 'a tutorial video';
  const V = v.charAt(0).toUpperCase() + v.slice(1);
  switch (kind) {
    case 'approve': return extra === 'app' ? `Claude found a problem in the app that shows in ${v}. You decide what Claude does.` : `Claude suggests a change to ${v}. Claude makes the change only when you accept it.`;
    case 'appFix': return `You asked Claude to fix the app, because the app causes a problem in ${v}. After the fix, the filming makes the video again.`;
    case 'fixFailed': return `Someone asked for a change to ${v}. Claude tried to make the change and stopped before the end.`;
    case 'fixed': return `Claude could not change ${v}. Later a change to the app fixed the problem, and the filming made the video again.`;
    case 'held': return `Each night the filming makes ${v} again. Last night a check found a problem in the new film, so YouTube still shows the old film.`;
    case 'fails': return `Each night the filming makes ${v} again. Last night the filming stopped before the end, so YouTube still shows the old film.`;
    case 'reply': return `A viewer wrote a comment under ${v} on YouTube. Claude wrote a reply for you to post.`;
    case 'comment': return `A viewer wrote a new comment under ${v} on YouTube.`;
    case 'screen': return `A change to the app changed a screen that ${v} shows. ${V} may need a new film.`;
    case 'publish': return 'New films of the tutorial videos are ready. The films go on YouTube only after you press Publish.';
    case 'connect': return `LangQuest puts the tutorial videos in ${language ?? 'a language'} on a YouTube channel. LangQuest cannot reach that channel now.`;
    case 'empty': return `The YouTube channel for the tutorial videos in ${language ?? 'a language'} has no videos, because the filming of that language is off.`;
    case 'paused': return 'The filming makes the tutorial videos again each night, but only in the languages that are on.';
  }
}
/** The timeline goes back this far. */
const TIMELINE_DAYS = 60;
const RECONNECT = /^youtube_(invalid_grant|not_connected|unauthorized|forbidden)/;
/** Suggestions Claude writes as a fix: a change to a video's script, screens or voice, and an admin's instruction (accepted as it is sent). */
const FIXABLE = new Set(['script', 'screen', 'voice', 'instruction']);
/** Whether Claude makes this accepted change itself: a change to a video, or the app's words of one language it found clear. */
const claudeMakes = (s: FixedSuggestion) => FIXABLE.has(s.kind) || (s.kind === 'code' && !!s.clear);

/**
 * Where a fix in the app is (Fix it), from its instructions, the agent team's record, the pull requests on GitHub and
 * the film: `filing` (to Linear first), `queued` and `writing` (the agent team), `checks` (it merges by itself when its
 * checks pass), `yours` (it waits on the admin: they asked to see it first, or the rule needs a developer, or the
 * flow's last try failed), `none` (the team made no change), `merged`, `filming` (sent to be filmed again) and `filmed`.
 * What the film adds is here; between the filing and the merge the issue's one rule says it (`way`, server/issueWay.ts),
 * so this card and the issue's own never say two things.
 */
type AppStage = 'filing' | 'queued' | 'writing' | 'checks' | 'yours' | 'none' | 'merged' | 'filming' | 'filmed';
/** The stage of a fix in the app for each answer of the one rule about its issue. */
const APP_AT: Record<Why, AppStage> = {
  closed: 'none', canceled: 'none', told: 'writing', working: 'writing', again: 'writing', plan: 'writing', writesAgain: 'writing', queued: 'queued', 'video-change': 'queued',
  repairs: 'checks', merges: 'checks', day: 'checks', deploys: 'merged', read: 'yours', stuck: 'yours',
  outage: 'none', choice: 'none', noBug: 'none', stopped: 'none', noAnswer: 'none', over: 'none', video: 'none', developer: 'none', new: 'none'
};
function appStage(s: { issue: string | null; app?: AppFix | null }, prs: FixPr[] | null | undefined, ways?: Ways | null): { stage: AppStage; pr: number | null; at: string | null; way?: Why } | null {
  const app = s.app;
  if (!app) return null;
  const fix = app.fix;
  const named = (prs ?? []).filter((p) => !!s.issue && p.issues.includes(s.issue));
  const pr = app.refilmPr ?? fix?.pr ?? named.find((p) => p.state === 'open')?.number ?? named[0]?.number ?? null;
  if (app.filmedAt) return { stage: 'filmed', pr, at: app.filmedAt };
  if (app.refilmAt) return { stage: 'filming', pr, at: app.refilmAt };
  // The team's own pull request, or another that landed the fix in its place (a thread that repaired it): that one names the issue too.
  const merged = named.find((p) => p.state === 'merged' && (pr === null || p.number === pr))
    ?? named.find((p) => p.state === 'merged' && !!p.mergedAt && p.mergedAt > (fix?.at ?? app.askedAt));
  if (merged) return { stage: 'merged', pr: merged.number, at: merged.mergedAt };
  if (!s.issue) return { stage: 'filing', pr: null, at: app.askedAt };
  const newest = app.notes[0], way = ways?.[s.issue];
  // A closed issue with no merge asks nobody: a person closed it.
  if (ways && !way) return null;
  if (way && way.why !== 'told') {
    const stage = APP_AT[way.why];
    return { stage, pr: stage === 'none' ? null : way.pr ?? pr, at: (stage === 'writing' ? newest?.takenAt : null) ?? fix?.at ?? newest?.at ?? app.askedAt, way: way.why };
  }
  // A person's message waits, or the rule could not be read. An instruction that waits for an answer: the team has it now, or at its next run. "merge it" on a fix that waits merges it.
  if (newest && !newest.answeredAt) {
    const merging = !!fix?.pr && /^\s*(merge it|approved?)\b/i.test(newest.text);
    return { stage: merging ? 'checks' : newest.takenAt ? 'writing' : 'queued', pr, at: newest.takenAt ?? newest.at };
  }
  if (fix?.decision === 'merge') return { stage: 'checks', pr, at: fix.at };
  if (pr !== null) return { stage: 'yours', pr, at: fix?.at ?? null };
  return fix || newest?.answeredAt ? { stage: 'none', pr: null, at: fix?.at ?? newest?.answeredAt ?? null } : { stage: 'queued', pr: null, at: app.askedAt };
}
/** A fix in the app's card stays this long after the new film came in, so the admin sees the chain end. */
const APP_DONE_HOURS = 24;
/** What happens next at each stage of a fix in the app, and what happens if the admin does nothing. */
export const APP_NEXT: Record<AppStage, string> = {
  filing: 'Claude files it as an issue, then its agent team changes the app. When that fails, the comments job files it at midnight Pacific. Nothing waits for you.',
  queued: 'Claude\'s agent team changes the app, not the video, when its turn comes. What people sent goes first. Nothing waits for you.',
  writing: 'Claude\'s agent team writes the fix now. Then a second Claude reads the change and the checks run. Nothing waits for you.',
  checks: `The fix merges by itself when its checks pass. If a check fails, Claude tries again, up to ${FLOW_LIMITS.tries} times. Then Claude asks you here. Nothing waits for you.`,
  yours: 'Merge it, or tell Claude what to change. Nothing happens until you answer.',
  none: 'Read Claude\'s answer. Tell Claude what to do instead, or leave the issue for a person. Nothing happens until you answer.',
  merged: 'The fix is in main. Claude\'s next fix run films the video again. Nothing waits for you.',
  filming: 'The film run films the video again now. The new film goes to YouTube by itself. Nothing waits for you.',
  filmed: 'Done: the new film is in. This card goes away a day after the film.'
};
/** The same for a fix that merges by itself after a time (sources/fixes.ts mergesAt), which a person can stop. */
export const APP_LATER = 'The fix merges by itself at the time that the Overview shows. To keep it, tap Stop it there. Nothing waits for you.';
/** Why a fix in the app waits on the admin, from the agent team's record (its reason, as the gate says it). */
function appWhy(app: AppFix, stage: AppStage, way?: Why): string | null {
  // Nothing that Claude wrote says these: the rule's own words do.
  if (way && ['over', 'noAnswer', 'outage', 'developer', 'new', 'stuck'].includes(way)) return WAY_WORDS[way].said;
  if (stage === 'none') return app.notes.find((n) => n.answer)?.answer ?? app.fix?.why ?? 'Claude\'s agent team made no change.';
  if (stage !== 'yours') return null;
  const f = app.fix;
  if (f?.reason === 'instruction' || (app.askFirst && f?.decision === 'waits')) return 'You asked to see the change before it merges.';
  if (f?.reason === 'stalled') return f.why ?? `Claude tried ${FLOW_LIMITS.tries} times to get it into main.`;
  return f?.why ? `It needs a developer: ${f.why}` : 'It needs a developer.';
}

/** What made a film, in one word for its mark. */
export function causeOf(why: Cause[] | null | undefined): string {
  if (!why) return 'unknown';
  if (why.some((c) => c.kind === 'new')) return 'new';
  if (why.some((c) => c.kind === 'script')) return 'script';
  if (why.some((c) => c.kind === 'screen' && !c.shared)) return 'app';
  if (why.some((c) => c.kind === 'screen' || c.kind === 'frame')) return 'tool';
  if (why.some((c) => c.kind === 'asked')) return 'asked';
  return 'unknown';
}

/**
 * A screen's name as a person reads it, from its id in the app's flow (apps/mobile/src/shell/flow.ts): `my_work` is
 * My work, `settings_home` is Settings. The page never shows the id.
 */
export function screenName(id: string): string {
  const words = id.replace(/_home$/, '').replace(/[_-]+/g, ' ').trim() || id;
  return words.charAt(0).toUpperCase() + words.slice(1);
}
const screenNames = (ids: string[]) => [...new Set(ids.map(screenName))].join(', ');
const refs = (r: Ref[]) => (r.length ? ` (${r.map((c) => (c.pr ? `PR ${c.pr}` : c.sha.slice(0, 7))).join(', ')})` : '');
/** One cause in words, without the changes that did it. */
function causeText(c: Cause): string {
  switch (c.kind) {
    case 'new': return 'First film';
    case 'asked': return 'Filmed on request';
    case 'frame': return 'New film frame';
    case 'script': return 'Script changed';
    case 'screen': return `Words changed on ${screenNames(c.screens) || 'a screen'}`;
  }
}
/** A film's causes in a line. */
export function whyText(why: Cause[] | null | undefined): string | null {
  if (!why || !why.length) return null;
  return why.map((c) => `${causeText(c)}${'changes' in c ? refs(c.changes) : ''}`).join('; ');
}
/** A film's causes one by one, each with its timeline mark and its changes as links. */
export function filmCauses(why: Cause[] | null | undefined): FilmCause[] {
  return (why ?? []).map((c) => ({
    mark: causeOf([c]), text: causeText(c),
    links: 'changes' in c ? c.changes.map((r) => ({ text: r.pr ? `PR ${r.pr}` : r.sha.slice(0, 7), href: r.pr ? `${pr(r.pr)}/files` : `${REPO}/commit/${r.sha}` })) : []
  }));
}

/** The languages tutorials.yml films when the dashboard's switches do not answer, from its NIGHTLY_LANGUAGES line. */
export function nightlyLanguages(workflow: string): string[] | null {
  const m = /^\s*NIGHTLY_LANGUAGES:\s*([^\n#]*)/m.exec(workflow);
  return m ? m[1]!.split(',').map((l) => l.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean) : null;
}

const LEVEL_ORDER: StateKey[] = ['fails', 'held', 'fixFailed', 'approve', 'look', 'fixing', 'merge', 'toFix', 'filming', 'tonight', 'slotted', 'collects', 'comment', 'reply', 'publish', 'upload', 'new', 'paused', 'current'];

/** The three lists, from what was read. Pure. */
/** Why a film was made, as one plain sentence for a problem's card. */
export function refilmSaid(why: Cause[] | null | undefined): string | null {
  if (!why || !why.length) return null;
  // At most three pull requests by name: the rest as a count (the film's own mark on the timeline lists them all).
  const by = (r: Ref[]) => {
    if (!r.length) return '';
    const named = r.slice(0, 3).map((c) => (c.pr ? `PR ${c.pr}` : `change ${c.sha.slice(0, 7)}`)).join(', ');
    return ` (${named}${r.length > 3 ? ` and ${r.length - 3} more` : ''})`;
  };
  const screens = (ids: string[]) => { const n = [...new Set(ids.map(screenName))]; return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0] ?? ''; };
  return why.map((c) => {
    switch (c.kind) {
      case 'new': return 'It was the first film of a new video.';
      case 'asked': return 'An admin asked for a new film.';
      case 'frame': return 'A change to the filming changed how every film looks.';
      case 'script': return `Its script changed${by(c.changes)}.`;
      case 'screen': return c.screens.length ? `A change to the app changed the words on the ${screens(c.screens)} ${c.screens.length > 1 ? 'screens' : 'screen'}${by(c.changes)}.` : `A change to the app changed a screen it shows${by(c.changes)}.`;
    }
  }).join(' ');
}

/** "Here's how to choose ..." from a video's description, as "How to choose ...". */
export function teachesOf(about: string | null | undefined): string | null {
  const t = (about ?? '').trim();
  if (!t) return null;
  return t.replace(/^here(?:'|’)s how\s+/i, 'How ').replace(/^./, (c) => c.toUpperCase());
}

/** Which card leads a problem: the one that holds the answer (a fix that waits, a change not made, a suggestion), then a film's state. */
const LEAD_ORDER: AdminItem['kind'][] = ['appFix', 'fixFailed', 'approve', 'held', 'fails', 'fixed'];
/** The kinds of card that are about a problem of a video; the rest (a reply, a comment, a channel) stay as they are. */
const PROBLEM_KINDS = new Set<AdminItem['kind']>(LEAD_ORDER);
/** A merged fix is proven to fix its video when a test film from it passed the frame check: the rule since this time (decisions.md 186, amended 2026-12-14). */
const TEST_FILM_SINCE = '2026-12-14T19:20:00Z';

/**
 * The cards about one problem of a video, as one card (docs/decisions/2026-12-16-one-card-and-one-issue-for-each-video-problem.md):
 * a suggestion and those that repeat it (`problem`), an admin's instruction with the card it was sent from, and a
 * film held or failing in a language a suggestion of that video covers. A suggestion about the video in every language
 * covers a film only when it says something of that film (filmAnswer): made or seen in it since, or its change on the
 * way. An older one may be about another fault. The card that holds the answer leads, and
 * says the facts of the whole problem; the others leave the list and are named in its `also`.
 */
function groupProblems(admin: AdminItem[], suggestions: FixedSuggestion[], instructionFrom: Map<string, string>, status: Partial<Record<string, StatusFile>>,
  videos: { tutorial: string; title: string; about?: string | null }[], now: number): void {
  const byId = new Map(suggestions.map((x) => [x.id, x]));
  const leadOf = (id: string): string => {
    const from = instructionFrom.get(id);
    if (from) return leadOf(from);
    const x = byId.get(id);
    return x?.problem && byId.has(x.problem) ? x.problem : x?.problem ?? id;
  };
  const about = new Map(videos.map((v) => [v.tutorial, v.about ?? null]));
  const groups = new Map<string, AdminItem[]>();
  const keyOf = new Map<AdminItem, string>();
  // Suggestions first: a film's card then joins the problem of a suggestion that covers its language.
  for (const a of admin) if (a.tutorial && a.sid && PROBLEM_KINDS.has(a.kind)) keyOf.set(a, leadOf(a.sid));
  for (const a of admin) {
    if (!a.tutorial || a.sid || !PROBLEM_KINDS.has(a.kind)) continue;
    const covering = [...keyOf.entries()].filter(([b]) => {
      const lang = b.sid ? byId.get(b.sid)?.language ?? null : null;
      return b.tutorial === a.tutorial && (lang === a.language || (lang === null && !!a.at && !!a.language
        && filmAnswer({ tutorial: a.tutorial!, language: a.language, at: a.at }, suggestions.filter((x) => leadOf(x.id) === leadOf(b.sid!)), now)?.how === 'live'));
    }).sort(([x], [y]) => Number((x.sid ? byId.get(x.sid)?.language : null) !== a.language) - Number((y.sid ? byId.get(y.sid)?.language : null) !== a.language)
      || (y.at ?? '').localeCompare(x.at ?? ''))[0];
    keyOf.set(a, covering ? covering[1] : `film:${a.tutorial}`);
  }
  for (const [a, k] of keyOf) groups.set(k, [...(groups.get(k) ?? []), a]);
  for (const [key, items] of groups) {
    items.sort((x, y) => Number(x.who !== 'you') - Number(y.who !== 'you') || LEAD_ORDER.indexOf(x.kind) - LEAD_ORDER.indexOf(y.kind)
      || Number(!!x.sid && leadOf(x.sid) !== x.sid) - Number(!!y.sid && leadOf(y.sid) !== y.sid) || (y.at ?? '').localeCompare(x.at ?? ''));
    const lead = items[0]!;
    const members = items.flatMap((a) => (a.sid ? [byId.get(a.sid)] : [])).filter((x): x is FixedSuggestion => !!x);
    const all = [...members, ...suggestions.filter((x) => x.id !== key && leadOf(x.id) === key && !members.includes(x)), ...(byId.has(key) && !members.some((m) => m.id === key) ? [byId.get(key)!] : [])];
    const withIssue = all.find((x) => x.issue) ?? null;
    const languages = [...new Set(items.flatMap((a) => {
      const sg = a.sid ? byId.get(a.sid) : null;
      return sg && sg.kind !== 'instruction' && !sg.language ? ['*'] : [a.language ?? 'en'];
    }))];
    const own = byId.get(key);
    const mine = lead.sid ? byId.get(lead.sid) : null;
    const asked = mine?.kind === 'instruction' ? mine.detail : null;
    // A change not made, from an instruction, is named by the problem it answers, not by Claude's stop.
    if (own && own.kind !== 'instruction' && lead.kind === 'fixFailed' && lead.video) lead.title = `${lead.video}: ${own.title}`;
    const sv = lead.tutorial ? status[lead.language ?? 'en']?.videos.find((v) => v.tutorial === lead.tutorial) : null;
    lead.problem = {
      key, issue: withIssue?.issue ?? null, issueUrl: withIssue?.issueUrl ?? null,
      teaches: teachesOf(lead.tutorial ? about.get(lead.tutorial) : null),
      refilmed: refilmSaid(sv?.tonight === 'held' || sv?.tonight === 'failed' ? sv.why : sv?.film?.why ?? sv?.why),
      // An instruction's title is the problem it answers; its words are the admin's.
      languages, said: own ? (own.kind === 'instruction' ? own.title : own.detail) : lead.detail, asked,
      also: items.slice(1).map((a) => ({ kind: a.kind, language: a.language ?? null, at: a.at, title: a.kind === 'held' || a.kind === 'fails' ? a.detail : a.title })),
      fix: fixOf(lead, all),
      newFilm: newFilm(all, Object.values(status).flatMap((x) => x ?? []))
    };
    // The folded cards' pictures and films go on the card that leads.
    // With cards folded in: their pictures too, each once, at most three, so the card stays short.
    if (items.length > 1) {
      const pics = [...(lead.pictures ?? []), ...items.slice(1).flatMap((a) => a.pictures ?? [])];
      const seen = new Set<string>();
      const unique = pics.filter((p) => { const k = `${p.picture}:${p.n}:${p.caption}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 3);
      if (unique.length) lead.pictures = unique;
    }
    if (!lead.watch?.some((w) => w.film === 'held')) { const held = items.find((a) => a.watch?.some((w) => w.film === 'held')); if (held?.watch) lead.watch = held.watch; }
    for (const a of items.slice(1)) admin.splice(admin.indexOf(a), 1);
  }
}

/**
 * The new film of a problem that waits for an answer, when Claude answers it next, or when the filming looked for it
 * and saw it, or saw that it is gone. A film nobody looked for it in says nothing of a person's question.
 */
function newFilm(all: FixedSuggestion[], files: readonly FilmFile[]): ProblemFacts['newFilm'] {
  const films = all.flatMap((x) => {
    const film = x.decision || x.kind === 'instruction' ? null : newFilmOf(x, files);
    const decides = claudeNext(x, film);
    return film && (decides || film.state === 'there' || film.state === 'gone') ? [{ language: film.language, at: film.at, state: film.state, why: film.why, decides }] : [];
  });
  return films.find((f) => f.state === 'there') ?? films[0] ?? null;
}

/** Where a problem's fix is, and whether Claude proved it fixes the problem, and how; null with no fix yet. */
function fixOf(lead: AdminItem, all: FixedSuggestion[]): ProblemFacts['fix'] {
  if (lead.app?.pr) {
    // The agent team's own answer that it changed nothing outweighs its pictures.
    const nothing = /\b(changed no code|no change|wrote no change|already has)\b/i.test([lead.app.answer, lead.app.summary, lead.app.why].filter(Boolean).join(' '));
    return { pr: lead.app.pr, proven: lead.app.after && !nothing,
      how: nothing ? 'Not proven: the agent team says it changed nothing, because main may have the fix already. Read its answer before you merge.'
        : lead.app.after ? 'The agent team showed the screen before and after its change, and the problem is gone after it.' : 'Not yet: the agent team has not shown the screen after its change. The new film after the merge shows it.' };
  }
  const by = all.find((x) => x.fixedBy)?.fixedBy;
  if (by) return { pr: by.pr, proven: true, how: 'The video was filmed again after the merge, and the frame check found no problem in the new film.' };
  const fix = all.map((x) => x.fix).find((f) => f?.pr && (f.state === 'open' || f.state === 'merged'));
  if (fix?.pr && fix.state === 'merged') return { pr: fix.pr, proven: fix.at >= TEST_FILM_SINCE,
    how: fix.at >= TEST_FILM_SINCE ? 'Before the merge, a test film from the change showed that the problem is gone.' : 'Not proven: it merged before test films were made. The next film of the video shows it.' };
  if (fix?.pr) return { pr: fix.pr, proven: false, how: 'Not yet: Claude films the video from the change as a test. It merges only when that film shows that the problem is gone.' };
  return null;
}

export function videoBoard(input: VideosInput, now = Date.now()): Videos {
  const { films, tutorials, status, filming, nightly } = input;
  const feedback = input.feedback && { ...input.feedback, suggestions: mergesBeforeFilms(input.feedback.suggestions, Object.values(status).flatMap((x) => x ?? [])) };
  /** When a video's state in a language is from. */
  const stateAt = (language: string, tutorial: string | null) => { const file = status[language]; return file ? filmAt(file, file.videos.find((v) => v.tutorial === tutorial)) : null; };
  const languages = Object.keys(CHANNELS) as ChannelLanguage[];
  const isNightly = (l: string) => (nightly ? nightly.includes(l) : l === 'en');
  const since = now - TIMELINE_DAYS * 86_400_000;
  const recent = (iso: string | null | undefined) => !!iso && Date.parse(iso) >= since;

  const titles = new Map<string, string>((feedback?.videos ?? []).map((v) => [v.tutorial, v.title]));
  for (const s of Object.values(status)) for (const v of s?.videos ?? []) if (!titles.has(v.tutorial)) titles.set(v.tutorial, v.title);
  const title = (t: string) => titles.get(t) ?? t;

  // Each language's films, newest last, by video.
  const filmsOf = new Map<string, FilmRow[]>();
  for (const f of films ?? []) {
    const key = `${f.language}\u0000${f.tutorial}`;
    filmsOf.set(key, [...(filmsOf.get(key) ?? []), f].sort((a, b) => a.madeAt.localeCompare(b.madeAt)));
  }
  // Where to watch a video: the held film (when there is one), the newest film LangQuest keeps, and the one on YouTube,
  // each at the times given (a link to the film itself at a time: #t= on LangQuest's copy, ?t= on YouTube).
  const clockOf = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  /** The film of a video that is on YouTube now: the newest that went up (an older version is unlisted when a new one goes up). */
  const upNow = (own: FilmRow[]) => [...own].reverse().find((f) => f.youtubeId);
  const queued = new Map((input.queue ?? []).map(({ tutorial, language, sha256, ...score }) => [`${language}\u0000${tutorial}`, { sha256, score }]));
  /** The score of a video's newest film: a score of an older film says nothing once a newer one came in. */
  const scoreOf = (tutorial: string, language: string, newest: FilmRow | null | undefined): UploadScore | undefined => {
    const q = queued.get(`${language}\u0000${tutorial}`);
    return q && q.sha256 === newest?.sha256 ? q.score : undefined;
  };
  const youtubeNow = (own: FilmRow[]) => { const up = upNow(own); return up ? `https://youtu.be/${up.youtubeId}` : null; };
  const olderUp = (tutorial: string, language: string, own: FilmRow[]): Pick<VideoRow, 'older'> => {
    const up = upNow(own), newest = own[own.length - 1];
    return up && newest && newest !== up ? { older: { madeAt: up.madeAt, newest: `/api/tutorials/${language}/${tutorial}/${newest.sha256}.mp4`, newestAt: newest.madeAt } } : {};
  };
  const watchOf = (tutorial: string, language: string, times: number[], held: HeldFilm | null): Watch[] => {
    const own = filmsOf.get(`${language}\u0000${tutorial}`) ?? [];
    const newest = own[own.length - 1];
    const up = upNow(own);
    const at = [...new Set(times.map((t) => Math.max(0, Math.floor(t))))].sort((a, b) => a - b);
    const links = (href: string, mark: string) => at.length ? at.map((t) => ({ text: `At ${clockOf(t)}`, href: `${href}${mark}${t}` })) : [{ text: 'From the start', href }];
    const before = held ? ', the film before it' : '';
    return [
      ...(held ? [{ film: 'held' as const, label: 'The held film, not on YouTube', links: links(`/api/tutorials/${language}/${tutorial}/${held.sha256}.mp4`, '#t=') }] : []),
      ...(newest && newest.sha256 !== held?.sha256 && newest.sha256 !== up?.sha256 ? [{ film: 'langquest' as const, label: `The newest film, made ${dayMade(newest.madeAt)}, on LangQuest${before}`, links: links(`/api/tutorials/${language}/${tutorial}/${newest.sha256}.mp4`, '#t=') }] : []),
      ...(up ? [{ film: 'youtube' as const, label: `On YouTube now, made ${dayMade(up.madeAt)}${before}`, links: links(`https://youtu.be/${up.youtubeId}`, '?t=') },
        { film: 'langquest' as const, label: `The same film, on LangQuest${before}`, links: links(`/api/tutorials/${language}/${tutorial}/${up.sha256}.mp4`, '#t=') }] : [])
    ];
  };
  /** A held film's wrong stills as pictures: one for each problem, ringed where the frame check saw it. */
  const heldPictures = (tutorial: string, language: string, held: HeldFilm): Picture[] => held.stills.flatMap((st, n) => st.problems.map((problem, k) => ({
    picture: st.picture, language, tutorial, kind: 'still' as const, n: n + 1, at: st.t, caption: problem.slice(0, 300),
    ...(st.boxes?.[k] ? { ring: st.boxes[k]! } : {})
  }))).slice(0, 6);
  /** The screen where a film stopped, as its card's picture. */
  const stoppedPictures = (tutorial: string, language: string, x: StoppedFilm): Picture[] => [{ picture: x.picture, language, tutorial, kind: 'stopped', n: x.step ?? 1,
    caption: `The filming stopped on this screen${x.screen ? ` (${screenName(x.screen)})` : ''}.` }];
  /** The times a held film's lines name ("0:09 (...): ..."), for a film held before the stills were kept. */
  const linesTimes = (lines: string[]) => lines.flatMap((l) => { const m = /^(\d+):(\d{2})\b/.exec(l); return m ? [Number(m[1]) * 60 + Number(m[2])] : []; });
  // The videos of a language, in the nightly's order, else in the database's (by position), else the English titles'.
  const videosIn = (language: string): string[] => {
    const s = status[language];
    if (s) return s.videos.map((v) => v.tutorial);
    const seen = [...new Set((films ?? []).filter((f) => f.language === language).map((f) => f.tutorial))];
    return seen.length ? seen : language === 'en' ? [...titles.keys()] : [];
  };

  const filmingNow = filming?.run && filming.run.status !== 'completed' ? filming : null;
  const job = (language: string) => filming?.jobs.find((j) => j.language === language) ?? null;
  const filmingLanguage = (language: string) => { const j = filmingNow ? job(language) : null; return j && (j.state === 'running' || j.state === 'waiting') ? j : null; };

  // Comments and their suggested replies, by video and language.
  const inputs = new Map<string, FeedbackInput>();
  for (const i of feedback?.inputs ?? []) inputs.set(i.id, i);
  for (const s of feedback?.suggestions ?? []) for (const i of s.inputs) inputs.set(i.id, i);
  const comments = [...inputs.values()].filter((i) => i.kind === 'comment');
  const commentLink = (i: FeedbackInput) => (i.youtubeId && i.ref ? `https://www.youtube.com/watch?v=${i.youtubeId}&lc=${i.ref}` : 'https://studio.youtube.com');
  // A suggested reply waits until a person says it is posted, or that none is needed (migration *_tutorial_reply_done.sql);
  // the comment itself is taken out 30 days after it was posted.
  const replyDue = (i: FeedbackInput) => !!i.reply && !i.replyDone;

  const admin: AdminItem[] = [];
  const worker: WorkerItem[] = [];
  const changes: ChangeItem[] = [];

  // ---- suggestions and their fixes (any language: a suggestion names a video, not a language) ----
  const suggestionsOf = new Map<string, FixedSuggestion[]>();
  // A problem whose change Claude makes, or that merged and waits for the new film: its repeats ask nobody meanwhile.
  /** Whether the video was filmed again after a problem was found, so that Claude answers it at its next look and no person has to. */
  const files = Object.values(status).flatMap((x) => x ?? []);
  const claudeActs = (s: FixedSuggestion) => claudeNext(s, newFilmOf(s, files));
  const problemOf = (s: FixedSuggestion) => `${s.problem ?? s.id}${s.kind === 'code' ? ` ${s.language ?? ''}` : ''}`;
  /** Whether another change on main mended a waiting problem, as Claude's look said, and no film of that language is newer. */
  const mendedNow = (s: FixedSuggestion, language: string) => !s.decision && !!s.mended && !(Date.parse(stateAt(language, s.tutorial) ?? '') > Date.parse(s.mended.at));
  /** A change that failed, which Claude tries again by itself. */
  const triedAgain = (s: FixedSuggestion) => !s.app && !s.fixedBy && triesAgain(s.fix, now, VIDEO_TRIES);
  // A change that Claude makes now stands before one that merged, for the same problem.
  const onItsWay = new Map((feedback?.suggestions ?? []).filter((s) => s.decision === 'accepted' && claudeMakes(s) && !s.app
    && (!s.fix || triedAgain(s) || s.fix.state === 'working' || s.fix.state === 'open' || (s.fix.state === 'merged' && now - Date.parse(s.fix.at) < 3 * 24 * 3600_000)))
    .sort((a, b) => Number(b.fix?.state === 'merged') - Number(a.fix?.state === 'merged')).map((s) => [problemOf(s), s]));
  // A fix in the app mends the problem in every language: its repeats ask nobody until the next films show it.
  const inApp = new Map((feedback?.suggestions ?? []).filter((s) => s.app && (!s.app.filmedAt || now - Date.parse(s.app.filmedAt) < 3 * 24 * 3600_000)).map((s) => [s.problem ?? s.id, s]));
  // A stopped change an admin told Claude about since: the instruction says how it goes (one that failed has its own card).
  const answered = (s: FixedSuggestion) => (feedback?.suggestions ?? []).some((x) => x.kind === 'instruction' && x.id !== s.id && x.tutorial === s.tutorial
    && (x.language ?? 'en') === (s.language ?? 'en') && x.madeAt >= s.fix!.at && x.fix?.state !== 'closed');
  const wayOf = (s: FixedSuggestion) => onItsWay.get(problemOf(s)) ?? inApp.get(s.problem ?? s.id);
  for (const s of feedback?.suggestions ?? []) {
    if (s.tutorial) suggestionsOf.set(s.tutorial, [...(suggestionsOf.get(s.tutorial) ?? []), s]);
    const on = s.tutorial ? `${title(s.tutorial)}: ` : '';
    // A suggestion's cards go on its video's row in its film's language (English when it names none).
    const where = s.tutorial ? { tutorial: s.tutorial, language: s.language ?? 'en' } : {};
    const pictures = s.pictures?.length ? { pictures: s.pictures } : {};
    const appFixable = s.kind === 'code' && !!s.tutorial;
    if (!s.decision && !wayOf(s) && !mendedNow(s, s.language ?? 'en')) admin.push({ kind: 'approve', sid: s.id, title: `${on}${s.title}`, detail: s.detail, at: s.madeAt, who: claudeActs(s) ? 'claude' : 'you', ...where, suggestion: s, ...pictures,
      ...(appFixable ? { fixApp: s.id } : {}),
      next: claudeActs(s) ? 'Nothing: the video was filmed again, so Claude answers this at its next look. You can still answer now.' : (s.waits ? `Why Claude asks you: ${s.waits.why} ` : '') + (FIXABLE.has(s.kind) && s.tutorial ? 'Accept, and Claude changes the video. The test film of the change becomes the new film. Nothing happens until you answer.'
        : appFixable ? 'Fix it: Claude changes the app. The fix merges by itself when it keeps the rules, and then the video is filmed again. Tick "Ask me before it merges" to see the change first. Only file an issue: a person fixes it later. Nothing happens until you answer.'
        : s.kind === 'code' ? 'Accept, and it becomes an app issue. Nothing happens until you answer.' : 'Accept or reject it. Nothing happens until you answer.') });
    const app = appStage(s, input.prs, input.ways);
    // A fix in the app: one card from Fix it to the new film, which Claude's steps move along by themselves.
    if (app && s.tutorial && (app.stage !== 'filmed' || !app.at || now - Date.parse(app.at) < APP_DONE_HOURS * 3600_000)) {
      const fixed = s.app!.fix;
      const why = appWhy(s.app!, app.stage, app.way);
      const link = app.pr ? pr(app.pr) : s.issueUrl ?? undefined;
      admin.push({ kind: 'appFix', sid: s.id, title: `${on}${s.title}`, detail: s.detail, at: s.app!.askedAt, who: app.stage === 'yours' || app.stage === 'none' ? 'you' : 'claude',
        ...where, ...pictures, ...(link ? { link } : {}),
        app: { issue: s.issue, stage: app.stage, pr: app.pr, summary: fixed?.summary ?? null, answer: s.app!.notes.find((n) => n.answer)?.answer ?? null, why,
          before: !!fixed?.before, after: !!fixed?.beforeAfter, askFirst: !!s.app!.askFirst, ...(s.app!.byClaude ? { byClaude: true } : {}) },
        next: (why && app.stage === 'yours' ? `${why} ` : '') + (app.stage === 'checks' && input.prs?.some((p) => p.number === app.pr && p.mergesAt) ? APP_LATER : APP_NEXT[app.stage]) });
    }
    const fix = s.fix;
    // A change that failed and a pull request of its own fixed later: it says so, for a day, and waits on nobody.
    const fixedBy = fix?.state === 'failed' && !s.app ? s.fixedBy ?? null : null;
    if (fixedBy && s.tutorial && now - Date.parse(fixedBy.at) < APP_DONE_HOURS * 3600_000) admin.push({ kind: 'fixed', sid: s.id, title: `${on}Fixed by PR ${fixedBy.pr}, filmed again`,
      detail: `${s.kind === 'instruction' ? s.detail : s.title}\nFor the fix: pull request ${fixedBy.pr} ${fixedBy.file ? `changed ${fixedBy.file}, the file Claude named as the cause` : 'names this change'}.`, at: fixedBy.at, who: 'done', ...where, ...pictures, link: pr(fixedBy.pr),
      next: `Pull request ${fixedBy.pr} fixed the problem in the app. The filming made the video again, and the check found no problem. Nothing waits for you. This card goes away after a day.` });
    const yes = s.kind === 'instruction' ? `Your instruction: ${s.detail}` : s.clear ? `${s.title}. Claude found it clear and accepted it itself.` : `${s.title}. You accepted it.`;
    if (fix?.state === 'open' && fix.pr) worker.push({ when: 'now', kind: 'merging', title: `${on}Claude films its change as a test, then the change merges itself (PR ${fix.pr})`, detail: `${yes} The test film must show that the problem is gone, and the checks must pass. After the merge, that film is the new film of the video. If one fails, Claude closes the change and tries again, up to ${VIDEO_TRIES} times. Then Claude asks you under Waits for you.`, at: fix.at, link: pr(fix.pr) });
    const retrying = triedAgain(s);
    if (retrying) worker.push({ when: 'next', kind: 'toFix', title: `${on}Claude tries the change again (try ${(fix!.tries ?? 0) + 1} of ${VIDEO_TRIES})`, detail: `${yes} The last try stopped: ${stoppedOf(fix!.note).label.toLowerCase()}. Claude writes the change again with what the last try found.`, at: fix!.at, ...(fix!.pr ? { link: pr(fix!.pr) } : fix!.run ? { link: fix!.run } : {}) });
    if (fix?.state === 'failed' && !s.app && !fixedBy && !retrying) {
      // Claude's look read the stopped change since, and named what a person must choose: that is the reason, and the same
      // try again or a fix in the app does not answer it.
      const stopped = { ...stoppedOf(fix.note), ...(s.waits ? { why: 'needsChoice' as const, ...WHY_STOPPED.needsChoice } : {}) };
      const video = s.tutorial ? `the "${title(s.tutorial)}" video` : 'a video';
      admin.push({ kind: 'fixFailed', sid: s.id, title: `Claude did not change ${video}: ${stopped.label.toLowerCase()}`, detail: s.kind === 'instruction' ? s.detail : s.title, at: fix.at, who: 'you', ...pictures,
        ...(fix.pr ? { link: pr(fix.pr) } : fix.run ? { link: fix.run } : {}), stopped,
        ...(s.tutorial ? { keep: s.id, ...(s.waits ? {} : { fixApp: s.id }) } : {}),
        about: `${s.kind === 'instruction' ? 'You told Claude to change' : s.clear ? 'Claude found a mistake in' : 'You accepted a change to'} ${video}${s.tutorial ? `, in ${langName(s.language ?? 'en')}` : ''}. Claude tried to make the change and stopped before the end.`,
        next: s.waits?.why ?? stopped.youCan, ...where, ...(s.tutorial ? { instruct: `Claude could not make the change "${s.title}" (${stopped.label}: ${fix.note ?? 'no reason given'}).`.slice(0, 2000), ...(s.waits ? {} : { retry: `Try this change again: ${s.title}. ${s.detail}`.slice(0, 2000) }) } : {}) });
    }
    if (fix?.state === 'working') worker.push({ when: 'now', kind: 'fixing', title: `${on}Claude writes the change now`, detail: `${yes} When done, Claude films the change as a test. The pull request merges itself when that film and its checks pass.`, at: fix.at, ...(fix.run ? { link: fix.run } : {}) });
    if (s.decision === 'accepted' && !fix && s.tutorial && claudeMakes(s)) worker.push({ when: 'next', kind: 'toFix', title: `${on}Claude starts the change at its next fix run`, detail: `${yes} Claude makes it as a pull request, films it as a test, and the pull request merges itself when that film and its checks pass.`, at: s.decidedAt });
    if (fix && s.tutorial) changes.push({ asked: (s.kind === 'instruction' ? null : s.decidedAt) ?? s.madeAt, at: fix.at, tutorial: s.tutorial, language: s.language ?? 'en', video: title(s.tutorial), change: s.kind === 'instruction' ? s.detail : s.title,
      by: s.kind === 'instruction' ? 'instruction' : s.clear ? 'claude' : 'admin', state: fix.state, pr: fixedBy?.pr ?? fix.pr, link: fixedBy ? pr(fixedBy.pr) : fix.pr ? pr(fix.pr) : fix.run, note: fix.state === 'failed' ? stoppedSaid(stoppedOf(fix.note)) : fix.note,
      pictures: s.pictures ?? [], after: s.after ?? [], ...(fixedBy ? { fixedBy } : {}) });
  }
  changes.sort((a, b) => b.at.localeCompare(a.at));

  // ---- each video in each language ----
  const videos: VideoRow[] = [];
  const found: VideoStages['found'] = {};
  for (const language of languages) {
    const s = status[language];
    const j = job(language);
    let slotted = 0;
    for (const tutorial of videosIn(language)) {
      const sv = s?.videos.find((v) => v.tutorial === tutorial);
      const at = s ? filmAt(s, sv) : null;
      const own = filmsOf.get(`${language}\u0000${tutorial}`) ?? [];
      const newest = own[own.length - 1] ?? null;
      const states: VideoState[] = [];
      const add = (st: VideoState) => { if (!states.some((x) => x.key === st.key)) states.push(st); };

      if (sv?.tonight === 'failed') add({ key: 'fails', text: 'Film fails', level: 'bad', ...(j?.url ? { link: j.url } : {}) });
      if (sv?.tonight === 'held') { add({ key: 'held', text: 'Film held', level: 'bad', ...(j?.url ? { link: j.url } : {}) }); }
      // A suggestion about one language's film (its voice or lines) shows on that language's row; one about the video, on every row.
      const mineSg = (suggestionsOf.get(tutorial) ?? []).filter((sg) => !sg.language || sg.language === language);
      const stopped = sv?.tonight === 'failed' || sv?.tonight === 'held';
      const asked = (sg: FixedSuggestion) => Math.max(...[sg.madeAt, sg.fix?.at, sg.seenIn?.[language]].flatMap((x) => (x ? [Date.parse(x)] : [])));
      for (const sg of mineSg) {
        // One question about the video in every language is one question: on the English row, and on each film a look says it stops.
        const here = !!sg.language || language === 'en' || (stopped && !!s && asked(sg) >= Date.parse(at!));
        // The same problem's change is on its way: this one asks nobody, and moves with that change. So does a stopped film
        // of the video when that change is to a problem of every language, whichever language's film it was seen in.
        const way = !sg.decision ? wayOf(sg) : stopped && !sg.language && !sg.problem && sg.kind !== 'code' ? [onItsWay.get(sg.id)].find((o) => o && !mineSg.includes(o)) : undefined;
        // Merged and filmed since: the film says how it is now.
        const moves = way && !way.app && way.fix?.state === 'merged' && s && Date.parse(way.fix.at) <= Date.parse(at!) ? undefined : way;
        if (moves?.app) add(moves.app.refilmAt ? { key: 'tonight', text: 'App fix merged, films tonight', level: 'info' } : { key: 'fixing', text: 'Claude\'s fix of the app mends it too', level: 'info' });
        else if (moves) add(moves.fix?.state === 'open' ? { key: 'merge', text: 'The same change waits on its test film and checks', level: 'info', ...(moves.fix.pr ? { link: pr(moves.fix.pr) } : {}) }
          : moves.fix?.state === 'merged' ? { key: 'tonight', text: 'Change merged, new film next', level: 'info' } : { key: 'toFix', text: 'Claude makes the same change', level: 'info' });
        // Another change mended it, as Claude's look said: the next film shows it, and nobody has to answer.
        else if (mendedNow(sg, language)) { if (stopped || here) add({ key: 'tonight', text: 'Mended by another change, films tonight', level: 'info' }); }
        else if (!way && here && claudeActs(sg)) add({ key: 'look', text: 'Filmed again, Claude answers next', level: 'info' });
        else if (!way && !sg.decision && here) add({ key: 'approve', text: 'Suggestion to answer', level: 'warn' });
        const ap = appStage(sg, input.prs, input.ways);
        if (ap?.stage === 'yours') add({ key: 'approve', text: 'App fix waits for you', level: 'warn', ...(ap.pr ? { link: pr(ap.pr) } : {}) });
        if (ap?.stage === 'none') add({ key: 'approve', text: 'No app fix: read Claude\'s answer', level: 'warn' });
        if (ap?.stage === 'writing' || ap?.stage === 'queued' || ap?.stage === 'filing') add({ key: 'fixing', text: 'Claude fixes the app', level: 'info' });
        if (ap?.stage === 'checks') add({ key: 'merge', text: 'App fix waits on its checks', level: 'info', ...(ap.pr ? { link: pr(ap.pr) } : {}) });
        if (ap?.stage === 'merged' || ap?.stage === 'filming') add({ key: 'filming', text: 'App fix merged, filmed again now', level: 'info', ...(ap.pr ? { link: pr(ap.pr) } : {}) });
        if (triedAgain(sg)) add({ key: 'toFix', text: 'Claude tries the change again', level: 'info' });
        else if (sg.fix?.state === 'failed' && !sg.app && !sg.fixedBy && here && !answered(sg)) add({ key: 'fixFailed', text: 'Change not made', level: 'bad', ...(sg.fix.pr ? { link: pr(sg.fix.pr) } : sg.fix.run ? { link: sg.fix.run } : {}) });
        if (sg.fix?.state === 'open') add({ key: 'merge', text: 'Change waits on its test film and checks', level: 'info', ...(sg.fix.pr ? { link: pr(sg.fix.pr) } : {}) });
        if (sg.fix?.state === 'working') add({ key: 'fixing', text: 'Claude writes the change', level: 'info' });
        if (sg.decision === 'accepted' && !sg.fix && claudeMakes(sg)) add({ key: 'toFix', text: sg.kind === 'instruction' ? 'Claude has your instruction' : sg.clear ? 'Clear fix, Claude starts it next' : 'Accepted, Claude starts the change next', level: 'info' });
        // Merged since the newest film: its test film comes in next, or the next filming films it.
        if (sg.fix?.state === 'merged' && isNightly(language) && (!s || Date.parse(sg.fix.at) > Date.parse(at!))) add({ key: 'tonight', text: 'Change merged, new film next', level: 'info' });
      }
      const slots = sv?.slots ?? [];
      if (slots.length) {
        slotted++;
        if (filmingLanguage(language)) add({ key: 'filming', text: 'Checked in tonight\'s run now', level: 'info', ...(j?.url ? { link: j.url } : {}) });
        else add({ key: 'slotted', text: `Screen changed, checked ${isNightly(language) ? 'tonight' : 'when the language is on'}`, level: 'info',
          link: slots[0]!.pr ? pr(slots[0]!.pr) : `${REPO}/commit/${slots[0]!.sha}` });
      }
      // The changes to its screens collect, and one film shows them all (e2e/tutorials/collect.ts).
      if (sv?.tonight === 'waits' && sv.until) add({ key: 'collects', text: `Changes collect, filmed from ${new Date(sv.until).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`, level: 'info' });
      const mine = comments.filter((i) => i.tutorial === tutorial && (i.language ?? 'en') === language);
      if (mine.some((i) => !i.lookedAt)) add({ key: 'comment', text: 'New comment', level: 'info', link: commentLink(mine.find((i) => !i.lookedAt)!) });
      if (mine.some(replyDue)) add({ key: 'reply', text: 'Reply to post', level: 'warn', link: commentLink(mine.find(replyDue)!) });
      if (newest && !newest.youtubeId) {
        if (newest.failed && RECONNECT.test(newest.failed)) add({ key: 'upload', text: 'Upload refused: connect the channel again', level: 'bad' });
        else if (!newest.chosenAt) add({ key: 'publish', text: 'Ready to publish', level: 'warn' });
        // Claude compared the two films, and a viewer sees no difference: the film on YouTube stays.
        else if (scoreOf(tutorial, language, newest)?.wrong !== 0) add({ key: 'upload', text: 'New film waits for upload (YouTube daily limit)', level: 'info' });
      }
      if (!newest && !(sv?.film)) add({ key: 'new', text: 'No film yet', level: isNightly(language) ? 'info' : 'warn' });
      if (!isNightly(language)) add({ key: 'paused', text: 'Language paused', level: 'warn' });
      if (!states.length) add({ key: 'current', text: 'Up to date', level: 'good' });
      states.sort((a, b) => LEVEL_ORDER.indexOf(a.key) - LEVEL_ORDER.indexOf(b.key));

      // The timeline: films and uploads, comments, suggestions and fixes, tonight's hold or failure.
      const marks: Mark[] = [];
      const filmHref = (f: FilmRow) => `/api/tutorials/${language}/${tutorial}/${f.sha256}.mp4`;
      const changeLinks = (why: Cause[] | null) => (why ?? []).flatMap((c) => 'changes' in c ? c.changes.map((r) => ({
        text: `${c.kind === 'script' ? 'Script' : c.shared ? 'Shared app code' : 'App'} change: ${r.pr ? `PR ${r.pr}` : r.sha.slice(0, 7)}${r.subject && !/^Merge pull request/.test(r.subject) ? ` (${r.subject.slice(0, 80)})` : ''}`,
        href: r.pr ? `${pr(r.pr)}/files` : `${REPO}/commit/${r.sha}`
      })) : []);
      const causeLines = (why: Cause[] | null) => why ? why.map((c) => whyText([c])!) : ['Why this film was made was not recorded: films before 14 November keep no cause.'];
      own.forEach((f, n) => {
        const why = sv?.film && sv.film.sha256 === f.sha256 ? sv.film.why : null;
        const before = own[n - 1];
        if (recent(f.madeAt)) marks.push({ at: f.madeAt, kind: 'film', cause: causeOf(why), text: whyText(why) ?? 'new film', detail: {
          title: `New film, ${f.madeAt.slice(0, 16).replace('T', ' ')} UTC`,
          lines: [...causeLines(why), ...(why?.some((c) => c.kind === 'screen') ? [`Steps whose words changed: ${why.flatMap((c) => c.kind === 'screen' ? c.steps : []).join(', ')}.`] : [])],
          links: [...changeLinks(why), ...(f.youtubeId ? [{ text: 'Watch on YouTube', href: `https://youtu.be/${f.youtubeId}` }] : [])],
          films: [{ label: 'This film', href: filmHref(f) }, ...(before ? [{ label: 'The film before', href: filmHref(before) }] : [])]
        } });
        if (recent(f.publishedAt) && f.youtubeId) marks.push({ at: f.publishedAt!, kind: 'up', text: 'on YouTube', link: `https://youtu.be/${f.youtubeId}`, detail: {
          title: 'On YouTube', lines: [`Put up ${f.publishedAt!.slice(0, 16).replace('T', ' ')} UTC.`],
          links: [{ text: 'Watch on YouTube', href: `https://youtu.be/${f.youtubeId}` }], films: []
        } });
      });
      for (const i of mine) if (recent(i.at)) marks.push({ at: i.at, kind: 'comment', text: i.english ?? i.text, link: commentLink(i), detail: {
        title: `Comment on YouTube (${language})`,
        lines: [...(i.english && i.english !== i.text ? [`In English: ${i.english}`] : []), ...(i.reply ? [`Reply suggested: ${i.replyEnglish ?? i.reply}`] : []),
          ...(i.replyDone === 'posted' ? ['A person posted the reply.'] : i.replyDone === 'none' ? ['A person chose to post no reply.'] : []),
          i.lookedAt ? `Claude's answer: ${i.outcome ?? 'made a suggestion (see the suggestion mark)'}` : 'Claude has not looked at it yet.'],
        quote: i.text, links: [{ text: 'Open the comment on YouTube', href: commentLink(i) }], films: []
      } });
      for (const sg of mineSg) {
        const about = [sg.detail, ...sg.inputs.map((i) => `Answers: ${i.english ?? i.text}`)];
        const shown = { ...(sg.pictures?.length ? { pictures: sg.pictures } : {}), ...(sg.after?.length ? { after: sg.after } : {}) };
        // A clear fix is suggested and accepted by Claude at once: one mark says both.
        if (recent(sg.madeAt) && !sg.clear) marks.push({ at: sg.madeAt, kind: 'suggested', text: `Suggested: ${sg.title}`, detail: { title: `Claude suggested: ${sg.title}`, lines: about, links: [], films: [], ...shown } });
        const decided = sg.clear ? 'Clear fix, accepted by Claude' : sg.decision === 'accepted' ? 'Accepted' : 'Rejected';
        if (sg.decision && recent(sg.decidedAt)) marks.push({ at: sg.decidedAt!, kind: 'decided', cause: sg.decision === 'rejected' ? 'rejected' : 'accepted', text: `${decided}: ${sg.title}`, detail: {
          title: `${decided}: ${sg.title}`, lines: [...about, ...(sg.clear ? ['Claude checked that the video is wrong against the app and that there is one right fix, so no person was asked.'] : []), ...(sg.reason ? [`Why: ${sg.reason}`] : [])],
          links: sg.issueUrl ? [{ text: `Issue ${sg.issue}`, href: sg.issueUrl }] : [], films: [], ...shown
        } });
        const fixState = sg.fix?.state === 'unneeded' ? 'no change needed' : sg.fix?.state === 'open' ? 'open, merges itself when its test film and checks pass' : sg.fix?.state;
        if (sg.fix && recent(sg.fix.at)) marks.push({ at: sg.fix.at, kind: 'fix', cause: sg.fix.state, text: `Fix ${fixState}${sg.fix.pr ? ` (PR ${sg.fix.pr})` : ''}`, ...(sg.fix.pr ? { link: pr(sg.fix.pr) } : sg.fix.run ? { link: sg.fix.run } : {}), detail: {
          title: `Fix: ${fixState}`, lines: [sg.title, ...(sg.fix.state === 'failed' ? [stoppedSaid(stoppedOf(sg.fix.note)), ...(stoppedOf(sg.fix.note).technical ? [`Details: ${stoppedOf(sg.fix.note).technical}`] : [])]
            : sg.fix.note ? [`Why: ${sg.fix.note}`] : [])],
          links: [...(sg.fix.pr ? [{ text: `PR ${sg.fix.pr}: what changed in the script`, href: `${pr(sg.fix.pr)}/files` }] : []), ...(sg.fix.run ? [{ text: 'The run that wrote it', href: sg.fix.run }] : [])], films: [], ...shown
        } });
      }
      if (s && (sv?.tonight === 'held' || sv?.tonight === 'failed')) marks.push({ at: at!, kind: sv.tonight, text: sv.tonight === 'held' ? `Held: ${(sv.held ?? []).join('; ')}` : 'Film failed', detail: {
        title: sv.tonight === 'held' ? 'Held by the frame check' : 'The film failed',
        lines: sv.tonight === 'held' ? (sv.held ?? ['The frame check held it.']) : ['The error is in the log of the language\'s filming job.'],
        links: j?.url ? [{ text: 'Open the log', href: j.url }] : [],
        films: sv.tonight === 'held' && sv.heldFilm ? [{ label: 'The held film', href: `/api/tutorials/${language}/${tutorial}/${sv.heldFilm.sha256}.mp4` }] : [],
        ...(sv.tonight === 'held' && sv.heldFilm?.stills.length ? { pictures: heldPictures(tutorial, language, sv.heldFilm) } : {})
      } });
      marks.sort((a, b) => a.at.localeCompare(b.at));

      const filmWhy = sv?.film && newest && sv.film.sha256 === newest.sha256 ? whyText(sv.film.why) : null;
      const score = scoreOf(tutorial, language, newest);
      videos.push({
        tutorial, language, title: title(tutorial), states, marks, ...(score ? { score } : {}),
        film: newest ? { madeAt: newest.madeAt, why: filmWhy, causes: sv?.film && sv.film.sha256 === newest.sha256 ? filmCauses(sv.film.why) : [], up: !!newest.youtubeId }
          : sv?.film?.filmedAt ? { madeAt: sv.film.filmedAt, why: whyText(sv.film.why), causes: filmCauses(sv.film.why), up: false } : null,
        youtube: youtubeNow(own), ...olderUp(tutorial, language, own)
      });
      if (sv?.tonight === 'held' || sv?.tonight === 'failed') found[videos.length - 1] = {
        picture: (sv.tonight === 'held' ? sv.heldFilm && heldPictures(tutorial, language, sv.heldFilm)[0] : sv.stopped && stoppedPictures(tutorial, language, sv.stopped)[0]) || null,
        said: sv.tonight === 'held' ? sv.held?.[0] ?? 'The frame check held the film.' : `The filming stopped${sv.stopped?.step ? ` at step ${sv.stopped.step}` : ''}: the app does not show what the video expects.`,
        film: newest ? `/api/tutorials/${language}/${tutorial}/${newest.sha256}.mp4` : null
      };
      const name = `${title(tutorial)} (${language})`;
      // A held or failing film waits on Claude's next look, which fixes it when the fix is clear or asks a person (a suggestion);
      // once what the look made of it was rejected, it waits on an admin. A film no look answered yet waits on the next one.
      const filmWho: AdminItem['who'] = s && filmAnswer({ tutorial, language, at: at! }, feedback?.suggestions ?? [], now)?.how === 'rejected' ? 'you' : 'claude';
      const heldFilm = sv?.tonight === 'held' ? sv.heldFilm ?? null : null;
      if (sv?.tonight === 'held') admin.push({ kind: 'held', title: `${name}: the new film was held back`, detail: `The frame check found: ${(sv.held ?? []).join('; ') || 'a problem in a frame'}. YouTube keeps the old film.`, at, tutorial, language, who: filmWho,
        ...(heldFilm?.stills.length ? { pictures: heldPictures(tutorial, language, heldFilm) } : {}),
        watch: watchOf(tutorial, language, heldFilm ? heldFilm.stills.map((x) => x.t) : linesTimes(sv.held ?? []), heldFilm),
        next: filmWho === 'you' ? 'You rejected Claude\'s change. Tell Claude what to change. Each night holds the film again until then.' : 'Claude looks at it at its next look, and changes the video or asks you. You can tell Claude now what to change.', instruct: `The new film of "${title(tutorial)}" (${language}) was held by the frame check: ${(sv.held ?? []).join('; ')}.`, ...(j?.url ? { link: j.url } : {}) });
      if (sv?.tonight === 'failed') admin.push({ kind: 'fails', title: `${name}: the film fails`, detail: 'The filming stops at a step: the script expects something the app no longer shows. YouTube keeps the old film.', at, tutorial, language, who: filmWho,
        ...(sv.stopped ? { pictures: stoppedPictures(tutorial, language, sv.stopped) } : {}),
        next: filmWho === 'you' ? 'You rejected Claude\'s change. Tell Claude what changed in the app. Each night fails again until then.' : 'Claude looks at it at its next look, and changes the video or asks you. You can tell Claude now what changed in the app.', instruct: `The film of "${title(tutorial)}" (${language}) fails each night (see the log of the filming run).`, ...(j?.url ? { link: j.url } : {}) });
      for (const i of mine.filter(replyDue)) admin.push({ kind: 'reply', title: `${name}: a reply to post`, detail: `Comment: ${i.english ?? i.text}\nSuggested reply: ${i.replyEnglish ?? i.reply}`, at: i.at, tutorial, language, who: 'you', link: commentLink(i),
        reply: { id: i.id, comment: i.english ?? i.text, original: i.english && i.english !== i.text ? i.text : null, text: i.reply!, english: i.replyEnglish && i.replyEnglish !== i.reply ? i.replyEnglish : null, link: commentLink(i) },
        next: 'Copy the reply and post it on YouTube. Then press Done.' });
      for (const i of mine.filter((c) => !c.lookedAt)) admin.push({ kind: 'comment', title: `${name}: a new comment`, detail: i.english ?? i.text, at: i.at, tutorial, language, who: 'claude', link: commentLink(i),
        next: 'Claude reads it at 10:00 UTC, and changes the video or suggests a change or a reply. You can tell Claude now what to do.', inputIds: [i.id], instruct: `About the comment on "${title(tutorial)}" (${language}): "${i.english ?? i.text}".` });
      if (slots.length && isNightly(language)) admin.push({ kind: 'screen', title: `${name}: a screen it shows changed`, detail: slots.map((c) => `${c.pr ? `PR ${c.pr}` : c.sha.slice(0, 7)} changed ${screenNames(c.screens)}`).join('; '), at: s?.at ?? null, tutorial, language, who: 'claude',
        link: slots[0]!.pr ? `${pr(slots[0]!.pr)}/files` : `${REPO}/commit/${slots[0]!.sha}`,
        next: 'Tonight the filming checks the video, and films it again if the words on its screens changed. If the script must change too, tell Claude now.', instruct: `A screen in "${title(tutorial)}" (${language}) changed: ${slots.map((c) => (c.pr ? `PR ${c.pr}` : c.sha.slice(0, 7))).join(', ')}.` });
    }
    // ---- this language's worker queue ----
    const j2 = filmingLanguage(language);
    if (j2) worker.push({ when: j2.state === 'running' ? 'now' : 'next', kind: 'filming', title: `Filming ${language} now`, detail: j2.state === 'running' ? `Step: ${j2.step ?? 'running'}. Each video is tried; one films again only when its script or screen words changed.` : `Waits its turn: ${settingsOf(input.stages?.settings).filmLanguages} languages film at the same time.`, at: j2.startedAt, ...(j2.url ? { link: j2.url } : {}) });
    else if (slotted && isNightly(language)) worker.push({ when: 'next', kind: 'check', title: `Tonight: check ${slotted} ${slotted === 1 ? 'video' : 'videos'} in ${language} for screen changes`, detail: 'A screen each one shows changed. A video films again only when its words changed; otherwise its film stays.' });
    const waiting = (tutorials?.waiting ?? []).filter((w) => w.language === language && w.chosenAt && !(w.failed && RECONNECT.test(w.failed)));
    if (waiting.length) worker.push({ when: 'next', kind: 'upload', title: `Put ${waiting.length} new ${waiting.length === 1 ? 'film' : 'films'} in ${language} on YouTube`, detail: 'They go up by themselves, in the order of their upload score. The tab YouTube use shows the order and the formula.', at: waiting[0]!.chosenAt });
  }

  // ---- the rest of the admin list ----
  const ready = (tutorials?.waiting ?? []).filter((w) => !w.chosenAt);
  if (ready.length) admin.push({ kind: 'publish', title: `${ready.length} ${ready.length === 1 ? 'film waits' : 'films wait'} for Publish`, detail: 'A film made before the videos were wide is not chosen by itself.', at: null, who: 'you', link: '#tutorials',
    next: 'Tick them under Channels and videos, then press Publish. They stay off YouTube until you do.' });
  for (const c of tutorials?.channels ?? []) {
    const needs = !c.connectedAt ? isNightly(c.language) || (tutorials?.waiting ?? []).some((w) => w.language === c.language)
      : (tutorials?.waiting ?? []).some((w) => w.language === c.language && w.failed && RECONNECT.test(w.failed));
    if (needs) admin.push({ kind: 'connect', title: `The ${c.language} channel is ${c.connectedAt ? 'refused by YouTube' : 'not connected'}`, detail: 'LangQuest cannot put films up there.', at: null, who: 'you', language: c.language, link: '#tutorials',
      next: 'Press Connect under Channels and videos, and sign in with the account that owns the channel.' });
  }
  // A paused language with no video on YouTube at all (Tagalog, added after filming went to English only) is not
  // like a paused language whose older videos are up: its connected channel is empty, so it waits on the admin.
  for (const l of languages) {
    const channel = (tutorials?.channels ?? []).find((c) => c.language === l && c.connectedAt);
    if (isNightly(l) || !films || !channel || films.some((f) => f.language === l && f.youtubeId)) continue;
    const count = videosIn(l).length;
    admin.push({ kind: 'empty', title: `${LANGUAGE_NAMES[l] ?? l}: 0 videos on YouTube`, detail: `${LANGUAGE_NAMES[l] ?? l} is not filmed each night, and it has never been filmed. Its YouTube channel has no videos.`, at: null, who: 'you', language: l,
      filming: { language: l, on: false, videos: count },
      next: `Press Turn on filming. The next filming at 20:10 UTC films ${count ? `its ${count} videos` : 'every video'}, and they go up on YouTube after it. Until then the channel stays empty.` });
  }
  const paused = languages.filter((l) => !isNightly(l));
  if (paused.length) admin.push({ kind: 'paused', title: `${paused.length} ${paused.length === 1 ? 'language is' : 'languages are'} paused`, detail: `Not filmed each night: ${paused.join(', ')}.`, at: null, who: 'you',
    next: 'Their videos on YouTube stay as they are. To film one, choose it under Language and press Turn on filming.' });

  // ---- the rest of the worker queue ----
  if (feedback?.waiting) worker.push({ when: 'next', kind: 'comments', title: `10:00 UTC: Claude reads ${feedback.waiting} new ${feedback.waiting === 1 ? 'comment, change or note' : 'comments, changes and notes'}`, detail: 'Claude fixes a video itself when the fix is clear. Anything else becomes a suggestion under Waits for you, for you to accept or reject.' });
  if (filming?.run && !filmingNow) worker.unshift({ when: 'next', kind: 'filming', title: `20:10 UTC: film the videos that changed (${(nightly ?? ['en']).join(', ')})`, detail: `Each video is tried; one films again only when its script or screen words changed. New films then go up on YouTube. Last run (${filming.run.number}): ${filming.run.conclusion ?? filming.run.status}.`, link: filming.run.url });

  for (const a of admin) if (a.tutorial) a.video = title(a.tutorial);
  // Each card starts from high up: which video, in which language, and what happened to it (docs/card-words.md).
  for (const a of admin) if (!a.about) a.about = aboutOf(a.kind, a.tutorial ? title(a.tutorial) : null, a.language ? langName(a.language) : null, a.app ? 'app' : '');
  // Every other card about a video links to it too: at the times of its stills when they are of the film held now.
  for (const a of admin) {
    if (a.watch || !a.tutorial || !a.language) continue;
    const held = status[a.language]?.videos.find((v) => v.tutorial === a.tutorial && v.tonight === 'held')?.heldFilm ?? null;
    const mine = held ? (a.pictures ?? []).filter((p) => p.kind === 'still' && typeof p.at === 'number' && held.stills.some((x) => x.picture === p.picture)) : [];
    a.watch = watchOf(a.tutorial, a.language, mine.map((p) => p.at!), mine.length ? held : null);
  }
  // An instruction sent from a card: the newest instruction for that video since the problem began
  // (a suggestion of kind 'instruction', with its fix); before the Worker knew instructions, a note on the video.
  const notes = [...inputs.values()].filter((i) => i.kind === 'note' && i.tutorial);
  const instructions = (feedback?.suggestions ?? []).filter((x) => x.kind === 'instruction' && x.tutorial);
  const after = (a: AdminItem, at: string) => !a.at || at >= a.at;
  // Which card each instruction was sent from: the problem it answers.
  const instructionFrom = new Map<string, string>();
  for (const a of admin) {
    if (!a.instruct || !a.tutorial) continue;
    // One whose pull request was closed with no merge answers nothing any more: the card asks again.
    const ins = instructions.filter((x) => x.fix?.state !== 'closed' && x.tutorial === a.tutorial && (x.language ?? 'en') === (a.language ?? 'en') && after(a, x.madeAt)).sort((x, y) => y.madeAt.localeCompare(x.madeAt))[0];
    if (ins && a.sid && ins.id !== a.sid) instructionFrom.set(ins.id, a.sid);
    const n = ins ? null : notes.filter((i) => i.tutorial === a.tutorial && after(a, i.at)).sort((x, y) => y.at.localeCompare(x.at))[0];
    // A fix that stopped says why in plain words in the talk; its technical note stays in the change's record.
    if (ins) a.instructed = { at: ins.madeAt, text: ins.detail, looked: true, fix: ins.fix ? { ...ins.fix, note: ins.fix.state === 'failed' ? stoppedSaid(stoppedOf(ins.fix.note)) : ins.fix.note } : null };
    else if (n) a.instructed = { at: n.at, text: n.text, looked: !!n.lookedAt, fix: null };
    if (a.instructed) a.who = 'claude';
  }
  // A problem whose instruction became a fix that failed is said by that fix's own card, which joins its problem; a
  // problem whose instruction ended with no change needed ("keep it as it is") is over.
  for (let k = admin.length - 1; k >= 0; k--) if (admin[k]!.instructed?.fix?.state === 'failed' || admin[k]!.instructed?.fix?.state === 'unneeded') admin.splice(k, 1);
  // The languages of each card's video in which YouTube has no film of it: those cards come first, and say so.
  const markNotUp = () => {
    for (const a of admin) {
      if (!a.tutorial || a.kind === 'paused') continue;
      const about = a.problem?.languages ?? [a.language ?? 'en'];
      const none = videos.filter((v) => v.tutorial === a.tutorial && !v.youtube && about.some((l) => l === '*' || l === v.language)).map((v) => v.language);
      if (none.length) a.notUp = none;
    }
  };
  // The newest instruction of the last 30 days on each video in its language: the talk in the video's own window.
  for (const v of videos) {
    const ins = instructions.filter((x) => x.tutorial === v.tutorial && (x.language ?? 'en') === v.language && now - Date.parse(x.madeAt) < 30 * 24 * 3600_000).sort((x, y) => y.madeAt.localeCompare(x.madeAt))[0];
    if (ins) v.told = { at: ins.madeAt, text: ins.detail, looked: true, fix: ins.fix ? { ...ins.fix, note: ins.fix.state === 'failed' ? stoppedSaid(stoppedOf(ins.fix.note)) : ins.fix.note } : null };
  }
  groupProblems(admin, feedback?.suggestions ?? [], instructionFrom, status, feedback?.videos ?? [], now);
  markNotUp();
  const ADMIN_ORDER: AdminItem['kind'][] = ['fails', 'held', 'fixFailed', 'approve', 'fixed', 'reply', 'comment', 'screen', 'connect', 'empty', 'publish', 'paused'];
  admin.sort((a, b) => Number(a.who !== 'you') - Number(b.who !== 'you') || Number(!a.notUp) - Number(!b.notUp) || ADMIN_ORDER.indexOf(a.kind) - ADMIN_ORDER.indexOf(b.kind) || (b.at ?? '').localeCompare(a.at ?? ''));
  worker.sort((a, b) => Number(a.when !== 'now') - Number(b.when !== 'now'));

  // The cards a person must answer. One about the video in every language is about each of its stopped films too.
  const every = new Set((feedback?.suggestions ?? []).filter((s) => !s.language).map((s) => s.id));
  const yours = admin.filter((a) => a.who === 'you' && (a.kind === 'approve' || a.kind === 'appFix' || a.kind === 'fixFailed'));
  const asks = (v: VideoRow) => yours.some((a) => a.tutorial === v.tutorial && (a.language === v.language || every.has(a.sid ?? '') || !!a.problem?.languages.some((l) => l === '*' || l === v.language)));

  const missing = [
    ...(films ? [] : ['films (migration 20261113234000_tutorial_films.sql)']),
    ...(feedback ? [] : ['suggestions and comments']),
    ...(tutorials ? [] : ['channels and uploads']),
    ...(filming ? [] : ['the filming run on GitHub']),
    ...(nightly ? [] : ['the nightly language list']),
    ...(Object.keys(status).length ? [] : ['the nightly status files (the first comes the night after PR 449 merges)'])
  ];
  return {
    languages: languages.map((l) => ({ language: l, nightly: isNightly(l), statusAt: status[l]?.at ?? null,
      issues: new Set(admin.filter((a) => (a.language === l || !!a.problem?.languages.includes(l)) && a.tutorial && a.who === 'you').map((a) => a.tutorial)).size
        + admin.filter((a) => a.language === l && !a.tutorial && a.who === 'you').length })),
    videos, admin, worker, changes, missing, line: changeLine(feedback?.suggestions ?? [], films, input.prs, title, now),
    youtube: youtubeUse(films, input.runs ?? null, title, now, new Set((input.queue ?? []).filter((q) => q.place === null).map((q) => q.sha256))),
    stages: videoStages({ videos, films: films ?? [], suggestions: feedback?.suggestions ?? [], status, read: input.stages ?? null, review: input.review ?? null, filming: input.filming, found, asks }, now)
  };
}

// ---- reading ------------------------------------------------------------------------------------

interface VideosEnv extends GitHubEnv { DIAG?: Hyperdrive }
/** A language's Film each night switch, as diag.ops_tutorial_filming() gives it. */
interface FilmingSwitch { language: string; nightly: boolean; setAt: string }

/** A database read, or null when the function is missing or fails (the list says what it lacks). */
async function maybe<T>(query: Query, sql: string): Promise<T | null> {
  try { return (await query<T>(sql)) ?? null; } catch { return null; }
}

/** status-<language>.json from the public release, or nothing when that language has none yet. */
async function statusFile(env: GitHubEnv, language: string, fetcher: typeof fetch): Promise<StatusFile | null> {
  // The language's own release first (server/tutorialIntakeModel.ts `tutorialsTag`), then the shared one.
  const get = (tag: string) => fetcher(`https://github.com/${env.GITHUB_REPO}/releases/download/${tag}/status-${language}.json`,
    { headers: { 'user-agent': 'langquest-next-admin' }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
  let res = await get(`tutorials-${language}`);
  if (!res || !res.ok) res = await get('tutorials');
  if (!res || !res.ok) return null;
  const body = await res.json().catch(() => null) as StatusFile | null;
  return body && Array.isArray(body.videos) ? body : null;
}

interface ReviewRunRow { display_title?: string | null; status: string | null; conclusion: string | null; created_at: string; html_url: string }
/** The newest look and the newest run of the changes, by the name tutorial-review.yml gives each (its run-name). */
export function reviewRuns(rows: readonly ReviewRunRow[]): ReviewRuns {
  const newest = (title: string): ReviewRun | null => {
    const r = rows.find((x) => x.display_title === title);
    return r ? { status: r.status ?? 'unknown', conclusion: r.conclusion, at: r.created_at, url: r.html_url } : null;
  };
  return { look: newest('Tutorial look'), change: newest('Tutorial changes') };
}
/** Whether Claude looks or makes changes now, by the schedule or by Run now. */
async function reviewRunsOf(gh: ReturnType<typeof githubApi>): Promise<ReviewRuns> {
  return reviewRuns((await gh<{ workflow_runs: ReviewRunRow[] }>('/actions/workflows/tutorial-review.yml/runs?branch=main&per_page=20', 'GitHub look runs')).workflow_runs);
}

/** `fixes` is the page's own read of the pull requests (index.ts), so one load reads them once. */
export async function videosSection(env: VideosEnv, fetcher: typeof fetch = fetch, fixes: () => Promise<Section> = () => fixesSection(env)): Promise<Section> {
  const gh = githubApi(env, fetcher);
  const db = (async () => {
    try {
      return await withDiag(diagConnection(env), async (query) => {
        const [films, feedback, tutorials, records, switches, runs, stages, queue, facts] = await Promise.all([
          maybe<FilmRow[]>(query, 'select diag.ops_tutorial_films() as v'),
          maybe<VideosInput['feedback']>(query, 'select diag.ops_tutorial_feedback() as v'),
          maybe<Parameters<typeof tutorialsOf>[0]>(query, 'select diag.ops_tutorials() as v'),
          maybe<CardRecord[]>(query, "select diag.ops_card_record('video') as v"),
          maybe<FilmingSwitch[]>(query, 'select diag.ops_tutorial_filming() as v'),
          maybe<YouTubeRun[]>(query, 'select diag.ops_youtube_runs() as v'),
          maybe<StageRead>(query, 'select diag.ops_tutorial_stages() as v'),
          maybe<QueueRow[]>(query, 'select diag.ops_tutorial_queue() as v'),
          maybe<IssueFacts[]>(query, 'select diag.ops_issue_facts() as v')
        ]);
        return { films, feedback, tutorials, records, switches, runs, stages, queue, ways: facts && waysOf(facts) };
      });
    } catch {
      return { films: null, feedback: null, tutorials: null, records: null, switches: null, runs: null, stages: null, queue: null, ways: null };
    }
  })();
  const workflow = gh<{ content: string }>('/contents/.github/workflows/tutorials.yml?ref=main', 'GitHub tutorials.yml')
    .then((f) => nightlyLanguages(atob(f.content.replace(/\n/g, '')))).catch(() => null);
  const filming = filmingSection(env, fetcher).then((s) => (s.state === 'ok' ? s.data as Filming : null)).catch(() => null);
  const statuses = Promise.all(Object.keys(CHANNELS).map(async (l) => [l, await statusFile(env, l, fetcher)] as const));
  // Where each fix in the app is on GitHub (Fix it): without it a card still shows what the agent team recorded.
  const prs = fixes().then((s) => (s.state === 'ok' ? (s.data as { prs: FixPr[] }).prs : null)).catch(() => null);
  const reviews = reviewRunsOf(gh).catch(() => null);
  const [d, nightly, run, files, named, review] = await Promise.all([db, workflow, filming, statuses, prs, reviews]);
  if (!d.films && !d.feedback && !d.tutorials && !run) return failed('Could not read the database or GitHub for the tutorial videos.');
  const status: Partial<Record<string, StatusFile>> = {};
  for (const [l, f] of files) if (f) status[l] = f;
  // The dashboard's switches choose the languages; tutorials.yml's list only where the database has no switches yet.
  const chosen = Array.isArray(d.switches) ? d.switches.filter((x) => x.nightly).map((x) => x.language) : nightly;
  const board = videoBoard({ films: d.films, feedback: d.feedback, tutorials: d.tutorials ? tutorialsOf(d.tutorials) : null, status, filming: run, nightly: chosen, prs: named, ways: d.ways, runs: d.runs, stages: d.stages, queue: d.queue, review });
  return ok(d.records ? { ...board, records: d.records } : board);
}
