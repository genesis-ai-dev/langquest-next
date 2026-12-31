import { parseFixUpdates, parseReview, PICTURE_FILE, PICTURE_MAX, REPOSITORY, ReviewError, type FixedElsewhere, type FixPlan, type FixUpdate, type Refilmed, type Review } from '../../../server/tutorialFeedback';
import { parseRatings, RATINGS_MAX, type Rating } from '../../../server/tutorialTruth';
import { errorClassOf, jobRunSink, type JobRun } from '../../../server/jobRuns';
import { DbError } from '../../../server/dbError';
import { BadDigest, fromService, type BlobBucket } from './blobs';
import { serviceClient, type Env } from './env';
import { closeGone, fileProblems, fileSuggestion } from './fileSuggestion';
import type { GithubRun, OidcRule } from './githubOidc';
import { tutorialSettings } from './tutorialFilmedDeps';

/**
 * The door Claude's nightly look at the tutorial videos' feedback uses
 * (.github/workflows/tutorial-review.yml, docs/tutorial-videos.md
 * "Feedback", decisions.md 186): `GET /api/tutorial-review` is what is open
 * (`ops_tutorial_review_state`, with `settings`: how many films it answers at a time, and `notUp`: the videos not on YouTube), `POST` what the look made
 * (server/tutorialFeedback.ts `Review`, checked, then `ops_tutorial_reviewed`).
 * The same workflow's fix jobs (decisions.md 186, amended 2026-11-13) use
 * `GET /api/tutorial-review/fixes`, the accepted changes that wait for Claude
 * and the draft pull requests that wait for a person (`ops_tutorial_fixes`),
 * and `POST` there, where each fix is now (`FixUpdate`, `ops_tutorial_fixed`), and which fixes in the app
 * merged and had their video sent to be filmed again (`Refilmed`, `ops_tutorial_app_refilmed`), and which
 * changes that failed a pull request of their own fixed (`FixedElsewhere`, `ops_tutorial_fixed_elsewhere`), and the
 * steps Claude chose for each instruction it starts (`FixPlan`, `ops_tutorial_fix_steps`).
 * Its job `truth` uses `/api/tutorial-review/truth`: `GET` is the films on YouTube to compare with the newest film
 * (`ops_tutorials_unrated`), `POST` how untrue each is (server/tutorialTruth.ts, `ops_tutorial_rated`).
 * Before its look, the workflow sends each picture the look names (decisions.md
 * 186, amended 2026-11-17): `PUT /api/tutorial-review/pictures/<sha256>.<png|jpg>`,
 * kept in the blobs bucket by its bytes' hash and served to anyone at
 * `/api/tutorial-pictures/` (`handleTutorialPicture`).
 *
 * Only that workflow, run from main, gets in: it sends the OpenID Connect
 * token GitHub gives the job, which names the workflow and its branch
 * (githubOidc.ts). GitHub holds no key to production; a branch, a fork or
 * another workflow is refused. Each look is recorded as a
 * `tutorial_review` job run, so a night without one shows on the ops
 * dashboard.
 */
export const REVIEW_PATH = '/api/tutorial-review';
export const FIXES_PATH = '/api/tutorial-review/fixes';
/** Which films on YouTube Claude must compare with the newest film, and what it said (docs/decisions/2026-12-28-the-upload-order-is-a-score.md). */
export const TRUTH_PATH = '/api/tutorial-review/truth';
/** Where the workflow puts a picture: this, then its file name. */
export const PICTURES_PATH = '/api/tutorial-review/pictures/';
/** Where anyone reads one: this, then its file name. */
export const PICTURE_PATH = '/api/tutorial-pictures/';
/** Where a picture is kept in the blobs bucket. */
const pictureKey = (name: string) => `tutorial-pictures/${name}`;
export const REVIEW_RULE: OidcRule = {
  audience: 'https://next.langquest.org/api/tutorial-review',
  workflowRef: `${REPOSITORY}/.github/workflows/tutorial-review.yml@refs/heads/main`
};
/** A night's look is a few hundred kilobytes at most. */
const REVIEW_MAX_BYTES = 4 * 1024 * 1024;

