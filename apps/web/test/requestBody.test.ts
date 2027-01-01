import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { body, MAX_BODY_BYTES } from '../worker/agent/http';
import { handleDbl, type DblDoorDeps } from '../worker/dbl';
import { ATTEST_PATH, CERTIFICATE_PATH, handleNearby, type NearbyDeps } from '../worker/nearby';
import { handleJoin, JOIN_PATH, type JoinDeps } from '../worker/nearbyJoin';
import { handleOrgExports } from '../worker/orgExports';
import { handleRelay, RELAY_PATH, type RelayDeps } from '../worker/relay';
import { handleRoadmap, type RoadmapDeps } from '../worker/roadmap';
import { bytesUpTo, textUpTo } from '../worker/requestBody';
import { JSON_BODY_MAX, jsonUpTo } from '../../../supabase/functions/_shared/requestBody';

/**
 * Doors anyone can knock on read a body only up to a size (LAN-460): a
 * stranger's 100 MB body must not sit whole in a Worker's 128 MB, or a
 * function's 256 MB, before its size is checked.
 */

const KB = 1024;

/** A chunked body (no Content-Length) of `chunks` pieces of `size` bytes, counting how many bytes were taken from it. */
function chunked(size: number, chunks: number, piece: (i: number) => Uint8Array = () => new Uint8Array(size).fill(0x20)) {
  const seen = { bytes: 0 };
  let i = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i === chunks) return controller.close();
      const p = piece(i++);
      seen.bytes += p.byteLength;
      controller.enqueue(p);
    }
  }, { highWaterMark: 0 });
  return { stream, seen };
}

const request = (url: string, stream: ReadableStream<Uint8Array>, headers: Record<string, string> = { 'content-type': 'application/json' }) =>
  new Request(url, { method: 'POST', headers, body: stream, duplex: 'half' } as RequestInit);

/** A JSON object `bytes` long, sent in 64 KB pieces: `{"a":"     ...     "}`. */
function bigJson(bytes: number) {
  const text = new TextEncoder().encode(`{"a":"${' '.repeat(bytes - 8)}"}`);
  const piece = 64 * KB;
  return chunked(piece, Math.ceil(text.length / piece), (i) => text.subarray(i * piece, (i + 1) * piece));
}

describe('textUpTo (worker/requestBody.ts)', () => {
  it('gives the whole text of a body within the size, a letter split between two pieces too', async () => {
    const word = new TextEncoder().encode('{"name":"Ñandú"}');
    const { stream } = chunked(0, 2, (i) => (i === 0 ? word.subarray(0, 11) : word.subarray(11)));
    expect(await textUpTo(request('https://x/', stream), 100)).toBe('{"name":"Ñandú"}');
    expect(await textUpTo(new Request('https://x/', { method: 'POST' }), 100)).toBe('');
  });

  it('stops reading a chunked body at the size, and refuses it', async () => {
    const { stream, seen } = chunked(64 * KB, 1600);
    expect(await textUpTo(request('https://x/', stream), 256 * KB)).toBeNull();
    expect(seen.bytes).toBeLessThanOrEqual(256 * KB + 64 * KB);
  });

  it('refuses a body whose Content-Length is over the size before it reads any of it', async () => {
    const { stream, seen } = chunked(64 * KB, 1600);
    expect(await textUpTo(request('https://x/', stream, { 'content-length': String(100 * KB * KB) }), 256 * KB)).toBeNull();
    expect(seen.bytes).toBe(0);
  });
});

describe('bytesUpTo (worker/requestBody.ts)', () => {
  it('gives the bytes of a body within the size as sent, and refuses a chunked one past it after one piece more', async () => {
    const sent = new Uint8Array([0xef, 0xbb, 0xbf, 0, 255, 7]);
    const { stream } = chunked(0, 2, (i) => (i === 0 ? sent.subarray(0, 4) : sent.subarray(4)));
    expect(await bytesUpTo(request('https://x/', stream), 6)).toEqual(sent);
    expect(await bytesUpTo(new Request('https://x/', { method: 'POST' }), 6)).toEqual(new Uint8Array(0));
    const big = chunked(64 * KB, 1600);
    expect(await bytesUpTo(request('https://x/', big.stream), 64 * KB)).toBeNull();
    expect(big.seen.bytes).toBeLessThanOrEqual(128 * KB);
  });
});

