import { createHash } from 'node:crypto';
import { canonicalJson } from '@langquest-next/core';

/**
 * The phone's library documents (src/library/docStore.ts): named by the hash
 * of their text, queued in an outbox until the server has them. Faked: the
 * server functions, AsyncStorage, the file system and the hash function.
 */
const fake = vi.hoisted(() => ({
  os: 'ios' as 'ios' | 'web',
  /** The browser's files, when `os` is web: null when it cannot read them, and writes refused when `writes` is false. */
  web: { files: new Map<string, Uint8Array>(), writes: true, reads: true },
  storage: new Map<string, string>(),
  disk: new Map<string, string>(),
  /** Files read whole, by name. */
  reads: [] as string[],
  /** Files looked for one by one, by name, and how often the folder was listed; `lists` false refuses the listing. */
  looks: [] as string[],
  listings: 0,
  lists: true,
  /** Free space on the phone; not known when undefined. */
  free: undefined as number | undefined,
  put: vi.fn<(orgId: string, text: string) => Promise<{ data: string | null; error: { message: string } | null }>>(),
  get: vi.fn<(orgId: string, hashes: string[]) => Promise<{ data: { hash: string; body: string }[] | null; error: { message: string } | null }>>()
}));

vi.mock('react-native', () => ({ Platform: { get OS() { return fake.os; } } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => fake.storage.get(k) ?? null,
    setItem: async (k: string, v: string) => { fake.storage.set(k, v); },
    removeItem: async (k: string) => { fake.storage.delete(k); }
  }
}));
vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: async (_alg: string, text: string) => createHash('sha256').update(text).digest('hex')
}));
vi.mock('expo-file-system', () => ({
  Paths: { document: 'doc', get availableDiskSpace() { if (fake.free === undefined) throw new Error('not known'); return fake.free; } },
  Directory: class { exists = true; uri = 'doc/library'; constructor(..._p: unknown[]) {} create() {} },
  File: class {
    readonly path: string;
    constructor(_dir: unknown, name: string) { this.path = name; }
    get exists() { fake.looks.push(this.path); return fake.disk.has(this.path); }
    async text() { fake.reads.push(this.path); return fake.disk.get(this.path)!; }
    textSync() { return fake.disk.get(this.path)!; }
    writeSync(text: string) { fake.disk.set(this.path, text); }
    delete() { fake.disk.delete(this.path); }
  }
}));
vi.mock('expo-file-system/legacy', () => ({
  readDirectoryAsync: async () => { fake.listings += 1; if (!fake.lists) throw new Error('not now'); return [...fake.disk.keys()]; }
}));
vi.mock('../src/web/webFiles', () => ({
  // Safari before 26 opens the origin file system but has no createWritable; a private window may refuse it all.
  webFiles: () => ({
    read: async (name: string) => { if (!fake.web.reads) throw new DOMException('no file system', 'SecurityError'); return fake.web.files.get(name) ?? null; },
    write: async (name: string, bytes: Uint8Array) => { if (!fake.web.writes) throw new TypeError('createWritable is not a function'); fake.web.files.set(name, bytes); },
    remove: async (name: string) => { fake.web.files.delete(name); }
  })
}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: vi.fn() }));
vi.mock('../src/server/library', () => ({ putDocument: fake.put, getDocuments: fake.get }));

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const versification = { format: 'versification@1' as const, code: 'eng', name: 'eng', maxVerses: { MAL: [14] }, mappedVerses: {} };

async function store() {
  vi.resetModules();
  // A phone's heads kept on disk (the web keeps none), as fresh as the rest of a launch: a mock outlives `resetModules`.
  vi.doMock('../src/library/docHeads', () => import('../src/library/docHeads.native'));
  return import('../src/library/docStore');
}

/** A timing document that depends on the versification (so deps are filled in by prepareDoc). */
function timing(v: string) {
  return {
    format: 'timing@1' as const, book: 'MAL', chapter: 1, versification: v,
    audio: { sha256: sha('audio'), durationMs: 1000 }, introEndMs: 0, segments: [{ verseStart: 1, verseEnd: 1, startMs: 0, endMs: 900 }],
    source: 'manual' as const, deps: [] as string[]
  };
}

const OUTBOX = 'library-outbox:org1';
const queued = () => JSON.parse(fake.storage.get(OUTBOX) ?? '[]') as string[];

