import { afterEach } from 'vitest';
import { emptyLanguageState, type OrgState, type SourceBookDoc, type SourceDoc } from '@langquest-next/core';
import { handleApi, type ApiDeps } from '../../web/worker/api';
import { BibleBrainClient } from '../src/sources/bibleBrain';

/**
 * Keeping a source's chapter on the phone (src/sources/offline.ts download
 * and purgeFileset): a file earns its place in the store only by hashing to
 * what is expected; a withdrawn fileset's files go. Faked: the platform,
 * the file system, the blob store and AsyncStorage.
 */
const fake = vi.hoisted(() => {
  const state = {
    platform: 'ios',
    storage: new Map<string, string>(),
    /** What a download puts in the staged file, by URL. */
    served: new Map<string, string>(),
    /** URLs whose download stops coming, as Android's file download says when its 10 seconds pass. */
    dropped: new Set<string>(),
    /** URLs whose download fails with this error. */
    failWith: new Map<string, Error>(),
    /** What the pass noted as expected failures: where, and the code counted. */
    noted: [] as { where: string; code?: string }[],
    staged: new Map<string, { content: string; deleted: boolean; movedTo?: string }>(),
    events: [] as string[],
    /** Library documents the server sends, and those this phone holds; `away`: the server cannot be asked. */
    docs: new Map<string, unknown>(),
    held: new Map<string, unknown>(),
    away: false,
    /** The Bible Brain service this build names, or null where it names none. */
    bibleBrain: null as object | null
  };
  return state;
});

vi.mock('react-native', () => ({ Platform: { get OS() { return fake.platform; } } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => fake.storage.get(k) ?? null,
    setItem: async (k: string, v: string) => { fake.storage.set(k, v); },
    removeItem: async (k: string) => { fake.storage.delete(k); },
    getAllKeys: async () => [...fake.storage.keys()]
  }
}));
vi.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `id${++n}` };
});
vi.mock('expo-file-system', () => {
  // Kept before any test takes the clock over.
  const later = setTimeout;
  class File {
    readonly name: string;
    constructor(_dir: unknown, name: string) { this.name = name; }
    static async downloadFileAsync(url: string, f: File) {
      if (fake.dropped.has(url)) throw new Error('java.net.SocketTimeoutException: timeout');
      const failure = fake.failWith.get(url);
      if (failure) throw failure;
      const content = fake.served.get(url);
      if (content === undefined) throw new Error(`no such file ${url}`);
      fake.staged.set(f.name, { content, deleted: false });
    }
    async bytes() { return new TextEncoder().encode(fake.staged.get(this.name)!.content); }
    delete() { fake.staged.get(this.name)!.deleted = true; }
    /** As the library's: the file moves on another thread, some time after this answers. */
    async move(dest: { name: string }) { await new Promise((done) => { later(done, 50); }); this.moveSync(dest); }
    moveSync(dest: { name: string }) { fake.staged.get(this.name)!.movedTo = dest.name; }
  }
  return { File, Paths: { cache: 'cache' } };
});
vi.mock('../src/sync/blobs', () => ({
  BlobStore: { hashOf: async (bytes: Uint8Array) => `h:${new TextDecoder().decode(bytes)}` },
  getBlobStore: async () => null
}));
vi.mock('../src/library/docStore', () => ({
  loadDocs: async (_org: string, hashes: string[]) => {
    if (fake.away) throw new Error('offline');
    return new Map(hashes.filter((h) => fake.docs.has(h)).map((h) => [h, fake.docs.get(h)]));
  },
  heldDoc: async (h: string) => fake.held.get(h) ?? null
}));
vi.mock('../src/diagnostics/report', () => ({
  noteExpected: (where: string, _e: unknown, code?: string) => { fake.noted.push({ where, code }); }
}));
vi.mock('../src/diagnostics/diagnostics', () => ({
  diagnostics: { record: () => undefined, audio: () => undefined, expected: () => undefined },
  flushDiagnostics: async () => undefined,
  timedTransfer: (_dir: unknown, _where: unknown, run: (t: object) => unknown) => run({})
}));
vi.mock('../src/recording/recorderState', () => ({ isRecording: () => false }));
// The app's own client, loaded once: every test's modules then share one BibleError.
vi.mock('../src/sources/bibleBrain', async (original) => original());
vi.mock('../src/sources/store', () => ({
  get bibleBrain() { return fake.bibleBrain; },
  // Bible Brain's text kept on the phone, which the pass counts as each passage's Bible text: none here.
  listeners: new Set(), loadKeptIndex: async () => {}, textKept: () => false
}));
vi.mock('../src/reports/reportsServer', () => ({ reportsServer: { baseUrl: '', token: async () => 'tok' } }));

interface FakeStore {
  present: Map<string, number>;
  removed: { hash: string; format: string }[];
  fileFor(ref: { hash: string }): { name: string; exists: boolean };
  markPresent(hash: string, bytes: number): void;
  putVerified(ref: { hash: string }, bytes: Uint8Array): Promise<void>;
  remove(refs: { hash: string; format: string }[]): void;
  has(hash: string): boolean;
  /** Room above what recording keeps: null on a device that cannot say. */
  roomBytes(): number | null;
}

function fakeStore(over: { destExists?: boolean; room?: number | null } = {}): FakeStore {
  const store: FakeStore = {
    present: new Map(),
    removed: [],
    fileFor: (ref) => ({ name: `store/${ref.hash}`, exists: over.destExists ?? false }),
    markPresent: (hash, bytes) => { store.present.set(hash, bytes); },
    putVerified: async (ref, bytes) => { store.present.set(ref.hash, bytes.byteLength); },
    remove: (refs) => { store.removed.push(...refs); },
    has: (hash) => store.present.has(hash),
    roomBytes: () => over.room ?? null
  };
  return store;
}

async function offline() {
  vi.resetModules();
  return import('../src/sources/offline');
}

