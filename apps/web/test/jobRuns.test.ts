import { CRASHED, CRASHED_RECORDED, errorClassOf, jobRunSink, postJobRun, type JobRun } from '../../../server/jobRuns';
import { recordCrashes, type CrashDeps } from '../../../server/jobCrash';
import { emailFailureClass, recordEmailRun, relayRefusal, WAIT_MS } from '../../../supabase/functions/_shared/jobRun';
import { counted, RequestTally, routeClass } from '../worker/requestTally';

const run: JobRun = { job: 'push_delivery', startedAt: Date.parse('2026-10-15T12:00:00Z'), ms: 1234.6, outcome: 'partial', n: { sent: 3, failed: 1 } };

describe('job runs (diag.jobs)', () => {
  it('posts a run to diag_job_ingest with the service key, numbers only', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const sink = jobRunSink('https://x.supabase.co/', 'service-key', async (url, init) => {
      calls.push({ url: String(url), init: init! });
      return new Response('1');
    });
    await sink({ ...run, n: { sent: 3, failed: 1, bad: Number.NaN } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://x.supabase.co/rest/v1/rpc/diag_job_ingest');
    expect((calls[0]!.init.headers as Record<string, string>)['apikey']).toBe('service-key');
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      p_job: 'push_delivery', p_started_at: '2026-10-15T12:00:00.000Z', p_ms: 1235, p_outcome: 'partial',
      p_n: { sent: 3, failed: 1 }, p_error_class: null, p_org: null, p_stream: null
    });
  });

  it('caps a duration at what Postgres takes, so a wrong one still leaves its run', async () => {
    let body: Record<string, unknown> = {};
    const sink = jobRunSink('https://x', 'k', async (_url, init) => { body = JSON.parse(init!.body as string); return new Response('1'); });
    await sink({ ...run, startedAt: 0, ms: 1_761_480_000_000 });
    expect(body['p_ms']).toBe(2_147_483_647);
  });

  it('never fails or writes without a key: a lost run is never the job failing', async () => {
    await expect(jobRunSink('https://x', 'k', async () => { throw new TypeError('fetch failed'); })(run)).resolves.toBeUndefined();
    let called = false;
    await jobRunSink(undefined, 'k', async () => { called = true; return new Response(); })(run);
    await jobRunSink('https://x', undefined, async () => { called = true; return new Response(); })(run);
    expect(called).toBe(false);
  });

  it('names an error by class, operation and SQLSTATE, never by its message', () => {
    const db = Object.assign(new Error('canceling statement due to statement timeout'), { name: 'DbError', op: 'reconcile_notifications', code: '57014' });
    expect(errorClassOf(db)).toBe('reconcile_notifications:57014');
    expect(errorClassOf(new Error('put_snapshot org/Dinka Test: value too long'))).toBe('put_snapshot');
    expect(errorClassOf(new Error('Recording "In the beginning" failed'))).toBe('Error');
    expect(errorClassOf(Object.assign(new Error('x'), { name: 'TimeoutError' }))).toBe('TimeoutError');
    const wrapped = Object.assign(new Error('a name'), { streamId: 'lang', cause: db });
    expect(errorClassOf(wrapped)).toBe('reconcile_notifications:57014');
    expect(errorClassOf('a string')).toBe('unknown');
  });

  it('keeps an HTTP status, a failed fetch\'s socket code, and a name set as a code over a message', () => {
    // Our own "list x (503): …", and a status a library set: the status, never the text around it.
    expect(errorClassOf(new Error('list org/Dinka (503): upstream'))).toBe('Error:http503');
    expect(errorClassOf(Object.assign(new Error('Bad gateway'), { status: 502 }))).toBe('Error:http502');
    expect(errorClassOf(Object.assign(new Error('x'), { statusCode: 429 }))).toBe('Error:http429');
    expect(errorClassOf(Object.assign(new Error('x'), { status: 200 }))).toBe('Error');
    // Node's fetch holds the socket's code on its cause.
    const reset = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) });
    expect(errorClassOf(reset)).toBe('fetch_failed:ECONNRESET');
    const timedOut = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('Connect Timeout Error'), { code: 'UND_ERR_CONNECT_TIMEOUT' }) });
    expect(errorClassOf(timedOut)).toBe('fetch_failed:UND_ERR_CONNECT_TIMEOUT');
    expect(errorClassOf(new TypeError('fetch failed'))).toBe('fetch_failed');
    // A name a job set on purpose beats a code-shaped first word of the message.
    expect(errorClassOf(Object.assign(new Error('put_file org/x (503)'), { name: 'tutorial_file_503' }))).toBe('tutorial_file_503:http503');
    expect(errorClassOf(Object.assign(new Error('made_x'), { name: 'made_23505' }))).toBe('made_23505');
    // A code that is not one (free text in `code`) is not kept.
    expect(errorClassOf(Object.assign(new Error('x'), { code: 'the user Dinka' }))).toBe('Error');
    // Whatever it was, a class fits diag.is_code.
    const long = Object.assign(new Error('x'), { name: 'a'.repeat(200) });
    expect(errorClassOf(long)).toMatch(/^[A-Za-z0-9_.:#/-]{1,80}$/);
  });

  it('says whether the database took a run, and never throws', async () => {
    expect(await postJobRun('https://x', 'k', run, async () => new Response('1'))).toBe(true);
    expect(await postJobRun('https://x', 'k', run, async () => new Response('no', { status: 500 }))).toBe(false);
    expect(await postJobRun('https://x', 'k', run, async () => { throw new TypeError('fetch failed'); })).toBe(false);
  });
});