beforeEach(() => {
  fake.os = 'ios';
  fake.web = { files: new Map(), writes: true, reads: true };
  fake.storage.clear();
  fake.disk.clear();
  fake.looks = [];
  fake.listings = 0;
  fake.lists = true;
  fake.put.mockReset();
  fake.get.mockReset();
  // The server names a document by the hash of the text it was sent.
  fake.put.mockImplementation(async (_org, text) => ({ data: sha(text), error: null }));
});

describe('prepareDoc and hashOf', () => {
  it('hashes the canonical text with the dependencies filled in', async () => {
    const { prepareDoc, hashOf } = await store();
    const v = await prepareDoc(versification);
    const t = await prepareDoc(timing(v.hash));
    expect(t.doc.deps).toEqual([v.hash]);
    expect(t.text).toBe(canonicalJson(t.doc));
    expect(t.hash).toBe(sha(t.text));
    expect(await hashOf('abc')).toBe(sha('abc'));
  });

  it('refuses a document that is not valid', async () => {
    const { prepareDoc } = await store();
    await expect(prepareDoc({ ...versification, code: '' })).rejects.toThrow('a versification needs a code and a name');
  });
});

describe('keepNewDoc', () => {
  it('refuses text that does not hash to its name, and queues nothing', async () => {
    const { keepNewDoc, prepareDoc } = await store();
    const v = await prepareDoc(versification);
    await expect(keepNewDoc('org1', v.text, sha('something else'))).rejects.toThrow('did not match its name');
    expect(queued()).toEqual([]);
  });

  it('queues a document once, keeps it on disk, and tells listeners', async () => {
    const { keepNewDoc, prepareDoc, onDocs, cachedDoc } = await store();
    const v = await prepareDoc(versification);
    let told = 0;
    const off = onDocs(() => { told += 1; });
    await keepNewDoc('org1', v.text, v.hash);
    await keepNewDoc('org1', v.text, v.hash);
    off();
    expect(queued()).toEqual([v.hash]);
    expect(fake.disk.get(`${v.hash}.json`)).toBe(v.text);
    expect(cachedDoc(v.hash)).toMatchObject({ code: 'eng' });
    expect(cachedDoc(null)).toBeNull();
    expect(told).toBe(2);
  });
});

describe('flushOutbox', () => {
  async function two() {
    const s = await store();
    const v = await s.prepareDoc(versification);
    const t = await s.prepareDoc(timing(v.hash));
    return { ...s, v, t };
  }

  it('with nothing queued asks the server nothing', async () => {
    const { flushOutbox } = await two();
    expect(await flushOutbox('org1')).toBe(0);
    expect(fake.put).not.toHaveBeenCalled();
  });

  it('sends a document after the ones it depends on, whatever order they were queued in', async () => {
    const { flushOutbox, keepNewDoc, v, t } = await two();
    await keepNewDoc('org1', t.text, t.hash);
    await keepNewDoc('org1', v.text, v.hash);
    expect(await flushOutbox('org1')).toBe(2);
    expect(fake.put.mock.calls.map(([, text]) => sha(text))).toEqual([v.hash, t.hash]);
    expect(queued()).toEqual([]);
  });

  it('a hash the server names differently is an error, and the document stays queued', async () => {
    const { flushOutbox, keepNewDoc, v } = await two();
    await keepNewDoc('org1', v.text, v.hash);
    fake.put.mockResolvedValue({ data: sha('other'), error: null });
    await expect(flushOutbox('org1')).rejects.toThrow('The server named the document differently.');
    expect(queued()).toEqual([v.hash]);
  });

  it('a failure keeps what was not sent and drops what was', async () => {
    const { flushOutbox, keepNewDoc, v, t } = await two();
    await keepNewDoc('org1', v.text, v.hash);
    await keepNewDoc('org1', t.text, t.hash);
    fake.put.mockImplementation(async (_org, text) =>
      sha(text) === t.hash ? { data: null, error: { message: 'offline' } } : { data: sha(text), error: null });
    await expect(flushOutbox('org1')).rejects.toThrow('offline');
    expect(queued()).toEqual([t.hash]);
    // The next flush sends only the one left.
    fake.put.mockClear();
    fake.put.mockImplementation(async (_org, text) => ({ data: sha(text), error: null }));
    expect(await flushOutbox('org1')).toBe(1);
    expect(fake.put).toHaveBeenCalledTimes(1);
    expect(queued()).toEqual([]);
  });

  it('a document this phone cannot read stays queued, and the others still go', async () => {
    const { flushOutbox, keepNewDoc, v } = await two();
    await keepNewDoc('org1', v.text, v.hash);
    const lost = sha('lost');
    fake.storage.set(OUTBOX, JSON.stringify([lost, v.hash]));
    expect(await flushOutbox('org1')).toBe(1);
    expect(queued()).toEqual([lost]);
  });

  it('reads a queued document back from disk when memory has forgotten it', async () => {
    const { keepNewDoc, v } = await two();
    await keepNewDoc('org1', v.text, v.hash);
    const again = await store();
    expect(await again.flushOutbox('org1')).toBe(1);
    expect(fake.put).toHaveBeenCalledWith('org1', v.text);
  });

  it('a damaged file on disk is deleted, not sent', async () => {
    const { keepNewDoc, v } = await two();
    await keepNewDoc('org1', v.text, v.hash);
    fake.disk.set(`${v.hash}.json`, 'not the document');
    const again = await store();
    expect(await again.flushOutbox('org1')).toBe(0);
    expect(fake.disk.has(`${v.hash}.json`)).toBe(false);
    expect(queued()).toEqual([v.hash]);
  });
});

