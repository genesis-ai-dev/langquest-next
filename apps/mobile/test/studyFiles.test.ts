import type { StudyGuide } from '../src/study/guides';

// A tiny disk: names to contents, their sizes and when they were written, the room left, and which addresses the network refuses.
const disk = new Map<string, string>();
const sizes = new Map<string, number>();
const times = new Map<string, number>();
const room = { free: 10 * 1024 * 1024 * 1024 };
const net = { down: new Set<string>(), refused: new Map<string, number>(), failWith: new Map<string, Error>(), fetched: [] as string[], hold: null as null | Promise<void> };
/** What the folder counted as expected (`noteExpected`): where, and the code. */
const noted: { where: string; code?: string }[] = [];
// What the phone keeps between runs: each language's wish list, and when the lists were first kept.
const kv = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => kv.get(k) ?? null,
    setItem: async (k: string, v: string) => { kv.set(k, v); },
    getAllKeys: async () => [...kv.keys()],
    multiGet: async (keys: string[]) => keys.map((k) => [k, kv.get(k) ?? null])
  }
}));

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: (where: string, _e: unknown, code?: string) => { noted.push({ where, code }); } }));
vi.mock('../src/diagnostics/diagnostics', () => ({ timedTransfer: async (_dir: string, _where: unknown, run: () => Promise<unknown>) => run() }));
vi.mock('expo-file-system', () => {
  // Kept before any test takes the clock over.
  const later = setTimeout;
  class File {
    name: string;
    constructor(dir: { path: string } | string, name?: string) {
      this.name = name ?? String(dir);
    }
    get uri() { return `file:///documents/study/${this.name}`; }
    get exists() { return disk.has(this.name); }
    get size() { return sizes.get(this.name) ?? 1; }
    get modificationTime() { return times.get(this.name) ?? 0; }
    delete() { disk.delete(this.name); }
    /** As the library's: the file moves on another thread, some time after this answers. */
    async move(dest: File) { await new Promise((done) => { later(done, 50); }); this.moveSync(dest); }
    moveSync(dest: File) { disk.set(dest.name, disk.get(this.name) ?? ''); disk.delete(this.name); times.set(dest.name, Date.now()); }
    static async downloadFileAsync(url: string, dest: File) {
      net.fetched.push(url);
      if (net.hold) await net.hold;
      if (net.down.has(url)) throw new Error('offline');
      const failure = net.failWith.get(url);
      if (failure) throw failure;
      // What expo-file-system says when the server answers with an error status.
      const status = net.refused.get(url);
      if (status) throw new Error(`Unable to download a file: response has status: ${status}`);
      disk.set(dest.name, url);
      return dest;
    }
  }
  class Directory {
    path = 'study';
    get exists() { return true; }
    create() {}
    list() { return [...disk.keys()].map((n) => new File(this, n)); }
  }
  return { File, Directory, Paths: { document: 'file:///documents', get availableDiskSpace() { return room.free; } } };
});

