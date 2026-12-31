import { createHash } from 'node:crypto';
import type { StudyGuide } from '../src/study/guides';

// FIA's guides name their files by hash, with FIA's address beside each, and LangQuest keeps the
// files (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md). A phone that
// kept a passage before has FIA's files by address: they move under their hash, offline too,
// rather than coming again; one whose bytes FIA changed stays, and LangQuest's copy comes.

const disk = new Map<string, Uint8Array>();
const content = new Map<string, Uint8Array>();
const kv = new Map<string, string>();
const stored = new Set<string>();
const fetched: string[] = [];
const noted: string[] = [];
/** Files whose fetch finds no connection. */
const down = new Set<string>();
/** Files refused less than a minute ago, for a reason of their own: the fetch asks nothing. */
const waiting = new Set<string>();
/** Failures noted, as `where:class`. */
const expected: string[] = [];
let signedOut = false;
/** Who listens to the file store: a file that lands there by another way (a teammate's phone) is said only so. */
const storeHeard = new Set<() => void>();
/** A file a teammate's phone hands over: the store keeps it and tells its listeners, and nothing else. */
const landFromTeammate = (hash: string) => { stored.add(hash); for (const l of storeHeard) l(); };

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => kv.get(k) ?? null,
    setItem: async (k: string, v: string) => { kv.set(k, v); },
    getAllKeys: async () => [...kv.keys()],
    multiGet: async (keys: string[]) => keys.map((k) => [k, kv.get(k) ?? null])
  }
}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: (where: string, _e: unknown, failure?: string) => { expected.push(`${where}:${failure ?? ''}`); } }));
vi.mock('../src/diagnostics/diagnostics', () => ({ timedTransfer: async (_d: string, _w: unknown, run: () => Promise<unknown>) => run() }));
vi.mock('../src/recording/recorderState', () => ({ isRecording: () => false }));
vi.mock('../src/library/libraryOrigins', () => ({ noteLibraryFiles: (h: string[]) => { noted.push(...h); } }));
vi.mock('../src/study/guideFileFetch', () => ({
  fetchGuideFile: async (_org: string, ref: { hash: string }) => {
    if (waiting.has(ref.hash)) throw new Error('Not available yet.');
    fetched.push(ref.hash);
    if (signedOut) throw new Error('Not signed in.');
    if (down.has(ref.hash)) throw new Error('Network request failed');
    stored.add(ref.hash);
  },
  guideFileWaiting: (hash: string) => waiting.has(hash)
}));
vi.mock('expo-file-system', () => {
  // Kept before any test takes the clock over.
  const later = setTimeout;
  class File {
    name: string;
    constructor(dir: { path: string } | string, name?: string) { this.name = name ?? String(dir); }
    get uri() { return `file:///documents/${this.name}`; }
    get exists() { return disk.has(this.name); }
    get size() { return disk.get(this.name)?.byteLength ?? 0; }
    get modificationTime() { return 0; }
    async bytes() { const b = disk.get(this.name); if (!b) throw new Error('gone'); return b; }
    delete() { disk.delete(this.name); }
    /** As the library's: the file moves on another thread, some time after this answers. */
    async move(dest: File) { await new Promise((done) => { later(done, 50); }); this.moveSync(dest); }
    moveSync(dest: File) { disk.set(dest.name, disk.get(this.name)!); disk.delete(this.name); }
    static async downloadFileAsync(url: string, dest: File) { disk.set(dest.name, content.get(url)!); return dest; }
  }
  class Directory {
    path = 'study';
    get exists() { return true; }
    create() {}
    list() { return [...disk.keys()].filter((n) => !n.startsWith('blobs/')).map((n) => new File(this, n)); }
  }
  return { File, Directory, Paths: { document: 'file:///documents', availableDiskSpace: 10 * 1024 ** 3 } };
});
vi.mock('../src/sync/blobs', async () => {
  const { File } = await import('expo-file-system');
  const store = {
    has: (h: string) => stored.has(h),
    fileFor: (ref: { hash: string; format: string }) => new File(`blobs/${ref.hash}.${ref.format}`),
    markPresent: (h: string) => { stored.add(h); },
    onChange: (l: () => void) => { storeHeard.add(l); return () => storeHeard.delete(l); }
  };
  return {
    BlobStore: { hashOf: async (b: Uint8Array) => createHash('sha256').update(b).digest('hex') },
    getBlobStore: async () => store
  };
});

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
const map = new TextEncoder().encode('the map of Galilee');
const audio = new TextEncoder().encode('step one read aloud');
const MAP = 'https://fia.bible/luke1/map.jpg';
const STEP = 'https://fia.bible/luke1/step1.mp3';

