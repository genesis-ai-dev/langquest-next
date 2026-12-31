/**
 * The queues of the tutorial videos (pageStageVideos.ts on the map, pageVideoStages.ts as a calendar,
 * docs/decisions/2026-12-26-one-map-for-the-videos-and-the-issues.md): the stages a video goes through, which
 * videos wait before each one, which are up to date on YouTube, what each stage did in the last 14 days, and how much
 * each does at a time. Pure: built from the board's rows and what they were read from (sources/videos.ts).
 */
import { SETTING_DEFAULTS, settingsOf, filmAnswer, filmAt, type TutorialSettings } from '../../../../server/tutorialStages';
import type { Picture } from '../../../../server/tutorialFeedback';
import type { Filming } from './filming';
import type { FixedSuggestion, StatusFile, VideoRow } from './videos';
import { pacificDay } from './youtubeUse';

/**
 * film: filmed and looked at by the frame check. look: Claude finds the cause of a failed or held film. person: a
 * person answers. change: Claude changes the video. test: a test film of that change. tube: the upload to YouTube.
 */
export const STAGES = ['film', 'look', 'person', 'change', 'test', 'tube'] as const;
export type StageKey = (typeof STAGES)[number];

/** Each line's stage on the Videos and issues map (scripts/flow.json), and that of the videos on YouTube. */
export const MAP_STAGE = { film: 'film', look: 'look', person: 'vperson', change: 'change', test: 'testfilm', tube: 'tube', up: 'youtube' } as const satisfies Record<StageKey | 'up', string>;

/** diag.ops_tutorial_stages(): the numbers an admin set, and Claude's looks of the last 14 days, newest first. */
export interface StageRead { settings: (TutorialSettings & { setAt: string | null }) | null; looks: { at: string; runUrl: string; suggested: number }[] }
/** A run of tutorial-review.yml, by the schedule or by Run now, as GitHub has it. */
export interface ReviewRun { status: string; conclusion: string | null; at: string; url: string }
/** The newest look, and the newest run that makes the changes and reads the test films; null: none of the last runs is one. */
export interface ReviewRuns { look: ReviewRun | null; change: ReviewRun | null }

export interface VideoStages {
  /** The videos that wait before each stage, by their place in Videos.videos, the longest wait first, and since when. */
  lines: Record<StageKey, [video: number, since: string | null][]>;
  /** What stopped a failed or held film, by its video's place in Videos.videos: its picture, the frame check's words, and the video's newest film. */
  found: Record<number, { picture: Picture | null; said: string; film: string | null }>;
  /** Every video on YouTube, by its place in Videos.videos: its newest film is up (`now`), an older one is (`old`), or none is (`none`). */
  up: { now: number[]; old: number[]; none: number[] };
  /** The last 14 days in California (YYYY-MM-DD), oldest first; what each stage finished on each, and what failed there. */
  days: string[];
  done: Record<StageKey, { ok: number[]; bad: number[] }>;
  settings: TutorialSettings & { setAt: string | null };
  /** The looks, newest first; null before migration *_tutorial_stage_settings.sql. */
  looks: StageRead['looks'] | null;
  lookRun: ReviewRun | null;
  changeRun: ReviewRun | null;
  /** Each video's place now as a few letters (placeCode), by its place in Videos.videos: what ops.tutorial_places keeps. */
  codes: string[];
  /** How many changes Claude tried on each video, by its place in Videos.videos; a video with none is not here. */
  tries: Record<number, number>;
  /** The filming: whether a run works, the languages filmed now, those that wait for their turn, and runs that wait for this one to end. */
  filming: { on: boolean; now: number; wait: number; queued: number; url: string | null };
}

const DAYS = 14;
/** What a stage does on a day it works: the middle of its last 7 days, as stPerDay of the page (pageVideoStages.ts). */
export const usualDay = (ok: readonly number[]): number => ok.slice(-7).sort((a, b) => a - b)[Math.floor(Math.min(ok.length, 7) / 2)] ?? 0;

/** What the next filming tries for certain: a change to film, a changed screen to check, no film yet, or tried now. */
const TO_FILM = ['filming', 'tonight', 'slotted', 'new'];

