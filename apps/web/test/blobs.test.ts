import { createHash } from 'node:crypto';
import { handleApi } from '../worker/api';
import { BadDigest, handleBlobs, MAX_BYTES, parseKey, resolveRange, URL_TTL_MS, type BlobBucket, type BlobDeps } from '../worker/blobs';

/**
 * Recordings and guide media through the Worker (decisions.md 69): who may
 * use a file, that bytes must hash to their name, that a stored upload is
 * confirmed, and that read links expire. Driven by an in-memory bucket that
 * checks the hash as R2 does, so no Cloudflare or Supabase is needed.
 */

const SERVICE = 'service-role-key';
const ORIGIN = 'https://next.example';
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

class MemoryBucket implements BlobBucket {
  readonly objects = new Map<string, Uint8Array>();
  async get(key: string, range?: { offset: number; length: number }) {
    const bytes = this.objects.get(key);
    if (!bytes) return null;
    const part = range ? bytes.slice(range.offset, range.offset + range.length) : bytes;
    return { size: bytes.byteLength, body: new Response(part).body! };
  }
  async head(key: string) {
    const bytes = this.objects.get(key);
    return bytes ? { size: bytes.byteLength } : null;
  }
  async put(key: string, body: ReadableStream | Uint8Array, length: number, sha256: string) {
    const bytes = body instanceof Uint8Array ? body : new Uint8Array(await new Response(body).arrayBuffer());
    if (bytes.byteLength !== length) throw new Error('length mismatch');
    if (sha(bytes) !== sha256) throw new BadDigest('The SHA-256 checksum you specified did not match what we received. (10037)');
    this.objects.set(key, bytes);
    return { size: bytes.byteLength };
  }
  async delete(key: string) {
    this.objects.delete(key);
  }
  async list(prefix: string, cursor?: string) {
    const keys = [...this.objects.keys()].filter((k) => k.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const page = keys.slice(start, start + 2);
    return {
      objects: page.map((key) => ({ key, size: this.objects.get(key)!.byteLength })),
      ...(start + 2 < keys.length ? { cursor: String(start + 2) } : {})
    };
  }
}

function world(opts: { now?: () => number } = {}) {
  const bucket = new MemoryBucket();
  const recorded: string[] = [];
  // tok-lead reads and writes org1/L1; tok-viewer only reads it.
  const deps: BlobDeps = {
    bucket,
    serviceKey: SERVICE,
    profileOf: async (t) => ({ 'tok-lead': 'lead', 'tok-viewer': 'viewer' } as Record<string, string>)[t] ?? null,
    mayUse: async (key, profileId, write) => key.startsWith('org1/L1/') && (profileId === 'lead' || (profileId === 'viewer' && !write)),
    record: async (orgId, streamId, hash, size) => { recorded.push(`${orgId}/${streamId}/${hash}:${size}`); },
    ...(opts.now ? { now: opts.now } : {})
  };
  return { bucket, recorded, deps };
}

const audio = new TextEncoder().encode('RIFF....WAVEfmt some audio bytes');
const hash = sha(audio);
const key = `org1/L1/${hash}.wav`;

const put = (deps: BlobDeps, k: string, body: Uint8Array, token?: string) =>
  handleBlobs(new Request(`${ORIGIN}/api/blobs/${k}`, {
    method: 'PUT', body, headers: { 'content-length': String(body.byteLength), ...(token ? { authorization: `Bearer ${token}` } : {}) }
  }), deps);

const linkFor = async (deps: BlobDeps, k: string, token = 'tok-lead') => {
  const res = await handleBlobs(new Request(`${ORIGIN}/api/blob-urls/${k}`, { headers: { authorization: `Bearer ${token}` } }), deps);
  const { path, expiresAt } = (await res.json()) as { path: string; expiresAt: number };
  return { url: `${ORIGIN}${path}`, expiresAt };
};

describe('blob uploads', () => {
  it('stores bytes under their hash and confirms them before answering', async () => {
    // Why: PLAN.md section 14 rule 2. The phone never declares an upload
    // done; the server's BlobStored does, and it must follow the bytes.
    const { deps, bucket, recorded } = world();
    const res = await put(deps, key, audio, 'tok-lead');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ hash, size: audio.byteLength });
    expect(bucket.objects.get(key)).toEqual(audio);
    expect(recorded).toEqual([`org1/L1/${hash}:${audio.byteLength}`]);
  });

