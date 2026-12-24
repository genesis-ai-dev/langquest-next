/**
 * The app's side of the Worker's file routes (apps/web/worker/blobs.ts,
 * decisions.md 69): the method, address and token each platform sends.
 * The Worker answers anything but PUT with 405, which the uploader takes
 * as a refusal, so a wrong method silently strands every recording.
 */
const env = vi.hoisted(() => ({
  platform: { OS: 'web' as string },
  /** The session supabase-js answers (null: none), and whether a sign-in is still saved. */
  token: 'tok' as string | null,
  saved: false,
  uploads: [] as { url: string; options: Record<string, unknown> }[],
  downloads: [] as { url: string; options: Record<string, unknown> | undefined }[],
  tallied: [] as { dir: string; where: Record<string, string>; failed: boolean }[],
  /** The phone's cache: each file's path and bytes. */
  disk: new Map<string, Uint8Array>()
}));

vi.mock('react-native', () => ({ Platform: env.platform }));
vi.mock('../src/server/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: env.token ? { access_token: env.token } : null }, error: null }) } },
  hasSavedSignIn: async () => env.saved
}));
vi.mock('expo-file-system', () => {
  // Kept before any test takes the clock over.
  const later = setTimeout;
  class Directory {
    readonly uri: string;
    constructor(parent: { uri: string } | string, name: string) { this.uri = `${typeof parent === 'string' ? parent : parent.uri}/${name}`; }
    get exists() { return true; }
    create() {}
    list() { return [...env.disk.keys()].filter((k) => k.startsWith(`${this.uri}/`)).map((k) => new File(this, k.slice(this.uri.length + 1))); }
  }
  class File {
    readonly uri: string;
    readonly name: string;
    constructor(dir: { uri: string }, name: string) { this.uri = `${dir.uri}/${name}`; this.name = name; }
    get exists() { return env.disk.has(this.uri); }
    get size() { return env.disk.get(this.uri)?.byteLength ?? 0; }
    get lastModified() { return 0; }
    delete() { env.disk.delete(this.uri); }
    /** As the library's: the file moves on another thread, some time after this answers. */
    async move(dest: File) { await new Promise((done) => { later(done, 50); }); this.moveSync(dest); }
    moveSync(to: File) { env.disk.set(to.uri, env.disk.get(this.uri)!); env.disk.delete(this.uri); }
    async bytes() { return env.disk.get(this.uri)!; }
    static async downloadFileAsync(url: string, to: File | undefined, options?: Record<string, unknown>) {
      env.downloads.push({ url, options });
      if (to instanceof File) env.disk.set(to.uri, new Uint8Array([1, 2, 3, 4]));
    }
  }
  return { Directory, File, Paths: { cache: 'file:///cache' }, UploadType: { BINARY_CONTENT: 0 } };
});
// The diagnostics recorder, with its tally seen here: what streamed play counts.
vi.mock('../src/diagnostics/diagnostics', () => ({
  timedTransfer: async (dir: string, where: Record<string, string>, run: (t: object) => Promise<unknown>) => {
    try { const r = await run({}); env.tallied.push({ dir, where, failed: false }); return r; }
    catch (e) { env.tallied.push({ dir, where, failed: true }); throw e; }
  }
}));
vi.mock('../src/storage/storedFile', () => ({
  mimeOf: () => 'audio/wav',
  hashOf: async () => 'h'.repeat(64)
}));

import { classifyTransferFailure } from '@langquest-next/sync';
import { errorCode } from '../src/diagnostics/errorCode';
import { ANSWER_WITHIN_MS } from '../src/server/sessionSafeFetch';

const HASH = 'a'.repeat(64);
const ref = { hash: HASH, format: 'wav' as const };
const store = {
  rechecks: 0,
  exists: true,
  readBytes: async (): Promise<Uint8Array | null> => new Uint8Array([1, 2, 3]),
  recheck() { this.rechecks++; },
  fileFor: () => ({
    exists: store.exists,
    upload: async (url: string, options: Record<string, unknown>) => { env.uploads.push({ url, options }); return { status: 200, body: '{}' }; }
  })
};

async function load(os: string) {
  env.platform.OS = os;
  vi.resetModules();
  return import('../src/server/blobTransport');
}

