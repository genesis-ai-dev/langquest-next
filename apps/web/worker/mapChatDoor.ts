/**
 * The door of the GitHub machine that answers in the chat on the ops dashboard's map (.github/workflows/map-chat.yml,
 * scripts/map-chat.mjs, docs/stage-map.md). Only that workflow, run from main, gets in, with the OpenID Connect token
 * GitHub gives the job (githubOidc.ts), and only to the question whose id it has. GitHub holds no key to production.
 */
import { REPOSITORY } from '../../../server/tutorialFeedback';
import type { GithubRun, OidcRule } from './githubOidc';
import { TALK, type MapQuestion } from './mapTalk';

/** A question's id, as crypto.randomUUID makes it. */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const MAP_CHAT_PATH = '/api/map-chat/';
export const MAP_CHAT_RULE: OidcRule = {
  audience: 'https://next.langquest.org/api/map-chat',
  workflowRef: `${REPOSITORY}/.github/workflows/map-chat.yml@refs/heads/main`
};

export interface MapChatDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  take(id: string, run: string): Promise<MapQuestion | null>;
  write(id: string, run: string, from: number, lines: unknown[]): Promise<{ stop: boolean }>;
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

/** GET: the question, or null when it needs no answer any more. POST `{from, lines}`: more of the answer. */
export async function handleMapChat(request: Request, deps: MapChatDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return json(405, { error: 'Only GET and POST are supported.' });
  const id = new URL(request.url).pathname.slice(MAP_CHAT_PATH.length);
  if (!UUID.test(id)) return json(404, { error: 'Not a question.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const run = token ? await deps.verify(token, MAP_CHAT_RULE).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${MAP_CHAT_RULE.workflowRef} gets in, with its GitHub OIDC token.` });
  if (request.method === 'GET') return json(200, await deps.take(id, run.runId));
  const text = await request.text();
  if (text.length > TALK.mostBytes) return json(413, { error: 'Too long.' });
  let body: { from?: unknown; lines?: unknown } | null;
  try { body = JSON.parse(text) as typeof body; } catch { return json(400, { error: 'not JSON' }); }
  if (!Number.isInteger(body?.from) || (body!.from as number) < 0 || !Array.isArray(body!.lines)) return json(400, { error: 'from and lines' });
  return json(200, await deps.write(id, run.runId, body!.from as number, body!.lines as unknown[]));
}