  it('a re-upload is harmless', async () => {
    // Why: content addressing makes retries safe; a lost answer is sent again.
    const { deps, bucket, recorded } = world();
    expect((await put(deps, key, audio, 'tok-lead')).status).toBe(200);
    expect((await put(deps, key, audio, 'tok-lead')).status).toBe(200);
    expect(bucket.objects.size).toBe(1);
    expect(recorded).toHaveLength(2); // record_blob is idempotent by event id
  });

  it('refuses bytes that do not hash to their name, and stores nothing', async () => {
    // Why: decision 17. Nobody may download garbage under a good name; a
    // 4xx tells the phone that sending the same file again will not help.
    const { deps, bucket, recorded } = world();
    const res = await put(deps, `org1/L1/${'b'.repeat(64)}.wav`, audio, 'tok-lead');
    expect(res.status).toBe(422);
    expect(bucket.objects.size).toBe(0);
    expect(recorded).toEqual([]);
  });

  it('refuses whoever may not write the stream', async () => {
    const { deps, bucket } = world();
    expect((await put(deps, key, audio)).status).toBe(401);
    expect((await put(deps, key, audio, 'tok-nobody')).status).toBe(401);
    expect((await put(deps, key, audio, 'tok-viewer')).status).toBe(403);
    expect((await put(deps, `org2/L9/${hash}.wav`, audio, 'tok-lead')).status).toBe(403);
    expect(bucket.objects.size).toBe(0);
  });

  it('lets someone who only views upload a file an accepted event names, asking every time and never for a writer', async () => {
    // Why: docs/nearby-sync-plan.md section 6, Files. Any phone carries the team's work, so a viewer
    // holding a teammate's recording may put it up by naming the event that names it; the database
    // decides (blob_named_by), and R2 still checks the bytes against the name.
    const { deps, bucket } = world();
    const asked: string[] = [];
    deps.namedBy = async (k, profileId, eventId) => { asked.push(`${k} ${profileId} ${eventId}`); return eventId === 'ev-names-it'; };
    const named = (eventId: string, token = 'tok-viewer') => handleBlobs(new Request(`${ORIGIN}/api/blobs/${key}`, {
      method: 'PUT', body: audio, headers: { 'content-length': String(audio.byteLength), authorization: `Bearer ${token}`, 'x-named-by': eventId }
    }), deps);
    expect((await named('ev-other')).status).toBe(403);
    expect(bucket.objects.size).toBe(0);
    expect((await named('ev-names-it')).status).toBe(200);
    expect((await named('ev-names-it')).status).toBe(200);
    expect(bucket.objects.get(key)).toEqual(audio);
    expect(asked).toEqual([`${key} viewer ev-other`, `${key} viewer ev-names-it`, `${key} viewer ev-names-it`]);
    // A writer is let in by blob_access and never asked; a header with no event, or one too long, asks nothing.
    expect((await named('ev-other', 'tok-lead')).status).toBe(200);
    expect((await named('x'.repeat(257))).status).toBe(403);
    expect((await put(deps, key, audio, 'tok-viewer')).status).toBe(403);
    expect(asked).toHaveLength(3);
  });

  it('the service key may upload anywhere (imports, the copy from Supabase)', async () => {
    const { deps, bucket } = world();
    expect((await put(deps, `org2/L9/${hash}.wav`, audio, SERVICE)).status).toBe(200);
    expect(bucket.objects.has(`org2/L9/${hash}.wav`)).toBe(true);
  });

  it('refuses a file over the cap, or one sent without its length', async () => {
    const { deps } = world();
    const big = new Request(`${ORIGIN}/api/blobs/${key}`, { method: 'PUT', headers: { authorization: 'Bearer tok-lead', 'content-length': String(MAX_BYTES + 1) } });
    expect((await handleBlobs(big, deps)).status).toBe(413);
    const unsized = new Request(`${ORIGIN}/api/blobs/${key}`, { method: 'PUT', headers: { authorization: 'Bearer tok-lead' } });
    expect((await handleBlobs(unsized, deps)).status).toBe(411);
  });

  it('answers 502 when stored but not confirmed, so the phone sends it again', async () => {
    const { deps } = world();
    deps.record = async () => { throw new Error('database down'); };
    expect((await put(deps, key, audio, 'tok-lead')).status).toBe(502);
  });

  it('refuses names that are not a hash and a known format', async () => {
    const { deps } = world();
    expect((await put(deps, 'org1/L1/deadbeef.wav', audio, 'tok-lead')).status).toBe(404);
    expect((await put(deps, `org1/L1/${hash}.exe`, audio, 'tok-lead')).status).toBe(404);
    expect((await put(deps, `org1/../${hash}.wav`, audio, 'tok-lead')).status).toBe(404);
    expect(parseKey(`org1/_org/${hash}.jpg`)).toEqual({ key: `org1/_org/${hash}.jpg`, orgId: 'org1', streamId: '_org', hash, ext: 'jpg' });
  });
});