describe('loadDocs', () => {
  it('fetches a missing document and what it depends on, keeping each, and ignores a body that is not its name', async () => {
    const s = await store();
    const v = await s.prepareDoc(versification);
    const t = await s.prepareDoc(timing(v.hash));
    const again = await store();
    const bodies: Record<string, string> = { [t.hash]: t.text, [v.hash]: v.text };
    fake.get.mockImplementation(async (_org, hashes) => ({ data: hashes.filter((h) => bodies[h]).map((h) => ({ hash: h, body: bodies[h]! })), error: null }));
    const out = await again.loadDocs('org1', [t.hash, null, undefined, t.hash]);
    expect([...out.keys()].sort()).toEqual([t.hash, v.hash].sort());
    expect(fake.disk.has(`${v.hash}.json`)).toBe(true);
    fake.get.mockClear();
    // Second time: from memory, no request.
    await again.loadDocs('org1', [t.hash]);
    expect(fake.get).not.toHaveBeenCalled();

    const third = await store();
    fake.get.mockResolvedValue({ data: [{ hash: v.hash, body: 'forged' }], error: null });
    fake.disk.clear();
    expect((await third.loadDocs('org1', [v.hash])).size).toBe(0);
  });

  it('offline it still returns what is on disk, then reports the failure', async () => {
    const s = await store();
    const v = await s.prepareDoc(versification);
    await s.keepNewDoc('org1', v.text, v.hash);
    const again = await store();
    fake.get.mockRejectedValue(new Error('offline'));
    await expect(again.loadDocs('org1', [v.hash, sha('missing')])).rejects.toThrow('offline');
    // The one it had is now in memory for the screens.
    expect(again.cachedDoc(v.hash)).not.toBeNull();
  });

  it('deps: false fetches only the documents named', async () => {
    const s = await store();
    const v = await s.prepareDoc(versification);
    const t = await s.prepareDoc(timing(v.hash));
    const again = await store();
    fake.get.mockResolvedValue({ data: [{ hash: t.hash, body: t.text }], error: null });
    const out = await again.loadDocs('org1', [t.hash], { deps: false });
    expect([...out.keys()]).toEqual([t.hash]);
    expect(fake.get).toHaveBeenCalledTimes(1);
  });

  // New language's hooks asked for every shared template twice at once, and on a slow tablet held its first page (2026-12-09).
  it('tells the screens when a document comes, and not when every one asked for is here already', async () => {
    // Why: a screen that opens asks for the documents it shows, and each time all of them were told, so opening one
    // redrew the whole of the one under it (2026-12-11).
    const first = await store();
    const v = await first.prepareDoc(versification);
    const t = await first.prepareDoc(timing(v.hash));
    await first.keepNewDoc('org1', v.text, v.hash);
    const s = await store();
    const heard = vi.fn();
    s.onDocs(heard);
    fake.get.mockImplementation(async (_org, hashes) => ({ data: hashes.includes(t.hash) ? [{ hash: t.hash, body: t.text }] : [], error: null }));
    await s.loadDocs('org1', [v.hash]);
    expect(heard).toHaveBeenCalledTimes(1);
    await s.loadDocs('org1', [v.hash]);
    expect(heard).toHaveBeenCalledTimes(1);
    await s.loadDocs('org1', [t.hash]);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(s.docsTold()).toBe(2);
    // One read from this phone with nobody told is told with the next that are asked for.
    const later = await store();
    const heardLater = vi.fn();
    later.onDocs(heardLater);
    await later.heldDoc(v.hash);
    expect(heardLater).not.toHaveBeenCalled();
    await later.loadDocs('org1', [v.hash]);
    expect(heardLater).toHaveBeenCalledTimes(1);
  });

  it('reads asking at once for the same documents ask the server once, and each is given them', async () => {
    const s = await store();
    const v = await s.prepareDoc(versification);
    const t = await s.prepareDoc(timing(v.hash));
    const again = await store();
    const bodies: Record<string, string> = { [t.hash]: t.text, [v.hash]: v.text };
    fake.get.mockImplementation(async (_org, hashes) => ({ data: hashes.filter((h) => bodies[h]).map((h) => ({ hash: h, body: bodies[h]! })), error: null }));
    const [a, b] = await Promise.all([again.loadDocs('org1', [t.hash]), again.loadDocs('org1', [t.hash, v.hash], { deps: false })]);
    expect([...a.keys()].sort()).toEqual([t.hash, v.hash].sort());
    expect([...b.keys()].sort()).toEqual([t.hash, v.hash].sort());
    // Each hash asked once: the second read waited for the first's.
    expect(fake.get.mock.calls.flatMap(([, hashes]) => hashes).sort()).toEqual([t.hash, v.hash].sort());
    // Another organization asks for itself: the server gives each only what it may read.
    fake.get.mockClear();
    fake.disk.clear();
    const third = await store();
    fake.get.mockImplementation(async (org, hashes) => ({ data: org === 'org1' ? hashes.map((h) => ({ hash: h, body: bodies[h]! })) : [], error: null }));
    const [mine, theirs] = await Promise.all([third.loadDocs('org1', [v.hash]), third.loadDocs('org2', [v.hash])]);
    expect(fake.get).toHaveBeenCalledTimes(2);
    expect([mine.size, theirs.size]).toEqual([1, 0]);
  });

  it('reads asking at once for a document on disk read its file once', async () => {
    const s = await store();
    const v = await s.prepareDoc(versification);
    await s.keepNewDoc('org1', v.text, v.hash);
    const again = await store();
    fake.reads = [];
    const [a, b, c] = await Promise.all([again.loadDocs('org1', [v.hash]), again.heldDoc(v.hash), again.loadDocs('org1', [v.hash])]);
    expect([a.size, c.size]).toEqual([1, 1]);
    expect(b).toMatchObject({ code: 'eng' });
    expect(fake.reads).toEqual([`${v.hash}.json`]);
    expect(fake.get).not.toHaveBeenCalled();
  });

  it('a refusal reaches every read waiting on it, and a read after it asks again', async () => {
    const s = await store();
    const v = await s.prepareDoc(versification);
    const again = await store();
    fake.get.mockRejectedValueOnce(new Error('offline'));
    const both = await Promise.allSettled([again.loadDocs('org1', [v.hash]), again.loadDocs('org1', [v.hash])]);
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(fake.get).toHaveBeenCalledTimes(1);
    fake.get.mockResolvedValueOnce({ data: [{ hash: v.hash, body: v.text }], error: null });
    expect((await again.loadDocs('org1', [v.hash])).size).toBe(1);
    expect(fake.get).toHaveBeenCalledTimes(2);
  });

  // An opened passage's guide waited for every kept passage's guides, or every Bible others share, to come first (Carl, 2026-12-10).
  it('a first read does not wait behind a longer read of the same documents, which then leaves out what came', async () => {
    const s = await store();
    const guide = await s.prepareDoc(versification);
    const again = await store();
    const many = [...Array.from({ length: 250 }, (_, i) => sha(`missing ${i}`)), guide.hash];
    const answers: (() => void)[] = [];
    fake.get.mockImplementation((_org, hashes) => new Promise((done) => {
      answers.push(() => done({ data: hashes.includes(guide.hash) ? [{ hash: guide.hash, body: guide.text }] : [], error: null }));
    }));
    const long = again.loadDocs('org1', many);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    const first = again.loadDocs('org1', [guide.hash], { first: true });
    const alike = again.loadDocs('org1', [guide.hash], { first: true });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    // The guide alone, while the long read's first hundred are still on their way.
    expect(fake.get.mock.calls.map(([, hashes]) => hashes.length)).toEqual([100, 1]);
    answers[1]!();
    expect([(await first).size, (await alike).size]).toEqual([1, 1]);
    answers[0]!();
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    answers[2]!();
    // The last of the long read's hundreds is the fifty without the guide; it is given the guide all the same.
    await vi.waitFor(() => expect(answers).toHaveLength(4));
    answers[3]!();
    expect(fake.get.mock.calls.map(([, hashes]) => hashes.length)).toEqual([100, 1, 100, 50]);
    expect([...(await long).keys()]).toEqual([guide.hash]);
  });

  it('asks a hundred at a time, one request after another, and none after a refusal', async () => {
    const again = await store();
    const many = Array.from({ length: 150 }, (_, i) => sha(`missing ${i}`));
    fake.get.mockResolvedValue({ data: [], error: null });
    expect((await again.loadDocs('org1', many)).size).toBe(0);
    expect(fake.get.mock.calls.map(([, hashes]) => hashes.length)).toEqual([100, 50]);
    fake.get.mockReset();
    fake.get.mockRejectedValue(new Error('offline'));
    await expect(again.loadDocs('org1', many)).rejects.toThrow('offline');
    expect(fake.get).toHaveBeenCalledTimes(1);
  });
});

