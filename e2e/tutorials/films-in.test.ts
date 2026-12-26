import { FILMED_RULE } from '../../apps/web/worker/tutorialFilmed';
import { askLanguages, askOpen, FILMED_API, sayFilmsIn } from './films-in.mjs';

/** The filming telling the app's Worker its films are in (decisions.md 192). */

const env = { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://token.actions.example/?x=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'runner' };

describe('the films are in', () => {
  it('asks GitHub for a token for the Worker\'s door, and knocks with it', async () => {
    expect(FILMED_API).toBe(FILMED_RULE.audience);
    const calls: { input: string; init?: RequestInit }[] = [];
    const fetcher = async (input: string, init?: RequestInit) => {
      calls.push({ input, init });
      return input === FILMED_API ? Response.json({ intake: 'started' }) : Response.json({ value: 'oidc' });
    };
    expect(await sayFilmsIn(env, fetcher)).toEqual({ ok: true, said: '{"intake":"started"}' });
    expect(calls.map((c) => c.input)).toEqual([`${env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${encodeURIComponent(FILMED_API)}`, FILMED_API]);
    expect(calls[0]!.init?.headers).toEqual({ authorization: 'bearer runner' });
    expect(calls[1]!.init).toMatchObject({ method: 'POST', headers: { authorization: 'Bearer oidc' } });
  });

  it('reads the languages, and how many film at the same time, when the answer says so', async () => {
    const answer = (body: unknown) => askLanguages(env, async (input) => (input === FILMED_API ? Response.json(body) : Response.json({ value: 'oidc' })));
    expect(await answer({ languages: ['en', 'zh-Hans'], atOnce: 7 })).toEqual({ languages: ['en', 'zh-Hans'], atOnce: 7, said: 'ok' });
    for (const atOnce of [undefined, 0, 9, '5']) expect((await answer({ languages: ['en'], atOnce })).atOnce).toBeNull();
  });

  it('reads the open problems of the videos, and says why when there are none to read', async () => {
    const answer = (body: unknown) => askOpen(env, async (input) => (input === FILMED_API ? Response.json(body) : Response.json({ value: 'oidc' })));
    const open = { items: [{ id: 'a' }], coming: [] };
    expect(await answer({ languages: ['en'], open })).toEqual({ open, said: 'ok' });
    for (const body of [{ languages: ['en'] }, { open: null }, { open: { items: 'x', coming: [] } }]) expect((await answer(body)).open).toBeNull();
    expect(await askOpen({})).toMatchObject({ open: null });
  });

  it('says why when it could not, and never throws: the intake at midnight takes the films in', async () => {
    expect((await sayFilmsIn({})).ok).toBe(false);
    expect(await sayFilmsIn(env, async (input) => (input === FILMED_API ? new Response('nope', { status: 401 }) : Response.json({ value: 'oidc' }))))
      .toEqual({ ok: false, said: `${FILMED_API}: HTTP 401 nope` });
    expect(await sayFilmsIn(env, async () => { throw new Error('offline'); })).toEqual({ ok: false, said: 'offline' });
  });
});