const guide = (urls: { step?: string; photo?: string; film?: string; term?: string }): StudyGuide => ({
  id: 'g', pattern: 'FIA', about: '', source: '', passage: 'Luke 1:1–4',
  steps: [{ id: 's1', title: 'Hear', purpose: '', text: '', audio: { ...(urls.step ? { url: urls.step } : {}), seconds: 30 } }],
  resources: [{ ref: 'm1', kind: 'media', title: 'Pictures', media: [
    ...(urls.photo ? [{ id: 'p', kind: 'photo' as const, title: '', caption: '', url: urls.photo }] : []),
    ...(urls.film ? [{ id: 'f', kind: 'video' as const, title: '', caption: '', url: urls.film }] : [])
  ] }],
  glossary: urls.term ? { t1: { term: 'Theophilus', audioUrl: urls.term } } : {}
});

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('study files kept for offline (decisions.md 61)', () => {
  beforeEach(async () => {
    disk.clear(); sizes.clear(); times.clear(); kv.clear(); room.free = 10 * 1024 * 1024 * 1024;
    net.down.clear(); net.refused.clear(); net.failWith.clear(); noted.length = 0; net.fetched = []; net.hold = null; vi.resetModules(); vi.useRealTimers();
    // Their Bible text is worked out, and they have none: these are about their study files.
    (await import('../src/sync/bibleTextCounts')).publishBibleText({ known: new Set(['mat13', 'luke1', 'luke2']) });
  });

  // Matthew 13 stayed amber at "Only 19 of 23 files": its guide named files FIA's file store answers 403 for (Carl, 2026-11-20).
  it('a file its source refuses is not counted as one to come, and is not asked for again for a day', async () => {
    vi.useFakeTimers();
    const f = await import('../src/study/studyFiles');
    net.refused.set('https://x/gone.mp3', 403);
    net.refused.set('https://x/missing.jpg', 404);
    const want = new Map([['mat13', ['https://x/a.mp3', 'https://x/gone.mp3', 'https://x/missing.jpg']]]);
    f.setStudyWanted(want, true, null, ['mat13']);
    await vi.advanceTimersByTimeAsync(10);
    expect(f.studyCounts('mat13')).toMatchObject({ here: 1, total: 1, refused: 2 });
    // Its recordings are here and the one file that can come has: the passage is ready, and the two are named.
    const { withStudy } = await import('../src/sync/offlineText');
    (await import('../src/sync/referenceCounts')).publishReference({ known: new Set(['mat13']) });
    const audio = { reason: 'chosen' as const, audio: 0, here: 0, toFetch: 0, bytesToFetch: 0, notSent: 0, ready: true };
    expect(withStudy(audio, 'mat13')).toMatchObject({ ready: true, studyHere: 1, studyTotal: 1, studyRefused: 2 });
    // Not asked again in minutes, as a failed one is.
    net.fetched = [];
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 1010);
    f.setStudyWanted(new Map(want), true, null, ['mat13', 'other']);
    await vi.advanceTimersByTimeAsync(10);
    expect(net.fetched).toEqual([]);
    // A day on it is asked again; once the source has it, it comes and counts again.
    net.refused.clear();
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    f.setStudyWanted(new Map(want), true, null, ['mat13']);
    await vi.advanceTimersByTimeAsync(10);
    expect(net.fetched.sort()).toEqual(['https://x/gone.mp3', 'https://x/missing.jpg']);
    expect(f.studyCounts('mat13')).toMatchObject({ here: 3, total: 3, refused: 0 });
  });

  // 2026-12-01: refusals were known only while the app was open, so a phone restarted offline counted them as files to
  // come again, and a newcomer let in offline, which never asked the source, waited for them on a teammate's phone.
  it('a refusal is kept across a restart: offline it still does not count, and online it is not asked again for a day', async () => {
    vi.useFakeTimers();
    net.refused.set('https://x/gone.mp3', 403);
    const want = new Map([['mat13', ['https://x/a.mp3', 'https://x/gone.mp3']]]);
    const first = await import('../src/study/studyFiles');
    first.setStudyWanted(want, true, null, ['mat13']);
    await vi.advanceTimersByTimeAsync(10);
    expect(first.studyCounts('mat13')).toMatchObject({ here: 1, total: 1, refused: 1 });
    // The app starts again, offline.
    vi.resetModules();
    const again = await import('../src/study/studyFiles');
    again.setStudyWanted(new Map(want), false, null, ['mat13']);
    await vi.advanceTimersByTimeAsync(10);
    expect(again.studyCounts('mat13')).toMatchObject({ here: 1, total: 1, refused: 1 });
    // And online within the day it is not asked again at the start.
    vi.resetModules();
    net.fetched = [];
    const online = await import('../src/study/studyFiles');
    online.setStudyWanted(new Map(want), true, null, ['mat13']);
    await vi.advanceTimersByTimeAsync(10);
    expect(net.fetched).toEqual([]);
  });

  it('a failure that says nothing about the file is tried again in minutes, and still counts as to come', async () => {
    vi.useFakeTimers();
    const f = await import('../src/study/studyFiles');
    for (const [url, status] of [['https://x/busy.jpg', 503], ['https://x/slow.jpg', 408], ['https://x/limit.jpg', 429]] as const) net.refused.set(url, status);
    net.down.add('https://x/offline.jpg');
    f.setStudyWanted(new Map([['mat16', ['https://x/busy.jpg', 'https://x/slow.jpg', 'https://x/limit.jpg', 'https://x/offline.jpg']]]), true, null, ['mat16']);
    await vi.advanceTimersByTimeAsync(10);
    expect(f.studyCounts('mat16')).toMatchObject({ here: 0, total: 4, refused: 0 });
    // Android and iPhones word it a little apart.
    expect(f.refusedBy(new Error('Unable to download a file: response has status 403'))).toBe(true);
    expect(f.refusedBy(new Error('Unable to download a file: response has status: 500'))).toBe(false);
    expect(f.refusedBy(new Error('timed out'))).toBe(false);
  });

  // LAN-440: 224 failed downloads in a month were counted only under Expo's catch-all ERR_UNEXPECTED, which names no cause.
  it('a failed download is counted under its cause: refused, its class, or the platform\'s own name for it', async () => {
    vi.useFakeTimers();
    const f = await import('../src/study/studyFiles');
    net.refused.set('https://x/gone.jpg', 404);
    net.down.add('https://x/offline.jpg');
    // How Android's file download rejects: Expo's catch-all code, and the native exception after "Caused by:".
    net.failWith.set('https://x/closed.jpg', Object.assign(new Error('Unable to download a file: → Caused by: java.io.IOException: closed'), { code: 'ERR_UNEXPECTED' }));
    // The one with no connection last: it stops the pass, and the others are tried first.
    f.setStudyWanted(new Map([['mat17', ['https://x/gone.jpg', 'https://x/closed.jpg', 'https://x/offline.jpg']]]), true, null, ['mat17']);
    await vi.advanceTimersByTimeAsync(10);
    const codes = noted.filter((n) => n.where === 'study file download').map((n) => n.code);
    expect(codes).toContain('refused');
    expect(codes).toContain('offline');
    expect(codes).toContain('IOException');
    expect(codes).not.toContain('ERR_UNEXPECTED');
  });

  it('takes step audio, pictures and glossary audio along, but not films', async () => {
    const { studyUrls } = await import('../src/study/studyFiles');
    expect(studyUrls(guide({ step: 'https://x/a.mp3', photo: 'https://x/p.jpg', film: 'https://x/f.mp4', term: 'https://x/t.mp3' })).sort())
      .toEqual(['https://x/a.mp3', 'https://x/p.jpg', 'https://x/t.mp3']);
  });

  // FIA moves its files when it publishes a new version (Luke, 2026-12-02): an address beside a hash is not kept, the file comes from LangQuest's copy.
  it('leaves out an address whose file the guide names by hash too, but not one in a format the store does not keep', async () => {
    const { studyUrls } = await import('../src/study/studyFiles');
    const g = guide({ step: 'https://x/a.mp3', photo: 'https://x/p.jpg', term: 'https://x/t.mp3' });
    g.steps[0]!.audio.file = { hash: 'a'.repeat(64), format: 'mp3' };
    g.resources[0]!.media![0]!.file = { hash: 'b'.repeat(64), format: 'tif' };
    g.glossary!.t1!.audioFile = { hash: 'c'.repeat(64), format: 'mp3' };
    expect(studyUrls(g)).toEqual(['https://x/p.jpg']);
  });

  it('downloads what a kept passage wants while online, and plays the local copy after', async () => {
    const f = await import('../src/study/studyFiles');
    const urls = ['https://x/a.mp3', 'https://x/p.jpg'];
    expect(f.studyUri(urls[0])).toBe(urls[0]);
    f.setStudyWanted(new Map([['luke1', urls]]), true);
    await settle();
    expect(f.studyCounts('luke1')).toMatchObject({ here: 2, total: 2, refused: 0 });
    expect(f.studyUri(urls[0])).toMatch(/^file:\/\/\/documents\/study\/.+\.mp3$/);
    expect(f.studyCounts('other')).toMatchObject({ here: 0, total: 0, refused: 0 });
  });

  // The 2026-11-24 review (item 20): a team's own guide names its files by hash; they count too, so the passage is not ready without them.
  it('counts the files a team\'s guide names by hash with the rest, as the download ahead tells them', async () => {
    const f = await import('../src/study/studyFiles');
    f.setStudyWanted(new Map([['luke1', ['https://x/a.mp3']]]), false);
    f.countStoredStudyFiles({ counts: (units) => ({ ...f.noStudyCounts(), ...(units === 'luke1' ? { guides: { here: 1, total: 3 } } : {}) }), coming: () => false, comingCount: () => 0 });
    expect(f.studyCounts('luke1')).toMatchObject({ here: 1, total: 4, refused: 0 });
    expect(f.studyCounts('other')).toMatchObject({ here: 0, total: 0, refused: 0 });
  });

  it('offline, it counts what is missing and fetches nothing', async () => {
    const f = await import('../src/study/studyFiles');
    f.setStudyWanted(new Map([['luke1', ['https://x/a.mp3']]]), false);
    await settle();
    expect(net.fetched).toEqual([]);
    expect(f.studyCounts('luke1')).toMatchObject({ here: 0, total: 1, refused: 0 });
  });

  it('a dead link is not retried on every pass', async () => {
    const f = await import('../src/study/studyFiles');
    net.down.add('https://x/dead.jpg');
    const want = new Map([['luke1', ['https://x/dead.jpg']]]);
    f.setStudyWanted(want, true);
    await settle();
    f.setStudyWanted(want, true);
    await settle();
    expect(net.fetched).toEqual(['https://x/dead.jpg']);
    expect([...disk.keys()].some((n) => n.endsWith('.part'))).toBe(false);
  });

  it('a wish list sent again mid-download does not start the same file twice', async () => {
    // Why: the prefetcher re-sends on every fold; a second start into the same staging file broke both.
    const f = await import('../src/study/studyFiles');
    let release!: () => void;
    net.hold = new Promise((r) => { release = r; });
    const want = new Map([['luke1', ['https://x/a.mp3', 'https://x/p.jpg', 'https://x/m.jpg']]]);
    f.setStudyWanted(want, true);
    f.setStudyWanted(new Map(want), true);
    f.setStudyWanted(new Map(want), true);
    release();
    await new Promise((r) => setTimeout(r, 10));
    expect(net.fetched.sort()).toEqual(['https://x/a.mp3', 'https://x/m.jpg', 'https://x/p.jpg']);
    expect(f.studyCounts('luke1')).toMatchObject({ here: 3, total: 3, refused: 0 });
  });

  it('a failed file is tried again later without anyone asking', async () => {
    vi.useFakeTimers();
    const f = await import('../src/study/studyFiles');
    net.down.add('https://x/p.jpg');
    f.setStudyWanted(new Map([['luke1', ['https://x/p.jpg']]]), true);
    await vi.advanceTimersByTimeAsync(10);
    expect(f.studyCounts('luke1').here).toBe(0);
    net.down.clear();
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 1010);
    expect(f.studyCounts('luke1').here).toBe(1);
  });

  // 2026-12-03: a new phone's 108 guide files all failed as offline within a second at 21:15:30, while the home
  // connection was full, and then waited the five minutes a failed file waits: "Waiting to download your passages".
  it('a moment without a connection stops the download, which goes on half a minute later', async () => {
    vi.useFakeTimers();
    const f = await import('../src/study/studyFiles');
    const urls = Array.from({ length: 20 }, (_, i) => `https://x/${i}.jpg`);
    for (const u of urls) net.down.add(u);
    f.setStudyWanted(new Map([['mat1', urls]]), true, null, ['mat1']);
    await vi.advanceTimersByTimeAsync(10);
    // The two downloads under way failed; the other eighteen were not asked for.
    expect(net.fetched).toHaveLength(2);
    expect(f.studyComing('mat1')).toBe(false);
    net.down.clear();
    await vi.advanceTimersByTimeAsync(30_000 + 1010);
    expect(f.studyCounts('mat1')).toMatchObject({ here: 20, total: 20, refused: 0 });
  });

  it('while the connection stays away it waits longer each time, and a file that comes starts the waits over', async () => {
    vi.useFakeTimers();
    const f = await import('../src/study/studyFiles');
    net.down.add('https://x/a.jpg');
    f.setStudyWanted(new Map([['mat1', ['https://x/a.jpg', 'https://x/b.jpg']]]), true, null, ['mat1']);
    await vi.advanceTimersByTimeAsync(10);
    const tries = () => net.fetched.filter((u) => u.endsWith('a.jpg')).length;
    expect(tries()).toBe(1);
    // b came beside it, so the first wait is half a minute.
    await vi.advanceTimersByTimeAsync(30_000 + 1010);
    expect(tries()).toBe(2);
    // Nothing came then: two minutes next, then ten.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(tries()).toBe(2);
    await vi.advanceTimersByTimeAsync(60_000 + 1010);
    expect(tries()).toBe(3);
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(tries()).toBe(3);
    net.down.clear();
    await vi.advanceTimersByTimeAsync(60_000 + 1010);
    expect(f.studyCounts('mat1')).toMatchObject({ here: 2, total: 2, refused: 0 });
  });

  it('an address that failed so is asked for after the rest, so one host out of reach never holds them back', async () => {
    vi.useFakeTimers();
    const f = await import('../src/study/studyFiles');
    const dead = ['https://gone.example/1.jpg', 'https://gone.example/2.jpg'];
    for (const u of dead) net.down.add(u);
    const ok = ['https://x/a.jpg', 'https://x/b.jpg', 'https://x/c.jpg', 'https://x/d.jpg'];
    f.setStudyWanted(new Map([['mat1', [...dead, ...ok]]]), true, null, ['mat1']);
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(30_000 + 1010);
    expect(f.studyCounts('mat1')).toMatchObject({ here: 4, total: 6, refused: 0 });
  });

  it('a download that never answers is given up, so the others still come', async () => {
    vi.useFakeTimers();
    const f = await import('../src/study/studyFiles');
    net.hold = new Promise(() => {});
    f.setStudyWanted(new Map([['luke1', ['https://x/stuck.jpg']]]), true);
    await vi.advanceTimersByTimeAsync(2 * 60 * 1000 + 10);
    net.hold = null;
    f.setStudyWanted(new Map([['luke1', ['https://x/stuck.jpg', 'https://x/ok.jpg']]]), true);
    await vi.advanceTimersByTimeAsync(10);
    expect(f.hasStudyFile('https://x/ok.jpg')).toBe(true);
  });

  // A kept passage showed "On this device" before its guide had been looked up, then turned amber (Carl, 2026-11-20).
  it('knows a passage only once its guide has been looked up, found or not', async () => {
    const f = await import('../src/study/studyFiles');
    expect(f.studyKnown('luke1')).toBe(false);
    // Looked up, with a guide: its files are wanted. Looked up, with none: nothing to fetch. Still loading: not known.
    f.setStudyWanted(new Map([['luke1', ['https://x/a.mp3']]]), false, null, ['luke1', 'luke2']);
    expect(f.studyKnown('luke1')).toBe(true);
    expect(f.studyKnown('luke2')).toBe(true);
    expect(f.studyKnown('luke3')).toBe(false);
    // Left out, the passages on the wish list are the ones looked up.
    f.setStudyWanted(new Map([['luke3', []]]), false);
    expect(f.studyKnown('luke3')).toBe(true);
    expect(f.studyKnown('luke1')).toBe(false);
  });

  it('the same wishes handed over again tell nobody, so the download buttons do not all redraw after every change', async () => {
    // Why: the prefetcher hands its list over after every change to the language, and every button listens.
    vi.useFakeTimers();
    const f = await import('../src/study/studyFiles');
    let told = 0;
    f.onStudyFiles(() => { told += 1; });
    const want = () => new Map([['luke1', ['https://x/a.mp3', 'https://x/p.jpg']]]);
    const later = () => vi.advanceTimersByTimeAsync(f.STUDY_NEWS_MS);
    f.setStudyWanted(want(), false, null, ['luke1', 'luke2']);
    expect(told).toBe(1);
    f.setStudyWanted(want(), false, null, ['luke2', 'luke1']);
    await later();
    expect(told).toBe(1);
    // One more passage looked up, a different list, or the connection changing is news.
    f.setStudyWanted(want(), false, null, ['luke1', 'luke2', 'luke3']);
    expect(told).toBe(2);
    await later();
    f.setStudyWanted(new Map([['luke1', ['https://x/a.mp3']]]), false, null, ['luke1', 'luke2', 'luke3']);
    expect(told).toBe(3);
    await later();
    f.setStudyWanted(new Map([['luke1', ['https://x/a.mp3']]]), true, null, ['luke1', 'luke2', 'luke3']);
    await later();
    expect(told).toBeGreaterThan(3);
    expect(net.fetched).toEqual(['https://x/a.mp3']);
  });

  // A book's passages bring over a thousand study files, and each arrival redrew every download button on screen (LAN-316).
  it('tells of a burst of arrivals at once and then at most twice a second', async () => {
    vi.useFakeTimers();
    const f = await import('../src/study/studyFiles');
    let told = 0;
    f.onStudyFiles(() => { told += 1; });
    const urls = Array.from({ length: 40 }, (_, i) => `https://x/${i}.jpg`);
    f.setStudyWanted(new Map([['luke1', urls]]), true, null, ['luke1']);
    // The new wish list is told at once; the 40 arrivals after it are gathered.
    expect(told).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.studyCounts('luke1').here).toBe(40);
    expect(told).toBe(1);
    const before = f.studyRevision();
    await vi.advanceTimersByTimeAsync(f.STUDY_NEWS_MS);
    expect(told).toBe(2);
    expect(f.studyRevision()).toBe(before + 1);
  });

  it("says a passage's study files are coming down only while they are", async () => {
    const f = await import('../src/study/studyFiles');
    let release!: () => void;
    net.hold = new Promise((r) => { release = r; });
    f.setStudyWanted(new Map([['luke1', ['https://x/a.mp3', 'https://x/p.jpg', 'https://x/m.jpg']], ['luke2', []]]), true, null, ['luke1', 'luke2']);
    // Two at a time: the third waits its turn, and the passage is coming down all the while.
    expect(f.studyComing('luke1')).toBe(true);
    expect(f.studyComing('luke2')).toBe(false);
    expect(f.studyComing('other')).toBe(false);
    release();
    await new Promise((r) => setTimeout(r, 10));
    expect(f.studyCounts('luke1').here).toBe(3);
    expect(f.studyComing('luke1')).toBe(false);
  });

  it('a file that failed and waits to be tried again is not coming down, nor is anything offline', async () => {
    const f = await import('../src/study/studyFiles');
    net.down.add('https://x/dead.jpg');
    f.setStudyWanted(new Map([['luke1', ['https://x/dead.jpg']]]), true, null, ['luke1']);
    await settle();
    expect(f.studyComing('luke1')).toBe(false);
    f.setStudyWanted(new Map([['luke2', ['https://x/a.mp3']]]), false, null, ['luke2']);
    expect(f.studyComing('luke2')).toBe(false);
  });

  it('a kept passage is ready only when its guide is known and its files are here', async () => {
    const f = await import('../src/study/studyFiles');
    const { withStudy } = await import('../src/sync/offlineText');
    const { offlineLook } = await import('../src/sync/offlineModel');
    const said = (u: ReturnType<typeof withStudy>) => offlineLook(u, { offline: false, downloading: false }).label;
    // Its reference audio is worked out, and it has none: this is about its study guide.
    (await import('../src/sync/referenceCounts')).publishReference({ known: new Set(['luke1', 'luke2']) });
    const audio = { reason: 'chosen' as const, audio: 1, here: 1, toFetch: 0, bytesToFetch: 0, notSent: 0, ready: true };
    // Its guide has not been looked up: its recordings are here, and it is not called ready. Nothing is coming down, so its row says checking.
    expect(withStudy(audio, 'luke1')).toMatchObject({ ready: false, studyUnknown: true, studyTotal: 0 });
    expect(said(withStudy(audio, 'luke1'))).toBe('Checking this device…');
    // Looked up, one file wanted and not here: not ready, and no longer unknown.
    f.setStudyWanted(new Map([['luke1', ['https://x/a.mp3']]]), false, null, ['luke1', 'luke2']);
    expect(withStudy(audio, 'luke1')).toMatchObject({ ready: false, studyUnknown: false, studyHere: 0, studyTotal: 1 });
    // Looked up and it has no guide: ready on its recordings.
    expect(withStudy(audio, 'luke2')).toMatchObject({ ready: true, studyUnknown: false, studyTotal: 0 });
    expect(said(withStudy(audio, 'luke2'))).toBe('On this device');
    expect(said(withStudy(audio, 'luke1'))).toBe('Only 1 of 2 files on this device');
    // The person's own work takes its study guide too.
    expect(withStudy({ ...audio, reason: 'asked' }, 'luke1')).toMatchObject({ ready: false, studyTotal: 1 });
    // Not kept: nothing of its study guide is counted.
    expect(withStudy({ ...audio, reason: null, ready: false }, 'luke1')).toMatchObject({ ready: false, studyTotal: 0, studyUnknown: false });
  });
});