describe('a browser that cannot keep files (LAN-194)', () => {
  it('still shows every document fetched, from memory, and tells the screens', async () => {
    const s = await store();
    const v = await s.prepareDoc(versification);
    const t1 = await s.prepareDoc(timing(v.hash));
    const t2 = await s.prepareDoc({ ...timing(v.hash), chapter: 2 });
    fake.os = 'web';
    fake.web.writes = false;
    const again = await store();
    const heard = vi.fn();
    again.onDocs(heard);
    const bodies: Record<string, string> = { [t1.hash]: t1.text, [t2.hash]: t2.text, [v.hash]: v.text };
    fake.get.mockImplementation(async (_org, hashes) => ({ data: hashes.filter((h) => bodies[h]).map((h) => ({ hash: h, body: bodies[h]! })), error: null }));
    const out = await again.loadDocs('org1', [t1.hash, t2.hash]);
    expect([...out.keys()].sort()).toEqual([t1.hash, t2.hash, v.hash].sort());
    expect(again.cachedDoc(t2.hash)).not.toBeNull();
    expect(heard).toHaveBeenCalled();
    // Fetched documents are not put in the page's saved keys: the server has them.
    expect([...fake.storage.keys()].filter((k) => k.startsWith('library-doc:'))).toEqual([]);
  });

  it('keeps a document made here in the saved keys, and sends it after a reload', async () => {
    fake.os = 'web';
    fake.web.writes = false;
    const s = await store();
    const v = await s.prepareDoc(versification);
    await s.keepNewDoc('org1', v.text, v.hash);
    expect(fake.storage.get(`library-doc:${v.hash}`)).toBe(v.text);
    // A reload: memory is empty, the file system still refuses.
    fake.web.reads = false;
    const again = await store();
    expect(await again.flushOutbox('org1')).toBe(1);
    expect(queued()).toEqual([]);
  });
});

