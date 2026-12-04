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
/** Files whose last fetch failed less than a minute ago. */
const lately = new Set<string>();
/** What the pass noted as expected failures, by class. */
const failures: string[] = [];
let signedIn = true;
let authListener: ((event: string, session: unknown) => void) | null = null;

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => kv.get(k) ?? null,
    setItem: async (k: string, v: string) => { kv.set(k, v); },
    getAllKeys: async () => [...kv.keys()],
    multiGet: async (keys: string[]) => keys.map((k) => [k, kv.get(k) ?? null])
  }
}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: (_where: string, _e: unknown, code?: string) => { if (code) failures.push(code); } }));
vi.mock('../src/server/auth', () => ({ onAuthChange: (l: (event: string, session: unknown) => void) => { authListener = l; return () => {}; } }));
vi.mock('../src/diagnostics/diagnostics', () => ({ timedTransfer: async (_d: string, _w: unknown, run: () => Promise<unknown>) => run() }));
vi.mock('../src/recording/recorderState', () => ({ isRecording: () => false }));
vi.mock('../src/library/libraryOrigins', () => ({ noteLibraryFiles: (h: string[]) => { noted.push(...h); } }));
vi.mock('../src/study/guideFileFetch', () => ({
  failedLately: (hash: string) => lately.has(hash),
  fetchGuideFile: async (_org: string, ref: { hash: string }) => {
    fetched.push(ref.hash);
    if (lately.has(ref.hash)) throw new Error('Not available yet.');
    if (!signedIn) throw new Error('Not signed in.');
    if (down.has(ref.hash)) throw new Error('Network request failed');
    stored.add(ref.hash);
  }
}));
vi.mock('expo-file-system', () => {
  class File {
    name: string;
    constructor(dir: { path: string } | string, name?: string) { this.name = name ?? String(dir); }
    get uri() { return `file:///documents/${this.name}`; }
    get exists() { return disk.has(this.name); }
    get size() { return disk.get(this.name)?.byteLength ?? 0; }
    get modificationTime() { return 0; }
    async bytes() { const b = disk.get(this.name); if (!b) throw new Error('gone'); return b; }
    delete() { disk.delete(this.name); }
    move(dest: File) { disk.set(dest.name, disk.get(this.name)!); disk.delete(this.name); }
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
    markPresent: (h: string) => { stored.add(h); }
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
    expect(files.studyCounts('luke1')).toEqual({ here: 2, total: 2, refused: 0 });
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
    expect(ahead.guideFileCounts('luke1')).toEqual({ here: 1, total: 2 });
    ahead.setGuideFilesWanted(new Map([['luke1', ahead.guideStoredFiles(g)]]), true, 'org1');
    await settle();
    expect(fetched).toEqual([newer]);
    expect(ahead.guideFileCounts('luke1')).toEqual({ here: 2, total: 2 });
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
    expect(ahead.guideFileCounts('mat1')).toEqual({ here: 10, total: 10 });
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
    expect(ahead.guideFileCounts('mat1')).toEqual({ here: 1, total: 1 });
  });
});

// LAN-379: on shared phones a pass under way when the person signed out asked for every file, each
// refused at once, and later passes met each file's minute of wait, thousands of failures an hour.
describe('guide files while no one is signed in', () => {
  beforeEach(() => {
    disk.clear(); content.clear(); kv.clear(); stored.clear(); fetched.length = 0; noted.length = 0; down.clear();
    lately.clear(); failures.length = 0; signedIn = true; authListener = null; vi.resetModules(); vi.useRealTimers();
  });
  const files = Array.from({ length: 10 }, (_, i) => ({ hash: sha(new TextEncoder().encode(`page ${i}`)), format: 'jpg' as const }));

  it('stop asking at the first refusal, and fetch the rest once someone signs in', async () => {
    const ahead = await import('../src/study/guideFilesAhead.native');
    signedIn = false;
    ahead.setGuideFilesWanted(new Map([['mrk1', files]]), true, 'org1');
    await settle();
    // The two fetches under way were refused; the other eight were not asked for.
    expect(fetched).toHaveLength(2);
    // A list that changes while signed out asks for nothing.
    ahead.setGuideFilesWanted(new Map([['mrk1', files]]), true, 'org1');
    await settle();
    expect(fetched).toHaveLength(2);
    expect(failures).toEqual(['auth', 'auth']);
    signedIn = true;
    authListener?.('SIGNED_IN', { user: { id: 'p1' } });
    await settle();
    expect(ahead.guideFileCounts('mrk1')).toEqual({ here: 10, total: 10 });
  });

  it('skip a file refused less than a minute ago, without counting it as a failure', async () => {
    const ahead = await import('../src/study/guideFilesAhead.native');
    lately.add(files[0]!.hash);
    ahead.setGuideFilesWanted(new Map([['mrk1', files.slice(0, 3)]]), true, 'org1');
    await settle();
    expect(fetched).not.toContain(files[0]!.hash);
    expect(failures).toEqual([]);
    expect(ahead.guideFileCounts('mrk1')).toEqual({ here: 2, total: 3 });
  });
});