// Reference audio is counted with the rest of a passage's reference material (decision amended 2026-11-23).
describe("a kept passage's reference audio", () => {
  beforeEach(async () => {
    disk.clear(); vi.resetModules(); vi.useRealTimers();
    (await import('../src/sync/bibleTextCounts')).publishBibleText({ known: new Set(['luke1', 'luke2']) });
  });
  const audio = { reason: 'chosen' as const, audio: 1, here: 1, toFetch: 0, bytesToFetch: 0, notSent: 0, ready: true };

  it('keeps a passage from being ready until it is worked out and here', async () => {
    const r = await import('../src/sync/referenceCounts');
    const { withStudy } = await import('../src/sync/offlineText');
    const { offlineLook } = await import('../src/sync/offlineModel');
    const said = (u: ReturnType<typeof withStudy>) => offlineLook(u, { offline: false, downloading: false }).label;
    const f = await import('../src/study/studyFiles');
    f.setStudyWanted(new Map(), false, null, ['luke1']);
    // Not worked out yet: its recordings are here, and it is not called ready.
    expect(withStudy(audio, 'luke1')).toMatchObject({ ready: false, refUnknown: true });
    expect(said(withStudy(audio, 'luke1'))).toBe('Checking this device…');
    // Two chapters wanted, one here: not ready, and counted.
    r.publishReference({ wanted: new Map([['luke1', ['bb:F:LUK:1', 'bb:F:LUK:2']]]), known: new Set(['luke1']), here: new Set(['bb:F:LUK:1']) });
    expect(withStudy(audio, 'luke1')).toMatchObject({ ready: false, refUnknown: false, refHere: 1, refTotal: 2 });
    r.referenceArrived('bb:F:LUK:2');
    expect(withStudy(audio, 'luke1')).toMatchObject({ ready: true, refHere: 2, refTotal: 2 });
    // Not kept: nothing of its reference audio is counted.
    expect(withStudy({ ...audio, reason: null, ready: false }, 'luke1')).toMatchObject({ refHere: 0, refTotal: 0, refUnknown: false });
  });

  it('a chapter that cannot come does not keep the passage from being ready, and is named', async () => {
    const r = await import('../src/sync/referenceCounts');
    const { withStudy } = await import('../src/sync/offlineText');
    (await import('../src/study/studyFiles')).setStudyWanted(new Map(), false, null, ['luke1']);
    r.publishReference({
      wanted: new Map([['luke1', ['a', 'b', 'c']]]), known: new Set(['luke1']), here: new Set(['a']),
      missing: new Map([['b', 'full'], ['c', 'unavailable']])
    });
    expect(r.referenceCounts('luke1')).toEqual({ here: 1, total: 1, full: 1, unavailable: 1 });
    expect(withStudy(audio, 'luke1')).toMatchObject({ ready: true, refFull: 1, refUnavailable: 1 });
  });

  it('says a passage is coming down only while a chapter of it is', async () => {
    const r = await import('../src/sync/referenceCounts');
    r.publishReference({ wanted: new Map([['luke1', ['a', 'b']], ['luke2', ['c']]]), known: new Set(['luke1', 'luke2']), coming: new Set(['b']) });
    expect(r.referenceComing('luke1')).toBe(true);
    expect(r.referenceComing('luke2')).toBe(false);
    r.referenceArrived('b');
    expect(r.referenceComing('luke1')).toBe(false);
    r.forgetReference();
    expect(r.referenceKnown('luke1')).toBe(false);
  });

  it('a passage\'s standing changes with its own files alone, so a file of another redraws no button but that one\'s', async () => {
    const r = await import('../src/sync/referenceCounts');
    const f = await import('../src/study/studyFiles');
    const { referenceStanding } = await import('../src/sync/offlineText');
    r.publishReference({ wanted: new Map([['luke1', ['a', 'b']], ['luke2', ['c']]]), known: new Set(['luke1', 'luke2']) });
    const was = referenceStanding('luke1');
    r.referenceArrived('c');
    expect(referenceStanding('luke1')).toBe(was);
    r.referenceArrived('a');
    const one = referenceStanding('luke1');
    expect(one).not.toBe(was);
    f.setStudyWanted(new Map([['luke2', ['https://x/a.mp3']]]), false, null, ['luke2']);
    expect(referenceStanding('luke1')).toBe(one);
    f.setStudyWanted(new Map([['luke1', ['https://x/a.mp3']]]), false, null, ['luke1']);
    expect(referenceStanding('luke1')).not.toBe(one);
  });

  it('tells screens at once after a quiet spell, then at most twice a second', async () => {
    vi.useFakeTimers();
    const r = await import('../src/sync/referenceCounts');
    let told = 0;
    r.onReferenceFiles(() => { told += 1; });
    r.publishReference({ known: new Set(['luke1']) });
    expect(told).toBe(1);
    for (let i = 0; i < 20; i++) r.referenceArrived(`k${i}`);
    expect(told).toBe(1);
    await vi.advanceTimersByTimeAsync(r.REFERENCE_NEWS_MS);
    expect(told).toBe(2);
  });
});