const index = () => JSON.parse(fake.storage.get('source-audio:index') ?? '{}') as Record<string, { hash: string; bytes: number; format?: string; fileset?: string }>;

beforeEach(() => {
  fake.platform = 'ios';
  fake.storage.clear();
  fake.served.clear();
  fake.dropped.clear();
  fake.failWith.clear();
  fake.noted.length = 0;
  fake.staged.clear();
  fake.docs.clear();
  fake.held.clear();
  fake.away = false;
  fake.bibleBrain = null;
});
afterEach(() => vi.unstubAllGlobals());

describe('download on a phone', () => {
  it('a file that hashes to what was expected is moved into the store and entered in the index', async () => {
    const { download, ensureIndex, keptAudio } = await offline();
    const store = fakeStore();
    fake.served.set('https://x/a.mp3', 'abc');
    await download(store as never, 'lib:h:abc', 'https://x/a.mp3', { expectHash: 'h:abc', format: 'mp3' });
    expect([...fake.staged.values()]).toEqual([{ content: 'abc', deleted: false, movedTo: 'store/h:abc' }]);
    expect(store.present.get('h:abc')).toBe(3);
    expect(index()['lib:h:abc']).toMatchObject({ hash: 'h:abc', bytes: 3, format: 'mp3' });
    await ensureIndex();
    expect(keptAudio(store as never, 'lib:h:abc')).toEqual({ hash: 'h:abc', format: 'mp3' });
    expect(keptAudio(store as never, 'lib:other')).toBeNull();
    expect(keptAudio(null, 'lib:h:abc')).toBeNull();
  });

  it('a file whose bytes hash to something else is deleted, never stored or indexed, and the download fails', async () => {
    const { download } = await offline();
    const store = fakeStore();
    fake.served.set('https://x/a.mp3', 'tampered');
    await expect(download(store as never, 'lib:h:abc', 'https://x/a.mp3', { expectHash: 'h:abc' })).rejects.toThrow('hash mismatch for lib:h:abc');
    expect([...fake.staged.values()]).toEqual([{ content: 'tampered', deleted: true }]);
    expect(store.present.size).toBe(0);
    expect(index()).toEqual({});
  });

  it('with no expected hash (Bible Brain) the file is kept under the hash it has, remembering its fileset', async () => {
    const { download } = await offline();
    const store = fakeStore();
    fake.served.set('https://x/b', 'xyz');
    await download(store as never, 'bb:F:GEN:1', 'https://x/b', { fileset: 'F' });
    expect(index()['bb:F:GEN:1']).toMatchObject({ hash: 'h:xyz', fileset: 'F', format: 'mp3' });
  });

  it('a file the store already has is not moved over it: the staged copy is dropped', async () => {
    const { download } = await offline();
    const store = fakeStore({ destExists: true });
    fake.served.set('https://x/a', 'abc');
    await download(store as never, 'k', 'https://x/a', {});
    expect([...fake.staged.values()]).toEqual([{ content: 'abc', deleted: true }]);
    expect(index()['k']).toMatchObject({ hash: 'h:abc' });
  });

  it('a failed transfer leaves nothing indexed', async () => {
    const { download } = await offline();
    await expect(download(fakeStore() as never, 'k', 'https://x/missing', {})).rejects.toThrow('no such file');
    expect(index()).toEqual({});
  });

  it('tells screens when a file arrives', async () => {
    const { download, onSourceFiles } = await offline();
    let told = 0;
    const off = onSourceFiles(() => { told += 1; });
    fake.served.set('u', 'abc');
    await download(fakeStore() as never, 'k', 'u', {});
    off();
    await download(fakeStore() as never, 'k2', 'u', {});
    expect(told).toBe(1);
  });
});

describe('download in a browser', () => {
  /** What the page asked the Worker for, with the bearer it sent. */
  const asked: string[] = [];
  const worker = (files: Record<string, string>) => vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    asked.push(`${path} ${(init?.headers as Record<string, string> | undefined)?.authorization ?? '-'}`);
    return path in files ? new Response(files[path]) : new Response('no', { status: 403 });
  });
  beforeEach(() => { asked.length = 0; });

  it('asks the Worker for the library link (the page may not read the source itself, decisions.md 201) and stores the bytes verified', async () => {
    fake.platform = 'web';
    const { download } = await offline();
    const store = fakeStore();
    worker({ '/api/source-audio?url=https%3A%2F%2Fx%2Fok': 'abc' });
    await download(store as never, 'k', 'https://x/ok', { expectHash: 'h:abc' });
    expect(store.present.get('h:abc')).toBe(3);
    expect(asked).toEqual(['/api/source-audio?url=https%3A%2F%2Fx%2Fok Bearer tok']);
    await expect(download(store as never, 'k2', 'https://x/no', {})).rejects.toThrow('Download failed (403)');
    await expect(download(store as never, 'k3', 'https://x/ok', { expectHash: 'h:other' })).rejects.toThrow('hash mismatch for k3');
  });

  it('asks the Worker for a Bible Brain chapter by fileset, book and chapter, never its signed link', async () => {
    fake.platform = 'web';
    const { download } = await offline();
    const store = fakeStore();
    worker({ '/api/bible/file/ENGESVO1DA/GEN/1': 'gen' });
    await download(store as never, 'bb:ENGESVO1DA:GEN:1', 'https://cdn.example/signed.mp3', { fileset: 'ENGESVO1DA', webPath: '/api/bible/file/ENGESVO1DA/GEN/1' });
    expect(index()['bb:ENGESVO1DA:GEN:1']).toMatchObject({ hash: 'h:gen', fileset: 'ENGESVO1DA' });
    expect(asked).toEqual(['/api/bible/file/ENGESVO1DA/GEN/1 Bearer tok']);
  });

  it('a slow chapter that keeps coming finishes, however long the whole file takes (LAN-343)', async () => {
    fake.platform = 'web';
    vi.useFakeTimers();
    try {
      const { download } = await offline();
      const { stopRequestsInFlight } = await import('../src/server/sessionSafeFetch');
      // Five pieces, each 90 seconds after the last: 9 minutes for the file, never 2 minutes without a byte.
      vi.stubGlobal('fetch', async () => {
        let sent = 0;
        return new Response(new ReadableStream<Uint8Array>({
          async pull(c) {
            await new Promise((r) => setTimeout(r, 90_000));
            if (sent++ < 5) c.enqueue(new TextEncoder().encode('ab'));
            else c.close();
          }
        }));
      });
      const store = fakeStore();
      const outcome = download(store as never, 'k', 'https://x/slow', {}).then(() => 'kept', (e: unknown) => e);
      await vi.advanceTimersByTimeAsync(6 * 90_000 + 1000);
      expect(await outcome).toBe('kept');
      expect(store.present.get('h:ababababab')).toBe(10);
      expect(stopRequestsInFlight()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a refused chapter leaves no request waiting, so it is never counted as one that got no answer', async () => {
    fake.platform = 'web';
    const { download } = await offline();
    const { stopRequestsInFlight } = await import('../src/server/sessionSafeFetch');
    worker({});
    await expect(download(fakeStore() as never, 'k', 'https://x/no', {})).rejects.toThrow('Download failed (403)');
    expect(stopRequestsInFlight()).toBe(0);
  });

  it('a phone still downloads from the link itself', async () => {
    const { download } = await offline();
    fake.served.set('https://x/phone', 'p');
    worker({});
    await download(fakeStore() as never, 'k', 'https://x/phone', { webPath: '/api/bible/file/F/GEN/1' });
    expect(asked).toEqual([]);
    expect(index()['k']).toMatchObject({ hash: 'h:p' });
  });
});