// 2026-11-24: a teammate's phone hands over every guide the language uses, FIA's English alone 1,525 documents (65 MB).
// A walk reads them as heads, and a teammate's guide goes to disk only, so none of it fills memory.
describe('documents from a teammate\'s phone', () => {
  const guide = { format: 'study@2' as const, title: 'Clean water', links: [], steps: [{ id: 's1', title: 'Listen', text: 'Water.' }], resources: [], terms: [], deps: [] as string[] };

  it('a head names the format and what the document refers to, read from disk without keeping the document', async () => {
    const s = await store();
    const vText = canonicalJson(versification);
    const t = timing(sha(vText));
    t.deps = [sha(vText)];
    const tText = canonicalJson(t);
    fake.disk.set(`${sha(tText)}.json`, tText);
    expect(await s.heldDocHead(sha(tText))).toEqual({ format: 'timing@1', refs: [sha(vText)] });
    expect(s.cachedDoc(sha(tText))).toBeNull();
    expect(await s.heldDocHead('0'.repeat(64))).toBeNull();
    // Sending its text keeps it out of memory too.
    expect(await s.docText(sha(tText))).toBe(tText);
    expect(s.cachedDoc(sha(tText))).toBeNull();
  });

  // The 2026-11-24 review (P6): the first walk after each launch read every document the language uses, 65 MB for FIA's English.
  it('keeps the heads a walk read on disk, so the next launch reads them without the documents', async () => {
    vi.useFakeTimers();
    let s = await store();
    const gText = canonicalJson(guide);
    fake.disk.set(`${sha(gText)}.json`, gText);
    expect(await s.heldDocHead(sha(gText), undefined, 'nearby2')).toEqual({ format: 'study@2', refs: [] });
    vi.advanceTimersByTime(2_000);
    expect(JSON.parse(fake.disk.get('heads-nearby2.json')!)).toEqual({ [sha(gText)]: { format: 'study@2', refs: [] } });
    vi.useRealTimers();
    s = await store();
    fake.reads = [];
    expect(await s.heldDocHead(sha(gText), undefined, 'nearby2')).toEqual({ format: 'study@2', refs: [] });
    expect(fake.reads).toEqual(['heads-nearby2.json']);
    // Another shape of head is read again from the documents.
    expect(await s.heldDocHead(sha(gText), undefined, 'nearby3')).toEqual({ format: 'study@2', refs: [] });
  });

  // The three-phone test of 2026-12-23: two phones that both lacked 1,440 guides looked for each of them on disk four or
  // five times a meeting, about 7,000 looks that found nothing.
  it('looks for the documents this phone lacks in one listing of its folder, however many walks ask', async () => {
    const s = await store();
    const gText = canonicalJson(guide);
    fake.disk.set(`${sha(gText)}.json`, gText);
    const lacking = ['a', 'b', 'c'].map((c) => c.repeat(64));
    for (let walk = 0; walk < 5; walk++) {
      expect(await Promise.all(lacking.map((h) => s.heldDocHead(h, undefined, 'nearby2')))).toEqual([null, null, null]);
      expect(await s.heldDocHead(sha(gText), undefined, 'nearby2')).toEqual({ format: 'study@2', refs: [] });
    }
    expect(fake.listings).toBe(1);
    // The heads' own file is looked for once too, and the one document here once, to read it.
    expect(fake.looks).toEqual(['heads-nearby2.json', `${sha(gText)}.json`]);
  });

  it('finds a document that came after the listing: from a teammate, or made here', async () => {
    const s = await store();
    const gText = canonicalJson(guide);
    const made = await s.prepareDoc({ ...guide, title: 'Made here' });
    expect(await s.heldDocHead(sha(gText))).toBeNull();
    expect(await s.heldDocHead(made.hash)).toBeNull();
    expect(s.docHere(sha(gText))).toBe(false);
    expect(await s.keepFetchedDoc(sha(gText), gText, true)).toBe(true);
    await s.keepNewDoc('org1', made.text, made.hash);
    expect(await s.heldDocHead(sha(gText))).toEqual({ format: 'study@2', refs: [] });
    expect(await s.heldDocHead(made.hash)).toEqual({ format: 'study@2', refs: [] });
    expect(s.docHere(sha(gText))).toBe(true);
    expect(fake.listings).toBe(1);
  });

  it('finds a document that comes while the folder is being listed', async () => {
    const s = await store();
    const gText = canonicalJson(guide);
    const walk = s.heldDocHead('a'.repeat(64));
    const kept = s.keepFetchedDoc(sha(gText), gText, true);
    expect(await walk).toBeNull();
    expect(await kept).toBe(true);
    expect(await s.heldDocHead(sha(gText))).toEqual({ format: 'study@2', refs: [] });
  });

  it('a file gone since the listing, or damaged, is a document this phone lacks', async () => {
    const s = await store();
    const gText = canonicalJson(guide);
    fake.disk.set(`${sha(gText)}.json`, gText);
    fake.disk.set(`${'d'.repeat(64)}.json`, 'damaged');
    expect(await s.heldDocHead('a'.repeat(64))).toBeNull();
    fake.disk.delete(`${sha(gText)}.json`);
    expect(await s.heldDocHead(sha(gText))).toBeNull();
    expect(s.docHere(sha(gText))).toBe(false);
    expect(await s.heldDocHead('d'.repeat(64))).toBeNull();
    expect(fake.disk.has(`${'d'.repeat(64)}.json`)).toBe(false);
  });

  it('where the folder cannot be listed, looks for each document as before', async () => {
    fake.lists = false;
    const s = await store();
    const gText = canonicalJson(guide);
    fake.disk.set(`${sha(gText)}.json`, gText);
    expect(await s.heldDocHead('a'.repeat(64))).toBeNull();
    expect(await s.heldDocHead(sha(gText))).toEqual({ format: 'study@2', refs: [] });
    expect(s.docHere(sha(gText))).toBe(true);
    // Not listed again at every look.
    expect(await s.heldDocHead('b'.repeat(64))).toBeNull();
    expect(fake.listings).toBe(1);
  });

  // The 2026-11-24 review (T5): the summary cache was keyed by hash alone, so a plain head read first would stand in for nearby's.
  it('keeps each shape of head apart: a plain head read first never stands in for one with the files a guide names', async () => {
    const s = await store();
    const gText = canonicalJson(guide);
    fake.disk.set(`${sha(gText)}.json`, gText);
    expect(await s.heldDocHead(sha(gText))).toEqual({ format: 'study@2', refs: [] });
    const withFiles = (doc: unknown) => ({ format: (doc as { format: string }).format, refs: [], files: [{ hash: 'f'.repeat(64), format: 'jpg' }] });
    expect(await s.heldDocHead(sha(gText), withFiles as never, 'nearby2')).toMatchObject({ files: [{ format: 'jpg' }] });
  });

  it('checks only the hash of a text it sends, and does not check again a teammate\'s text nearby code checked', async () => {
    const s = await store();
    // On disk under its name but not a valid document (as a newer build's format would be): sent all the same, its hash being right.
    const odd = canonicalJson({ format: 'study@9' });
    fake.disk.set(`${sha(odd)}.json`, odd);
    expect(await s.docText(sha(odd))).toBe(odd);
    fake.disk.set(`${'0'.repeat(64)}.json`, odd);
    expect(await s.docText('0'.repeat(64))).toBeNull();
    // A teammate's text nearby code already checked is kept as it is read.
    const gText = canonicalJson(guide);
    expect(await s.keepFetchedDoc(sha(gText), gText, true)).toBe(true);
    expect(fake.disk.get(`${sha(gText)}.json`)).toBe(gText);
    // Not with the phone short of the room it keeps for recording (security review, 2026-11-24).
    fake.free = 1;
    const wText = canonicalJson({ ...guide, title: 'Another' });
    expect(await s.keepFetchedDoc(sha(wText), wText, true)).toBe(false);
    expect(fake.disk.has(`${sha(wText)}.json`)).toBe(false);
    fake.free = undefined;
  });

  it('keeps a guide on disk only, a key-words list in memory as well, and tells the screens once for both', async () => {
    vi.useFakeTimers();
    const s = await store();
    const heard = vi.fn();
    s.onDocs(heard);
    const gText = canonicalJson(guide);
    expect(await s.keepFetchedDoc(sha(gText), gText)).toBe(true);
    expect(fake.disk.get(`${sha(gText)}.json`)).toBe(gText);
    expect(s.cachedDoc(sha(gText))).toBeNull();
    expect(await s.heldDocHead(sha(gText))).toEqual({ format: 'study@2', refs: [] });
    // A screen that needs it reads it from disk.
    expect(await s.heldDoc(sha(gText))).toEqual(guide);
    const words = { format: 'material@1' as const, kind: 'key_terms', title: 'FIA', source: 'fia.bible', pattern: 'FIA', deps: [] as string[] };
    const wText = canonicalJson(words);
    expect(await s.keepFetchedDoc(sha(wText), wText)).toBe(true);
    expect(s.cachedDoc(sha(wText))).toEqual(words);
    // A session may keep a thousand in a row: the screens hear once, a moment later, not once each.
    expect(heard).not.toHaveBeenCalled();
    vi.advanceTimersByTime(s.FETCHED_NOTIFY_MS);
    expect(heard).toHaveBeenCalledTimes(1);
    // A text that is not its name is not kept.
    expect(await s.keepFetchedDoc('0'.repeat(64), wText)).toBe(false);
    vi.useRealTimers();
  });
});
