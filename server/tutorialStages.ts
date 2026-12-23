/**
 * The stages a tutorial video goes through, as the workflows, the app's Worker and the ops dashboard share them
 * (docs/tutorial-videos.md "The queues", docs/decisions/2026-12-22-the-video-queues-as-a-map-and-a-calendar.md):
 * how much each stage does at a time, which an admin changes on the dashboard (ops.tutorial_settings), and which
 * failed or held films Claude's look has not answered. Pure: no database, no network.
 */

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
  tutorial: string | null; language?: string | null; madeAt: string; decision: 'accepted' | 'rejected' | null;
  fix?: { state: string; at: string } | null;
  app?: { filmedAt?: string | null } | null;
}

/**
 * What the suggestions say of a film that failed or was held at `at`: `live`, one about that video in that language
 * (or in every language) waits for an answer or is on its way; `rejected`, a person said no to what a look made of
 * it; or null, no look answered it. A change that merged, or that needed nothing, before the film no longer counts:
 * the film failed all the same.
 */
export function filmAnswer(film: { tutorial: string; language: string; at: string }, suggestions: readonly Answer[]): 'live' | 'rejected' | null {
  const about = suggestions.filter((s) => s.tutorial === film.tutorial && (!s.language || s.language === film.language));
  const over = (s: Answer) => {
    if (s.app?.filmedAt) return s.app.filmedAt <= film.at;
    if (!s.fix) return false;
    return s.fix.state === 'unneeded' || ((s.fix.state === 'merged' || s.fix.state === 'closed') && s.fix.at <= film.at);
  };
  if (about.some((s) => s.decision !== 'rejected' && !over(s))) return 'live';
  return about.some((s) => s.decision === 'rejected' && s.madeAt >= film.at) ? 'rejected' : null;
}

/** A film the look must answer: which, what the frame check said of it, and whether YouTube has no film of the video in that language. */
export interface FilmToAnswer { tutorial: string; language: string; tonight: 'failed' | 'held'; at: string; held: string[]; notOnYouTube?: true }

/**
 * The failed and held films with no answer yet, from each language's status file (e2e/tutorials/nightly.ts): first
 * those whose video is not on YouTube in that language (`notUp`, ops.tutorial_not_up), since nobody can watch it at all
 * (docs/decisions/2026-12-22-videos-not-on-youtube-go-first.md); then the videos with the most such films, since one
 * change often mends them all, each video's films together.
 */
export function filmsToAnswer(files: readonly { language: string; at: string; videos: readonly { tutorial: string; tonight: string; held?: string[] | undefined }[] }[], suggestions: readonly Answer[],
  notUp: readonly { tutorial: string; language: string }[] = []): FilmToAnswer[] {
  const none = new Set(notUp.map((v) => `${v.tutorial}/${v.language}`));
  const films = files.flatMap((f) => f.videos.flatMap((v): FilmToAnswer[] => {
    if (v.tonight !== 'failed' && v.tonight !== 'held') return [];
    if (filmAnswer({ tutorial: v.tutorial, language: f.language, at: f.at }, suggestions) !== null) return [];
    return [{ tutorial: v.tutorial, language: f.language, tonight: v.tonight, at: f.at, held: v.held ?? [], ...(none.has(`${v.tutorial}/${f.language}`) ? { notOnYouTube: true as const } : {}) }];
  }));
  const count = new Map<string, number>();
  for (const f of films) count.set(f.tutorial, (count.get(f.tutorial) ?? 0) + 1);
  return films.sort((a, b) => Number(!a.notOnYouTube) - Number(!b.notOnYouTube) || count.get(b.tutorial)! - count.get(a.tutorial)! || a.tutorial.localeCompare(b.tutorial) || a.language.localeCompare(b.language));
}