describe('purgeFileset', () => {
  it('removes the files of the withdrawn fileset only, and forgets them', async () => {
    const { download, purgeFileset } = await offline();
    const store = fakeStore();
    fake.served.set('u1', 'one');
    fake.served.set('u2', 'two');
    fake.served.set('u3', 'three');
    await download(store as never, 'bb:F:GEN:1', 'u1', { fileset: 'F' });
    await download(store as never, 'bb:F:GEN:2', 'u2', { fileset: 'F' });
    await download(store as never, 'lib:three', 'u3', {});
    expect(await purgeFileset(store as never, 'F')).toBe(2);
    expect(store.removed.map((r) => r.hash).sort()).toEqual(['h:one', 'h:two']);
    expect(Object.keys(index())).toEqual(['lib:three']);
    expect(await purgeFileset(store as never, 'F')).toBe(0);
  });
});

// Each passage's reference audio, worked out and published for its download button (decision amended 2026-11-23).
const origins = vi.hoisted(() => ({ known: new Set<string>(), noted: [] as string[] }));
vi.mock('../src/library/libraryOrigins', () => ({
  noteLibraryFiles: (hashes: readonly string[]) => { origins.noted.push(...hashes); },
  libraryFilesKnown: async (hashes: readonly string[]) => new Set(hashes.filter((h) => origins.known.has(h)))
}));

