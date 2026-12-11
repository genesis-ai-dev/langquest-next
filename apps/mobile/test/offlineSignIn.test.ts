import { OfflineError, SupabaseTransport } from '@langquest-next/sync';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { accessTokenFresh, afterAuthEvent, savedSession } from '../src/session/authState';
import { answerAtOnceWhileOffline, answerWithin, ANSWER_WITHIN_MS, isStoppedRequest, lastHeardAt, listenToRenewals, listenToStops, NETWORK_CHANGED, NO_ANSWER, NOT_RENEWED, renewalChanges, sessionSafeFetch, SLEPT_MS, stopRequestsInFlight, transferLimitMs, type RenewalChange, type RenewalWatch, type StopReason } from '../src/server/sessionSafeFetch';
import { signOutThisDevice } from '../src/server/signOut';
import { signOutChosen, takeRefusal } from '../src/session/signOutCause';

// Decision 87: someone offline for months, online for a second, then
// offline again, keeps their sign-in and their work. These run the app's own
// supabase-js against a phone-like storage and a network the test controls.

const URL_ = 'https://abcdefgh.supabase.co';
const ANON = 'anon-key';
const KEY = 'sb-abcdefgh-auth-token';
const DAY = 86_400;

type Network = (url: string, init?: RequestInit) => Promise<Response>;
const offline: Network = async () => { throw new TypeError('Network request failed'); };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const page = (status: number) => new Response('<html>Sign in to the hotspot</html>', { status, headers: { 'content-type': 'text/html' } });

function sessionAt(expiresAt: number) {
  return {
    access_token: 'access', refresh_token: 'refresh', token_type: 'bearer', expires_in: 3600, expires_at: expiresAt,
    user: { id: 'akol', email: 'akol-deng-482@people.langquest.org', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-08-01T00:00:00Z' }
  };
}
const now = () => Math.floor(Date.now() / 1000);

/** A phone holding a sign-in that expires at `expiresAt`, on `network`, with or without the app's fetch. */
function phone(expiresAt: number | null, network: Network, opts: { safe?: boolean } = {}) {
  const stored = new Map<string, string>(expiresAt === null ? [] : [[KEY, JSON.stringify(sessionAt(expiresAt))]]);
  const storage = {
    getItem: async (k: string) => stored.get(k) ?? null,
    setItem: async (k: string, v: string) => { stored.set(k, v); },
    removeItem: async (k: string) => { stored.delete(k); }
  };
  const requests: string[] = [];
  const base = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    requests.push(url);
    return network(url, init);
  }) as typeof fetch;
  const watch: RenewalWatch = { failedAt: null };
  const fetchImpl = opts.safe === false ? base : sessionSafeFetch({ anonKey: ANON, watch, hasSavedSession: async () => stored.has(KEY), base });
  const client: SupabaseClient = createClient(URL_, ANON, {
    auth: { storage, storageKey: KEY, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchImpl }
  });
  // As supabase.ts builds every client.
  if (opts.safe !== false) answerAtOnceWhileOffline(client.auth, { watch, readSaved: () => storage.getItem(KEY) });
  const events: string[] = [];
  client.auth.onAuthStateChange((e) => { events.push(e); });
  return { client, storage, stored, requests, events };
}

