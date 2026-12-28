/**
 * How untrue the film on YouTube is, beside the newest film of the same video: the first half of the upload order's
 * score (docs/decisions/2026-12-28-the-upload-order-is-a-score.md; ops.tutorial_queue has the order itself). Claude
 * says it (scripts/tutorial-truth.mjs, in tutorial-review.yml), the Worker checks it (apps/web/worker/tutorialReview.ts)
 * and the ops dashboard explains it with the words here. Plain TypeScript with no imports, so a script can load it.
 */

export type Wrong = 0 | 1 | 3;
/** What each number means. The prompt gives these words to Claude, and the ops dashboard shows them. */
export const WRONG: Record<Wrong, { name: string; means: string }> = {
  3: { name: 'Not true', means: 'The viewer does the wrong thing, or looks for something that is not there. Examples: a highlight on the wrong place or on only a part of the button, a button with a new name, or a step that is gone.' },
  1: { name: 'Small difference', means: 'The viewer sees a difference, but can still do the task. Examples: a highlight that is a little too large, or a new icon.' },
  0: { name: 'No difference', means: 'A viewer does not notice the difference. The film does not use an upload.' }
};

/** Two films that Claude compares: the one on YouTube and the newest one, as `ops_tutorials_unrated` answers them. */
export interface TruthPair { tutorial: string; language: string; youtubeId: string; upSha256: string; upMadeAt: string; sha256: string }
export interface Rating { youtubeId: string; sha256: string; wrong: Wrong; why: string }

/** The most pairs one run compares: the job starts each 30 minutes, so a day has room for about 480. */
export const RATINGS_MAX = 10;
export const WHY_MAX = 300;

const RUN = /^https:\/\/github\.com\/genesis-ai-dev\/langquest-next\/actions\/runs\/[0-9]{1,20}(\/attempts\/[0-9]{1,5})?$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One rating, or why it is none. */
export function ratingOf(v: unknown): Rating | string {
  if (!isObj(v)) return 'an object';
  const { youtubeId, sha256, wrong, why } = v;
  if (typeof youtubeId !== 'string' || !/^[\w-]{6,20}$/.test(youtubeId)) return "youtubeId: a video's id on YouTube";
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return "sha256: the newest film's";
  if (wrong !== 0 && wrong !== 1 && wrong !== 3) return 'wrong: 0, 1 or 3';
  if (typeof why !== 'string' || !why.trim() || why.trim().length > WHY_MAX) return `why: text of 1 to ${WHY_MAX} characters`;
  return { youtubeId, sha256, wrong, why: why.trim() };
}

/** What a run sent, checked; an Error says the first thing wrong. */
export function parseRatings(input: unknown): { runUrl: string; ratings: Rating[] } {
  if (!isObj(input)) throw new Error('not an object');
  if (typeof input['runUrl'] !== 'string' || !RUN.test(input['runUrl'])) throw new Error('runUrl: a run of genesis-ai-dev/langquest-next');
  if (!Array.isArray(input['ratings']) || input['ratings'].length > RATINGS_MAX) throw new Error(`ratings: a list of at most ${RATINGS_MAX}`);
  const ratings = input['ratings'].map((r, n) => {
    const got = ratingOf(r);
    if (typeof got === 'string') throw new Error(`ratings[${n}].${got}`);
    return got;
  });
  return { runUrl: input['runUrl'], ratings };
}
