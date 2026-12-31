import { REPOSITORY } from '../../../server/tutorialFeedback';
import type { OpenItems } from '../../../server/tutorialRefilm';
import { claimedWorkflow, type GithubRun, type OidcRule } from './githubOidc';

/**
 * The door the filming knocks on when its films are in the release
 * (.github/workflows/tutorials.yml, docs/tutorial-videos.md, decisions.md
 * 192): `POST /api/tutorial-filmed` starts the intake job, which takes the
 * films in and then starts the publish job (jobsModel.ts `JOBS`), so the
 * videos go up as soon as they are made instead of at the next scheduled
 * time. An intake already running takes it in once more when it ends.
 *
 * `GET /api/tutorial-filmed` answers the languages filmed each night, as the
 * ops dashboard's switches set them (ops.tutorial_filming, decision
 * 2026-11-21 filming languages switch), and how many film at the same time
 * (ops.tutorial_settings): `{ languages: ['en', ...], atOnce: 5 }`. With them, `open`: the problems of the videos that
 * wait for an answer, which each new film is checked for, and the videos that Claude changes now
 * (server/tutorialRefilm.ts, docs/decisions/2026-12-26-each-filming-answers-the-open-problems.md); null when the
 * database did not say, which stops no filming.
 *
 * Only that workflow, run from main, gets in, with the OpenID Connect token
 * GitHub gives the job (githubOidc.ts), as for the nightly look
 * (tutorialReview.ts): GitHub holds no key to production. The look's workflow
 * may knock too (POST only): it puts the test film of a merged fix in the
 * release (docs/decisions/2026-12-24-the-test-film-is-the-new-film.md).
 */
export const FILMED_PATH = '/api/tutorial-filmed';
export const FILMED_RULE: OidcRule = {
  audience: 'https://next.langquest.org/api/tutorial-filmed',
  workflowRef: `${REPOSITORY}/.github/workflows/tutorials.yml@refs/heads/main`
};
/** The fix run, after it took test films in (e2e/tutorials/take-test-films.ts). */
export const TAKEN_RULE: OidcRule = { ...FILMED_RULE, workflowRef: `${REPOSITORY}/.github/workflows/tutorial-review.yml@refs/heads/main` };

export interface FilmedDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  /** Starts the intake, or has the run under way take the films in once more when it ends. */
  intake(): Promise<'started' | 'running' | 'disabled'>;
  /** The languages filmed each night (`ops_tutorial_filming_languages`). */
  languages(): Promise<string[]>;
  /** How many languages film at the same time (`ops_tutorial_settings`). */
  atOnce(): Promise<number>;
  /** The problems that wait for an answer, and the videos Claude changes now (`ops_tutorial_review_state`); null when unread. */
  open(): Promise<OpenItems | null>;
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

export async function handleTutorialFilmed(request: Request, deps: FilmedDeps): Promise<Response> {
  if (request.method !== 'POST' && request.method !== 'GET') return json(405, { error: 'Only GET and POST are supported.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const rule = request.method === 'POST' && token && claimedWorkflow(token) === 'tutorial-review.yml' ? TAKEN_RULE : FILMED_RULE;
  const run = token ? await deps.verify(token, rule).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${FILMED_RULE.workflowRef} gets in, with its GitHub OIDC token.` });
  if (request.method === 'GET') {
    const [languages, atOnce, open] = await Promise.all([deps.languages(), deps.atOnce(), deps.open()]);
    return json(200, { languages, atOnce, open });
  }
  return json(200, { intake: await deps.intake() });
}
