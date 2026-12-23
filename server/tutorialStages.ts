/**
 * The stages a tutorial video goes through, as the workflows, the app's Worker and the ops dashboard share them
 * (docs/tutorial-videos.md "The queues", docs/decisions/2026-12-22-the-video-queues-as-a-map-and-a-calendar.md):
 * how much each stage does at a time, which an admin changes on the dashboard (ops.tutorial_settings), and which
 * failed or held films Claude's look has not answered. Pure: no database, no network.
 */
import { triesAgain } from '../scripts/watch-model.mjs';

/** How much each stage does at a time. */
export interface TutorialSettings {
  /** Failed or held films Claude's look answers at a time. */
  lookFilms: number;
  /** App languages filmed at the same time. */
  filmLanguages: number;
  /** Accepted changes Claude starts in one fix run. */
  fixChanges: number;
}
export type SettingKey = keyof TutorialSettings;
/** Each setting's least and most, as the table's checks (migration *_tutorial_stage_settings.sql). */
export const SETTING_LIMITS: Record<SettingKey, readonly [number, number]> = { lookFilms: [5, 100], filmLanguages: [1, 8], fixChanges: [1, 6] };
export const SETTING_DEFAULTS: TutorialSettings = { lookFilms: 30, filmLanguages: 5, fixChanges: 3 };

/** The settings a caller sent or the database gave; a number that is missing or out of its limits is the default. */
export function settingsOf(json: unknown): TutorialSettings {
  const o = (typeof json === 'object' && json !== null ? json : {}) as Partial<Record<SettingKey, unknown>>;
  const one = (key: SettingKey) => {
    const v = o[key];
    return typeof v === 'number' && Number.isInteger(v) && v >= SETTING_LIMITS[key][0] && v <= SETTING_LIMITS[key][1] ? v : SETTING_DEFAULTS[key];
  };
  return { lookFilms: one('lookFilms'), filmLanguages: one('filmLanguages'), fixChanges: one('fixChanges') };
}

/** What a suggestion must say here (server/tutorialFeedback.ts Suggestion). */
interface Answer {
  id?: string; kind?: string; tutorial: string | null; language?: string | null; madeAt: string; decision: 'accepted' | 'rejected' | null; clear?: boolean; problem?: string | null;
  fix?: { state: string; at: string; note?: string | null; tries?: number; again?: string | null } | null;
  app?: { askedAt?: string; filmedAt?: string | null } | null;
  fixedBy?: object | null;
  waits?: { at: string } | null;
  mended?: { at: string } | null;
  seenIn?: Record<string, string> | null;
}
type Film = { tutorial: string; language: string; at: string };

/** A fix in the app is on its way for so long; one asked for before that, with no new film yet, hides no film from the look. */
const APP_DAYS = 7;
const MADE_BY_CLAUDE = ['script', 'screen', 'voice', 'instruction'];
const after = (at: string, film: Film) => Date.parse(at) > Date.parse(film.at);
/** Whether a change is Claude's now, or merged and not filmed yet at `film.at`: it needs nobody. */
function onItsWay(s: Answer, film: Film, now: number): boolean {
  // Another change on main mended it, as a look said: the next film shows it.
  if (!s.decision && s.mended && after(s.mended.at, film)) return true;
  if (s.decision !== 'accepted') return false;
  if (s.app) return s.app.filmedAt ? after(s.app.filmedAt, film) : !s.app.askedAt || now - Date.parse(s.app.askedAt) < APP_DAYS * 24 * 3600_000;
  if (!s.fix) return s.kind === undefined || MADE_BY_CLAUDE.includes(s.kind) || !!s.clear;
  if (s.fix.state === 'working' || s.fix.state === 'open') return true;
  return s.fix.state === 'failed' ? !s.fixedBy && triesAgain(s.fix, now) : s.fix.state !== 'unneeded' && after(s.fix.at, film);
}
/** Whether it asks something of a person: no answer yet, a change that stopped for good, or one in the app that nobody made. */
const waitsOnAPerson = (s: Answer) => !s.decision || (s.decision === 'accepted' && !s.fixedBy && (s.fix ? s.fix.state === 'failed' : !s.app?.filmedAt));
/**
 * When something was last said of it that is about this film: when it was made, or its change stopped; when a look saw
 * its fault in this language's film (`seenIn`); and, for one about this language alone, when a look judged it. That a
 * look judged a question about the video in every language says nothing of this film.
 */