/** supabase-js retries a failed renewal for about 25 seconds; the clock is the test's. */
async function settle<T>(p: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(30_000);
  return p;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('who is signed in on this phone (authState.ts)', () => {
  it('reads the saved sign-in, and anything torn or foreign as none', () => {
    expect(savedSession(JSON.stringify(sessionAt(1)))?.user.id).toBe('akol');
    for (const raw of [null, '', '{not json', 'null', '{}', JSON.stringify({ ...sessionAt(1), user: null }), JSON.stringify({ ...sessionAt(1), refresh_token: 3 })]) {
      expect(savedSession(raw)).toBeNull();
    }
  });

  it('only a sign-out ends the person; an empty start (could not renew) changes nothing', () => {
    const akol = { id: 'akol' };
    expect(afterAuthEvent(akol, 'INITIAL_SESSION', null)).toBe(akol);
    expect(afterAuthEvent(undefined, 'INITIAL_SESSION', null)).toBeUndefined();
    expect(afterAuthEvent(akol, 'SIGNED_OUT', null)).toBeNull();
    const renewed = { id: 'akol' };
    expect(afterAuthEvent(akol, 'TOKEN_REFRESHED', renewed)).toBe(renewed);
    expect(afterAuthEvent(null, 'SIGNED_IN', akol)).toBe(akol);
  });

  it('a token is fresh until a minute before it expires', () => {
    expect(accessTokenFresh({ expires_at: now() + 3600 })).toBe(true);
    expect(accessTokenFresh({ expires_at: now() + 30 })).toBe(false);
    expect(accessTokenFresh(null)).toBe(false);
  });
});

describe('starting the app offline months after the last connection', () => {
  it('supabase-js reports no one, but the sign-in is still saved, so the app opens on the person', async () => {
    const p = phone(now() - 60 * DAY, offline);
    const { data } = await settle(p.client.auth.getSession());
    expect(data.session).toBeNull();
    expect(savedSession(await p.storage.getItem(KEY))?.user.id).toBe('akol');
    expect(p.events).not.toContain('SIGNED_OUT');
  });

  it('an hour-old token offline is the same as a two-month-old one', async () => {
    const p = phone(now() - 3600, offline);
    await settle(p.client.auth.getSession());
    expect(p.stored.has(KEY)).toBe(true);
  });
});

describe('offline, calls answer at once instead of after half a minute', () => {
  it('once a renewal has failed for want of a network, the next calls do not wait for its retries', async () => {
    const p = phone(now() - 60 * DAY, offline);
    let first = false;
    const firstCall = p.client.auth.getSession().then(() => { first = true; });
    await vi.advanceTimersByTimeAsync(50);
    let second: unknown = 'waiting';
    void p.client.rpc('my_organizations').then((r) => { second = r.error?.message; });
    await vi.advanceTimersByTimeAsync(50);
    expect(second).toContain(NOT_RENEWED);
    expect(first).toBe(false); // supabase-js is still retrying the renewal
    await settle(firstCall);
  });

  it('a token still good is used as it is', async () => {
    const p = phone(now() + 3600, offline);
    const { data } = await p.client.auth.getSession();
    expect(data.session?.access_token).toBe('access');
  });
});

describe('a moment online: renewing the sign-in (sessionSafeFetch.ts)', () => {
  it('without the app fetch, a rate limit or a hotspot page deletes the sign-in (why it exists)', async () => {
    for (const answer of [() => json(429, { code: 'over_request_rate_limit', msg: 'Request rate limit reached' }), () => page(403), () => page(511)]) {
      const p = phone(now() - 60 * DAY, async () => answer(), { safe: false });
      await settle(p.client.auth.getSession());
      expect(p.stored.has(KEY)).toBe(false);
    }
  });

  it('with it, a rate limit, a timeout or a page from something in between keeps the sign-in for next time', async () => {
    for (const answer of [() => json(429, { code: 'over_request_rate_limit' }), () => json(408, { code: 'request_timeout' }), () => page(403), () => page(511), () => page(200), () => page(503)]) {
      const p = phone(now() - 60 * DAY, async () => answer());
      await settle(p.client.auth.getSession());
      expect(p.stored.has(KEY)).toBe(true);
      expect(p.events).not.toContain('SIGNED_OUT');
    }
  });

  it('Supabase Auth saying the sign-in is over still ends it', async () => {
    for (const code of ['refresh_token_not_found', 'refresh_token_already_used', 'session_expired', 'user_banned']) {
      const p = phone(now() - 60 * DAY, async () => json(400, { code, msg: 'Invalid Refresh Token' }));
      await settle(p.client.auth.getSession());
      expect(p.stored.has(KEY)).toBe(false);
      expect(p.events).toContain('SIGNED_OUT');
    }
  });

  it('a renewal that works renews', async () => {
    const renewed = { ...sessionAt(now() + 3600), access_token: 'new', refresh_token: 'new-refresh' };
    const p = phone(now() - 60 * DAY, async () => json(200, renewed));
    const { data } = await settle(p.client.auth.getSession());
    expect(data.session?.access_token).toBe('new');
    expect(savedSession(p.stored.get(KEY))?.refresh_token).toBe('new-refresh');
  });

  it('leaves every other answer from Supabase Auth alone, such as a wrong password', async () => {
    const p = phone(null, async () => json(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' }));
    const { error } = await settle(p.client.auth.signInWithPassword({ email: 'a@b.org', password: 'x' }));
    expect(error?.status).toBe(400);
    expect(error?.message).toBe('Invalid login credentials');
  });
});

describe('nothing goes out as no one while a sign-in waits to renew', () => {
  it('a request that would carry only the public key fails as offline while a sign-in is saved', async () => {
    const p = phone(now() - 60 * DAY, async (url) => (url.includes('/token?') ? json(429, {}) : json(200, [])));
    const { error } = await settle(p.client.rpc('my_organizations'));
    expect(error?.message).toContain(NOT_RENEWED);
    // supabaseTransport.ts reads this as OfflineError, never as a refusal.
    expect(/network/i.test(error!.message)).toBe(true);
    expect(p.requests.some((u) => u.includes('/rest/v1/'))).toBe(false);
  });

  it('someone signed out still reads public listings', async () => {
    const p = phone(null, async () => json(200, []));
    const { error } = await settle(p.client.rpc('list_public_languages'));
    expect(error).toBeNull();
    expect(p.requests.some((u) => u.includes('/rest/v1/rpc/list_public_languages'))).toBe(true);
  });

  it('a signed-in request with a good token goes out as the person', async () => {
    const p = phone(now() + 3600, async () => json(200, []));
    const { error } = await settle(p.client.rpc('my_organizations'));
    expect(error).toBeNull();
  });
});

describe('signing out of this device only (server/signOut.ts)', () => {
  it('online, ends just this session on the server and forgets it here', async () => {
    const seen: string[] = [];
    const p = phone(now() + 3600, async (url) => { seen.push(url); return new Response(null, { status: 204 }); });
    await settle(signOutThisDevice(p.client, p.storage, KEY));
    expect(seen.filter((u) => u.includes('/logout'))).toEqual([`${URL_}/auth/v1/logout?scope=local`]);
    expect(p.stored.has(KEY)).toBe(false);
    expect(p.events).toContain('SIGNED_OUT');
  });

  it('offline with a good token, forgets it here and tells the app', async () => {
    const p = phone(now() + 3600, offline);
    await settle(signOutThisDevice(p.client, p.storage, KEY));
    expect(p.stored.has(KEY)).toBe(false);
    expect(p.events).toContain('SIGNED_OUT');
  });

  it('offline months later, asks the server nothing and signs out at once', async () => {
    const p = phone(now() - 60 * DAY, offline);
    await signOutThisDevice(p.client, p.storage, KEY);
    expect(p.requests).toEqual([]);
    expect(p.stored.has(KEY)).toBe(false);
    expect(p.events).toContain('SIGNED_OUT');
  });
});

describe('what field diagnostics hear about the sign-in (signOutCause.ts, renewalChanges)', () => {
  it('a sign-out the person chose is heard while it is under way; one the server made is not, and carries its code', async () => {
    // Why: a sign-out nobody asked for looked, in the field, exactly like one they chose.
    const chosen = phone(now() + 3600, offline);
    const heard: boolean[] = [];
    chosen.client.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') heard.push(signOutChosen()); });
    await settle(signOutThisDevice(chosen.client, chosen.storage, KEY));
    expect(heard).toEqual([true]);
    expect(signOutChosen()).toBe(false);

    const ended = phone(now() - 60 * DAY, async () => json(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }));
    const why: unknown[] = [];
    ended.client.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') why.push({ chosen: signOutChosen(), refusal: takeRefusal() }); });
    await settle(ended.client.auth.getSession());
    expect(why).toEqual([{ chosen: false, refusal: { code: 'refresh_token_not_found', status: 400 } }]);
  });

  it('renewal is told once when it starts failing, once when the kind changes, and once when it works again', async () => {
    const changes: RenewalChange[] = [];
    const listen = (c: RenewalChange) => { changes.push(c); };
    renewalChanges.add(listen);
    try {
      let answer: () => Response = () => json(429, { code: 'over_request_rate_limit' });
      const p = phone(now() - 60 * DAY, async () => answer());
      // supabase-js tries several times in these 30 seconds: one change, not one per try.
      await settle(p.client.auth.getSession());
      expect(changes).toEqual([{ outcome: 'http', status: 429 }]);
      answer = () => { throw new TypeError('Network request failed'); };
      // Past answerAtOnceWhileOffline's window, so the next call renews again.
      await vi.advanceTimersByTimeAsync(130_000);
      await settle(p.client.auth.getSession());
      expect(changes.slice(1)).toEqual([{ outcome: 'offline' }]);
      answer = () => json(200, { ...sessionAt(now() + 3600), access_token: 'new', refresh_token: 'new-refresh' });
      await vi.advanceTimersByTimeAsync(130_000);
      await settle(p.client.auth.getSession());
      expect(changes.slice(2)).toEqual([{ outcome: 'ok', ms: expect.any(Number) }]);
      expect((changes[2] as { ms: number }).ms).toBeGreaterThan(0);
      // Failing again after one worked: its recovery says how long since the last good renewal.
      answer = () => page(511);
      await vi.advanceTimersByTimeAsync(3_600_000);
      await settle(p.client.auth.getSession());
      answer = () => json(200, { ...sessionAt(now() + 3600), access_token: 'newer', refresh_token: 'newer-refresh' });
      await vi.advanceTimersByTimeAsync(130_000);
      await settle(p.client.auth.getSession());
      expect(changes.slice(3)).toEqual([{ outcome: 'http', status: 511 }, { outcome: 'ok', ms: expect.any(Number), sinceOkMs: expect.any(Number) }]);
    } finally {
      renewalChanges.delete(listen);
    }
  });

  it('a renewal that fails before anyone listens is told to the first listener, once', async () => {
    // Why: supabase-js renews as its client is made, before the app's first
    // render listens (App.tsx), so a browser opened with no connection
    // recorded only the recovery, 5 minutes later, and never why it waited.
    listenToRenewals(() => undefined)(); // what earlier tests left unheard
    const p = phone(now() - 60 * DAY, async () => { throw new TypeError('Load failed'); });
    await settle(p.client.auth.getSession());
    const first: RenewalChange[] = [];
    const second: RenewalChange[] = [];
    const offFirst = listenToRenewals((c) => { first.push(c); });
    const offSecond = listenToRenewals((c) => { second.push(c); });
    try {
      expect(first).toEqual([{ outcome: 'offline' }]);
      expect(second).toEqual([]);
    } finally {
      offFirst();
      offSecond();
    }
  });
});

describe('a request that gets no answer (sessionSafeFetch.ts answerWithin)', () => {
  // Requests earlier tests left out under a fake clock that is gone; their limit never fires.
  beforeEach(() => { stopRequestsInFlight(); });

  /** A connection that died with the network: the request went out, and nothing comes back, nor does it fail. */
  function silent(heard: { stopped: boolean }): Network {
    return (_url, init) => new Promise<Response>(() => {
      init?.signal?.addEventListener('abort', () => { heard.stopped = true; });
    });
  }

  it('a sync request with no answer fails as offline in time, so the sync ends and is tried again', async () => {
    // Why: without a limit the request waited for ever, and the language's
    // sync with it: work made on the phone stayed "waiting to upload" while
    // the organization's sync went on (LAN-339).
    const heard = { stopped: false };
    const p = phone(now() + 3600, silent(heard));
    const outcome = new SupabaseTransport(p.client).pull('org1', 'L-1', 0, 500).then(() => 'answered', (e: unknown) => e);
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS - 1000);
    expect(await Promise.race([outcome, Promise.resolve('waiting')])).toBe('waiting');
    await vi.advanceTimersByTimeAsync(1000);
    expect(await outcome).toBeInstanceOf(OfflineError);
    expect(heard.stopped).toBe(true);
  });

  it('a renewal with no answer keeps the sign-in and is told as offline', async () => {
    listenToRenewals(() => undefined)(); // what earlier tests left unheard
    const told: RenewalChange[] = [];
    const off = listenToRenewals((c) => { told.push(c); });
    try {
      const p = phone(now() - 60 * DAY, silent({ stopped: false }));
      const session = p.client.auth.getSession();
      await vi.advanceTimersByTimeAsync(3 * ANSWER_WITHIN_MS);
      await session;
      expect(p.stored.has(KEY)).toBe(true);
      expect(p.events).not.toContain('SIGNED_OUT');
      expect(told).toContainEqual({ outcome: 'offline' });
    } finally {
      off();
    }
  });

  it('a body that stops coming fails as offline in time too', async () => {
    // Why: Expo's fetch answers as soon as the headers come, and reads the
    // body after; a connection that died between the two left the body read
    // waiting for ever, with the same effect as a request with no answer.
    const heard = { stopped: false };
    const p = phone(now() + 3600, async (_url, init) => {
      init?.signal?.addEventListener('abort', () => { heard.stopped = true; });
      return new Response(new ReadableStream({ start() { /* the rest never comes */ } }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const outcome = new SupabaseTransport(p.client).pull('org1', 'L-1', 0, 500).then(() => 'answered', (e: unknown) => e);
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
    expect(await outcome).toBeInstanceOf(OfflineError);
    expect(heard.stopped).toBe(true);
  });

  /** An answer whose body the test sends a piece at a time. */
  function dribbling(): { network: Network; send: (bytes: Uint8Array | string) => void; end: () => void; cut: (message: string) => void } {
    let body!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(c) { body = c; } });
    return {
      network: async () => new Response(stream, { status: 200, headers: { 'content-type': 'application/json' } }),
      send: (bytes) => body.enqueue(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes),
      end: () => body.close(),
      cut: (message) => body.error(new Error(message))
    };
  }
  const answerTo = (network: Network) => new SupabaseTransport(phone(now() + 3600, network).client).pull('org1', 'L-1', 0, 500).then((r) => r as unknown, (e: unknown) => e);

  it('an answer that keeps coming is not stopped, however slow the link, and reads whole', async () => {
    // Why: a first download's head is half a megabyte in one answer. At 2 KB a second that is four minutes; stopped
    // at two, it began again, and the language never opened.
    const slow = dribbling();
    const outcome = answerWithin(slow.network as typeof fetch, ANSWER_WITHIN_MS)('https://abcdefgh.supabase.co/rest/v1/rpc/get_snapshot_head').then((r) => r.json() as unknown, (e: unknown) => e);
    await vi.advanceTimersByTimeAsync(0);
    slow.send('["sl');
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS - 1000);
      slow.send('o');
    }
    // A letter of two bytes, cut between them by the network.
    const letter = new TextEncoder().encode('w é"]');
    slow.send(letter.slice(0, 3));
    await vi.advanceTimersByTimeAsync(1000);
    slow.send(letter.slice(3));
    slow.end();
    await vi.advanceTimersByTimeAsync(0);
    expect(await outcome).toEqual(['sloooow é']);
  });

  it('one that stops coming part-way fails in time, counted from what last came', async () => {
    const slow = dribbling();
    const outcome = answerTo(slow.network);
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 3; i++) {
      slow.send('[');
      await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS - 1000);
    }
    expect(lastHeardAt()).toBe(Date.now() - ANSWER_WITHIN_MS + 1000);
    expect(await Promise.race([outcome, Promise.resolve('waiting')])).toBe('waiting');
    await vi.advanceTimersByTimeAsync(1000);
    expect(await outcome).toBeInstanceOf(OfflineError);
  });

  it('one that never ends is stopped all the same', async () => {
    const slow = dribbling();
    const outcome = answerTo(slow.network);
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 25; i++) {
      try { slow.send(' '); } catch { /* stopped: nothing takes it */ }
      await vi.advanceTimersByTimeAsync(60_000);
    }
    expect(await Promise.race([outcome, Promise.resolve('waiting')])).toBeInstanceOf(OfflineError);
  });

  it('one the link cut reads as offline, whatever words the platform has for it', async () => {
    const slow = dribbling();
    const outcome = answerTo(slow.network);
    await vi.advanceTimersByTimeAsync(0);
    slow.send('[');
    slow.cut('Premature EOF');
    await vi.advanceTimersByTimeAsync(0);
    expect(await outcome).toBeInstanceOf(OfflineError);
  });

  it('a request that sends much waits for its answer as long as sending takes on a slow link', async () => {
    const answer = answerWithin(silent({ stopped: false }) as typeof fetch, ANSWER_WITHIN_MS)('https://abcdefgh.supabase.co/rest/v1/rpc/append_events', { method: 'POST', body: 'x'.repeat(64 * 1024) }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS + 15_000);
    expect(await Promise.race([answer, Promise.resolve('waiting')])).toBe('waiting');
    await vi.advanceTimersByTimeAsync(1000);
    expect(isStoppedRequest(await answer)).toBe(true);
  });

  it('a request that answered in time is not stopped later, and nothing is told', async () => {
    const told: StopReason[] = [];
    const off = listenToStops((why) => { told.push(why); });
    try {
      const p = phone(now() + 3600, async () => json(200, []));
      expect(await new SupabaseTransport(p.client).pull('org1', 'L-1', 0, 500)).toEqual([]);
      await vi.advanceTimersByTimeAsync(2 * ANSWER_WITHIN_MS);
      expect(stopRequestsInFlight()).toBe(0);
      expect(told).toEqual([]);
    } finally {
      off();
    }
  });

  it('a count that answered is not stopped later: its answer has no body to read (LAN-350)', async () => {
    // Why: supabase-js sends a count only (`head: true`) as HEAD and reads
    // no body, so the limit, which ended at the first body read, fired 2
    // minutes after the answer. The Inbox badge counts every minute, so each
    // open app told about one no_answer a minute on a good link.
    const told: StopReason[] = [];
    const off = listenToStops((why) => { told.push(why); });
    try {
      const methods: string[] = [];
      const p = phone(now() + 3600, async (_url, init) => {
        methods.push(init?.method ?? 'GET');
        return new Response(null, { status: 200, headers: { 'content-range': '*/3' } });
      });
      const { count, error } = await p.client.from('join_requests').select('id', { count: 'exact', head: true }).eq('org_id', 'org1');
      expect(error).toBeNull();
      expect(count).toBe(3);
      expect(methods).toEqual(['HEAD']);
      await vi.advanceTimersByTimeAsync(2 * ANSWER_WITHIN_MS);
      expect(stopRequestsInFlight()).toBe(0);
      expect(told).toEqual([]);
    } finally {
      off();
    }
  });

  it('an answer with no body ends its limit when it comes, though nobody reads it', async () => {
    const told: StopReason[] = [];
    const off = listenToStops((why) => { told.push(why); });
    try {
      const answered = (async () => new Response(null, { status: 204 })) as typeof fetch;
      const head = (async () => new Response(null, { status: 200 })) as typeof fetch;
      expect((await answerWithin(answered, ANSWER_WITHIN_MS)('https://abcdefgh.supabase.co/rest/v1/rpc/x', { method: 'POST' })).status).toBe(204);
      expect((await answerWithin(head, ANSWER_WITHIN_MS)('https://abcdefgh.supabase.co/rest/v1/t', { method: 'HEAD' })).status).toBe(200);
      expect(stopRequestsInFlight()).toBe(0);
      await vi.advanceTimersByTimeAsync(2 * ANSWER_WITHIN_MS);
      expect(told).toEqual([]);
    } finally {
      off();
    }
  });

  it('a request with no answer is told as no_answer, for field diagnostics', async () => {
    const told: StopReason[] = [];
    const off = listenToStops((why) => { told.push(why); });
    try {
      const answer = answerWithin(silent({ stopped: false }) as typeof fetch, ANSWER_WITHIN_MS)('https://abcdefgh.supabase.co/rest/v1/rpc/x').catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
      expect(isStoppedRequest(await answer)).toBe(true);
      expect(told).toEqual(['no_answer']);
    } finally {
      off();
    }
  });

  it('a request out while the app slept is stopped when it wakes, and told as asleep, not no_answer (LAN-350)', async () => {
    // Why: a phone stops running an app in the background, and its time
    // limits fire at once when it comes back. After the count fix, the
    // stops left came as iPhones came back after 10 minutes to 2 hours
    // away, one with a sync open for 25 minutes: they counted as requests
    // that got no answer on a link, which is what the 2026-11-26 decision
    // reads to judge the 2-minute limit.
    const told: StopReason[] = [];
    const off = listenToStops((why) => { told.push(why); });
    try {
      const answer = answerWithin(silent({ stopped: false }) as typeof fetch, ANSWER_WITHIN_MS)('https://abcdefgh.supabase.co/rest/v1/rpc/x').catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(1000);
      // Asleep for 20 minutes: the clock moves, and no timer runs.
      vi.setSystemTime(Date.now() + 20 * 60_000);
      await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
      const failed = await answer;
      expect(isStoppedRequest(failed)).toBe(true);
      expect((failed as Error).message).toBe(NO_ANSWER);
      expect(told).toEqual(['asleep']);
    } finally {
      off();
    }
  });

  it('a limit a hidden tab throttles by under a minute still counts as no_answer', async () => {
    const told: StopReason[] = [];
    const off = listenToStops((why) => { told.push(why); });
    try {
      const answer = answerWithin(silent({ stopped: false }) as typeof fetch, ANSWER_WITHIN_MS)('https://abcdefgh.supabase.co/rest/v1/rpc/x').catch((e: unknown) => e);
      vi.setSystemTime(Date.now() + SLEPT_MS - 5000);
      await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
      expect(isStoppedRequest(await answer)).toBe(true);
      expect(told).toEqual(['no_answer']);
    } finally {
      off();
    }
  });

  it('when the network goes or comes back, a request still out is stopped at once and fails as offline', async () => {
    // Why: a request sent before the network changed waits on a connection
    // that is gone; stopped now, the sync the same change wakes sends it
    // again at once rather than after the 2 minutes (sync/wake.ts).
    const heard = { stopped: false };
    const p = phone(now() + 3600, silent(heard));
    const outcome = new SupabaseTransport(p.client).pull('org1', 'L-1', 0, 500).then(() => 'answered', (e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1000);
    expect(stopRequestsInFlight()).toBe(1);
    const failed = await outcome;
    expect(failed).toBeInstanceOf(OfflineError);
    expect((failed as Error).message).toContain(NETWORK_CHANGED);
    expect(heard.stopped).toBe(true);
    expect(stopRequestsInFlight()).toBe(0);
  });

  it('a renewal is never stopped on a network change: Supabase Auth may have used its token already', async () => {
    // Why: a refresh token sent again more than 10 seconds after Supabase
    // Auth used it ends the sign-in (refresh_token_reuse_interval). A renewal
    // keeps only its time limit.
    const heard = { stopped: false };
    const p = phone(now() - 60 * DAY, silent(heard));
    const session = p.client.auth.getSession();
    await vi.advanceTimersByTimeAsync(1000);
    expect(p.requests.some((u) => u.includes('grant_type=refresh_token'))).toBe(true);
    expect(stopRequestsInFlight()).toBe(0);
    expect(heard.stopped).toBe(false);
    await vi.advanceTimersByTimeAsync(3 * ANSWER_WITHIN_MS);
    await session;
    expect(p.stored.has(KEY)).toBe(true);
  });

  it('a whole file sent from the web gets time for its bytes on a slow link', () => {
    expect(transferLimitMs(0)).toBe(ANSWER_WITHIN_MS);
    // 1 MB at 4 KB a second: 256 seconds more.
    expect(transferLimitMs(1_048_576)).toBe(ANSWER_WITHIN_MS + 256_000);
  });

  it("a caller's own stop still stops the request", async () => {
    const heard = { stopped: false };
    const stop = new AbortController();
    const answer = answerWithin(silent(heard) as typeof fetch, ANSWER_WITHIN_MS)('https://abcdefgh.supabase.co/rest/v1/rpc/x', { signal: stop.signal })
      .catch((e: unknown) => e);
    stop.abort();
    expect(heard.stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
    expect(String(await answer)).toContain(NO_ANSWER);
  });
});
