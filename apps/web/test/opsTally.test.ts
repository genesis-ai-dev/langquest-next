import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * The web Worker counts each request it hands to the ops dashboard, and the
 * watch for user issues reads `ops_5xx` as the dashboard failing for an
 * admin (LAN-327). The read gate (`/ops/api/read`, `/ops/api/read/logs`)
 * is used only by the agent team, and answers 502 when an outside source
 * times out or fails. This test sends both through the Worker's own fetch,
 * as production does, and reads the counts it writes.
 */

vi.mock('cloudflare:workers', () => ({
  WorkerEntrypoint: class { constructor(public ctx: unknown, public env: unknown) {} },
  DurableObject: class { constructor(public ctx: unknown, public env: unknown) {} }
}));

let worker: { fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> };
const written: Record<string, number>[] = [];
const waits: Promise<unknown>[] = [];
const ctx = { waitUntil: (p: Promise<unknown>) => { waits.push(p); }, passThroughOnException: () => undefined };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T06:30:00Z'));
  vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => undefined } });
  vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).endsWith('/rest/v1/rpc/diag_job_ingest')) {
      const body = JSON.parse(String(init?.body)) as { p_job: string; p_n: Record<string, number> };
      if (body.p_job === 'worker_requests') written.push(body.p_n);
    }
    return new Response('{}', { status: 200 });
  });
  worker = (await import('../worker/index')).default as unknown as typeof worker;
});

afterAll(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the web Worker\'s count of the ops dashboard\'s failures', () => {
  it('counts a failed read of the agent team apart from the pages that admins open', async () => {
    // The ops dashboard's Worker answers 502 to all, as its log gate does when GitHub's job log times out.
    const OPS = { fetch: async () => new Response(JSON.stringify({ error: 'github-job-log: The operation was aborted due to timeout' }), { status: 502 }) };
    const env = { OPS, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service' };
    const post = (path: string) => new Request(`https://app.langquest.org${path}`, { method: 'POST', body: '{}' });

    expect((await worker.fetch(post('/ops/api/read/logs'), env, ctx)).status).toBe(502);
    expect((await worker.fetch(post('/ops/api/read/logs'), env, ctx)).status).toBe(502);
    expect((await worker.fetch(post('/ops/api/read'), env, ctx)).status).toBe(502);
    // An admin's page of the dashboard that fails is still the dashboard's own failure.
    expect((await worker.fetch(new Request('https://app.langquest.org/ops/api/diag'), env, ctx)).status).toBe(502);

    // The counts go out at most once a minute, with the next request.
    vi.setSystemTime(new Date('2026-12-16T06:31:01Z'));
    await worker.fetch(new Request('https://app.langquest.org/ops/api/diag'), env, ctx);
    await Promise.all(waits);

    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ reads_5xx: 3, ops_5xx: 2 });
  });
});
