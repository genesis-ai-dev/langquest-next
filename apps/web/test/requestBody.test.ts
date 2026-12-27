import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { body, MAX_BODY_BYTES } from '../worker/agent/http';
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