describe('an error nobody caught in a container job (server/jobCrash.ts)', () => {
  function harness(took: boolean | 'throws') {
    const handlers = new Map<string, (e: unknown) => void>();
    const exits: number[] = [];
    const posted: JobRun[] = [];
    const deps: CrashDeps = {
      on: (event, handler) => { handlers.set(event, handler); },
      exit: (code) => { exits.push(code); },
      post: async (r) => { posted.push(r); if (took === 'throws') throw new Error('x'); return took; },
      log: () => {},
      now: () => 5_000
    };
    const sink = recordCrashes('projection', 'https://x', 'k', 1_000, deps);
    const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
    return { handlers, exits, posted, sink, settle };
  }

  it('writes an error run and exits CRASHED_RECORDED when the database took it', async () => {
    const h = harness(true);
    expect([...h.handlers.keys()].sort()).toEqual(['uncaughtException', 'unhandledRejection']);
    const db = Object.assign(new Error('canceling statement'), { name: 'DbError', op: 'list_streams', code: '57014' });
    h.handlers.get('unhandledRejection')!(db);
    await h.settle();
    expect(h.posted).toEqual([{ job: 'projection', startedAt: 1_000, ms: 4_000, outcome: 'error', errorClass: 'list_streams:57014' }]);
    expect(h.exits).toEqual([CRASHED_RECORDED]);
  });

  it('exits CRASHED, for the job runner to write the run, when the database did not take it', async () => {
    for (const took of [false, 'throws'] as const) {
      const h = harness(took);
      h.handlers.get('uncaughtException')!(new TypeError('x is not a function'));
      await h.settle();
      expect(h.exits, String(took)).toEqual([CRASHED]);
    }
  });

  it('after the job wrote its own run, exits 1 and writes nothing more', async () => {
    const h = harness(true);
    await h.sink({ job: 'projection', startedAt: 1_000, ms: 10, outcome: 'ok', n: { languages: 2 } });
    h.handlers.get('uncaughtException')!(new Error('late'));
    await h.settle();
    expect(h.posted).toHaveLength(1);
    expect(h.exits).toEqual([1]);
  });

  it('writes one run when a second error comes while the first is being written', async () => {
    const h = harness(true);
    h.handlers.get('uncaughtException')!(new Error('first'));
    h.handlers.get('unhandledRejection')!(new Error('second'));
    await h.settle();
    expect(h.posted).toHaveLength(1);
    expect(h.exits).toEqual([CRASHED_RECORDED]);
  });
});

