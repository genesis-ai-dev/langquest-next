/**
 * What a new film of a tutorial video means for the problems of that video that wait for an answer
 * (docs/decisions/2026-12-26-each-filming-answers-the-open-problems.md). Each filming gets them from the app's Worker,
 * asks of each whether the new film still shows it (e2e/tutorials/frame-check.ts), and keeps the answer in the
 * language's status file. Claude's look then answers them, and no person has to. Pure: no database, no network. The
 * filming, the look, the Worker and the ops dashboard share it.
 */
import { DISGUISE, triesAgain } from '../scripts/watch-model.mjs';

/** A problem the filming asks about: what it is, in its own words. `language` null: of the video in every language. */
export interface OpenItem { id: string; tutorial: string; language: string | null; title: string; detail: string }
/** A video that Claude changes now: its test film becomes the new film, with the correction in it. */
export interface ComingChange { tutorial: string; language: string | null }
export interface OpenItems { items: OpenItem[]; coming: ComingChange[] }

/** What a new film shows of a problem: still there, no longer there, or nothing (no still shows that place). */
export const FILM_SAYS = ['there', 'gone', 'unseen'] as const;
export interface FilmAnswer { id: string; state: (typeof FILM_SAYS)[number]; why: string }

/** What a suggestion must say here (server/tutorialFeedback.ts Suggestion, from a database of any age). */
interface Item {
  id: string; kind?: string; tutorial: string | null; language?: string | null; title?: string; detail?: string; madeAt: string;
  decision: 'accepted' | 'rejected' | null; decidedAt?: string | null; editedAt?: string | null; clear?: boolean; problem?: string | null;
  inputs?: readonly { kind?: string }[]; app?: object | null;
  waits?: { at: string } | null;
  fix?: { state: string; at: string; note?: string | null; tries?: number; again?: string | null } | null;
}
/** What a language's status file says (e2e/tutorials/test-films.ts Status), as far as this needs it. */
export interface FilmFile {
  language: string; at: string;
  videos: readonly {
    tutorial: string; tonight: string; at?: string | undefined; film?: { filmedAt: string | null } | null | undefined;
    testFilm?: { filmedAt?: string | undefined } | undefined; open?: { at: string; answers: readonly FilmAnswer[] } | undefined;
  }[];
}

/** What a still can show. How a voice sounds, a person must hear. */
const SEEN = ['script', 'screen', 'code'];
/** What Claude decides after a new film: how the video shows and says it. A choice about the app stays a person's. */
const DECIDED = ['script', 'screen'];
const HOUR = 3600_000;
/** A change to a video that takes longer than this holds up no filming. */
const COMING_HOURS = 24;
const fromComment = (s: Item) => (s.inputs ?? []).some((i) => i.kind === 'comment');

/**
 * What a filming needs to know, from what the look reads (public.ops_tutorial_review_state). Never what a viewer's
 * comment asked for, nor what names the phone's disguise: the answers are in a public file. `tries`: how often Claude
 * tries one change (tutorialStages.ts VIDEO_TRIES).
 */
