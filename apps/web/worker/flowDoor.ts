/**
 * The door of the GitHub machine that checks a draft of the ops dashboard's map and merges it when a person approved it
 * (.github/workflows/flow.yml, scripts/flow-launch.mjs, docs/stage-map.md). Only that workflow, run from main, gets in,
 * with the OpenID Connect token GitHub gives the job (githubOidc.ts). GitHub holds no key to production.
 */
import { REPOSITORY } from '../../../server/tutorialFeedback';
import type { FlowLaunch, FlowQuestion } from './flowLaunch';
import type { GithubRun, OidcRule } from './githubOidc';
import { UUID } from './mapChatDoor';

export const FLOW_PATH = '/api/flow/';
export const FLOW_RULE: OidcRule = { audience: 'https://next.langquest.org/api/flow', workflowRef: `${REPOSITORY}/.github/workflows/flow.yml@refs/heads/main` };
const MOST_BYTES = 200_000;

export interface FlowDoorDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  take(id: string): Promise<{ launch: Pick<FlowLaunch, 'step' | 'pr' | 'sha'>; question: FlowQuestion } | null>;
  hear(id: string, news: unknown): Promise<{ stop: boolean }>;
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

/** GET: the draft and where its launch is, or null when it needs no machine any more. POST: news of the machine. */
export async function handleFlow(request: Request, deps: FlowDoorDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return json(405, { error: 'Only GET and POST are supported.' });
  const id = new URL(request.url).pathname.slice(FLOW_PATH.length);
  if (!UUID.test(id)) return json(404, { error: 'Not a launch.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const run = token ? await deps.verify(token, FLOW_RULE).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${FLOW_RULE.workflowRef} gets in, with its GitHub OIDC token.` });
  if (request.method === 'GET') return json(200, await deps.take(id));
  const text = await request.text();
  if (text.length > MOST_BYTES) return json(413, { error: 'Too long.' });
  let news: unknown;
  try { news = JSON.parse(text); } catch { return json(400, { error: 'not JSON' }); }
  return json(200, await deps.hear(id, news));
}