describe('blob transport', () => {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  beforeEach(() => {
    calls.length = 0;
    env.uploads.length = 0;
    env.downloads.length = 0;
    env.tallied.length = 0;
    env.disk.clear();
    env.token = 'tok';
    env.saved = false;
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://next.example/');
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('/api/blob-urls/')) return new Response(JSON.stringify({ path: `/api/blobs/o/L1/${HASH}.wav?expires=1&sig=s`, expiresAt: 1 }));
      return new Response('{}');
    });
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('the web uploads with PUT to the Worker, with the person\'s token', async () => {
    const { uploadBlob } = await load('web');
    await uploadBlob('o', 'L1', ref, store as never);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://next.example/api/blobs/o/L1/${HASH}.wav`);
    expect(calls[0]!.init?.method).toBe('PUT');
    expect((calls[0]!.init?.headers as Record<string, string>)['Authorization']).toBe('Bearer tok');
  });

  it('a phone uploads the file natively with PUT to the same address', async () => {
    const { uploadBlob } = await load('ios');
    await uploadBlob('o', 'L1', ref, store as never);
    expect(env.uploads).toHaveLength(1);
    expect(env.uploads[0]!.url).toBe(`https://next.example/api/blobs/o/L1/${HASH}.wav`);
    expect(env.uploads[0]!.options['httpMethod']).toBe('PUT');
  });

  it('a recording gone from the disk is not sent, and the store looks for others gone with it (decisions.md 92)', async () => {
    const { uploadBlob } = await load('ios');
    store.exists = false;
    store.rechecks = 0;
    try {
      await expect(uploadBlob('o', 'L1', ref, store as never)).rejects.toThrow(/gone from this device/);
    } finally {
      store.exists = true;
    }
    expect(env.uploads).toHaveLength(0);
    expect(store.rechecks).toBe(1);
    const web = await load('web');
    const readBytes = store.readBytes;
    store.readBytes = async () => null;
    try {
      await expect(web.uploadBlob('o', 'L1', ref, store as never)).rejects.toThrow(/no bytes/);
    } finally {
      store.readBytes = readBytes;
    }
    expect(store.rechecks).toBe(2);
  });

  it.each(['ios', 'web'])('a download is one request to the Worker, with the person\'s token (%s)', async (os) => {
    // Why: it asked for a link first, a second trip to the server for every file of a language.
    const { downloadBlob } = await load(os);
    const kept: string[] = [];
    const staged = { exists: false, delete: () => {}, bytes: async () => new Uint8Array([1]) };
    const into = { stagingFor: () => staged, commitStaged: () => { kept.push('disk'); }, putVerified: async () => { kept.push('web'); } };
    await downloadBlob('o', 'L1', { hash: 'h'.repeat(64), format: 'wav' }, into as never);
    const asked = os === 'web' ? calls.map((c) => ({ url: c.url, options: c.init })) : env.downloads;
    expect(asked.map((d) => d.url)).toEqual([`https://next.example/api/blobs/o/L1/${'h'.repeat(64)}.wav`]);
    expect((asked[0]!.options as { headers: Record<string, string> }).headers['Authorization']).toBe('Bearer tok');
    expect(calls).toHaveLength(os === 'web' ? 1 : 0);
    expect(kept).toEqual([os === 'web' ? 'web' : 'disk']);
  });

  it('a read link is the Worker\'s signed path on the Worker\'s address', async () => {
    const { streamUrl } = await load('ios');
    expect(await streamUrl('o', 'L1', ref)).toBe(`https://next.example/api/blobs/o/L1/${HASH}.wav?expires=1&sig=s`);
    expect(calls[0]!.url).toBe(`https://next.example/api/blob-urls/o/L1/${HASH}.wav`);
  });

  it('a link to play from is tallied as a stream transfer of its language; a download\'s own link is not', async () => {
    const { streamUrl, downloadBlob } = await load('web');
    await streamUrl('o', 'L1', ref);
    expect(env.tallied).toEqual([{ dir: 'down', where: { orgId: 'o', streamId: 'L1', src: 'stream' }, failed: false }]);
    vi.stubGlobal('fetch', async () => new Response('no', { status: 403 }));
    await expect(streamUrl('o', 'L1', ref)).rejects.toThrow(/\(403\)/);
    expect(env.tallied[1]).toEqual({ dir: 'down', where: { orgId: 'o', streamId: 'L1', src: 'stream' }, failed: true });
    await expect(downloadBlob('o', 'L1', ref, store as never)).rejects.toThrow();
    expect(env.tallied).toHaveLength(2);
  });

  // Why (LAN-323): given a link, an iPhone's player read a streamed part in four requests one
  // after another, and streamed parts waited 5 and 7 seconds for sound.
  it('an iPhone fetches a streamed part whole in one request, keeps it in the cache and asks again for none', async () => {
    const { wholeFileUri } = await load('ios');
    const good = { hash: 'h'.repeat(64), format: 'wav' as const };
    const [a, b] = await Promise.all([wholeFileUri('o', 'L1', good), wholeFileUri('o', 'L1', good)]);
    expect(a).toBe(`file:///cache/heard/${good.hash}.wav`);
    expect(b).toBe(a);
    expect(env.downloads).toEqual([{ url: `https://next.example/api/blobs/o/L1/${good.hash}.wav`, options: { headers: { Authorization: 'Bearer tok' } } }]);
    expect(calls).toEqual([]);
    expect(env.tallied).toEqual([{ dir: 'down', where: { orgId: 'o', streamId: 'L1', src: 'stream' }, failed: false }]);
    expect([...env.disk.keys()]).toEqual([a]);
    expect(await wholeFileUri('o', 'L1', good)).toBe(a);
    expect(env.downloads).toHaveLength(1);
  });

  it('a whole file whose bytes are not what its name says is not kept', async () => {
    const { wholeFileUri } = await load('ios');
    await expect(wholeFileUri('o', 'L1', ref)).rejects.toThrow(/hash mismatch/);
    expect(env.disk.size).toBe(0);
    expect(env.tallied).toEqual([{ dir: 'down', where: { orgId: 'o', streamId: 'L1', src: 'stream' }, failed: true }]);
  });

  it('the web keeps no whole file: it plays from the link', async () => {
    const { wholeFileUri } = await load('web');
    expect(await wholeFileUri('o', 'L1', ref)).toBe(`https://next.example/api/blobs/o/L1/${HASH}.wav?expires=1&sig=s`);
    expect(env.downloads).toEqual([]);
  });

  // Why: while renewing failed (offline, Supabase Auth busy) an expired token made every transfer
  // fail as "Not signed in.", which the transfer tally files as a refused sign-in (401/403), so
  // support went looking at sign-in for what was a phone with no connection.
  it('while a saved sign-in waits to renew, a transfer fails as offline, not as signed out', async () => {
    const { uploadBlob, streamUrl } = await load('web');
    env.token = null;
    env.saved = true;
    const waiting = await uploadBlob('o', 'L1', ref, store as never).catch((e: unknown) => e);
    expect(waiting).toBeInstanceOf(TypeError);
    expect(classifyTransferFailure(waiting)).toBe('offline');
    expect(errorCode(waiting)).toBe('unrenewed');
    expect(calls).toHaveLength(0);
    await expect(streamUrl('o', 'L1', ref)).rejects.toBeInstanceOf(TypeError);
    // No sign-in saved at all: signed out, as before.
    env.saved = false;
    const out = await uploadBlob('o', 'L1', ref, store as never).catch((e: unknown) => e);
    expect(classifyTransferFailure(out)).toBe('auth');
  });

  // Why: the web's download had no time limit, so one on a dead connection waited for ever and was never tallied.
  it('a web download that gets no answer fails as a lost network does, in time, and a big file has its time', async () => {
    const { downloadBlob } = await load('web');
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
        // The file's answer never comes; the stop is the only way out.
        return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
      });
      const silent = downloadBlob('o', 'L1', ref, store as never).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS + 1);
      const failed = await silent;
      expect(classifyTransferFailure(failed)).toBe('offline');

      // A 4 MB file whose body comes slowly is given the time its length needs, not two minutes.
      let release: (bytes: Uint8Array) => void = () => {};
      vi.stubGlobal('fetch', () => {
        const body = new Promise<Uint8Array>((resolve) => { release = resolve; });
        const res = new Response(null, { status: 200, headers: { 'content-length': String(4 * 1024 * 1024) } });
        Object.defineProperty(res, 'arrayBuffer', { configurable: true, value: async () => (await body).buffer });
        return Promise.resolve(res);
      });
      const slow = downloadBlob('o', 'L1', ref, { putVerified: async () => undefined } as never).then(() => 'done', (e: unknown) => e);
      await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS * 2);
      release(new Uint8Array([1]));
      await vi.advanceTimersByTimeAsync(0);
      // It came whole in time; its hash is the test's stand-in, so it is refused for that, not for time.
      expect(String(await slow)).toMatch(/hash mismatch/);
    } finally {
      vi.useRealTimers();
    }
  });

  // Why: a refused answer's body was never read, so its limit fired 2 minutes later and the
  // request was counted as one that got no answer.
  it('a refused web download or link leaves no request waiting, so none is counted as one that got no answer', async () => {
    const { downloadBlob, streamUrl } = await load('web');
    const { listenToStops } = await import('../src/server/sessionSafeFetch');
    const stops: string[] = [];
    const unlisten = listenToStops((why) => stops.push(why));
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', async () => new Response('{"error":"Not stored."}', { status: 404 }));
      await expect(downloadBlob('o', 'L1', ref, store as never)).rejects.toThrow('Download failed (404)');
      await expect(streamUrl('o', 'L1', ref)).rejects.toThrow('No link to the file (404)');
      await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS + 1);
      expect(stops).toEqual([]);
    } finally {
      unlisten();
      vi.useRealTimers();
    }
  });

  it('a refusal is a refusal, and a server fault is worth retrying', async () => {
    const { UploadError } = await load('web');
    expect(new UploadError(405, '').refused).toBe(true);
    expect(new UploadError(422, '').refused).toBe(true);
    expect(new UploadError(502, '').refused).toBe(false);
  });
});
