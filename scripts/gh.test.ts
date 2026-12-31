import { describe, expect, it } from 'vitest';
import { oidcToken } from './gh.mjs';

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