export interface ReviewDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  state(): Promise<unknown>;
  reviewed(review: Review): Promise<{ review: number; code: number; looked: number; suggested: number; skipped: number }>;
  record(run: JobRun): Promise<void>;
  /** `ops_tutorial_fixes`: the accepted changes that wait for Claude, how many videos one fix run takes (`fixChanges`, ops.tutorial_settings), and the draft pull requests that wait for a person. */
  fixes(): Promise<unknown>;
  /**
   * `ops_tutorial_fixed`: 'ok', 'not_found' or 'refused'. With `app` (the cause is in the app), and 'ok', the
   * change goes to the agent team (`ops_tutorial_fix_to_app`) and is filed as an issue: 'ok:handed', or 'ok:<why not>'.
   */
  fixed(update: FixUpdate, runUrl: string): Promise<string>;
  /** `ops_tutorial_app_refilmed`: the fix in the app merged, and its video was sent to be filmed again. 'ok' or 'refused'. */
  refilmed(r: Refilmed): Promise<string>;
  /** `ops_tutorial_fixed_elsewhere`: a pull request of its own fixed a change that failed. 'ok', 'not_found' or 'refused'. */
  fixedElsewhere(r: FixedElsewhere): Promise<string>;
  /** `ops_tutorial_fix_steps`: what Claude reads an instruction as, and its steps. 'ok', or 'refused' when this run does not have it. */
  plan(p: FixPlan, runUrl: string): Promise<string>;
  /** `ops_tutorials_unrated`: the films on YouTube that Claude did not compare with the newest film yet, the first to go up first. */
  unrated(): Promise<unknown>;
  /** `ops_tutorial_rated`: false when the two films no longer wait. */
  rated(r: Rating, runUrl: string): Promise<boolean>;
  /** The blobs bucket, where the look's pictures are kept; without it a picture is refused (503). */
  pictures?: BlobBucket | undefined;
  now(): number;
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

