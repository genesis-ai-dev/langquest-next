import { describe, expect, it } from 'vitest';
import { oidcToken } from './gh.mjs';
import { LinearError, linearGql } from './linear-client.mjs';

const env = { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://gh.example/token?x=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'b' };

describe('oidcToken (scripts/gh.mjs)', () => {
  it('asks GitHub for the audience given, and names the workflow when the job has no token', async () => {
    const asked: string[] = [];
    const fetchImpl = async (url: string) => {
      asked.push(url);
      return new Response(JSON.stringify({ value: `t${asked.length}` }));
    };
    expect(await oidcToken('https://a/b c', { env, fetchImpl })).toBe('t1');
    expect(asked[0]).toBe('https://gh.example/token?x=1&audience=https%3A%2F%2Fa%2Fb%20c');
    await expect(oidcToken('x', { env: {}, workflow: 'user-issues.yml' })).rejects.toThrow('this runs only in user-issues.yml, with id-token: write.');
  });

  it('keeps a token only when asked to, and only as long as asked', async () => {
    let n = 0;
    let now = 1000;
    const fetchImpl = async () => new Response(JSON.stringify({ value: `t${++n}` }));
    expect(await oidcToken('kept', { env, fetchImpl })).toBe('t1');
    expect(await oidcToken('kept', { env, fetchImpl })).toBe('t2');
    expect(await oidcToken('kept', { env, fetchImpl, keepMs: 100, now: () => now })).toBe('t3');
    expect(await oidcToken('kept', { env, fetchImpl, keepMs: 100, now: () => now })).toBe('t3');
    now += 101;
    expect(await oidcToken('kept', { env, fetchImpl, keepMs: 100, now: () => now })).toBe('t4');
  });
});

describe('linearGql (scripts/linear-client.mjs)', () => {
  it("gives the data, or a LinearError with Linear's code and status and never what was sent", async () => {
    const ok = linearGql('k', async () => new Response(JSON.stringify({ data: { a: 1 } })));
    expect(await ok('query { a }')).toEqual({ a: 1 });
    const refused = linearGql('k', async () =>
      new Response(JSON.stringify({ errors: [{ message: 'Authentication required', extensions: { code: 'AUTHENTICATION_ERROR' } }] }), { status: 400 }));
    const e = await refused('query { secret }').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(LinearError);
    expect(e).toMatchObject({ message: 'Linear AUTHENTICATION_ERROR: Authentication required', code: 'AUTHENTICATION_ERROR', status: 400 });
    const down = linearGql('k', async () => new Response('not json', { status: 502 }));
    await expect(down('query { a }')).rejects.toMatchObject({ message: 'Linear 502: ', code: null, status: 502 });
  });
});