describe("the pass says what each kept passage's reference audio is", () => {
  const H = (c: string) => c.repeat(64);
  const bookDoc: SourceBookDoc = {
    format: 'sourceBook@1', book: 'GEN', deps: [],
    chapters: [{ chapter: 1, audio: { url: 'https://x/gen1.mp3' } as never }, { chapter: 2, audio: { url: 'https://x/gen2.mp3' } as never }]
  };
  const sourceDoc: SourceDoc = {
    format: 'source@1', name: 'BSB', abbreviation: 'BSB', language: 'eng', versification: H('a'), provider: { kind: 'library' }, offline: 'allowed',
    copyright: {}, books: [{ book: 'GEN', name: 'Genesis', doc: H('b') }], deps: []
  };
  const reg = <T>(value: T) => ({ value, hlc: '1:0:a' });
  const org = {
    state: {
      library: { keep: {
        kind: reg('source'), name: reg('keep'), description: reg(''), copiedFrom: reg(null), subscription: reg(null), pinned: reg(null),
        sharing: reg({ shared: false, subscribable: false }), archived: reg(false), versions: { v1: { eventId: 'v1', hlc: '1:0:a', docHash: H('1') } }
      } } as unknown as OrgState['library'],
      recommendations: { keep: reg(true) } as unknown as OrgState['recommendations']
    }
  };
  const ONE = 'item/GEN.1.1-1.5';
  const BOTH = 'item/GEN.1.6-2.3';
  const language = (store: FakeStore, online: boolean | null = true) => ({
    state: emptyLanguageState(), orgId: 'org1', languageId: 'gen', online,
    blobs: { store, scope: new Set<string>(), keptUnits: new Set([ONE, BOTH]) },
    // The language has counted what it keeps.
    syncStatus: { get: () => ({ keptOffline: new Map() }) }
  });
  const session = { actorId: 'me' };
  const serveAll = () => {
    for (const [h, d] of [[H('1'), sourceDoc], [H('b'), bookDoc]] as const) { fake.docs.set(h, d); fake.held.set(h, d); }
    fake.served.set('https://x/gen1.mp3', 'one');
    fake.served.set('https://x/gen2.mp3', 'two');
  };
  /** One pass while connected. */
  const run = async (store = fakeStore()) => {
    const o = await offline();
    const r = await import('../src/sync/referenceCounts');
    expect(await o.pass(language(store) as never, org as never, session as never)).toBe('done');
    return { o, r, store };
  };

  it('online, it fetches each chapter once and counts it for every passage that wants it', async () => {
    serveAll();
    const { r } = await run();
    expect(r.referenceKnown(ONE)).toBe(true);
    expect(r.referenceCounts(ONE)).toEqual({ here: 1, total: 1, full: 0, unavailable: 0 });
    expect(r.referenceCounts(BOTH)).toEqual({ here: 2, total: 2, full: 0, unavailable: 0 });
    expect(r.referenceComing(BOTH)).toBe(false);
    expect(Object.keys(index()).sort()).toEqual(['url:https://x/gen1.mp3', 'url:https://x/gen2.mp3']);
    // Its Bible text too, counted beside its audio: the book's document, which is the text, read by this pass
    // (docs/decisions/2026-12-16-a-downloads-sheet-counts-by-the-lists-types.md).
    const text = await import('../src/sync/bibleTextCounts');
    expect(text.bibleTextKnown(BOTH)).toBe(true);
    expect(text.bibleTextCounts(BOTH)).toEqual({ here: 1, total: 1, unavailable: 0 });
    expect(text.bibleTextState().wanted.get(ONE)).toEqual([`text:doc:${H('b')}`]);
  });

  // Each kept passage takes along the Bibles its own choice includes (docs/offline-content-plan.md section 2).
  it("a passage whose choice leaves out a Bible's recordings wants none of them, and another passage still wants its own", async () => {
    serveAll();
    fake.storage.set('content-kept:org1/gen', JSON.stringify({ sets: [{ items: { 'bible-audio/keep': false } }], units: { [ONE]: 0 } }));
    const { r } = await run();
    expect(r.referenceCounts(ONE)).toEqual({ here: 0, total: 0, full: 0, unavailable: 0 });
    expect(r.referenceCounts(BOTH)).toEqual({ here: 2, total: 2, full: 0, unavailable: 0 });
  });

  it('the remembered choice speaks for a passage with none of its own, and a type the admins turned off comes for nobody', async () => {
    serveAll();
    fake.storage.set('content-choice:org1/gen', JSON.stringify({ types: { 'bible-audio': false } }));
    const { r } = await run();
    expect(r.referenceCounts(BOTH)).toEqual({ here: 0, total: 0, full: 0, unavailable: 0 });
    expect(index()).toEqual({});
    // The person includes it again, and the organization has turned the type off.
    fake.storage.clear();
    const o = await offline();
    const off = { state: { ...org.state, contentTypes: { 'bible-audio': reg(false) } } };
    await o.pass(language(fakeStore()) as never, off as never, session as never);
    expect(index()).toEqual({});
  });

  // No cap of its own any more (it was 1 GB): only the phone's room holds a download back.
  it('with no room left above what recording keeps, the chapters not here cannot come and say the phone is full', async () => {
    serveAll();
    const { r } = await run(fakeStore({ room: 0 }));
    expect(r.referenceCounts(BOTH)).toEqual({ here: 0, total: 0, full: 2, unavailable: 0 });
    expect(index()).toEqual({});
  });

  it("a Bible's recordings removed from what is kept are freed, and nothing is freed unasked", async () => {
    serveAll();
    const { store } = await run();
    expect(Object.keys(index())).toHaveLength(2);
    // The person turns Bible audio off, which asks for what is no longer wanted to be freed.
    fake.storage.set('content-choice:org1/gen', JSON.stringify({ types: { 'bible-audio': false } }));
    const o = await offline();
    (await import('../src/sync/contentChoice')).askToFree('org1', 'gen');
    await o.pass(language(store) as never, org as never, session as never);
    expect(index()).toEqual({});
    expect(store.removed.map((f) => f.hash).sort()).toEqual(['h:one', 'h:two']);
  });

  it('frees nothing unasked: a choice read differently by itself never deletes a file', async () => {
    serveAll();
    const { store } = await run();
    fake.storage.set('content-choice:org1/gen', JSON.stringify({ types: { 'bible-audio': false } }));
    const o = await offline();
    await o.pass(language(store) as never, org as never, session as never);
    expect(Object.keys(index())).toHaveLength(2);
    expect(store.removed).toEqual([]);
  });

  // Carl, 2026-12-16: a passage let go and downloaded again fetched its Bible's recordings again every time, as Stop
  // keeping asked them freed. It asks nothing now: they go when the device needs room, as its sheet says.
  it('a book let go keeps its recordings until room is needed, and downloading it again fetches none', async () => {
    serveAll();
    const { store } = await run();
    const kept = (units: string[]) => ({ ...language(store), blobs: { store, scope: new Set<string>(), keptUnits: new Set(units) } });
    let o = await offline();
    expect(await o.pass(kept([]) as never, org as never, session as never)).toBe('done');
    expect(Object.keys(index())).toHaveLength(2);
    expect(store.removed).toEqual([]);
    // Nothing can be downloaded now: what the book takes is all here.
    fake.served.clear();
    o = await offline();
    const r = await import('../src/sync/referenceCounts');
    expect(await o.pass(kept([ONE, BOTH]) as never, org as never, session as never)).toBe('done');
    expect(r.referenceCounts(BOTH)).toEqual({ here: 2, total: 2, full: 0, unavailable: 0 });
    expect(r.referenceComing(BOTH)).toBe(false);
  });

  it('another language on this phone that still wants a chapter keeps it', async () => {
    serveAll();
    const { store } = await run();
    fake.storage.set('content-choice:org1/gen', JSON.stringify({ types: { 'bible-audio': false } }));
    fake.storage.set('source-audio:wants:org1/other', JSON.stringify({ wanted: [['item/GEN.1.1-1.2', ['url:https://x/gen1.mp3']]], known: [], missing: [] }));
    const o = await offline();
    (await import('../src/sync/contentChoice')).askToFree('org1', 'gen');
    await o.pass(language(store) as never, org as never, session as never);
    expect(Object.keys(index())).toEqual(['url:https://x/gen1.mp3']);
  });

  it('in a browser, a chapter whose bytes stop coming fails in time, and the next pass brings both chapters (LAN-343)', async () => {
    // Why: the browser asked the Worker for a chapter with a bare fetch. On a connection that died
    // without an error that chapter never came and never failed, so its pass never ended: the next
    // passes, even after the connection came back, waited behind it, and no other chapter came
    // until the tab was reloaded.
    serveAll();
    fake.platform = 'web';
    vi.useFakeTimers();
    try {
      const o = await offline();
      const { passRunner, RETRY_AFTER_MS } = await import('../src/sources/passRunner');
      const { ANSWER_WITHIN_MS } = await import('../src/server/sessionSafeFetch');
      const r = await import('../src/sync/referenceCounts');
      /** The library links the page asked the Worker for, in order. */
      const asked: string[] = [];
      let dies = true;
      vi.stubGlobal('fetch', async (path: string) => {
        const url = decodeURIComponent(path.slice(path.indexOf('url=') + 4));
        asked.push(url);
        if (!dies) return new Response(fake.served.get(url));
        // The first answer: its headers and one piece, then nothing more and no error, as on a connection that died.
        dies = false;
        return new Response(new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array([1])); } }));
      });
      const store = fakeStore();
      const runner = passRunner(() => o.pass(language(store) as never, org as never, session as never));
      runner.run();
      await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS + RETRY_AFTER_MS);
      // The connection comes back (useSourceOffline runs a pass when it does), and ten minutes pass.
      runner.run();
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(asked).toEqual(['https://x/gen1.mp3', 'https://x/gen1.mp3', 'https://x/gen2.mp3']);
      expect(r.referenceCounts(BOTH)).toEqual({ here: 2, total: 2, full: 0, unavailable: 0 });
      expect(Object.keys(index()).sort()).toEqual(['url:https://x/gen1.mp3', 'url:https://x/gen2.mp3']);
      runner.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('offline, it works out what is wanted from the documents this phone holds, and fetches nothing', async () => {
    serveAll();
    fake.away = true;
    const o = await offline();
    const r = await import('../src/sync/referenceCounts');
    const store = fakeStore();
    expect(await o.pass(language(store, false) as never, org as never, session as never)).toBe('done');
    expect(r.referenceKnown(BOTH)).toBe(true);
    expect(r.referenceCounts(BOTH)).toEqual({ here: 0, total: 2, full: 0, unavailable: 0 });
    expect(r.referenceComing(BOTH)).toBe(false);
    expect(index()).toEqual({});
  });

  // 2026-11-24: a teammate's phone can hand over a chapter's audio by its hash. Offline the pass indexes it at once,
  // and says by hash which chapters it still wants, so only those come.
  it('offline, a chapter already in the store under its document\'s hash is indexed and counted, and the rest are wanted by hash', async () => {
    const hashed: SourceBookDoc = {
      ...bookDoc,
      chapters: [{ chapter: 1, audio: { url: 'https://x/gen1.mp3', hash: H('c') } as never }, { chapter: 2, audio: { url: 'https://x/gen2.mp3', hash: H('d') } as never }]
    };
    for (const [h, d] of [[H('1'), sourceDoc], [H('b'), hashed]] as const) { fake.docs.set(h, d); fake.held.set(h, d); }
    fake.away = true;
    const o = await offline();
    const r = await import('../src/sync/referenceCounts');
    const store = Object.assign(fakeStore(), { sizeOf: (h: string) => (h === H('c') ? 7 : undefined) });
    store.present.set(H('c'), 7);
    // It came from the library (a teammate's library file); a recording a document named would not have.
    origins.known = new Set([H('c')]);
    expect(await o.pass(language(store, false) as never, org as never, session as never)).toBe('done');
    expect(index()[`lib:${H('c')}`]).toMatchObject({ hash: H('c'), bytes: 7, format: 'mp3' });
    expect(r.referenceCounts(ONE)).toEqual({ here: 1, total: 1, full: 0, unavailable: 0 });
    expect(r.referenceCounts(BOTH)).toEqual({ here: 1, total: 2, full: 0, unavailable: 0 });
    expect([...o.sourceAudioWanted()]).toEqual([H('d')]);
    // One in the store that did not come from the library (a recording a document named) is not indexed.
    origins.known = new Set();
  });

  // 2026-11-24: the BSB's chapters are now named by hash as well as by address. A chapter this phone downloaded by its address
  // moves to its hash's entry, offline too, and is noted as the library's, so a teammate's phone may be given it.
  it('a chapter downloaded by its address, once its document names its hash, moves under the hash and may go to a teammate', async () => {
    // As an earlier pass left it: the chapter downloaded by its address, kept under the hash its bytes have.
    const byLink = H('e');
    fake.storage.set('source-audio:index', JSON.stringify({ 'url:https://x/gen1.mp3': { hash: byLink, bytes: 5, format: 'mp3', at: 1 }, 'url:https://x/gen2.mp3': { hash: H('f'), bytes: 6, format: 'mp3', at: 1 } }));
    const store = Object.assign(fakeStore(), { sizeOf: (h: string) => store.present.get(h) });
    store.present.set(byLink, 5);
    store.present.set(H('f'), 6);
    const o = await offline();
    const hashed: SourceBookDoc = { ...bookDoc, chapters: [{ chapter: 1, audio: { url: 'https://x/gen1.mp3', hash: byLink } as never }, bookDoc.chapters[1]!] };
    for (const [h, d] of [[H('1'), sourceDoc], [H('b'), hashed]] as const) { fake.docs.set(h, d); fake.held.set(h, d); }
    fake.away = true;
    origins.noted = [];
    expect(await o.pass(language(store, false) as never, org as never, session as never)).toBe('done');
    expect(index()[`lib:${byLink}`]).toMatchObject({ hash: byLink });
    // The address's entry goes, so clearing it never deletes the file the hash's entry plays.
    expect(index()['url:https://x/gen1.mp3']).toBeUndefined();
    expect(index()['url:https://x/gen2.mp3']).toBeDefined();
    expect(origins.noted).toEqual([byLink]);
  });

  it('offline with a document neither here nor readable, it cannot say, and the passage is not called ready', async () => {
    serveAll();
    fake.held.delete(H('b'));
    fake.away = true;
    const o = await offline();
    const r = await import('../src/sync/referenceCounts');
    await o.pass(language(fakeStore(), false) as never, org as never, session as never);
    expect(r.referenceKnown(ONE)).toBe(false);
  });

  it('a link that fails cannot come this session: it is named, not counted, and still so offline', async () => {
    serveAll();
    fake.served.delete('https://x/gen2.mp3');
    const { o, r, store } = await run();
    expect(r.referenceCounts(BOTH)).toEqual({ here: 1, total: 1, full: 0, unavailable: 1 });
    // Offline nothing new can be learned of it: it is not turned back into a file to come.
    fake.away = true;
    await o.pass(language(store, false) as never, org as never, session as never);
    expect(r.referenceCounts(BOTH)).toEqual({ here: 1, total: 1, full: 0, unavailable: 1 });
  });

  // LAN-220, 2026-12-04: two Android phones each lost two chapters to a failure the records called only `other`.
  // Such a failure is now counted under the platform's own name for it, else the error's own code; one with neither is
  // still `other`.
  const rejected = "Call to function 'FileSystemFile.downloadFileAsync' has been rejected.\n→ Caused by: ";
  it("a failure no class places is counted under the native exception's name, never the message's words", async () => {
    serveAll();
    fake.failWith.set('https://x/gen1.mp3', Object.assign(new Error(`${rejected}java.io.IOException: closed`), { code: 'ERR_UNEXPECTED' }));
    fake.served.delete('https://x/gen2.mp3');
    await run();
    expect(fake.noted).toEqual([
      { where: 'sources offline: download', code: 'IOException' },
      { where: 'sources offline: download', code: 'other' }
    ]);
  });

  it("a failure that names no native exception is counted under the error's own code", async () => {
    serveAll();
    fake.failWith.set('https://x/gen1.mp3', Object.assign(new Error(`${rejected}Unable to download a file: the destination already exists`), { code: 'ERR_DESTINATION_ALREADY_EXISTS' }));
    await run();
    expect(fake.noted).toEqual([{ where: 'sources offline: download', code: 'ERR_DESTINATION_ALREADY_EXISTS' }]);
  });

  // LAN-220: OkHttp's "unexpected end of stream" is a connection that dropped mid-answer, not a link that failed: the
  // chapter is still to come, and the pass asks to run again a little later.
  it("OkHttp's end of stream is a dropped connection: the chapter is still to come", async () => {
    serveAll();
    fake.failWith.set('https://x/gen1.mp3', new Error(`${rejected}java.io.IOException: unexpected end of stream on https://x/gen1.mp3`));
    const o = await offline();
    const r = await import('../src/sync/referenceCounts');
    expect(await o.pass(language(fakeStore()) as never, org as never, session as never)).toBe('later');
    expect(fake.noted).toEqual([{ where: 'sources offline: download', code: 'offline' }]);
    expect(r.referenceCounts(BOTH)).toEqual({ here: 0, total: 2, full: 0, unavailable: 0 });
  });

  it('a dropped connection is still counted as offline', async () => {
    serveAll();
    fake.dropped.add('https://x/gen1.mp3');
    const o = await offline();
    expect(await o.pass(language(fakeStore()) as never, org as never, session as never)).toBe('later');
    expect(fake.noted).toEqual([{ where: 'sources offline: download', code: 'offline' }]);
  });

  // 2026-12-01: a newcomer let in offline, its reference Bible the World English Bible, whose audio comes from Bible
  // Brain, waited on every passage of Matthew for chapters no teammate's phone may hand on. Offline such a chapter
  // cannot come at all: it is named, and the passage is ready without it. Online it comes as before.
  it('offline, a Bible Brain chapter not here cannot come: named, not counted; online it is a file to come again', async () => {
    const web: SourceDoc = {
      ...sourceDoc, name: 'World English Bible', abbreviation: 'WEB', books: [],
      provider: { kind: 'biblebrain', bibleId: 'ENGWEB', text: { OT: 'ENGWEBO_ET' }, audio: { OT: 'ENGWEBO2DA' } } as never
    };
    fake.docs.set(H('1'), web);
    fake.held.set(H('1'), web);
    // A service that does not answer just now: its chapters are still to come.
    fake.bibleBrain = { audio: async () => { throw new TypeError('Network request failed'); } };
    fake.away = true;
    const o = await offline();
    const r = await import('../src/sync/referenceCounts');
    await o.pass(language(fakeStore(), false) as never, org as never, session as never);
    expect(r.referenceKnown(BOTH)).toBe(true);
    expect(r.referenceCounts(BOTH)).toEqual({ here: 0, total: 0, full: 0, unavailable: 2 });
    // Its text from Bible Brain cannot come either, and is named as its audio is.
    const text = await import('../src/sync/bibleTextCounts');
    expect(text.bibleTextCounts(BOTH)).toEqual({ here: 0, total: 0, unavailable: 2 });
    // Online, or before the phone knows, it is a file to come again.
    fake.away = false;
    const r2 = await import('../src/sync/referenceCounts');
    expect(await o.pass(language(fakeStore(), null) as never, org as never, session as never)).toBe('later');
    expect(r2.referenceCounts(BOTH).unavailable).toBe(0);
    expect(text.bibleTextCounts(BOTH)).toEqual({ here: 0, total: 2, unavailable: 0 });
  });

  // 2026-12-02: the Wi-Fi blinked during a book's download. A chapter whose download stopped coming is not a link
  // that failed: it is still to come. The pass stops asking (each would wait out its own time limit), says to run
  // again a little later, and shows nothing coming meanwhile.
  it('a library chapter whose connection drops is still to come: nothing is shown coming, and the pass asks to run again later', async () => {
    serveAll();
    fake.dropped.add('https://x/gen1.mp3');
    const o = await offline();
    const r = await import('../src/sync/referenceCounts');
    const store = fakeStore();
    expect(await o.pass(language(store) as never, org as never, session as never)).toBe('later');
    expect(r.referenceCounts(BOTH)).toEqual({ here: 0, total: 2, full: 0, unavailable: 0 });
    expect(r.referenceComing(BOTH)).toBe(false);
    // Chapter 2 was not asked for: the connection had gone.
    expect(index()).toEqual({});
    // Connected again, the next pass brings both.
    fake.dropped.clear();
    expect(await o.pass(language(store) as never, org as never, session as never)).toBe('done');
    expect(r.referenceCounts(BOTH)).toEqual({ here: 2, total: 2, full: 0, unavailable: 0 });
  });

  it('a chapter whose connection drops three times this session cannot come, so the download ends', async () => {
    serveAll();
    fake.dropped.add('https://x/gen1.mp3');
    const o = await offline();
    const r = await import('../src/sync/referenceCounts');
    const store = fakeStore();
    const once = () => o.pass(language(store) as never, org as never, session as never);
    for (let i = 1; i < o.DROPS_ALLOWED; i++) {
      expect(await once()).toBe('later');
      expect(r.referenceCounts(ONE)).toEqual({ here: 0, total: 1, full: 0, unavailable: 0 });
    }
    expect(await once()).toBe('later');
    expect(r.referenceCounts(ONE)).toEqual({ here: 0, total: 0, full: 0, unavailable: 1 });
    // The next pass leaves it out and brings the rest: nothing is left to wait on.
    expect(await once()).toBe('done');
    expect(r.referenceCounts(BOTH)).toEqual({ here: 1, total: 1, full: 0, unavailable: 1 });
  });

  // 2026-12-02, Acts on a phone in Carl's Org: chapter 17's download timed out after 10 seconds, the link for chapter
  // 20 never answered, and the book's download stood at "18 of 28 reference audio" with 17 and 20 to 28 still shown
  // coming, until the app was closed. Now each is still to come and comes in a later pass, and a chapter Bible Brain
  // has no audio for cannot come, and says so, so the download ends.
  it('Bible Brain: a download that times out and a link with no answer leave their chapters to come; one with no audio cannot come', async () => {
    const web: SourceDoc = {
      ...sourceDoc, name: 'World English Bible', abbreviation: 'WEB', books: [],
      provider: { kind: 'biblebrain', bibleId: 'ENGWEB', text: { OT: 'ENGWEBO_ET' }, audio: { OT: 'ENGWEBO2DA' } } as never
    };
    fake.docs.set(H('1'), web);
    fake.held.set(H('1'), web);
    const [G1, G2, G3] = ['item/GEN.1.1-1.5', 'item/GEN.2.1-2.5', 'item/GEN.3.1-3.5'];
    const store = fakeStore();
    const acts = { ...language(store), blobs: { store, scope: new Set<string>(), keptUnits: new Set([G1, G2, G3]) } };
    const o = await offline();
    const { BibleError } = (await import('../src/sources/bibleBrain')) as unknown as { BibleError: new (message: string, kind: string) => Error };
    const r = await import('../src/sync/referenceCounts');
    const asked: number[] = [];
    let link = (chapter: number): Promise<object> => Promise.resolve({ url: `https://cdn/${chapter}`, offline: true });
    fake.bibleBrain = { audio: (_fileset: string, _book: string, chapter: number) => { asked.push(chapter); return link(chapter); } };
    for (const c of [1, 2, 3]) fake.served.set(`https://cdn/${c}`, `chapter ${c}`);
    const counts = () => [G1, G2, G3].map((u) => r.referenceCounts(u));
    const coming = () => [G1, G2, G3].some((u) => r.referenceComing(u));

    // Chapter 2's download times out: chapter 3 is not asked for.
    fake.dropped.add('https://cdn/2');
    expect(await o.pass(acts as never, org as never, session as never)).toBe('later');
    expect(asked).toEqual([1, 2]);
    expect(counts()).toEqual([
      { here: 1, total: 1, full: 0, unavailable: 0 }, { here: 0, total: 1, full: 0, unavailable: 0 }, { here: 0, total: 1, full: 0, unavailable: 0 }
    ]);
    expect(coming()).toBe(false);

    // Chapter 2's link gets no answer (the app's time limit, or a network change, ends it as no connection).
    fake.dropped.clear();
    link = (chapter) => (chapter === 2 ? Promise.reject(new BibleError('no connection', 'offline')) : Promise.resolve({ url: `https://cdn/${chapter}`, offline: true }));
    asked.length = 0;
    expect(await o.pass(acts as never, org as never, session as never)).toBe('later');
    // Once a session the pass asks again whether the fileset may be kept, with chapter 1; then chapter 2, and no more.
    expect(asked).toEqual([1, 2]);
    expect(counts()[1]).toEqual({ here: 0, total: 1, full: 0, unavailable: 0 });
    expect(coming()).toBe(false);

    // Connected again: chapter 2 comes, and Bible Brain has no audio for chapter 3, which cannot come and says so.
    link = (chapter) => (chapter === 3 ? Promise.reject(new BibleError('not in this Bible', 'not_found')) : Promise.resolve({ url: `https://cdn/${chapter}`, offline: true }));
    expect(await o.pass(acts as never, org as never, session as never)).toBe('done');
    expect(counts()).toEqual([
      { here: 1, total: 1, full: 0, unavailable: 0 }, { here: 1, total: 1, full: 0, unavailable: 0 }, { here: 0, total: 0, full: 0, unavailable: 1 }
    ]);
    expect(coming()).toBe(false);
  });

  // LAN-558: once a session the pass asks the Worker whether a Bible Brain fileset with chapters on the phone may still
  // be kept. A "no" deletes them, and none come again that session: so a "no" that is not true costs the translator
  // the saved audio, which is why the Worker believes a refusal of Bible Brain an hour, not a day.
  it('Bible Brain: when the Worker says a fileset may no longer be kept, its saved chapters are deleted and none come again', async () => {
    const web: SourceDoc = {
      ...sourceDoc, name: 'World English Bible', abbreviation: 'WEB', books: [],
      provider: { kind: 'biblebrain', bibleId: 'ENGWEB', text: { OT: 'ENGWEBO_ET' }, audio: { OT: 'ENGWEBO2DA' } } as never
    };
    fake.docs.set(H('1'), web);
    fake.held.set(H('1'), web);
    const units = ['item/GEN.1.1-1.5', 'item/GEN.2.1-2.5', 'item/GEN.3.1-3.5'];
    const store = fakeStore();
    const kept = { ...language(store), blobs: { store, scope: new Set<string>(), keptUnits: new Set(units) } };
    let mayKeep = true;
    const asked: number[] = [];
    fake.bibleBrain = { audio: async (_fileset: string, _book: string, chapter: number) => { asked.push(chapter); return { url: `https://cdn/${chapter}`, offline: mayKeep }; } };
    for (const c of [1, 2, 3]) fake.served.set(`https://cdn/${c}`, `chapter ${c}`);
    expect(await (await offline()).pass(kept as never, org as never, session as never)).toBe('done');
    expect(Object.values(index()).map((e) => e.fileset)).toEqual(['ENGWEBO2DA', 'ENGWEBO2DA', 'ENGWEBO2DA']);

    // The next session the Worker says the fileset may only be streamed.
    mayKeep = false;
    asked.length = 0;
    await (await offline()).pass(kept as never, org as never, session as never);
    expect(store.removed).toHaveLength(3);
    expect(index()).toEqual({});
    // Asked once, with a chapter here, and no chapter is asked for or downloaded again.
    expect(asked).toEqual([1]);
  });

  // LAN-607: the once-a-session check, through the app's client and the Worker's own route. Bible Brain failing for a
  // moment told every phone that asked then to delete the Bible it had saved; only a refusal (401/403) may do that.
  it.each([
    { status: 429, keeps: true }, { status: 500, keeps: true }, { status: 503, keeps: true }, { status: 404, keeps: true },
    { status: 401, keeps: false }, { status: 403, keeps: false }
  ])('Bible Brain: /download answering $status at the check keeps the saved chapters: $keeps', async ({ status, keeps }) => {
    const web: SourceDoc = {
      ...sourceDoc, name: 'World English Bible', abbreviation: 'WEB', books: [],
      provider: { kind: 'biblebrain', bibleId: 'ENGWEB', text: { OT: 'ENGWEBO_ET' }, audio: { OT: 'ENGWEBO2DA' } } as never
    };
    fake.docs.set(H('1'), web);
    fake.held.set(H('1'), web);
    let download = 200;
    const upstream = async (raw: string) => {
      const [, how, chapter] = /^\/api\/(download|bibles\/filesets)\/ENGWEBO2DA\/GEN\/(\d+)$/.exec(new URL(raw).pathname)!;
      if (how === 'download' && download !== 200) return new Response('{}', { status: download });
      return new Response(JSON.stringify({ data: [{ path: `https://cdn.example/${chapter}.mp3` }] }), { status: 200 });
    };
    const deps: ApiDeps = { profileOf: async () => 'p1', orgsOf: async () => [], reports: async () => null, bible: { key: 'secret', fetch: upstream, cache: null } };
    fake.bibleBrain = new BibleBrainClient(
      { baseUrl: 'https://worker.example', token: async () => 'tok', fetch: ((url: string, init?: RequestInit) => handleApi(new Request(url, init), deps)) as typeof globalThis.fetch },
      { get: async () => null, set: async () => undefined }
    );
    for (const c of [1, 2, 3]) fake.served.set(`https://cdn.example/${c}.mp3`, `chapter ${c}`);
    const store = fakeStore();
    const kept = { ...language(store), blobs: { store, scope: new Set<string>(), keptUnits: new Set(['item/GEN.1.1-1.5', 'item/GEN.2.1-2.5', 'item/GEN.3.1-3.5']) } };
    expect(await (await offline()).pass(kept as never, org as never, session as never)).toBe('done');
    expect(Object.keys(index())).toHaveLength(3);

    // The app starts again, and Bible Brain's /download answers with `status`.
    download = status;
    await (await offline()).pass(kept as never, org as never, session as never);
    expect(Object.keys(index())).toHaveLength(keeps ? 3 : 0);
    expect(store.removed).toHaveLength(keeps ? 0 : 3);
  });

  it('a phone that opens offline knows at once what was last worked out, and what of it is here', async () => {
    serveAll();
    const { store } = await run();
    const o = await offline();
    const r = await import('../src/sync/referenceCounts');
    expect(r.referenceKnown(BOTH)).toBe(false);
    await o.restoreReference('org1', 'gen', store as never);
    expect(r.referenceKnown(BOTH)).toBe(true);
    expect(r.referenceCounts(BOTH)).toEqual({ here: 2, total: 2, full: 0, unavailable: 0 });
    // Its Bible text too: the book's document the phone holds.
    const text = await import('../src/sync/bibleTextCounts');
    expect(text.bibleTextKnown(BOTH)).toBe(true);
    expect(text.bibleTextCounts(BOTH)).toEqual({ here: 1, total: 1, unavailable: 0 });
    // Another language: nothing known of it.
    await o.restoreReference('org1', 'exo', store as never);
    expect(r.referenceKnown(BOTH)).toBe(false);
    expect(text.bibleTextKnown(BOTH)).toBe(false);
  });
});