/** Luke 1's guide as a phone first had it (addresses only), or as LangQuest publishes it now (addresses and hashes). */
const guide = (hashes: { map?: string; step?: string }): StudyGuide => ({
  id: 'g', pattern: 'FIA', about: '', source: '', passage: 'Luke 1:1–4',
  steps: [{ id: 's1', title: 'Hear', purpose: '', text: '', audio: { url: STEP, ...(hashes.step ? { file: { hash: hashes.step, format: 'mp3' } } : {}), seconds: 30 } }],
  resources: [{ ref: 'm1', kind: 'map', title: 'Galilee', media: [{ id: 'p', kind: 'map', title: '', caption: '', url: MAP, ...(hashes.map ? { file: { hash: hashes.map, format: 'jpg' } } : {}) }] }]
});

describe('files a phone kept by FIA\'s address move under their hash', () => {
  beforeEach(() => {
    disk.clear(); content.clear(); kv.clear(); stored.clear(); fetched.length = 0; noted.length = 0; down.clear(); vi.resetModules(); vi.useRealTimers();
    content.set(MAP, map);
    content.set(STEP, audio);
  });

  /** A phone that kept Luke 1 while its guide named FIA's addresses only. */
  async function keptByAddress() {
    const files = await import('../src/study/studyFiles');
    files.setStudyWanted(new Map([['luke1', files.studyUrls(guide({}))]]), true);
    await settle();
    expect(files.studyCounts('luke1')).toMatchObject({ here: 2, total: 2 });
    return files;
  }

  it('moves a kept file whose bytes are what the guide names, offline, and fetches nothing', async () => {
    const files = await keptByAddress();
    const ahead = await import('../src/study/guideFilesAhead.native');
    const g = guide({ map: sha(map), step: sha(audio) });
    // The guide's addresses are no longer taken along by address: its files are named by hash.
    files.setStudyWanted(new Map([['luke1', files.studyUrls(g)]]), false);
    ahead.setGuideFilesWanted(new Map([['luke1', ahead.guideStoredFiles(g)]]), false, 'org1');
    await settle();
    expect(fetched).toEqual([]);
    expect(disk.get(`blobs/${sha(map)}.jpg`)).toEqual(map);
    expect(disk.get(`blobs/${sha(audio)}.mp3`)).toEqual(audio);
    expect(files.studyFolder.present.has(files.studyFolder.nameOf(MAP))).toBe(false);
    expect(noted.sort()).toEqual([sha(map), sha(audio)].sort());
    expect(files.studyCounts('luke1')).toMatchObject({ here: 2, total: 2, refused: 0 });
  });

  it('leaves a kept file whose bytes FIA changed, and fetches LangQuest\'s copy once online', async () => {
    const files = await keptByAddress();
    const ahead = await import('../src/study/guideFilesAhead.native');
    const newer = sha(new TextEncoder().encode('the map of Galilee, redrawn'));
    const g = guide({ map: newer, step: sha(audio) });
    ahead.setGuideFilesWanted(new Map([['luke1', ahead.guideStoredFiles(g)]]), false, 'org1');
    await settle();
    expect(fetched).toEqual([]);
    expect(files.studyFolder.present.has(files.studyFolder.nameOf(MAP))).toBe(true);
    expect(ahead.guideFileCounts('luke1').guides).toEqual({ here: 1, total: 2 });
    ahead.setGuideFilesWanted(new Map([['luke1', ahead.guideStoredFiles(g)]]), true, 'org1');
    await settle();
    expect(fetched).toEqual([newer]);
    expect(ahead.guideFileCounts('luke1').guides).toEqual({ here: 2, total: 2 });
  });
});

// 2026-12-03: a new phone's guide files all failed as offline within a second while the home connection was full.
// Here they were tried again only when the kept passages or their guides changed, which on a quiet language is never.
describe('guide files after a moment without a connection', () => {
  beforeEach(() => {
    disk.clear(); content.clear(); kv.clear(); stored.clear(); fetched.length = 0; noted.length = 0; down.clear(); vi.resetModules();
    vi.useFakeTimers();
  });
  afterEach(() => { vi.useRealTimers(); });
  const files = Array.from({ length: 10 }, (_, i) => ({ hash: sha(new TextEncoder().encode(`file ${i}`)), format: 'jpg' as const }));

  it('stop at the first failure and go on half a minute later, though nothing else changes', async () => {
    const ahead = await import('../src/study/guideFilesAhead.native');
    for (const f of files) down.add(f.hash);
    ahead.setGuideFilesWanted(new Map([['mat1', files]]), true, 'org1');
    await vi.advanceTimersByTimeAsync(10);
    // The two fetches under way failed; the other eight were not asked for.
    expect(fetched).toHaveLength(2);
    down.clear();
    await vi.advanceTimersByTimeAsync(30_000 + 1010);
    expect(ahead.guideFileCounts('mat1').guides).toEqual({ here: 10, total: 10 });
    // Each counted under the type it comes with, for the download's sheet: a guide's when not said.
    const typed = files.map((f, i) => ({ ...f, ...(i < 3 ? { type: 'helps' as const } : i < 4 ? { type: 'videos' as const } : {}) }));
    ahead.setGuideFilesWanted(new Map([['mat1', typed]]), true, 'org1');
    expect(ahead.guideFileCounts('mat1')).toEqual({ guides: { here: 6, total: 6 }, helps: { here: 3, total: 3 }, videos: { here: 1, total: 1 } });
  });

  it('wait longer each time the connection stays away, and start over once one comes', async () => {
    const ahead = await import('../src/study/guideFilesAhead.native');
    down.add(files[0]!.hash);
    ahead.setGuideFilesWanted(new Map([['mat1', files.slice(0, 1)]]), true, 'org1');
    await vi.advanceTimersByTimeAsync(10);
    expect(fetched).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(30_000 + 1010);
    expect(fetched).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetched).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(60_000 + 1010);
    expect(fetched).toHaveLength(3);
    down.clear();
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 1010);
    expect(ahead.guideFileCounts('mat1').guides).toEqual({ here: 1, total: 1 });
  });
});