/**
 * The stage a video waits for in the path a problem takes, or null when it waits for none of them. A video can wait
 * for the filming and the upload as well: those lines are apart (`film`, `tube`). `asks`: a card that waits for a
 * person is about the video. Without one nobody can answer, so the video is never in the line for a person's answer
 * (docs/decisions/2026-12-26-one-map-for-the-videos-and-the-issues.md).
 */
export function stageOf(v: Pick<VideoRow, 'states'>, answer: 'live' | 'again' | 'rejected' | null, asks = true): Exclude<StageKey, 'film' | 'tube'> | null {
  const has = (...keys: string[]) => v.states.some((s) => keys.includes(s.key));
  if (has('merge')) return 'test';
  if (has('fixing', 'toFix')) return 'change';
  // No look read this film yet: an older question about the video may be about something else.
  if (has('fails', 'held') && (answer === null || answer === 'again')) return 'look';
  if ((asks && has('approve', 'fixFailed')) || has('publish') || v.states.some((s) => s.key === 'upload' && s.level === 'bad') || (has('fails', 'held') && answer === 'rejected')) return 'person';
  // Filmed again since a question was asked: Claude answers it at its next look (server/tutorialRefilm.ts).
  if (has('look')) return 'look';
  // The answer to a stopped film is on main, or on its way there: the next filming shows it (videoStages puts it in that line).
  return null;
}

/** The letter of each line in a video's place (placeCode, ops.tutorial_places). */
export const PLACE_LETTERS: Record<StageKey, string> = { film: 'f', look: 'l', person: 'p', change: 'c', test: 't', tube: 'y' };
/**
 * Where a video is, as ops.tutorial_places keeps it (docs/decisions/2026-12-22-drag-the-video-map-through-the-last-72-hours.md):
 * a letter for each line it waits in, then what YouTube has of it: n its newest film, o an older one, x none.
 */
export function placeCode(lines: readonly StageKey[], up: 'now' | 'old' | 'none'): string {
  return STAGES.filter((k) => k !== 'tube' && lines.includes(k)).map((k) => PLACE_LETTERS[k]).join('') + (lines.includes('tube') ? 'y' : '') + { now: 'n', old: 'o', none: 'x' }[up];
}

/**
 * Where every video is now, for the app Worker to keep (OpsLines.places, public.ops_tutorial_places_note): its id,
 * its language and its place. A language whose nightly state could not be read is left out, so a read that failed
 * never looks like videos that moved.
 */
export function videoPlaces(board: { videos: readonly Pick<VideoRow, 'tutorial' | 'language'>[]; languages: readonly { language: string; statusAt: string | null }[]; stages?: Pick<VideoStages, 'codes'> }): [tutorial: string, language: string, places: string][] {
  const read = new Set(board.languages.filter((l) => l.statusAt).map((l) => l.language));
  const codes = board.stages?.codes ?? [];
  return board.videos.flatMap((v, i): [string, string, string][] => (read.has(v.language) && codes[i] ? [[v.tutorial, v.language, codes[i]]] : []));
}