describe('the agent API reads a body only up to its size (worker/agent/http.ts body)', () => {
  it('refuses a 3 MB object sent with no Content-Length, after about 1 MB: the review link and device code doors', async () => {
    const { stream, seen } = bigJson(3 * KB * KB);
    expect(await body(request('https://x/api/v1/review-links/x/reviews', stream))).toBeNull();
    expect(seen.bytes).toBeLessThanOrEqual(MAX_BODY_BYTES + 64 * KB);
  });

  it('still reads an object within the size, and a larger one where the route allows it', async () => {
    expect(await body(request('https://x/', bigJson(200 * KB).stream))).toMatchObject({ a: expect.any(String) });
    expect(await body(request('https://x/', bigJson(3 * KB * KB).stream), 6 * KB * KB)).toMatchObject({ a: expect.any(String) });
    const form = new Request('https://x/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'client_id=cli&scope=read' });
    expect(await body(form)).toEqual({ client_id: 'cli', scope: 'read' });
  });
});

describe('the roadmap\'s send reads at most its size (worker/roadmap.ts)', () => {
  it('answers 413 to a 40 MB chunked send after reading about 12 KB of it', async () => {
    const deps: RoadmapDeps = { list: async () => [], picture: async () => null, send: async () => 'ok', allowed: async () => true, language: () => 'en' };
    const { stream, seen } = chunked(4 * KB, 10_000);
    const r = await handleRoadmap(request('https://x/roadmap/send', stream), deps);
    expect(r!.status).toBe(413);
    expect(seen.bytes).toBeLessThanOrEqual(16 * KB);
  });
});

/**
 * Share nearby's four routes and two an organization's admin calls (LAN-752). Each stand-in lets
 * the caller in, so the body is the only thing left to refuse, and throws on any other call: a
 * refused body must reach nothing.
 */
describe('Share nearby, a DBL key and an export ask read at most their size', () => {
  const only = <T>(calls: Partial<T>): T => new Proxy(calls as object, {
    get: (known, name) => { if (name in known) return known[name as never]; throw new Error(`asked for ${String(name)}`); }
  }) as T;
  const keys = () => new Map([['k1', 'key']]);
  const profileOf = async () => 'person-1';
  const nearby = only<NearbyDeps>({
    signer: async () => ({ kid: 'k1', publicKey: 'key', sign: async () => '' }), certificateCaller: profileOf, profileOf, allowed: async () => true
  });
  const ROUTES: [path: string, max: number, status: number, handle: (r: Request) => Promise<Response>][] = [
    [RELAY_PATH, 3 * KB * KB, 413, (r) => handleRelay(r, only<RelayDeps>({ rootKeys: keys, profileOf }))],
    [CERTIFICATE_PATH, 64 * KB, 400, (r) => handleNearby(r, nearby)],
    [ATTEST_PATH, 64 * KB, 400, (r) => handleNearby(r, nearby)],
    [JOIN_PATH, 64 * KB, 400, (r) => handleJoin(r, only<JoinDeps>({ rootKeys: keys, allowed: async () => true }))],
    ['/api/orgs/org1/dbl/key', 20_000, 400, (r) => handleDbl(r, only<DblDoorDeps>({ profileOf, mayImport: async () => true }))],
    ['/api/orgs/org1/exports', 256 * KB, 413, (r) => handleOrgExports(r, only<Parameters<typeof handleOrgExports>[1]>({ profileOf, mayExport: async () => true }))]
  ];

  it.each(ROUTES)('%s refuses a 40 MB body with no Content-Length after about %i bytes of it', async (path, max, status, handle) => {
    const { stream, seen } = bigJson(40 * KB * KB);
    const r = await handle(request(`https://x${path}`, stream, { 'content-type': 'application/json', authorization: 'Bearer t' }));
    expect(seen.bytes).toBeLessThanOrEqual(max + 64 * KB);
    expect(r.status).toBe(status);
  });
});

describe('signed-out functions read JSON up to a size (supabase/functions/_shared/requestBody.ts)', () => {
  it('parses a short body as request.json() does, and throws on bad JSON', async () => {
    const json = (text: string) => new Request('https://x/', { method: 'POST', body: text });
    expect(await jsonUpTo(json('{"email":"a@b.co","locale":"es"}'))).toEqual({ email: 'a@b.co', locale: 'es' });
    await expect(jsonUpTo(json('{not json'))).rejects.toThrow();
  });

  it('throws on a chunked body over its size after reading about that much', async () => {
    const { stream, seen } = chunked(4 * KB, 25_000);
    await expect(jsonUpTo(request('https://x/', stream))).rejects.toThrow(RangeError);
    expect(seen.bytes).toBeLessThanOrEqual(JSON_BODY_MAX + 4 * KB);
  });

  it('is how joining, a reset, a helper\'s code and a v2 sign-in read their body', () => {
    for (const name of ['join', 'password-reset', 'sign-in-code', 'v2-sign-in']) {
      const source = readFileSync(join(__dirname, '../../../supabase/functions', name, 'index.ts'), 'utf8');
      expect(source, name).toContain('await jsonUpTo(request)');
      expect(source, name).not.toMatch(/request\.(json|text|arrayBuffer|formData)\(\)/);
    }
  });
});

/**
 * The functions a signed-in person calls (LAN-589), run whole: `Deno.serve`
 * hands over each one's handler, and Auth, the database and the email
 * Worker are stand-ins that accept everything. A free account is enough to
 * reach the read of the body.
 */
const TOKEN = 'ab'.repeat(32);
const EMAIL = 'new@example.org';
const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock('npm:@supabase/supabase-js@2.120.1', () => ({ createClient }));

describe('signed-in functions read JSON up to a size', () => {
  const invite = {
    id: 'invite-1', org_id: 'org-1', redeemed_by: null, expires_at: '2999-01-01T00:00:00Z', email: EMAIL, email_sent_at: null,
    token_hash: createHash('sha256').update(TOKEN).digest('hex')
  };
  const answers: Record<string, unknown> = {
    email_taken: false, email_send_take: 'ok',
    org_verification_begin: { ok: true, requestId: 'r', code: '123456', email: EMAIL, domain: 'example.org', orgName: 'Org', expiresAt: '2999-01-01T00:00:00Z' }
  };
  /** The calls past the body: the database's functions, the account's change and the email Worker. */
  let calls: string[] = [];

  beforeEach(() => {
    calls = [];
    const row = { data: invite, error: null };
    const query: object = new Proxy({}, {
      get: (_, name) => (name === 'then' ? (done: (r: unknown) => unknown) => Promise.resolve(row).then(done) : () => query)
    });
    createClient.mockReturnValue({
      auth: {
        getUser: async () => ({ data: { user: { id: 'person-1', email: 'old@example.org', user_metadata: {} } }, error: null }),
        admin: { updateUserById: async () => { calls.push('updateUserById'); return { data: {}, error: null }; } }
      },
      from: () => query,
      rpc: async (name: string) => { calls.push(name); return { data: answers[name], error: null }; }
    });
    vi.stubGlobal('fetch', async (url: string) => {
      if (String(url).startsWith('https://relay.example/')) calls.push('relay');
      return Response.json({});
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  async function handlerOf(name: string): Promise<(request: Request) => Promise<Response>> {
    let handler: ((request: Request) => Promise<Response>) | undefined;
    vi.stubGlobal('Deno', {
      env: { get: (key: string) => (key === 'INVITE_RELAY_URL' ? 'https://relay.example/send-invite' : key === 'SUPABASE_URL' ? 'https://db.example' : 'x') },
      serve: (f: typeof handler) => { handler = f; }
    });
    vi.resetModules();
    // By a path the typecheck does not follow: Deno's globals and its `npm:` imports are not in its lib.
    await import(/* @vite-ignore */ join(__dirname, '../../../supabase/functions', name, 'index.ts'));
    return handler!;
  }

  const FUNCTIONS: [name: string, sent: Record<string, string>, past: string[]][] = [
    ['send-invite', { inviteId: 'invite-1', token: TOKEN, email: EMAIL, locale: 'es' }, ['email_send_take', 'relay']],
    ['change-email', { email: EMAIL }, ['email_taken', 'updateUserById']],
    ['verify-org-email', { orgId: 'org-1', domain: 'example.org', email: EMAIL, locale: 'es' }, ['org_verification_begin', 'relay']]
  ];

  it.each(FUNCTIONS)('%s refuses a 40 MB body after about 16 KB of it, and does nothing with it', async (name, sent) => {
    const handler = await handlerOf(name);
    // Valid fields first, then spaces: whole, it is a request the function accepts.
    const start = new TextEncoder().encode(`${JSON.stringify(sent).slice(0, -1)},"pad":"`);
    const end = new TextEncoder().encode('"}');
    const pieces = 10_000;
    const { stream, seen } = chunked(4 * KB, pieces, (i) => (i === 0 ? start : i === pieces - 1 ? end : new Uint8Array(4 * KB).fill(0x20)));
    const r = await handler(request(`https://x/${name}`, stream));
    expect(seen.bytes).toBeLessThanOrEqual(JSON_BODY_MAX + 4 * KB);
    expect(r.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it.each(FUNCTIONS)('%s takes the request the app sends, as before', async (name, sent, past) => {
    const handler = await handlerOf(name);
    const r = await handler(new Request(`https://x/${name}`, { method: 'POST', body: JSON.stringify(sent) }));
    expect(r.status).toBe(200);
    expect(calls).toEqual(past);
  });

  it.each(FUNCTIONS)('%s answers 400 to a body that is not JSON, as before', async (name) => {
    const handler = await handlerOf(name);
    expect((await handler(new Request(`https://x/${name}`, { method: 'POST', body: '{not json' }))).status).toBe(400);
    expect(calls).toEqual([]);
  });
});