describe('an email function\'s run (supabase/functions/_shared/jobRun.ts, around server/jobRuns.ts bundled)', () => {
  const emailRun = { job: 'invite_email' as const, startedAt: 1_000, outcome: 'ok' as const, n: { sent: 1 }, orgId: 'org-1' };
  function project(answer: () => Promise<Response>) {
    const calls: { url: string; body: Record<string, unknown>; signal: AbortSignal | null | undefined }[] = [];
    const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(init!.body as string), signal: init!.signal });
      return answer();
    }) as typeof fetch;
    return { calls, deps: { url: 'https://x.supabase.co', serviceKey: 'service-key', fetcher } };
  }

  it('hands the write to the runtime when it can, so the answer does not wait for it', async () => {
    const { calls, deps } = project(() => new Promise(() => {}));
    const kept: Promise<unknown>[] = [];
    const host = { EdgeRuntime: { waitUntil: (p: Promise<unknown>) => { kept.push(p); } } };
    await recordEmailRun(emailRun, { ...deps, now: 1_250, host });
    expect(kept).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://x.supabase.co/rest/v1/rpc/diag_job_ingest');
    expect(calls[0]!.body).toEqual({
      p_job: 'invite_email', p_started_at: new Date(1_000).toISOString(), p_ms: 250, p_outcome: 'ok', p_n: { sent: 1 }, p_error_class: null, p_org: 'org-1', p_stream: null
    });
    expect(calls[0]!.signal).toBeInstanceOf(AbortSignal);
  });

  it('writes as every job does: the account it was for, numbers only, and a duration Postgres takes', async () => {
    const { calls, deps } = project(async () => new Response('1'));
    await recordEmailRun({ ...emailRun, startedAt: 0, n: { sent: 1, bad: Number.NaN }, profileId: 'p-1' }, { ...deps, now: 1_761_480_000_000, host: {} });
    expect(calls[0]!.body).toMatchObject({ p_ms: 2_147_483_647, p_n: { sent: 1 }, p_profile: 'p-1' });
  });

  it('without a runtime to hand it to, waits for the write at most WAIT_MS, and never rejects', async () => {
    vi.useFakeTimers();
    try {
      const { deps } = project(() => new Promise(() => {}));
      let done = false;
      const waiting = recordEmailRun(emailRun, { ...deps, now: 1_000, host: {} }).then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(WAIT_MS - 1);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await waiting;
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    await expect(recordEmailRun(emailRun, { ...project(() => Promise.reject(new TypeError('down'))).deps, host: {} })).resolves.toBeUndefined();
    await expect(recordEmailRun(emailRun, { ...project(async () => new Response('1')).deps, host: {} })).resolves.toBeUndefined();
  });

  it('writes nothing without the project\'s address and key', async () => {
    const { calls, deps: { url: _url, ...noUrl } } = project(async () => new Response('1'));
    await recordEmailRun(emailRun, { ...noUrl, host: {} });
    expect(calls).toHaveLength(0);
  });

  it('names a failure by where it was and its code, or `unreached`, never by its message', () => {
    expect(emailFailureClass('relay', Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' }))).toBe('unreached');
    expect(emailFailureClass('relay', Object.assign(new Error('aborted'), { name: 'AbortError' }))).toBe('unreached');
    expect(emailFailureClass('relay', new TypeError('error sending request for url'))).toBe('unreached');
    expect(emailFailureClass('invites', { code: '57014', message: 'canceling statement due to statement timeout' })).toBe('invites:57014');
    expect(emailFailureClass('invites', { code: 'PGRST116', message: 'no rows for alice@example.org' })).toBe('invites:PGRST116');
    expect(emailFailureClass('org_verification_begin', new TypeError('x is undefined'))).toBe('org_verification_begin:TypeError');
    expect(emailFailureClass('invites', { message: 'a free text', name: 'has spaces in it' })).toBe('invites:unknown');
    expect(emailFailureClass('invites', 'a string')).toBe('invites:unknown');
  });

  it('takes the email service\'s code from its refusal, else its status', async () => {
    expect(await relayRefusal(new Response(JSON.stringify({ code: 'E_RECIPIENT_SUPPRESSED' }), { status: 422 })))
      .toEqual({ code: 'E_RECIPIENT_SUPPRESSED', errorClass: 'E_RECIPIENT_SUPPRESSED' });
    expect(await relayRefusal(new Response('Bad gateway', { status: 502 }))).toEqual({ code: null, errorClass: 'http502' });
  });
});

describe('the Worker request tally', () => {
  it('sorts requests into the classes support reads', () => {
    expect(routeClass('PUT', '/api/blobs/o/l/h.m4a')).toBe('blobs_put');
    expect(routeClass('GET', '/api/blobs/o/l/h.m4a')).toBe('blobs_get');
    expect(routeClass('GET', '/api/blob-urls/o/l/h.m4a')).toBe('blob_access');
    expect(routeClass('GET', '/api/orgs/o/reports')).toBe('reports');
    expect(routeClass('POST', '/api/v1/mcp')).toBe('mcp');
    expect(routeClass('GET', '/api/v1/languages')).toBe('agent_api');
    expect(routeClass('GET', '/api/v1/languages/l/changes')).toBe('agent_api');
    expect(routeClass('GET', '/api/v1/languages/l/passages/u')).toBe('agent_api');
    // A page of passages, which a partner pages through a whole language with, counts apart from the quick calls.
    expect(routeClass('GET', '/api/v1/languages/l/passages')).toBe('agent_list');
    expect(routeClass('POST', '/api/internal/poke')).toBe('webhook');
    expect(routeClass('POST', '/api/v1/device/code')).toBe('device');
    expect(routeClass('POST', '/api/v1/device/token')).toBe('device');
    expect(routeClass('GET', '/api/v1/links/abc')).toBe('links');
    expect(routeClass('POST', '/api/nearby/certificate')).toBe('nearby');
    expect(routeClass('HEAD', '/api/tutorials/es/record-a-passage/x.mp4')).toBe('tutorials');
    expect(routeClass('PUT', '/api/tutorials/es/record-a-passage/x.mp4')).toBe('tutorials');
    // The team's own workflows' doors wait for the ops dashboard's whole answer: apart from people's requests (LAN-328).
    expect(routeClass('GET', '/api/user-issues')).toBe('jobs');
    expect(routeClass('POST', '/api/user-issues')).toBe('jobs');
    expect(routeClass('GET', '/api/card-questions')).toBe('jobs');
    expect(routeClass('GET', '/api/tutorial-review')).toBe('jobs');
    expect(routeClass('GET', '/api/tutorial-review/fixes')).toBe('jobs');
    expect(routeClass('PUT', '/api/tutorial-review/pictures/a.png')).toBe('jobs');
    expect(routeClass('POST', '/api/tutorial-filmed')).toBe('jobs');
    // Anyone reads a review's pictures, and a path that only begins like a door is not one.
    expect(routeClass('GET', '/api/tutorial-pictures/a.png')).toBe('other');
    expect(routeClass('GET', '/api/user-issues-x')).toBe('other');
    expect(routeClass('GET', '/r/abc')).toBe('other');
    expect(routeClass('GET', '/v/es/record-a-passage')).toBe('other');
    expect(routeClass('GET', '/ops-dashboard')).toBe('ops');
    expect(routeClass('GET', '/ops-dashboard/x')).toBe('ops');
    expect(routeClass('GET', '/ops/api/runs')).toBe('ops');
    // Bible Brain's answers wait on Faith Comes By Hearing when they are not cached: apart from people's pages (LAN-328).
    expect(routeClass('GET', '/api/bible/x')).toBe('bible');
    expect(routeClass('GET', '/api/bible/audio/ENGESVO1DA/EXO/1')).toBe('bible');
    expect(routeClass('GET', '/api/bible/languages/all')).toBe('bible');
    expect(routeClass('GET', '/api/bible-x')).toBe('other');
    // A library source's audio waits on the source's own host each time: apart from people's pages (LAN-382).
    expect(routeClass('GET', '/api/source-audio')).toBe('source_audio');
    expect(routeClass('GET', '/api/source-audio-x')).toBe('other');
    expect(routeClass('GET', '/api/help-audio/en/index.json')).toBe('other');
    expect(routeClass('GET', '/index.html')).toBeNull();
  });

  it('times a Bible request that waited on Bible Brain apart from answers our cache gave (LAN-382)', () => {
    expect(counted('bible', true)).toBe('bible_brain');
    expect(counted('bible', false)).toBe('bible');
    // Only a Bible request moves: no other route calls Bible Brain.
    expect(counted('other', true)).toBe('other');
    const tally = new RequestTally(() => 0, 0);
    tally.add(counted('bible', true), 200, 1_600);
    tally.add(counted('bible', false), 200, 150);
    expect(tally.take()?.n).toEqual({ bible_brain_2xx: 1, bible_brain_lt10s: 1, bible_2xx: 1, bible_lt1s: 1 });
  });

  it('becomes a job run at most once a minute, counts only', () => {
    let now = 0;
    const tally = new RequestTally(() => now);
    tally.add('blobs_put', 200, 20);
    tally.add('r2_put', 502);
    now = 30_000;
    expect(tally.take()).toBeNull();
    now = 61_000;
    expect(tally.take()).toEqual({ job: 'worker_requests', startedAt: 0, ms: 61_000, outcome: 'partial', n: { blobs_put_2xx: 1, blobs_put_lt100ms: 1, r2_put_5xx: 1 } });
    now = 70_000;
    tally.add('reports', 304, 150);
    now = 90_000;
    expect(tally.take()).toBeNull();
    now = 131_000;
    expect(tally.take()).toMatchObject({ startedAt: 70_000, ms: 61_000, outcome: 'ok', n: { reports_3xx: 1, reports_lt1s: 1 } });
    now = 500_000;
    expect(tally.take()).toBeNull();
  });

  it('dates its counts from the first request, not from when the module made it', () => {
    // A Worker's clock reads 0 at module scope; the first request sees the real time.
    let now = 0;
    const tally = new RequestTally(() => now);
    now = 1_761_480_000_000;
    tally.add('blobs_get', 200, 12);
    now += 61_000;
    expect(tally.take()).toMatchObject({ startedAt: 1_761_480_000_000, ms: 61_000 });
  });

  it('counts a refusal under its route too, and each request in one duration bucket', () => {
    let now = 0;
    const tally = new RequestTally(() => now);
    tally.add('device', 429, 5);
    tally.add('links', 429, 99);
    tally.add('links', 200, 100);
    tally.add('mcp', 200, 999);
    tally.add('mcp', 200, 1_000);
    tally.add('ops', 200, 9_999);
    tally.add('ops', 500, 10_000);
    now = 61_000;
    expect(tally.take()).toEqual({
      job: 'worker_requests', startedAt: 0, ms: 61_000, outcome: 'partial',
      n: {
        device_4xx: 1, device_429: 1, device_lt100ms: 1,
        links_4xx: 1, links_429: 1, links_lt100ms: 1, links_2xx: 1, links_lt1s: 1,
        mcp_2xx: 2, mcp_lt1s: 1, mcp_lt10s: 1,
        ops_2xx: 1, ops_lt10s: 1, ops_5xx: 1, ops_over10s: 1
      }
    });
  });
});