const saidAt = (s: Answer, film: Film) => [s.madeAt, s.fix?.at, s.seenIn?.[film.language], s.language ? s.waits?.at : null].filter((x): x is string => !!x).map((x) => Date.parse(x)).reduce((a, b) => Math.max(a, b));

/**
 * What the suggestions say of a film that failed or was held at `at`:
 * - `live`, a change to it is on its way, or a look said since that film that a person must answer;
 * - `again`, only suggestions older than the film are about it (`ids`): they may be about the same fault or not, so
 *   the look reads the film. Before 2026-12-22 one such question about a video ("must it also say X?") hid every new
 *   fault of that video in every language (docs/decisions/2026-12-22-the-look-reads-every-waiting-problem-again.md);
 * - `rejected`, a person said no to what a look made of it;
 * - null, no look answered it.
 * One about the video in that language, or in every language (no `language`). A change to a problem of every language
 * counts in each, whichever language's film it was seen in: the change is to the video. A change that merged, or that
 * needed nothing, before the film no longer counts: the film failed all the same.
 */
export function filmAnswer(film: Film, suggestions: readonly Answer[], now = Date.now()): { how: 'live' | 'again' | 'rejected'; ids: string[] } | null {
  const video = suggestions.filter((s) => s.tutorial === film.tutorial);
  const about = video.filter((s) => !s.language || s.language === film.language);
  const wide = new Set(about.filter((s) => !s.language && !s.problem).map((s) => s.id));
  if (about.some((s) => onItsWay(s, film, now)) || video.some((s) => s.kind !== 'code' && !!s.problem && wide.has(s.problem) && onItsWay(s, film, now))) return { how: 'live', ids: [] };
  const waiting = about.filter(waitsOnAPerson);
  if (waiting.some((s) => saidAt(s, film) >= Date.parse(film.at))) return { how: 'live', ids: [] };
  if (about.some((s) => s.decision === 'rejected' && Date.parse(s.madeAt) >= Date.parse(film.at))) return { how: 'rejected', ids: [] };
  return waiting.length ? { how: 'again', ids: waiting.flatMap((s) => s.id ?? []) } : null;
}

/**
 * A film the look must answer: which, what the frame check said of it, whether YouTube has no film of the video in that
 * language, and the older suggestions that wait and may be about the same fault (`waiting`, their ids).
 */
export interface FilmToAnswer { tutorial: string; language: string; tonight: 'failed' | 'held'; at: string; held: string[]; notOnYouTube?: true; waiting?: string[] }

/**
 * The failed and held films with no answer yet, from each language's status file (e2e/tutorials/nightly.ts): first
 * those whose video is not on YouTube in that language (`notUp`, ops.tutorial_not_up), since nobody can watch it at all
 * (docs/decisions/2026-12-22-videos-not-on-youtube-go-first.md); then those no suggestion is about; then the videos with
 * the most such films, since one change often mends them all, each video's films together.
 */
export function filmsToAnswer(files: readonly { language: string; at: string; videos: readonly { tutorial: string; tonight: string; held?: string[] | undefined }[] }[], suggestions: readonly Answer[],
  notUp: readonly { tutorial: string; language: string }[] = [], now = Date.now()): FilmToAnswer[] {
  const none = new Set(notUp.map((v) => `${v.tutorial}/${v.language}`));
  const films = files.flatMap((f) => f.videos.flatMap((v): FilmToAnswer[] => {
    if (v.tonight !== 'failed' && v.tonight !== 'held') return [];
    const answer = filmAnswer({ tutorial: v.tutorial, language: f.language, at: f.at }, suggestions, now);
    if (answer && answer.how !== 'again') return [];
    return [{ tutorial: v.tutorial, language: f.language, tonight: v.tonight, at: f.at, held: v.held ?? [], ...(none.has(`${v.tutorial}/${f.language}`) ? { notOnYouTube: true as const } : {}), ...(answer ? { waiting: answer.ids } : {}) }];
  }));
  const count = new Map<string, number>();
  for (const f of films) count.set(f.tutorial, (count.get(f.tutorial) ?? 0) + 1);
  return films.sort((a, b) => Number(!a.notOnYouTube) - Number(!b.notOnYouTube) || Number(!!a.waiting) - Number(!!b.waiting) || count.get(b.tutorial)! - count.get(a.tutorial)! || a.tutorial.localeCompare(b.tutorial) || a.language.localeCompare(b.language));
}
