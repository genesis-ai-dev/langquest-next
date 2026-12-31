/**
 * Making a review link with no connection says so (PASS-042). On a phone the
 * app's fetch is Expo's, whose lost network is a `FetchError`, not the
 * `TypeError` a browser throws: "Could not make the link. Try again." showed
 * instead (found on the iPhone simulator, 2026-12-26).
 */
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
const signIn = vi.hoisted(() => ({ token: async (): Promise<string> => 'tok' }));
vi.mock('../src/server/accessToken', () => ({ accessToken: () => signIn.token() }));
vi.mock('../src/server/supabase', () => ({ supabase: {}, hasSavedSignIn: async () => true }));

import { closeReviewLink, linksOfPassage, makeReviewLink, type ReviewLinkSpec } from '../src/server/reviewLinks';
import { NOT_RENEWED } from '../src/server/sessionSafeFetch';

/** Expo's error for a request that got no answer (expo/src/winter/fetch/FetchErrors.ts). */
class FetchError extends Error {
  constructor(message: string) { super(`fetch failed: ${message}`); }
}

const spec: ReviewLinkSpec = { orgId: 'o', languageId: 'l', unitId: 'u', takeId: 't', kindId: 'peer', counts: true, expiresInDays: 14 };
const fetchFails = (e: Error) => vi.stubGlobal('fetch', async () => { throw e; });
const answers = (status: number, body: unknown) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }));

afterEach(() => { signIn.token = async () => 'tok'; vi.unstubAllGlobals(); });

test.each([
  ['an iPhone', new FetchError('Could not connect to the server.')],
  ['an iPhone in flight mode', new FetchError('The Internet connection appears to be offline.')],
  ['an Android phone', new FetchError('Unable to resolve host "next.example": No address associated with hostname')],
  ['Chrome', new TypeError('Failed to fetch')],
  ['Safari', new TypeError('Load failed')]
])('%s with no connection is offline', async (_where, lost) => {
  fetchFails(lost);
  expect(await makeReviewLink(spec)).toEqual({ problem: 'offline' });
});

test('a sign-in that waits to renew is offline', async () => {
  signIn.token = async () => { throw new TypeError(NOT_RENEWED); };
  expect(await makeReviewLink(spec)).toEqual({ problem: 'offline' });
});

test('anything else that goes wrong is a failure, not a lost connection', async () => {
  signIn.token = async () => { throw new Error('Not signed in.'); };
  expect(await makeReviewLink(spec)).toEqual({ problem: 'failed' });
});

test('the server answers with the link, or says why there is none', async () => {
  answers(200, { id: 'l1', url: 'https://next.example/r/abc' });
  expect(await makeReviewLink(spec)).toEqual({ id: 'l1', url: 'https://next.example/r/abc' });
  answers(409, { code: 'no_version' });
  expect(await makeReviewLink(spec)).toEqual({ problem: 'no_version' });
  answers(500, {});
  expect(await makeReviewLink(spec)).toEqual({ problem: 'failed' });
});

test('lists a passage\'s links and closes one, on the Worker\'s routes', async () => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push(`${init.method} ${url.slice(url.indexOf('/api/'))}`);
    return new Response(JSON.stringify(init.method === 'GET' ? [{ id: 'l1' }] : { revoked: true }), { status: 200 });
  });
  expect(await linksOfPassage({ orgId: 'o', languageId: 'l', unitId: 'u 1' })).toEqual([{ id: 'l1' }]);
  expect(await closeReviewLink('l1')).toBe(true);
  expect(calls).toEqual(['GET /api/v1/session/review-links?orgId=o&languageId=l&unitId=u+1', 'POST /api/v1/session/review-links/l1/revoke']);
});

test('never says a link is closed when the server did not', async () => {
  answers(404, { code: 'not_found' });
  expect(await closeReviewLink('l1')).toBe(false);
  expect(await linksOfPassage({ orgId: 'o', languageId: 'l', unitId: 'u' })).toBeNull();
  fetchFails(new TypeError('Failed to fetch'));
  expect(await closeReviewLink('l1')).toBe(false);
  expect(await linksOfPassage({ orgId: 'o', languageId: 'l', unitId: 'u' })).toBeNull();
});
