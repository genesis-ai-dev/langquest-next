// A tutorial fix's test film is the video's new film once the fix is merged
// (docs/decisions/2026-12-24-the-test-film-is-the-new-film.md): what the release then says of it. take-test-films.ts
// puts it there; nightly.ts films the video again only when it reads differently; put-in-release.ts keeps it when a
// filming that began before the merge ends after it. Pure: no files, no git, no network.
import type { Film, HeldFilm } from '../../server/tutorialIntakeModel';
import type { FilmAnswer } from '../../server/tutorialRefilm';
import type { Cause, Ref } from './why';

/** What a test film's run says of each film it made, the held ones too: <out>/made-<language>.json. */
export const madeName = (language: string) => `made-${language}.json`;
export interface Made { language: string; commit: string | null; films: Film[] }

/** Where a film taken in from a test came from, and how its video read in it. */
export interface TestFilm {
  /** The fix's pull request, the commit that merged it into main, and the test's run on GitHub. */
  pr: number; merge: string; run: number;
  look: string; script: string; frame: string;
  /** When it was filmed; `at` of its entry says when it came in. */
  filmedAt?: string;
}
/** One video in status-<language>.json (nightly.ts writes it). */
export interface StatusEntry {
  tutorial: string; title: string; tonight: string;
  film: { sha256: string; filmedAt: string | null; commit: string | null; why: unknown } | null;
  why: unknown[]; slots: unknown[]; checked: unknown[];
  held?: string[]; heldFilm?: HeldFilm;
  /** How the video read in the film that was held (collect.ts). */
  read?: { look: string; script: string; frame: string; plays?: string };
  /** When a video whose changes collect (`waits`) is filmed for all of them. */
  until?: string;
  /** What the newest film shows of the video's problems that waited for an answer (server/tutorialRefilm.ts), and when it was made. */
  open?: { at: string; answers: FilmAnswer[] };
  /** When this film came in, for one that is not of the file's own run (`at`): a test film. */
  at?: string;
  testFilm?: TestFilm;
}
export interface Status { language: string; commit: string | null; at: string; videos: StatusEntry[] }
export interface Release { films: Film[]; status: Status }

/** What nightly.ts writes in place of a finding when Claude could not look at a film. */
const NOT_LOOKED_AT = /^The stills could not be looked at/;

/**
 * Whether a video's last film is a test film the frame check held, and the video still reads as it did in it: it waits
 * for its next change, not for a new film. After `days` (collect.ts COLLECT_DAYS) it is filmed again all the same: the
 * frame check does not see the same things each time, so a film it held for no good reason gets another look.
 */
export function staysHeld(last: StatusEntry, now: { look: string; script: string; frame: string }, at: number, days: number): boolean {
  const t = last.testFilm;
  return last.tonight === 'held' && !!t && t.look === now.look && t.script === now.script && t.frame === now.frame
    && at - Date.parse(last.at ?? '') < days * 24 * 3600_000;
}

/**
 * What a filming of a few named videos says of one it did not try: what the last filming said, as of then. Else every
 * stopped or held film of the language would leave Claude's look, and a held test film would be filmed again.
 */
export function asBefore(before: Status | null, tutorial: string): StatusEntry | undefined {
  const last = before?.videos.find((v) => v.tutorial === tutorial);
  return last && { ...last, at: last.at ?? before!.at };
}

/**
 * Why a test film cannot stand for the video's film on main, or null when it can. `main` is the video as main has it
 * now: its script, how films are framed, and the other changes merged since the test's code that touched the own code
 * of a screen it shows. The filming then makes the film, as it does for any change.
 */
export function unusable(entry: StatusEntry | undefined, film: Film | undefined, main: { script: string; frame: string; touched: readonly Ref[] }): string | null {
  if (!entry || (entry.tonight !== 'filmed' && entry.tonight !== 'held')) return 'the test made no film';
  if (!film) return 'the test does not say how its film reads';
  if (entry.tonight === 'held' && (!entry.held?.length || !entry.heldFilm || entry.held.some((h) => NOT_LOOKED_AT.test(h)))) return 'nobody could look at the test film';
  if (film.frame !== main.frame) return 'films are framed another way now';
  if (film.script !== main.script) return 'its script on main is another one';
  if (main.touched.length) return `another change touched its screens (${main.touched.map((c) => (c.pr ? `#${c.pr}` : c.sha.slice(0, 7))).join(', ')})`;
  return null;
}