export function videoStages(input: {
  videos: readonly VideoRow[];
  films: readonly { tutorial: string; language: string; madeAt: string; publishedAt: string | null; youtubeId: string | null }[];
  suggestions: readonly FixedSuggestion[];
  status: Partial<Record<string, StatusFile>>;
  read: StageRead | null;
  review: ReviewRuns | null;
  filming: Filming | null;
  found: VideoStages['found'];
  /** Whether a card that waits for a person is about this video; without it, a video's own states say so. */
  asks?: (v: VideoRow) => boolean;
}, now = Date.now()): VideoStages {
  const { videos, films, suggestions, status } = input;
  const lines = Object.fromEntries(STAGES.map((k) => [k, []])) as unknown as VideoStages['lines'];
  const up: VideoStages['up'] = { now: [], old: [], none: [] };
  const tries: VideoStages['tries'] = {};
  videos.forEach((v, i) => {
    const file = status[v.language];
    const at = file ? filmAt(file, file.videos.find((x) => x.tutorial === v.tutorial)) : null;
    const about = suggestions.filter((s) => s.tutorial === v.tutorial && (!s.language || s.language === v.language));
    const tried = about.reduce((n, s) => n + (s.fix && s.fix.state !== 'unneeded' ? s.fix.tries ?? 1 : 0), 0);
    if (tried) tries[i] = tried;
    const stopped = v.states.some((s) => s.key === 'fails' || s.key === 'held');
    const stage = stageOf(v, stopped && at ? filmAnswer({ tutorial: v.tutorial, language: v.language, at }, suggestions, now)?.how ?? null : null, input.asks?.(v));
    const oldest = (xs: (string | null | undefined)[]) => xs.filter((x): x is string => !!x).sort()[0] ?? null;
    if (stage) {
      lines[stage].push([i, stage === 'test' ? oldest(about.filter((s) => s.fix?.state === 'open').map((s) => s.fix!.at)) ?? at
        : stage === 'change' ? oldest(about.filter((s) => s.decision === 'accepted' && (!s.fix || s.fix.state === 'working')).map((s) => s.decidedAt)) ?? at
        : stage === 'person' ? oldest(about.filter((s) => !s.decision || s.fix?.state === 'failed').map((s) => s.fix?.at ?? s.madeAt)) ?? at : at]);
    }
    if (v.states.some((s) => TO_FILM.includes(s.key)) || (stopped && !stage)) lines.film.push([i, at]);
    if (v.states.some((s) => s.key === 'upload' && s.level !== 'bad')) lines.tube.push([i, v.film?.madeAt ?? null]);
    (v.youtube ? (v.film?.up && !stopped ? up.now : up.old) : up.none).push(i);
  });
  // First the videos with no film on YouTube, as each stage takes them; then the longest wait. The upload has its own
  // order, by the score (docs/decisions/2026-12-28-the-upload-order-is-a-score.md).
  const none = new Set(up.none);
  for (const k of STAGES) lines[k].sort((a, b) => Number(!none.has(a[0])) - Number(!none.has(b[0])) || (a[1] ?? '').localeCompare(b[1] ?? '') || a[0] - b[0]);
  const place = (i: number) => videos[i]!.score?.place ?? Infinity;
  lines.tube.sort((a, b) => (place(a[0]) === place(b[0]) ? 0 : place(a[0]) - place(b[0])));

  const codes = videos.map((_, i) => placeCode(STAGES.filter((k) => lines[k].some(([n]) => n === i)), up.now.includes(i) ? 'now' : up.old.includes(i) ? 'old' : 'none'));

  const days = Array.from({ length: DAYS }, (_, n) => pacificDay(now - (DAYS - 1 - n) * 86_400_000));
  const done = Object.fromEntries(STAGES.map((k) => [k, { ok: days.map(() => 0), bad: days.map(() => 0) }])) as unknown as VideoStages['done'];
  const add = (stage: StageKey, at: string | null | undefined, how: 'ok' | 'bad' = 'ok', n = 1) => {
    const d = at ? days.indexOf(pacificDay(at)) : -1;
    if (d >= 0) done[stage][how][d]! += n;
  };
  for (const f of films) {
    add('film', f.madeAt);
    if (f.youtubeId) add('tube', f.publishedAt);
  }
  for (const l of input.read?.looks ?? []) add('look', l.at, 'ok', l.suggested);
  for (const s of suggestions) {
    if (s.kind === 'instruction' || (s.decision && !s.clear)) add('person', s.decidedAt ?? s.madeAt);
    const fix = s.fix;
    if (!fix || fix.state === 'working' || fix.state === 'unneeded') continue;
    // A change that failed after its pull request was open failed at its test film or checks; one with none was not made.
    add('change', fix.at, fix.pr ? 'ok' : 'bad');
    if (fix.pr && fix.state !== 'open') add('test', fix.at, fix.state === 'merged' ? 'ok' : 'bad');
  }
  const jobs = (input.filming?.jobs ?? []).filter((j) => j.language);
  const read = input.read?.settings;
  return { lines, up, codes, tries, found: input.found, days, done, settings: read ? { ...settingsOf(read), setAt: read.setAt ?? null } : { ...SETTING_DEFAULTS, setAt: null }, looks: input.read?.looks ?? null, lookRun: input.review?.look ?? null, changeRun: input.review?.change ?? null,
    filming: { on: !!input.filming?.run && input.filming.run.status !== 'completed', now: jobs.filter((j) => j.state === 'running').length, wait: jobs.filter((j) => j.state === 'waiting').length, queued: input.filming?.queued ?? 0, url: input.filming?.run?.url ?? null } };
}