describe('blob reads', () => {
  it('a reader gets a link that serves the file, ranges included', async () => {
    // Why: players stream with Range requests and cannot send a token.
    const { deps } = world();
    await put(deps, key, audio, 'tok-lead');
    const { url } = await linkFor(deps, key, 'tok-viewer');
    expect(url.startsWith(`${ORIGIN}/api/blobs/${key}?expires=`)).toBe(true);

    const whole = await handleBlobs(new Request(url), deps);
    expect(whole.status).toBe(200);
    expect(whole.headers.get('content-type')).toBe('audio/wav');
    // Never sniffed into a type a browser would run.
    expect(whole.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(audio);

    const part = await handleBlobs(new Request(url, { headers: { range: 'bytes=4-7' } }), deps);
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 4-7/${audio.byteLength}`);
    expect(await part.text()).toBe('....');

    const past = await handleBlobs(new Request(url, { headers: { range: `bytes=${audio.byteLength}-` } }), deps);
    expect(past.status).toBe(416);
  });

  it('a reader gets the file itself with their own token, in one request, which no browser keeps', async () => {
    const w = world();
    await put(w.deps, key, audio, 'tok-lead');
    const get = (token?: string, range?: string) => handleBlobs(new Request(`${ORIGIN}/api/blobs/${key}`, { headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(range ? { range } : {}) } }), w.deps);
    const whole = await get('tok-viewer');
    expect(whole.status).toBe(200);
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(audio);
    // Kept by the browser under its address, it would answer whoever signs in there next, without asking.
    expect(whole.headers.get('cache-control')).toBe('private, no-store');
    expect((await get('tok-viewer', 'bytes=0-3')).status).toBe(206);
    expect((await get()).status).toBe(401);
    expect((await get('tok-stranger')).status).toBe(401);
    w.deps.mayUse = async () => false;
    expect((await get('tok-viewer')).status).toBe(403);
  });

  it('a link expires, and cannot be moved to another file', async () => {
    let now = 1_800_000_000_000;
    const { deps } = world({ now: () => now });
    await put(deps, key, audio, 'tok-lead');
    const { url } = await linkFor(deps, key);
    const other = sha(new TextEncoder().encode('other'));
    expect((await handleBlobs(new Request(url.replace(hash, other)), deps)).status).toBe(403);
    expect((await handleBlobs(new Request(url.replace(/sig=[0-9a-f]+/, `sig=${'0'.repeat(64)}`)), deps)).status).toBe(403);
    now += URL_TTL_MS + 1;
    expect((await handleBlobs(new Request(url), deps)).status).toBe(403);
  });

  it('no link for whoever may not read the stream', async () => {
    const { deps } = world();
    const res = await handleBlobs(new Request(`${ORIGIN}/api/blob-urls/org2/L9/${hash}.wav`, { headers: { authorization: 'Bearer tok-lead' } }), deps);
    expect(res.status).toBe(403);
    expect((await handleBlobs(new Request(`${ORIGIN}/api/blob-urls/${key}`), deps)).status).toBe(401);
  });

  it('a file not stored is a 404 through a valid link', async () => {
    const { deps } = world();
    const { url } = await linkFor(deps, key);
    expect((await handleBlobs(new Request(url), deps)).status).toBe(404);
  });

  it('a range is resolved against the size', () => {
    expect(resolveRange('bytes=0-', 10)).toEqual({ offset: 0, length: 10 });
    expect(resolveRange('bytes=-3', 10)).toEqual({ offset: 7, length: 3 });
    expect(resolveRange('bytes=5-100', 10)).toEqual({ offset: 5, length: 5 });
    expect(resolveRange('bytes=10-', 10)).toBe('unsatisfiable');
    expect(resolveRange('bytes=0-1,4-5', 10)).toBeNull();
    expect(resolveRange(null, 10)).toBeNull();
  });
});

describe('guide files LangQuest keeps (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md)', () => {
  const map = new TextEncoder().encode('a FIA map, as JPEG bytes');
  const h = sha(map);
  const mine = `org1/_org/${h}.jpg`;
  const theirs = `langquest/_org/${h}.jpg`;
  // tok-lead is a member of org1, so may read anything under org1; LangQuest's copy only when a
  // document org1 may read names the hash (`namesIt`), as _library_media_readable answers.
  function library(namesIt: boolean) {
    const { bucket, deps } = world();
    const asked: string[] = [];
    deps.mayUse = async (k, profileId, write) => {
      asked.push(k);
      if (write || profileId !== 'lead') return false;
      return k.startsWith('org1/') || (k === theirs && namesIt);
    };
    return { bucket, deps, asked };
  }

  it("a link for a guide file not kept under the organization asked serves LangQuest's copy", async () => {
    // Why: a phone asks for a followed guide's file under its own organization (guideFileFetch.ts).
    const { deps } = library(true);
    await put(deps, theirs, map, SERVICE);
    const { url } = await linkFor(deps, mine);
    expect(url.startsWith(`${ORIGIN}/api/blobs/${theirs}?expires=`)).toBe(true);
    expect(new Uint8Array(await (await handleBlobs(new Request(url), deps)).arrayBuffer())).toEqual(map);
    const direct = await handleBlobs(new Request(`${ORIGIN}/api/blobs/${mine}`, { headers: { authorization: 'Bearer tok-lead' } }), deps);
    expect(direct.status).toBe(200);
    expect(new Uint8Array(await direct.arrayBuffer())).toEqual(map);
  });

  it("membership of the organization asked never opens LangQuest's files: only a document naming the hash does", async () => {
    const { deps } = library(false);
    await put(deps, theirs, map, SERVICE);
    const { url } = await linkFor(deps, mine);
    expect(url.startsWith(`${ORIGIN}/api/blobs/${mine}?expires=`)).toBe(true);
    expect((await handleBlobs(new Request(url), deps)).status).toBe(404);
    const direct = await handleBlobs(new Request(`${ORIGIN}/api/blobs/${mine}`, { headers: { authorization: 'Bearer tok-lead' } }), deps);
    expect(direct.status).toBe(404);
  });

  it("the organization's own copy comes first, and LangQuest's is never asked about", async () => {
    const { deps, asked } = library(true);
    await put(deps, mine, map, SERVICE);
    await put(deps, theirs, map, SERVICE);
    const { url } = await linkFor(deps, mine);
    expect(url.startsWith(`${ORIGIN}/api/blobs/${mine}?expires=`)).toBe(true);
    expect(asked).not.toContain(theirs);
  });

  it('asks its questions two at a time, so a guide file takes two steps and not four', async () => {
    const { bucket, deps } = library(true);
    await put(deps, theirs, map, SERVICE);
    // What was asked while the one before it was still waiting is the same step.
    const steps: string[][] = [];
    let waiting = 0;
    const asks = <A extends [string, ...unknown[]], T>(what: string, ask: (...args: A) => Promise<T>) => async (...args: A): Promise<T> => {
      if (waiting === 0) steps.push([]);
      steps.at(-1)!.push(`${what} ${args[0] === mine ? 'mine' : 'theirs'}`);
      waiting += 1;
      await new Promise((r) => setTimeout(r, 5));
      waiting -= 1;
      return ask(...args);
    };
    deps.mayUse = asks('may', deps.mayUse);
    bucket.head = asks('head', bucket.head.bind(bucket));
    await linkFor(deps, mine);
    expect(steps).toEqual([['may mine', 'head mine'], ['head theirs', 'may theirs']]);
  });

  it('a file neither keeps is read where its publisher stored it, once the database says the person may', async () => {
    // Why: an organization puts its own pictures in a guide (the guide editor, the API), and others follow the guide.
    const { deps } = library(false);
    const publisher = `org7/_org/${h}.jpg`;
    await put(deps, publisher, map, SERVICE);
    const asked: string[] = [];
    let home: string | null = null;
    deps.homeOf = async (k, profileId) => { asked.push(`${k} ${profileId}`); return home; };
    expect((await handleBlobs(new Request((await linkFor(deps, mine)).url), deps)).status).toBe(404);
    home = 'org7';
    const { url } = await linkFor(deps, mine);
    expect(url.startsWith(`${ORIGIN}/api/blobs/${publisher}?expires=`)).toBe(true);
    expect(new Uint8Array(await (await handleBlobs(new Request(url), deps)).arrayBuffer())).toEqual(map);
    expect(asked).toEqual([`${mine} lead`, `${mine} lead`]);
    // The database not answering leaves the file not found, never an error.
    deps.homeOf = async () => { throw new Error('down'); };
    expect((await handleBlobs(new Request((await linkFor(deps, mine)).url), deps)).status).toBe(404);
  });

  it('only guide files, and never for the service: the reconciler sees what is stored under each name', async () => {
    const { deps } = library(true);
    await put(deps, theirs, map, SERVICE);
    const service = await handleBlobs(new Request(`${ORIGIN}/api/blobs/${mine}`, { headers: { authorization: `Bearer ${SERVICE}` } }), deps);
    expect(service.status).toBe(404);
    // A recording in a language stream is not looked for under LangQuest.
    await put(deps, `langquest/L1/${hash}.wav`, audio, SERVICE);
    const { url } = await linkFor(deps, key);
    expect(url.startsWith(`${ORIGIN}/api/blobs/${key}?expires=`)).toBe(true);
  });
});

describe('the service paths (the reconciler, the copy from Supabase)', () => {
  it('lists, reads and removes with the service key, and nobody else may', async () => {
    const { deps } = world();
    const files = ['a', 'b', 'c'].map((t) => new TextEncoder().encode(t));
    for (const f of files) await put(deps, `org1/L1/${sha(f)}.wav`, f, 'tok-lead');

    const service = { authorization: `Bearer ${SERVICE}` };
    const keys: string[] = [];
    let cursor: string | null = null;
    do {
      const res: Response = await handleBlobs(new Request(`${ORIGIN}/api/blobs?prefix=org1/L1/${cursor ? `&cursor=${cursor}` : ''}`, { headers: service }), deps);
      const page = (await res.json()) as { objects: { key: string; size: number }[]; cursor: string | null };
      keys.push(...page.objects.map((o) => o.key));
      cursor = page.cursor;
    } while (cursor);
    expect(keys).toHaveLength(3);

    const first = keys[0]!;
    expect((await handleBlobs(new Request(`${ORIGIN}/api/blobs/${first}`, { headers: service }), deps)).status).toBe(200);
    expect((await handleBlobs(new Request(`${ORIGIN}/api/blobs?prefix=org1/`, { headers: { authorization: 'Bearer tok-lead' } }), deps)).status).toBe(403);
    expect((await handleBlobs(new Request(`${ORIGIN}/api/blobs/${first}`, { method: 'DELETE', headers: { authorization: 'Bearer tok-lead' } }), deps)).status).toBe(403);
    expect((await handleBlobs(new Request(`${ORIGIN}/api/blobs/${first}`, { method: 'DELETE', headers: service }), deps)).status).toBe(204);
    expect((await handleBlobs(new Request(`${ORIGIN}/api/blobs/${first}`, { headers: service }), deps)).status).toBe(404);
  });
});

describe('through the API router', () => {
  it('routes /api/blobs and /api/blob-urls, and lets a local web app PUT', async () => {
    const { deps } = world();
    const api = { profileOf: deps.profileOf, orgsOf: async () => [], reports: async () => null, blobs: deps };
    const res = await handleApi(new Request(`${ORIGIN}/api/blobs/${key}`, {
      method: 'PUT', body: audio, headers: { authorization: 'Bearer tok-lead', 'content-length': String(audio.byteLength), origin: 'http://localhost:8091' }
    }), api);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:8091');
    const pre = await handleApi(new Request(`${ORIGIN}/api/blobs/${key}`, { method: 'OPTIONS', headers: { origin: 'http://localhost:8091' } }), api);
    expect(pre.headers.get('access-control-allow-methods')).toContain('PUT');
    expect((await handleApi(new Request(`${ORIGIN}/api/blob-urls/${key}`, { headers: { authorization: 'Bearer tok-lead' } }), api)).status).toBe(200);
    expect((await handleApi(new Request(`${ORIGIN}/api/blobs/${key}`), { profileOf: deps.profileOf, orgsOf: async () => [], reports: async () => null })).status).toBe(503);
  });
});

describe('blob reads by a Global Viewer', () => {
  it('ask with the session level the token carries (decisions.md 158)', async () => {
    // Why: a Global Viewer reads only on an aal2 session; the Worker asks
    // blob_access with the service role, so it must say the token's level.
    const { deps, bucket } = world();
    bucket.objects.set(key, audio);
    const levels: Record<string, string> = { 'tok-gv-1': 'aal1', 'tok-gv-2': 'aal2' };
    const viewing: BlobDeps = {
      ...deps,
      identityOf: async (t) => (levels[t] ? { profileId: 'gv', aal: levels[t] } : null),
      mayUse: async (_k, profileId, write, aal) => profileId === 'gv' && !write && aal === 'aal2'
    };
    const status = async (token: string) =>
      (await handleBlobs(new Request(`${ORIGIN}/api/blob-urls/${key}`, { headers: { authorization: `Bearer ${token}` } }), viewing)).status;
    expect(await status('tok-gv-1')).toBe(403);
    expect(await status('tok-gv-2')).toBe(200);
  });
});
