import { MergeChecksError, parseDoneChecks, parseNewChecks, type DoneChecks, type NewChecks } from '../../../server/mergeChecks';
import { REPOSITORY } from '../../../server/tutorialFeedback';
import { serviceClient, type Env } from './env';
import type { GithubRun, OidcRule } from './githubOidc';

/**
 * The door the after-merge check uses (.github/workflows/linear-sync.yml,
 * docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md):
 *
 *   GET  /api/merge-checks?items=1   the open research items and tutorial suggestions with no Linear issue
 *   GET  /api/merge-checks?due=1     how many checks wait for a proof job now
 *   POST /api/merge-checks           { runUrl, checks } new checks (server/mergeChecks.ts NewChecks)
 *   POST /api/merge-checks?take=N    the checks whose time came, at most N, each marked taken
 *   POST /api/merge-checks?done=1    { runUrl, checks } what the proof found (DoneChecks)
 *
 * Only that workflow, run from main, gets in, with the OpenID Connect token
 * GitHub gives the job (githubOidc.ts), as the other doors of GitHub Actions do
 * (cardQuestions.ts, userIssues.ts). GitHub holds no key to production.
 */
export const MERGE_CHECKS_PATH = '/api/merge-checks';
export const MERGE_CHECKS_RULE: OidcRule = {
  audience: 'https://next.langquest.org/api/merge-checks',
  workflowRef: `${REPOSITORY}/.github/workflows/linear-sync.yml@refs/heads/main`
};
/** 500 new checks of 600 characters fit under this. */
const MAX_BYTES = 512 * 1024;

export interface MergeChecksDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  items(): Promise<unknown>;
  due(): Promise<number>;
  add(checks: NewChecks): Promise<number>;
  take(max: number): Promise<unknown[]>;
  done(checks: DoneChecks): Promise<number>;
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

export async function handleMergeChecks(request: Request, deps: MergeChecksDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return json(405, { error: 'Only GET and POST are supported.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const run = token ? await deps.verify(token, MERGE_CHECKS_RULE).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${MERGE_CHECKS_RULE.workflowRef} gets in, with its GitHub OIDC token.` });
  const params = new URL(request.url).searchParams;
  if (request.method === 'GET') {
    if (params.get('due') === '1') return json(200, { due: await deps.due() });
    if (params.get('items') !== '1') return json(400, { error: 'GET ?items=1 or ?due=1' });
    return json(200, await deps.items());
  }
  const take = params.get('take');
  if (take !== null) {
    const n = Number(take);
    if (!Number.isInteger(n) || n < 1 || n > 60) return json(400, { error: 'take: 1 to 60' });
    return json(200, await deps.take(n));
  }
  const length = Number(request.headers.get('content-length') ?? NaN);
  const tooBig = `What a run sends is at most ${MAX_BYTES / 1024} KB.`;
  if (Number.isFinite(length) && length > MAX_BYTES) return json(413, { error: tooBig });
  const text = await request.text();
  if (text.length > MAX_BYTES) return json(413, { error: tooBig });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: 'not JSON' });
  }
  try {
    const checks = params.get('done') === '1' ? parseDoneChecks(body) : parseNewChecks(body);
    // The run the token names is the run the workflow says it is.
    if (!checks.runUrl.includes(`/actions/runs/${run.runId}`)) return json(400, { error: 'runUrl: this run\'s address' });
    const kept = params.get('done') === '1' ? await deps.done(checks as DoneChecks) : await deps.add(checks as NewChecks);
    return json(200, { kept });
  } catch (e) {
    if (e instanceof MergeChecksError) return json(400, { error: e.message });
    throw e;
  }
}

/** The door's database calls with the service role (index.ts). */
export function mergeChecksDeps(env: Env, verify: MergeChecksDeps['verify']): MergeChecksDeps {
  const rpc = async (name: string, args?: Record<string, unknown>) => {
    const { data, error } = await serviceClient(env).rpc(name, args);
    if (error) throw new Error(`${name}: ${error.message}`);
    return data;
  };
  return {
    verify,
    items: () => rpc('ops_merge_items'),
    due: async () => Number(await rpc('ops_merge_checks_due')) || 0,
    add: async (checks) => Number(await rpc('ops_merge_checks_new', { p: checks })) || 0,
    take: async (max) => {
      const data = await rpc('ops_merge_checks_take', { p_max: max });
      return Array.isArray(data) ? data : [];
    },
    done: async (checks) => Number(await rpc('ops_merge_checks_done', { p: checks })) || 0
  };
}