// 2026-12-04: a phone whose app was locked had no session, and its pass asked for all 900 guide files still to come,
// each refused at once ("Not signed in."). Each change to the language in the next minute then walked all 900 again,
// each refused at once as not due yet: 7,161 failures noted in ten minutes.
describe('guide files the phone cannot fetch now', () => {
  beforeEach(() => {
    disk.clear(); content.clear(); kv.clear(); stored.clear(); fetched.length = 0; noted.length = 0; down.clear(); vi.resetModules();
    waiting.clear(); expected.length = 0; signedOut = false;
    vi.useFakeTimers();
  });
  afterEach(() => { vi.useRealTimers(); });
  const files = Array.from({ length: 10 }, (_, i) => ({ hash: sha(new TextEncoder().encode(`file ${i}`)), format: 'jpg' as const }));

  it('stop at the first refusal while no one is signed in, and come once someone is', async () => {
    const ahead = await import('../src/study/guideFilesAhead.native');
    signedOut = true;
    ahead.setGuideFilesWanted(new Map([['mat1', files]]), true, 'org1');
    await vi.advanceTimersByTimeAsync(10);
    // The two asked for at once were refused; the other eight were not asked for.
    expect(fetched).toHaveLength(2);
    expect(expected).toEqual(['guide files ahead:auth', 'guide files ahead:auth']);
    signedOut = false;
    // Signing in opens the language again, which hands over the same list.
    ahead.setGuideFilesWanted(new Map([['mat1', files]]), true, 'org1');
    await vi.advanceTimersByTimeAsync(1010);
    expect(ahead.guideFileCounts('mat1').guides).toEqual({ here: 10, total: 10 });
  });

  it('pass over a file refused less than a minute ago, without asking for it or noting it again', async () => {
    const ahead = await import('../src/study/guideFilesAhead.native');
    for (const f of files.slice(2)) waiting.add(f.hash);
    ahead.setGuideFilesWanted(new Map([['mat1', files]]), true, 'org1');
    await vi.advanceTimersByTimeAsync(10);
    expect(ahead.guideFileCounts('mat1').guides).toEqual({ here: 2, total: 10 });
    expect(expected).toEqual([]);
  });
});

// 2026-12-16: 928 library files came to a newcomer's phone from a teammate's, and Genesis still said 39 of 1,821 files:
// a file that lands in the store by another way than this pass's fetch told nobody, so the counts stayed as they were.
describe('a guide file that comes from a teammate\'s phone', () => {
  beforeEach(() => {
    disk.clear(); content.clear(); kv.clear(); stored.clear(); fetched.length = 0; noted.length = 0; down.clear(); storeHeard.clear(); vi.resetModules();
    vi.useFakeTimers();
  });
  afterEach(() => { vi.useRealTimers(); });
  const files = Array.from({ length: 3 }, (_, i) => ({ hash: sha(new TextEncoder().encode(`genesis ${i}`)), format: 'jpg' as const }));

  it('moves the counts, offline, with nothing else changing', async () => {
    const study = await import('../src/study/studyFiles');
    const ahead = await import('../src/study/guideFilesAhead.native');
    ahead.setGuideFilesWanted(new Map([['gen1', files]]), false, 'org1');
    await vi.advanceTimersByTimeAsync(study.STUDY_NEWS_MS + 10);
    const before = study.studyRevision();
    landFromTeammate(files[0]!.hash);
    landFromTeammate(files[1]!.hash);
    await vi.advanceTimersByTimeAsync(study.STUDY_NEWS_MS + 10);
    expect(study.studyRevision()).toBeGreaterThan(before);
    expect(ahead.guideFileCounts('gen1').guides).toEqual({ here: 2, total: 3 });
    expect(fetched).toEqual([]);
    // A file no kept passage's guide names (a recording) moves nothing.
    const after = study.studyRevision();
    landFromTeammate(sha(new TextEncoder().encode('a recording')));
    await vi.advanceTimersByTimeAsync(study.STUDY_NEWS_MS + 10);
    expect(study.studyRevision()).toBe(after);
  });
});