export async function handleTutorialReview(request: Request, deps: ReviewDeps): Promise<Response> {
  const path = new URL(request.url).pathname;
  const picture = path.startsWith(PICTURES_PATH);
  if (picture ? request.method !== 'PUT' : request.method !== 'GET' && request.method !== 'POST') return json(405, { error: picture ? 'Only PUT is supported.' : 'Only GET and POST are supported.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const run = token ? await deps.verify(token, REVIEW_RULE).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${REVIEW_RULE.workflowRef} gets in, with its GitHub OIDC token.` });
  if (picture) return putPicture(request, path.slice(PICTURES_PATH.length), deps.pictures);
  if (path === FIXES_PATH) return fixes(request, deps, run);
  if (path === TRUTH_PATH) return truth(request, deps, run);
  if (request.method === 'GET') return json(200, await deps.state());

  const started = deps.now();
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (Number.isFinite(length) && length > REVIEW_MAX_BYTES) return json(413, { error: `A look is at most ${REVIEW_MAX_BYTES / 1024 / 1024} MB.` });
  const text = await request.text();
  if (text.length > REVIEW_MAX_BYTES) return json(413, { error: `A look is at most ${REVIEW_MAX_BYTES / 1024 / 1024} MB.` });
  let review: Review;
  try {
    review = parseReview(JSON.parse(text));
  } catch (e) {
    const error = e instanceof ReviewError ? e.message : 'not JSON';
    await deps.record({ job: 'tutorial_review', startedAt: started, ms: deps.now() - started, outcome: 'error', errorClass: 'bad_review' });
    return json(400, { error });
  }
  // The run the token names is the run the look says it is.
  if (!review.runUrl.includes(`/actions/runs/${run.runId}`)) return json(400, { error: 'runUrl: this run\'s address' });
  let done: Awaited<ReturnType<ReviewDeps['reviewed']>>;
  try {
    done = await deps.reviewed(review);
  } catch (e) {
    // The look was not kept: a night's look that failed, said as one (the 500 tells the workflow).
    await deps.record({ job: 'tutorial_review', startedAt: started, ms: deps.now() - started, outcome: 'error', errorClass: errorClassOf(e) });
    throw e;
  }
  await deps.record({
    job: 'tutorial_review', startedAt: started, ms: deps.now() - started, outcome: done.skipped ? 'partial' : 'ok',
    n: { code: done.code, looked: done.looked, suggested: done.suggested, skipped: done.skipped },
    ...(done.skipped ? { errorClass: 'unknown_ids' } : {})
  });
  return json(200, done);
}

/** The fix jobs' door: what waits, and where each fix is now. Each move is taken or refused on its own. */
async function fixes(request: Request, deps: ReviewDeps, run: GithubRun): Promise<Response> {
  if (request.method === 'GET') return json(200, await deps.fixes());
  const text = await request.text();
  if (text.length > 256 * 1024) return json(413, { error: 'At most 256 KB.' });
  let sent: ReturnType<typeof parseFixUpdates>;
  try {
    sent = parseFixUpdates(JSON.parse(text));
  } catch (e) {
    return json(400, { error: e instanceof ReviewError ? e.message : 'not JSON' });
  }
  if (!sent.runUrl.includes(`/actions/runs/${run.runId}`)) return json(400, { error: 'runUrl: this run\'s address' });
  const results: string[] = [];
  for (const update of sent.updates) results.push(await deps.fixed(update, sent.runUrl));
  const refilmed: string[] = [];
  for (const r of sent.refilmed) refilmed.push(await deps.refilmed(r));
  const fixedElsewhere: string[] = [];
  for (const r of sent.fixedElsewhere) fixedElsewhere.push(await deps.fixedElsewhere(r));
  const plans: string[] = [];
  for (const p of sent.plans) plans.push(await deps.plan(p, sent.runUrl));
  return json(200, { results, refilmed, fixedElsewhere, plans });
}

/** The comparisons' door: the films to compare, and what Claude said of each. One whose films no longer wait is not kept. */
async function truth(request: Request, deps: ReviewDeps, run: GithubRun): Promise<Response> {
  if (request.method === 'GET') return json(200, await deps.unrated());
  const text = await request.text();
  if (text.length > 64 * 1024) return json(413, { error: 'At most 64 KB.' });
  let sent: ReturnType<typeof parseRatings>;
  try {
    sent = parseRatings(JSON.parse(text));
  } catch (e) {
    return json(400, { error: e instanceof SyntaxError ? 'not JSON' : e instanceof Error ? e.message : 'not a list of ratings' });
  }
  if (!sent.runUrl.includes(`/actions/runs/${run.runId}`)) return json(400, { error: 'runUrl: this run\'s address' });
  let kept = 0;
  for (const r of sent.ratings) if (await deps.rated(r, sent.runUrl)) kept += 1;
  return json(200, { kept, gone: sent.ratings.length - kept });
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const startsWith = (bytes: Uint8Array, head: number[]) => bytes.length > head.length && head.every((b, i) => bytes[i] === b);

/** A picture the look names: a PNG or JPEG of at most 3 MB, kept under its bytes' hash, which R2 checks. */
async function putPicture(request: Request, name: string, bucket: BlobBucket | undefined): Promise<Response> {
  const m = PICTURE_FILE.exec(name);
  if (!m) return json(404, { error: 'A picture is named by its SHA-256 and .png or .jpg.' });
  if (!bucket) return json(503, { error: 'Pictures are not kept here.' });
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (Number.isFinite(length) && length > PICTURE_MAX.bytes) return json(413, { error: `A picture is at most ${PICTURE_MAX.bytes / 1024 / 1024} MB.` });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > PICTURE_MAX.bytes) return json(413, { error: `A picture is at most ${PICTURE_MAX.bytes / 1024 / 1024} MB.` });
  if (!startsWith(bytes, m[2] === 'png' ? PNG : JPEG)) return json(415, { error: `Not a ${m[2] === 'png' ? 'PNG' : 'JPEG'}.` });
  if (await bucket.head(pictureKey(name))) return json(200, { picture: name, kept: true });
  try {
    await bucket.put(pictureKey(name), bytes, bytes.length, m[1]!, m[2] === 'png' ? 'image/png' : 'image/jpeg');
    return json(200, { picture: name, kept: true });
  } catch (e) {
    if (e instanceof BadDigest) return json(422, { error: 'The picture does not match its name; it was not kept.' });
    console.error(`tutorial picture ${name}:`, e);
    return json(502, { error: 'The picture could not be kept just now. Try again.' });
  }
}

/**
 * `GET /api/tutorial-pictures/<sha256>.<png|jpg>`: a picture Claude's look picked to show what a suggestion is
 * about (decisions.md 186, amended 2026-11-17), for the ops dashboard and the fix's pull request. A step's screen
 * from a film run's try, or a still of a film: test data in a public video, so no sign-in, as the films
 * (tutorialVideos.ts). Its name is its bytes' hash, so it never changes.
 *
 * `PUT` with the service key is how the intake job (server/tutorialIntake.ts) brings the stills the frame check
 * found wrong in a film it held, for that film's card on the dashboard (docs/decisions/2026-11-24-a-held-film-shows-its-wrong-stills-and-plays-at-their-time.md).
 */
export async function handleTutorialPicture(request: Request, bucket: BlobBucket | undefined, serviceKey?: string): Promise<Response> {
  if (request.method === 'PUT' && serviceKey) {
    if (!(await fromService(request, serviceKey))) return new Response('Only the service puts pictures here.', { status: 401 });
    return putPicture(request, new URL(request.url).pathname.slice(PICTURE_PATH.length), bucket);
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Only GET is supported.', { status: 405 });
  const m = PICTURE_FILE.exec(new URL(request.url).pathname.slice(PICTURE_PATH.length));
  if (!m) return new Response('Not found.', { status: 404 });
  if (!bucket) return new Response('Pictures are not kept here.', { status: 503 });
  const object = await bucket.get(pictureKey(m[0]));
  if (!object) return new Response('Not found.', { status: 404 });
  return new Response(request.method === 'HEAD' ? null : object.body, {
    headers: {
      'content-type': m[2] === 'png' ? 'image/png' : 'image/jpeg',
      'content-length': String(object.size),
      'x-content-type-options': 'nosniff',
      etag: `"${m[1]}"`,
      'cache-control': 'public, max-age=31536000, immutable'
    }
  });
}

/** The nightly look's database calls with the service role (index.ts); the pictures' bucket is the API's own. */
export function reviewDeps(env: Env, verify: ReviewDeps['verify']): ReviewDeps {
  return {
    verify,
    state: async () => {
      const [{ data, error }, settings, none] = await Promise.all([serviceClient(env).rpc('ops_tutorial_review_state'), tutorialSettings(env), serviceClient(env).rpc('ops_tutorials_not_up')]);
      if (error) throw new DbError('ops_tutorial_review_state', error.code, `ops_tutorial_review_state: ${error.message}`);
      // Without the list the look still runs, in its other order.
      if (none.error) console.error(`ops_tutorials_not_up: ${none.error.message}`);
      return { ...(data as object), settings, notUp: (none.data as unknown) ?? [] };
    },
    reviewed: async (review) => {
      const { data, error } = await serviceClient(env).rpc('ops_tutorial_reviewed', { p: review });
      if (error) throw new DbError('ops_tutorial_reviewed', error.code, `ops_tutorial_reviewed: ${error.message}`);
      // Each new problem that waits on a person gets its issue now, for its card; when filing fails, the comments job files it at night.
      await fileProblems(serviceClient(env)).catch((e: unknown) => console.error(`tutorial problems to issues: ${e instanceof Error ? e.name : 'unknown'}`));
      await closeGone(serviceClient(env)).catch((e: unknown) => console.error(`tutorial problems gone: ${e instanceof Error ? e.name : 'unknown'}`));
      return data;
    },
    fixes: async () => {
      const { fixChanges } = await tutorialSettings(env);
      // One change mends all of a video's problems, so the fix run groups them and takes that many videos
      // (scripts/tutorial-review-group.mjs); the function gives 10 changes at most.
      const { data, error } = await serviceClient(env).rpc('ops_tutorial_fixes', { p_limit: 10 });
      if (error) throw new Error(`ops_tutorial_fixes: ${error.message}`);
      return { ...(data as object), fixChanges };
    },
    fixed: async (u, runUrl) => {
      const { data, error } = await serviceClient(env).rpc('ops_tutorial_fixed', { p_id: u.id, p_state: u.state, p_pr: u.pr, p_run: runUrl, p_note: u.note });
      if (error) throw new Error(`ops_tutorial_fixed: ${error.message}`);
      // A change Claude could not make waits on a person: its problem gets its issue now, as a new one does.
      if (data === 'ok' && u.state === 'failed' && !u.app) await fileProblems(serviceClient(env), 3).catch((e: unknown) => console.error(`tutorial problems to issues: ${e instanceof Error ? e.name : 'unknown'}`));
      if (data !== 'ok' || !u.app) return data as string;
      // The cause is in the app: the agent team fixes it, as if the admin who said yes had tapped Fix it, or on Claude's own finding.
      const handed = await serviceClient(env).rpc('ops_tutorial_fix_to_app', { p_id: u.id });
      if (handed.error) throw new Error(`ops_tutorial_fix_to_app: ${handed.error.message}`);
      if (handed.data !== 'handed') return `ok:${String(handed.data)}`;
      // Filed as an issue now, as Fix it on the card does; when filing fails, the comments job files it at night.
      await fileSuggestion(serviceClient(env), u.id).catch((e: unknown) => console.error(`tutorial fix to app: ${e instanceof Error ? e.name : 'unknown'}`));
      return 'ok:handed';
    },
    refilmed: async (r) => {
      const { data, error } = await serviceClient(env).rpc('ops_tutorial_app_refilmed', { p_id: r.id, p_pr: r.pr });
      if (error) throw new Error(`ops_tutorial_app_refilmed: ${error.message}`);
      return data as string;
    },
    fixedElsewhere: async (r) => {
      const { data, error } = await serviceClient(env).rpc('ops_tutorial_fixed_elsewhere', { p_id: r.id, p_pr: r.pr, p_merged_at: r.mergedAt, p_file: r.file });
      if (error) throw new Error(`ops_tutorial_fixed_elsewhere: ${error.message}`);
      return data as string;
    },
    plan: async (p, runUrl) => {
      const { data, error } = await serviceClient(env).rpc('ops_tutorial_fix_steps', { p_id: p.id, p_run: runUrl, p_kind: p.kind ?? '', p_steps: p.steps });
      if (error) throw new Error(`ops_tutorial_fix_steps: ${error.message}`);
      return data as string;
    },
    unrated: async () => {
      const { data, error } = await serviceClient(env).rpc('ops_tutorials_unrated', { p_limit: RATINGS_MAX });
      if (error) throw new Error(`ops_tutorials_unrated: ${error.message}`);
      return data;
    },
    rated: async (r, runUrl) => {
      const { data, error } = await serviceClient(env).rpc('ops_tutorial_rated', { p_youtube_id: r.youtubeId, p_sha256: r.sha256, p_wrong: r.wrong, p_why: r.why, p_run: runUrl });
      if (error) throw new Error(`ops_tutorial_rated: ${error.message}`);
      return data === true;
    },
    record: jobRunSink(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY),
    now: () => Date.now()
  };
}
