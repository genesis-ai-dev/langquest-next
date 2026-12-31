import { shapeProblems, type CardPicture } from '../../../scripts/card-picture.mjs';
import { REPOSITORY } from '../../../server/tutorialFeedback';
import { serviceClient, type Env } from './env';
import type { GithubRun, OidcRule } from './githubOidc';

/**
 * The door of the job that draws the pictures of the issue cards (.github/workflows/card-pictures.yml,
 * docs/card-words.md "The picture on a card"). `GET /api/card-pictures` answers the open cards that have no picture
 * for their present words; `POST` keeps one picture, or that Claude found no good one. Only that workflow, run from
 * main, gets in, with the OpenID Connect token GitHub gives the job (githubOidc.ts). The words are the card's own,
 * without an address, a phone number or the name of a person (migration 20261231054500_issue_pictures.sql).
 */
export const CARD_PICTURES_PATH = '/api/card-pictures';
export const CARD_PICTURES_RULE: OidcRule = {
  audience: 'https://next.langquest.org/api/card-pictures',
  workflowRef: `${REPOSITORY}/.github/workflows/card-pictures.yml@refs/heads/main`
};
/** The most cards one run gets, the same as scripts/card-pictures.mjs CARDS_A_RUN draws. */
export const CARDS_A_RUN = 12;
const MAX_BYTES = 16 * 1024;

/** A card that waits for a picture, and the hash of its words. */
export interface WaitingCard { issue: string; kind: 'issue' | 'research' | 'video'; hash: string; words: Record<string, string> }
export interface Drawn { issue: string; hash: string; picture: CardPicture | null }
export interface CardPicturesDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  todo(limit: number): Promise<{ waiting: number; cards: WaitingCard[] }>;
  /** False when the team has no such issue. */
  keep(drawn: Drawn): Promise<boolean>;
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

/** What the job sent, checked, or a text that says what is wrong with it. */
export function parseDrawn(input: unknown): Drawn | string {
  const { issue, hash, picture } = (input && typeof input === 'object' ? input : {}) as Partial<Record<keyof Drawn, unknown>>;
  if (typeof issue !== 'string' || !/^LAN-[1-9][0-9]{0,8}$/.test(issue)) return 'issue: an issue, as LAN-1';
  if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) return 'hash: the hash that came with the card';
  if (picture === null) return { issue, hash, picture };
  const wrong = shapeProblems(picture);
  return wrong.length ? `picture: ${wrong[0]}` : { issue, hash, picture: picture as CardPicture };
}

export async function handleCardPictures(request: Request, deps: CardPicturesDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return json(405, { error: 'Only GET and POST are supported.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const run = token ? await deps.verify(token, CARD_PICTURES_RULE).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${CARD_PICTURES_RULE.workflowRef} gets in, with its GitHub OIDC token.` });
  if (request.method === 'GET') return json(200, await deps.todo(CARDS_A_RUN));
  const text = await request.text();
  if (text.length > MAX_BYTES) return json(413, { error: `A picture is at most ${MAX_BYTES / 1024} KB.` });
  let drawn: Drawn | string;
  try {
    drawn = parseDrawn(JSON.parse(text));
  } catch {
    drawn = 'not JSON';
  }
  if (typeof drawn === 'string') return json(400, { error: drawn });
  return (await deps.keep(drawn)) ? json(200, { kept: true }) : json(404, { error: 'The team has no such issue.' });
}

export function cardPicturesDeps(env: Env, verify: CardPicturesDeps['verify']): CardPicturesDeps {
  const rpc = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await serviceClient(env).rpc(name, args);
    if (error) throw new Error(`${name}: ${error.message}`);
    return data as T;
  };
  return {
    verify,
    todo: (limit) => rpc('ops_issue_pictures_todo', { p_limit: limit }),
    keep: (drawn) => rpc('ops_issue_picture_put', { p: drawn })
  };
}