export function openItems(suggestions: readonly Item[], tries: number, now = Date.now()): OpenItems {
  const items = suggestions.flatMap((s): OpenItem[] => {
    if (s.decision || !s.tutorial || !SEEN.includes(s.kind ?? '') || fromComment(s) || DISGUISE.test(`${s.title}\n${s.detail}`)) return [];
    return [{ id: s.id, tutorial: s.tutorial, language: s.language ?? null, title: (s.title ?? '').slice(0, 300), detail: (s.detail ?? '').split(/^For the fix:/m)[0]!.trim().slice(0, 700) }];
  });
  const coming = suggestions.flatMap((s): ComingChange[] => {
    if (s.decision !== 'accepted' || !s.tutorial || s.app || !(['script', 'screen', 'voice', 'instruction'].includes(s.kind ?? '') || s.clear)) return [];
    const on = !s.fix || s.fix.state === 'working' || s.fix.state === 'open' || (s.fix.state === 'failed' && triesAgain(s.fix, now, tries));
    const since = Date.parse(s.fix?.at ?? s.decidedAt ?? s.madeAt);
    return on && now - since < COMING_HOURS * HOUR ? [{ tutorial: s.tutorial, language: s.language ?? null }] : [];
  });
  return { items, coming };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
/** The open problems as the filming read them from its file; anything that is not one is left out. */
export function readOpenItems(json: unknown): OpenItems {
  const list = (key: string) => (isObj(json) && Array.isArray(json[key]) ? (json[key] as unknown[]).filter(isObj) : []);
  const language = (o: Record<string, unknown>) => (text(o['language']) ? o['language'] : null);
  return {
    items: list('items').flatMap((o) => (text(o['id']) && text(o['tutorial']) && text(o['title']) ? [{ id: o['id'], tutorial: o['tutorial'], language: language(o), title: o['title'], detail: text(o['detail']) ? o['detail'] : '' }] : [])),
    coming: list('coming').flatMap((o) => (text(o['tutorial']) ? [{ tutorial: o['tutorial'], language: language(o) }] : []))
  };
}
/** Whether one is about a video's film in a language. */
export const isAbout = (o: { tutorial: string; language: string | null }, tutorial: string, language: string) => o.tutorial === tutorial && (!o.language || o.language === language);

/** The newest film of a video that got to its end, held or not: when it was made. */
function madeAt(video: FilmFile['videos'][number], file: FilmFile): number {
  if (video.tonight === 'held') return Date.parse(video.testFilm?.filmedAt ?? video.at ?? file.at);
  return ['filmed', 'same', 'waits'].includes(video.tonight) ? Date.parse(video.film?.filmedAt ?? '') : NaN;
}

/** A film made after a problem was found, and what the filming says it shows of the problem; null: nobody asked it. */
export interface NewFilm { language: string; at: string; state: FilmAnswer['state'] | null; why: string }
const RANK = ['there', 'gone', 'unseen', null];
/**
 * The new film of a problem, or null when its video was not filmed again since. A problem of the video in every
 * language has a film in each: one that still shows it counts before one that does not.
 */
export function newFilmOf(s: Pick<Item, 'id' | 'tutorial' | 'language' | 'madeAt'>, files: readonly FilmFile[]): NewFilm | null {
  const since = Date.parse(s.madeAt);
  const films = files.flatMap((f): NewFilm[] => {
    if (s.language && s.language !== f.language) return [];
    const video = f.videos.find((v) => v.tutorial === s.tutorial);
    const made = video ? madeAt(video, f) : NaN;
    if (!video || !(made > since)) return [];
    const answer = Date.parse(video.open?.at ?? '') > since ? video.open!.answers.find((a) => a.id === s.id) : undefined;
    return [{ language: f.language, at: new Date(made).toISOString(), state: answer?.state ?? null, why: answer?.why ?? '' }];
  });
  return films.sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state) || b.at.localeCompare(a.at))[0] ?? null;
}

/**
 * Claude answers the problems found since this time by itself once their video is filmed again. Those that waited
 * then are Caleb Koster's: he asked for a list of them, to answer them together (2026-12-26).
 */
export const DECIDES_SINCE = '2026-12-27T00:00:00Z';
/**
 * Whether Claude, and no person, answers a waiting problem: how a video shows or says something, once the video was
 * filmed again after the problem was found. What a viewer's comment asked for, what an admin wrote again, how a voice
 * sounds and a choice about the app stay a person's.
 */
export const claudeDecides = (s: Item, film: NewFilm | null): boolean =>
  !!film && !s.decision && !s.editedAt && !!s.tutorial && DECIDED.includes(s.kind ?? '') && !fromComment(s) && Date.parse(s.madeAt) >= Date.parse(DECIDES_SINCE);

/**
 * Whether Claude acts next on a waiting problem: it answers it, or a new film no longer shows it and no look has said
 * since that a person must answer all the same.
 */
export const claudeNext = (s: Item, film: NewFilm | null): boolean =>
  claudeDecides(s, film) || (film?.state === 'gone' && !s.decision && !fromComment(s) && !(Date.parse(s.waits?.at ?? '') > Date.parse(film.at)));

/** How the answer starts of a problem that Claude ends with the video as it is (scripts/tutorial-review-keep.mjs). */
export const KEPT = 'The video stays as it is: ';