// Study files were never cleared: a book let go kept its pictures and step audio for good (Carl, 2026-11-23).
// The sheet that follows a download counts by the types the sheet that asked showed, and Bible text with them
// (docs/decisions/2026-12-16-a-downloads-sheet-counts-by-the-lists-types.md).
describe("a kept passage's files by type, and its Bible text", () => {
  beforeEach(() => { disk.clear(); vi.resetModules(); vi.useRealTimers(); });
  const audio = { reason: 'chosen' as const, audio: 1, here: 1, toFetch: 0, bytesToFetch: 0, notSent: 0, ready: true };

  it("counts its files named by address as its guide's, and those named by hash as the type each comes with", async () => {
    const f = await import('../src/study/studyFiles');
    f.countStoredStudyFiles({ counts: () => ({ guides: { here: 1, total: 1 }, helps: { here: 2, total: 3 }, videos: { here: 0, total: 2 } }), coming: () => false, comingCount: () => 0 });
    f.setStudyWanted(new Map([['luke1', ['https://x/a.mp3', 'https://x/b.jpg']]]), false, null, ['luke1']);
    expect(f.studyCounts('luke1')).toEqual({
      here: 3, total: 8, refused: 0, by: { guides: { here: 1, total: 3 }, helps: { here: 2, total: 3 }, videos: { here: 0, total: 2 } }
    });
    const { withStudy } = await import('../src/sync/offlineText');
    expect(withStudy(audio, 'luke1')).toMatchObject({ studyHere: 3, studyTotal: 8, studyBy: { helps: { here: 2, total: 3 } } });
  });

  // A book's one Bible text document counted 28 times, and its picture for each passage that shows it: more files to come than there were.
  it('counts a file that several passages share once, when they are counted together', async () => {
    const f = await import('../src/study/studyFiles');
    const { materialOf } = await import('../src/sync/offlineText');
    f.setStudyWanted(new Map([['luke1', ['https://x/map.jpg', 'https://x/a.mp3']], ['luke2', ['https://x/map.jpg']]]), false, null, ['luke1', 'luke2']);
    (await import('../src/sync/bibleTextCounts')).publishBibleText({ wanted: new Map([['luke1', ['text:doc:B']], ['luke2', ['text:doc:B']]]), known: new Set(['luke1', 'luke2']), here: new Set() });
    (await import('../src/sync/referenceCounts')).publishReference({ wanted: new Map([['luke1', ['bb:F:LUK:1']], ['luke2', ['bb:F:LUK:1', 'bb:F:LUK:2']]]), known: new Set(['luke1', 'luke2']), here: new Set(['bb:F:LUK:1']) });
    expect(materialOf(['luke1', 'luke2'])).toEqual({
      study: { ...f.noStudyCounts(), guides: { here: 0, total: 2 } }, reference: { here: 1, total: 2 }, text: { here: 0, total: 1 }, cannot: 0
    });
    expect(materialOf(['luke2'])).toMatchObject({ study: { guides: { here: 0, total: 1 } }, reference: { here: 1, total: 2 }, text: { here: 0, total: 1 } });
  });

  // Nothing said a guide's files named by hash, or Bible text, were on their way: a book read "Waiting to download" while they came.
  it('says a passage is coming down while its files named by hash or its Bible text are', async () => {
    const f = await import('../src/study/studyFiles');
    const text = await import('../src/sync/bibleTextCounts');
    f.countStoredStudyFiles({ counts: () => f.noStudyCounts(), coming: (id) => id === 'luke1', comingCount: () => 2 });
    expect([f.studyComing('luke1'), f.studyComing('luke2'), f.studyComingCount()]).toEqual([true, false, 2]);
    text.publishBibleText({ wanted: new Map([['luke2', ['text:doc:B', 'text:doc:C']]]), known: new Set(['luke2']), here: new Set() });
    text.bibleTextComes(['text:doc:B', 'text:doc:C']);
    expect([text.bibleTextComing('luke2'), text.bibleTextComing('luke1'), text.bibleTextComingCount()]).toEqual([true, false, 2]);
    text.bibleTextArrived(['text:doc:B']);
    text.bibleTextFailed('text:doc:C');
    expect([text.bibleTextComing('luke2'), text.bibleTextComingCount()]).toEqual([false, 0]);
  });

  it('keeps a passage from being ready until its Bible text is worked out and here, and names what cannot come', async () => {
    const text = await import('../src/sync/bibleTextCounts');
    const { withStudy } = await import('../src/sync/offlineText');
    (await import('../src/study/studyFiles')).setStudyWanted(new Map(), false, null, ['luke1']);
    (await import('../src/sync/referenceCounts')).publishReference({ known: new Set(['luke1']) });
    // Not worked out yet: not ready.
    expect(withStudy(audio, 'luke1')).toMatchObject({ ready: false, textUnknown: true });
    // A library book's document and two chapters from Bible Brain: one here.
    text.publishBibleText({ wanted: new Map([['luke1', ['text:doc:B', 'text:bb:F/LUK/1', 'text:bb:F/LUK/2']]]), known: new Set(['luke1']), here: new Set(['text:doc:B']) });
    expect(withStudy(audio, 'luke1')).toMatchObject({ ready: false, textUnknown: false, textHere: 1, textTotal: 3 });
    // Offline, Bible Brain's cannot come: named, and the passage is ready on the rest.
    text.publishBibleText({ unavailable: new Set(['text:bb:F/LUK/1', 'text:bb:F/LUK/2']) });
    expect(withStudy(audio, 'luke1')).toMatchObject({ ready: true, textHere: 1, textTotal: 1, textUnavailable: 2 });
    // Online again one arrives, and one Bible Brain would not send is named still.
    text.publishBibleText({ unavailable: new Set() });
    text.bibleTextFailed('text:bb:F/LUK/2');
    text.bibleTextArrived(['text:bb:F/LUK/1']);
    expect(text.bibleTextCounts('luke1')).toEqual({ here: 2, total: 2, unavailable: 1 });
    expect(withStudy(audio, 'luke1')).toMatchObject({ ready: true, textUnavailable: 1 });
    // It came after all.
    text.bibleTextArrived(['text:bb:F/LUK/2']);
    expect(text.bibleTextCounts('luke1')).toEqual({ here: 3, total: 3, unavailable: 0 });
    // Not kept: none of it is counted. Another language opens: nothing is known.
    expect(withStudy({ ...audio, reason: null, ready: false }, 'luke1')).toMatchObject({ textHere: 0, textTotal: 0, textUnknown: false });
    text.forgetBibleText();
    expect(text.bibleTextKnown('luke1')).toBe(false);
  });
});