/** A cause with the fix's own commit, which the test was filmed from, named as its merge into main. */
const onMain = (cause: Cause, branch: string, merge: Ref): Cause =>
  ('changes' in cause ? { ...cause, changes: cause.changes.map((c) => (c.sha === branch ? merge : c)) } : cause);

/**
 * The release with a test film in it. A film the check passed is the video's film. One it held is not, and the video
 * keeps the film it has, unless it has none: slightly wrong is better than nothing (Caleb, 2026-12-17). `branch` is
 * the commit the test was filmed from.
 */
export function withTestFilm(release: Release, entry: StatusEntry, film: Film, from: { merge: Ref & { pr: number }; branch: string; run: number }, at: string): Release & { up: boolean } {
  const { merge, branch, run } = from;
  const why = ((film.why ?? []) as Cause[]).map((c) => onMain(c, branch, { sha: merge.sha, pr: merge.pr, subject: merge.subject }));
  const last = release.films.find((f) => f.tutorial === film.tutorial);
  const up = entry.tonight === 'filmed' || !last;
  const now: Film | undefined = up ? { ...film, why, checked: { commit: merge.sha, at } } : last;
  const taken: StatusEntry = {
    tutorial: entry.tutorial, title: entry.title, tonight: entry.tonight,
    film: now ? { sha256: now.sha256, filmedAt: now.filmedAt ?? null, commit: now.commit ?? null, why: now.why ?? null } : null,
    why, slots: [], checked: [],
    ...(entry.tonight === 'held' ? { held: entry.held!, heldFilm: entry.heldFilm! } : {}),
    at, testFilm: { pr: merge.pr, merge: merge.sha, run, look: film.look, script: film.script!, frame: film.frame!, ...(film.filmedAt ? { filmedAt: film.filmedAt } : {}) }
  };
  const { videos } = release.status;
  return {
    films: up ? [...release.films.filter((f) => f.tutorial !== film.tutorial), now!].sort((a, b) => a.position - b.position) : release.films,
    status: { ...release.status, videos: videos.some((v) => v.tutorial === taken.tutorial) ? videos.map((v) => (v.tutorial === taken.tutorial ? taken : v)) : [...videos, taken] },
    up
  };
}

/**
 * What a filming puts in the release when test films came in while it filmed (`there`, the release as it is now).
 * The filming's code has no part of a fix merged after it began (`has` says whether a commit is in it), so that
 * video's test film stands. A test film the filming did not see yet, of a fix it does have, stands too, unless the
 * filming made a newer film of the video.
 */
export function keepTaken(mine: Release, there: Release, has: (commit: string) => boolean): Release {
  const films = new Map(mine.films.map((f) => [f.tutorial, f]));
  const videos = mine.status.videos.map((v) => {
    const taken = there.status.videos.find((x) => x.tutorial === v.tutorial && x.testFilm);
    if (!taken) return v;
    const film = there.films.find((f) => f.tutorial === v.tutorial);
    if (!has(taken.testFilm!.merge)) {
      if (film) films.set(film.tutorial, film);
      return taken;
    }
    if (!film || v.tonight === 'filmed' || film.sha256 !== taken.film?.sha256 || film.sha256 === films.get(v.tutorial)?.sha256) return v;
    films.set(film.tutorial, film);
    return { ...v, film: taken.film };
  });
  return { films: [...films.values()].sort((a, b) => a.position - b.position), status: { ...mine.status, videos } };
}

/** Why a film stopped, in the words its log ends with: from the last error to where its stack begins; null when the log has none. */
export function stopOf(log: string): string | null {
  const lines = log.split('\n');
  const from = lines.map((l) => /^\w*Error: /.test(l)).lastIndexOf(true);
  if (from < 0) return null;
  const to = lines.findIndex((l, i) => i > from && /^\s+at /.test(l));
  return lines.slice(from, to < 0 ? from + 6 : to).join(' ').replace(/\s+/g, ' ').trim().slice(0, 600) || null;
}
