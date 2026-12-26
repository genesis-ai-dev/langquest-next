import { keptOf, parseStuckLook, StuckLookError, type StuckLook } from '../../../server/stuckLook';
import { REPOSITORY } from '../../../server/tutorialFeedback';
import { serviceClient, type Env } from './env';
import type { GithubRun, OidcRule } from './githubOidc';

/**
 * The door of Claude's look for stuck work (.github/workflows/stuck-look.yml, docs/stage-map.md "Claude's warnings"):
 * `POST /api/stuck-look` keeps the warnings of one look, and what it says of the look before. Only that workflow, run from main, gets in, with the OpenID
 * Connect token GitHub gives the job (githubOidc.ts). It reads nothing here: its facts come through the read gate.
 */
export const STUCK_LOOK_PATH = '/api/stuck-look';
export const STUCK_LOOK_RULE: OidcRule = {
  audience: 'https://next.langquest.org/api/stuck-look',
  workflowRef: `${REPOSITORY}/.github/workflows/stuck-look.yml@refs/heads/main`
};
const MAX_BYTES = 32 * 1024;

export interface StuckLookDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  keep(look: StuckLook): Promise<number>;
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

export async function handleStuckLook(request: Request, deps: StuckLookDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'Only POST is supported.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const run = token ? await deps.verify(token, STUCK_LOOK_RULE).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${STUCK_LOOK_RULE.workflowRef} gets in, with its GitHub OIDC token.` });
  const text = await request.text();
  if (text.length > MAX_BYTES) return json(413, { error: `A look is at most ${MAX_BYTES / 1024} KB.` });
  let look: StuckLook;
  try {
    look = parseStuckLook(JSON.parse(text));
  } catch (e) {
    return json(400, { error: e instanceof StuckLookError ? e.message : 'not JSON' });
  }
  // The run the token names is the run the workflow says it is.
  if (!look.runUrl.endsWith(`/actions/runs/${run.runId}`)) return json(400, { error: 'runUrl: this run\'s address' });
  return json(200, { kept: await deps.keep(look) });
}

export function stuckLookDeps(env: Env, verify: StuckLookDeps['verify']): StuckLookDeps {
  return {
    verify,
    keep: async (look) => {
      const { data, error } = await serviceClient(env).rpc('ops_stuck_look_put', { p: { runUrl: look.runUrl, warnings: keptOf(look) } });
      if (error) throw new Error(`ops_stuck_look_put: ${error.message}`);
      return Number(data) || 0;
    }
  };
}