describe('study files a phone clears (decision 2026-11-23-study-files-are-cleared-when-no-kept-passage-needs-them.md)', () => {
  const MB = 1024 * 1024;
  const A = 'https://x/a.jpg';
  const B = 'https://x/b.jpg';
  const alpha = { orgId: 'o', languageId: 'alpha' };
  const beta = { orgId: 'o', languageId: 'beta' };
  const flush = async () => { for (let i = 0; i < 8; i++) await settle(); };
  beforeEach(() => {
    disk.clear(); sizes.clear(); times.clear(); kv.clear(); room.free = 10 * 1024 * 1024 * 1024;
    net.down.clear(); net.refused.clear(); net.failWith.clear(); noted.length = 0; net.fetched = []; net.hold = null; vi.resetModules(); vi.useRealTimers();
  });

  it('clears a let-go passage\'s files when the device is short of room, and keeps the kept passage\'s', async () => {
    const f = await import('../src/study/studyFiles');
    f.setStudyWanted(new Map([['luke1', [A]], ['luke2', [B]]]), true, alpha, ['luke1', 'luke2'], true);
    await flush();
    expect(f.hasStudyFile(A) && f.hasStudyFile(B)).toBe(true);
    room.free = 100 * MB;
    f.setStudyWanted(new Map([['luke1', [A]]]), true, alpha, ['luke1'], true);
    await flush();
    expect(f.hasStudyFile(B)).toBe(false);
    expect(f.hasStudyFile(A)).toBe(true);
    expect(disk.size).toBe(1);
  });

  // FIA's guides came to name their files by hash beside FIA's address (2026-12-02): a book's worth kept by address
  // is past the spare room, and clearing it before the download ahead moves it under its hash would bring it all again.
  it('keeps a file kept by address while it may yet move under its hash, and clears it once it may not', async () => {
    const f = await import('../src/study/studyFiles');
    f.setStudyWanted(new Map([['luke1', [A, B]]]), true, alpha, ['luke1'], true);
    await flush();
    let moving = [B];
    f.keepUntilMoved(() => moving);
    room.free = 100 * MB;
    // The guide now names B by hash: no kept passage wants it by address.
    f.setStudyWanted(new Map([['luke1', [A]]]), true, alpha, ['luke1'], true);
    await flush();
    expect(f.hasStudyFile(B)).toBe(true);
    moving = [];
    f.setStudyWanted(new Map([['luke1', [A]]]), true, alpha, ['luke1'], false);
    f.setStudyWanted(new Map([['luke1', [A]]]), true, alpha, ['luke1'], true);
    await flush();
    expect(f.hasStudyFile(B)).toBe(false);
    expect(f.hasStudyFile(A)).toBe(true);
  });

  it('keeps them while the device has room and they fit the room spared for them, and clears them past it', async () => {
    const f = await import('../src/study/studyFiles');
    f.setStudyWanted(new Map([['luke1', [A]], ['luke2', [B]]]), true, alpha, ['luke1', 'luke2'], true);
    await flush();
    f.setStudyWanted(new Map([['luke1', [A]]]), true, alpha, ['luke1'], true);
    await flush();
    expect(f.hasStudyFile(B)).toBe(true);
    // 300 MB of files no kept passage needs is past the 256 MB spared for them.
    for (const name of disk.keys()) sizes.set(name, 300 * MB);
    f.setStudyWanted(new Map([['luke1', [A]]]), true, alpha, ['luke1'], false);
    f.setStudyWanted(new Map([['luke1', [A]]]), true, alpha, ['luke1'], true);
    await flush();
    expect(f.hasStudyFile(B)).toBe(false);
    expect(f.hasStudyFile(A)).toBe(true);
  });

  // 2026-12-01, Carl's offline test: a book let go offline lost 51 of its study files to the spare room, was kept again,
  // and only a teammate's phone could bring them back. Offline the spare room clears nothing; the first sweep online does.
  it('offline, keeps a let-go passage\'s files past the room spared for them, and clears them once online', async () => {
    const f = await import('../src/study/studyFiles');
    f.setStudyWanted(new Map([['luke1', [A]], ['luke2', [B]]]), true, alpha, ['luke1', 'luke2'], true);
    await flush();
    for (const name of disk.keys()) sizes.set(name, 300 * MB);
    f.setStudyWanted(new Map([['luke1', [A]]]), false, alpha, ['luke1'], true);
    await flush();
    expect(f.hasStudyFile(B)).toBe(true);
    // Kept again, still offline: here, so nothing waits for a teammate's phone.
    f.setStudyWanted(new Map([['luke1', [A]], ['luke2', [B]]]), false, alpha, ['luke1', 'luke2'], true);
    await flush();
    expect(f.studyCounts('luke2')).toMatchObject({ here: 1, total: 1 });
    f.setStudyWanted(new Map([['luke1', [A]]]), false, alpha, ['luke1'], true);
    await flush();
    f.setStudyWanted(new Map([['luke1', [A]]]), true, alpha, ['luke1'], true);
    await flush();
    expect(f.hasStudyFile(B)).toBe(false);
    expect(f.hasStudyFile(A)).toBe(true);
  });

  it('offline, still clears a let-go passage\'s files when the device is short of room for recording', async () => {
    const f = await import('../src/study/studyFiles');
    f.setStudyWanted(new Map([['luke1', [A]], ['luke2', [B]]]), true, alpha, ['luke1', 'luke2'], true);
    await flush();
    room.free = 100 * MB;
    f.setStudyWanted(new Map([['luke1', [A]]]), false, alpha, ['luke1'], true);
    await flush();
    expect(f.hasStudyFile(B)).toBe(false);
    expect(f.hasStudyFile(A)).toBe(true);
  });

  it('keeps a file another language on this phone still needs, by that language\'s saved list', async () => {
    const f = await import('../src/study/studyFiles');
    f.setStudyWanted(new Map([['luke2', [B]]]), true, beta, ['luke2'], true);
    await flush();
    f.setStudyWanted(new Map([['luke1', [A]], ['luke2', [B]]]), true, alpha, ['luke1', 'luke2'], true);
    await flush();
    room.free = 100 * MB;
    f.setStudyWanted(new Map([['luke1', [A]]]), true, alpha, ['luke1'], true);
    await flush();
    expect(f.hasStudyFile(B)).toBe(true);
    expect(kv.get('study-files:wants:o/beta')).toBeDefined();
  });

  it('clears nothing while a kept passage\'s guide is not looked up yet: the list may not name all it needs', async () => {
    const f = await import('../src/study/studyFiles');
    f.setStudyWanted(new Map([['luke1', [A]], ['luke2', [B]]]), true, alpha, ['luke1', 'luke2'], true);
    await flush();
    room.free = 100 * MB;
    f.setStudyWanted(new Map([['luke1', [A]]]), true, alpha, ['luke1'], false);
    await flush();
    expect(f.hasStudyFile(B)).toBe(true);
  });

  it('never clears a file from before this build kept the lists: a language not opened since may need it', async () => {
    kv.set('study-files:since', String(Date.now()));
    const f = await import('../src/study/studyFiles');
    f.setStudyWanted(new Map([['luke2', [B]]]), true, alpha, ['luke2'], true);
    await flush();
    for (const name of disk.keys()) times.set(name, 1);
    room.free = 100 * MB;
    f.setStudyWanted(new Map(), true, alpha, [], true);
    await flush();
    expect(f.hasStudyFile(B)).toBe(true);
  });
});
