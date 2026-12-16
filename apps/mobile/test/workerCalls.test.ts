/**
 * The app's smaller calls to its Worker (the organization export, the DBL
 * import, tutorial links) end, as every request does
 * (docs/decisions/2026-11-26-every-request-ends-and-a-network-change-stops-it.md).
 * They used a bare fetch: on a connection that died without an error the
 * call never ended, and a cached one (tutorial links) stayed empty for the
 * whole run. A refused answer is read, so its limit ends with it and is never
 * counted as a request that got no answer.
 */
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('../src/reports/reportsServer', () => ({ reportsServer: { baseUrl: 'https://next.example', token: async () => 'tok' } }));

import { dblBibles, saveDblKey } from '../src/imports/dblServer';
import { exportLink, listExports, startExport } from '../src/org/orgExports';
import { ANSWER_WITHIN_MS, isStoppedRequest, listenToStops, stopRequestsInFlight } from '../src/server/sessionSafeFetch';
import { tutorialVideos } from '../src/server/tutorialLinks';

/** A Worker on a connection that died: the answer never comes, and only a stop ends the request. */
const deadConnection = (_url: string, init?: RequestInit) =>
  new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));

/** What `p` came to after `ms`, or 'still waiting'. */
async function after<T>(ms: number, p: Promise<T>): Promise<{ value: T } | { error: unknown } | 'still waiting'> {
  const settled = p.then((value) => ({ value }), (error: unknown) => ({ error }));
  await vi.advanceTimersByTimeAsync(ms);
  return Promise.race([settled, Promise.resolve('still waiting' as const)]);
}

const stops: string[] = [];
let unlisten = () => {};
beforeEach(() => {
  stops.length = 0;
  unlisten = listenToStops((why) => stops.push(why));
  vi.useFakeTimers();
});
afterEach(() => {
  unlisten();
  stopRequestsInFlight();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a call on a dead connection fails as offline in time, and a network change stops it at once', () => {
  it('the organization export: asking for one, its list and its link', async () => {
    vi.stubGlobal('fetch', deadConnection);
    const start = await after(ANSWER_WITHIN_MS + 1, startExport('org1', null));
    // The sheet's Start stayed disabled while the ask waited.
    expect(start).not.toBe('still waiting');
    expect(isStoppedRequest((start as { error?: unknown }).error)).toBe(true);
    const list = listExports('org1').catch((e: unknown) => e);
    const link = exportLink('org1', 'x').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(0);
    expect(stopRequestsInFlight()).toBe(2);
    expect(isStoppedRequest(await list)).toBe(true);
    expect(isStoppedRequest(await link)).toBe(true);
  });

  it('the DBL import: its list and a key it checks say offline', async () => {
    vi.stubGlobal('fetch', deadConnection);
    expect(await after(ANSWER_WITHIN_MS + 1, dblBibles('org1'))).toEqual({ value: { ok: false, reason: 'offline' } });
    expect(await after(ANSWER_WITHIN_MS + 1, saveDblKey('org1', 'token', 'secret'))).toEqual({ value: { ok: false, reason: 'offline' } });
  });

  it('tutorial links come to nothing, so the help page asks again next time', async () => {
    vi.stubGlobal('fetch', deadConnection);
    expect(await after(ANSWER_WITHIN_MS + 1, tutorialVideos('https://next.example', 'en'))).toEqual({ value: null });
  });
});

describe('a refused answer leaves no request waiting, so none is counted as one that got no answer', () => {
  const refuse = (status: number) => vi.stubGlobal('fetch', async () => new Response('{"error":"no"}', { status }));

  it('the organization export', async () => {
    refuse(403);
    await expect(listExports('org1')).rejects.toThrow('exports 403');
    await expect(startExport('org1', null)).rejects.toThrow('exports 403');
    await expect(exportLink('org1', 'x')).rejects.toThrow('export link 403');
    // One already being made, and one taken: neither body is needed.
    refuse(409);
    await startExport('org1', null);
    vi.stubGlobal('fetch', async () => new Response('{"export":{},"job":"started"}', { status: 202 }));
    await startExport('org1', null);
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS + 1);
    expect(stops).toEqual([]);
  });

  it('the DBL import', async () => {
    refuse(403);
    expect(await dblBibles('org1')).toEqual({ ok: false, reason: 'not_allowed' });
    expect(await saveDblKey('org1', 'token', 'secret')).toEqual({ ok: false, reason: 'not_allowed' });
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS + 1);
    expect(stops).toEqual([]);
  });

  it('tutorial links', async () => {
    refuse(404);
    expect(await tutorialVideos('https://next.example', 'en')).toBeNull();
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS + 1);
    expect(stops).toEqual([]);
  });
});
