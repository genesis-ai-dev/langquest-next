// Study files a teammate's phone hands over by address (src/study/nearbyStudyFiles.native.ts, 2026-11-24):
// FIA's guides name their media only by web address, so they come on the teammate's word, what a kept
// passage needs first, within the folder's spare room for the rest, and are fetched again once online.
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
/** Each file's leading bytes, where a test sets them. */
const raw = new Map<string, Uint8Array>();
const kvFails = { set: false };
/** Every write to what the phone keeps, and every read of a file's bytes: how many, and -1 as the file is closed. */
const writes: { key: string; chars: number }[] = [];
const reads: number[] = [];
/** The addresses kept as a teammate's: the long list and the last few beside it. */
const givenKept = () => ['study-files:nearby', 'study-files:nearby:newest'].flatMap((k) => JSON.parse(kv.get(k) ?? '[]') as string[]).sort();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (k: string) => kv.get(k) ?? null,
    setItem: async (k: string, v: string) => { if (kvFails.set) throw new Error('storage full'); writes.push({ key: k, chars: v.length }); kv.set(k, v); },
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
    moveSync(dest: File) { disk.set(dest.name, disk.get(this.name) ?? ''); disk.delete(this.name); times.set(dest.name, Date.now()); if (raw.has(this.name)) { raw.set(dest.name, raw.get(this.name)!); raw.delete(this.name); } }
    open() {
      const all = raw.get(this.name) ?? new TextEncoder().encode(disk.get(this.name) ?? '');
      return { readBytesSync: (n: number) => { reads.push(n); return all.subarray(0, n); }, close: () => { reads.push(-1); } };
    }
    async bytes() { return raw.get(this.name) ?? new TextEncoder().encode(disk.get(this.name) ?? ''); }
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

vi.mock('../src/sync/blobsModel', () => ({ RECORDING_RESERVE_BYTES: 500 * 1024 * 1024 }));
const cover = { worn: false };
vi.mock('../src/shell/appCovered', () => ({ wornNow: () => cover.worn }));

const settle = () => new Promise((r) => setTimeout(r, 0));
const MB = 1024 * 1024;

async function load() {
  const folder = await import('../src/study/studyFiles');
  const { nearbyStudyLinks: links } = await import('../src/study/nearbyStudyFiles.native');
  return { folder, links };
}

/** How a file of each kind begins. */
const LEADS: Record<string, number[]> = { mp3: [0x49, 0x44, 0x33, 4], jpg: [0xff, 0xd8, 0xff, 0xe0] };

/** A teammate's file arriving: native wrote it to the staging name the address was given. */
async function give(links: Awaited<ReturnType<typeof load>>['links'], url: string, size = MB, lead?: number[]) {
  const stage = links.stage(url);
  if (!stage) return false;
  const name = stage.stagingUri.replace('file:///documents/study/', '');
  disk.set(name, `teammate's ${url}`);
  raw.set(name, new Uint8Array(lead ?? LEADS[url.slice(url.lastIndexOf('.') + 1)] ?? []));
  sizes.set(name, size);
  await links.adopt(url, stage.stagingUri, size);
  return true;
}

describe('study files from a teammate\'s phone', () => {
  beforeEach(() => {
    disk.clear(); sizes.clear(); times.clear(); kv.clear(); raw.clear(); writes.length = 0; reads.length = 0; room.free = 10 * 1024 * 1024 * 1024; kvFails.set = false;
    net.down.clear(); net.refused.clear(); net.failWith.clear(); noted.length = 0; net.fetched = []; net.hold = null; vi.resetModules(); vi.useRealTimers();
    cover.worn = false;
  });

  // The security review's (2026-11-24): bytes no hash holds to anything are shown and played by the phone's own decoders.
  it('refuses bytes that are not a file of the address\'s kind, or larger than a teammate\'s file may be, and keeps no note of them', async () => {
    const { folder, links } = await load();
    folder.setStudyWanted(new Map([['luke1', ['https://fia.bible/a.mp3', 'https://fia.bible/b.jpg']]]), false, null, ['luke1']);
    links.lacking(['https://fia.bible/a.mp3', 'https://fia.bible/b.jpg']);
    await expect(give(links, 'https://fia.bible/a.mp3', MB, [0x4d, 0x5a, 0x90, 0])).rejects.toThrow();
    await expect(give(links, 'https://fia.bible/b.jpg', 9 * MB)).rejects.toThrow();
    expect(folder.hasStudyFile('https://fia.bible/a.mp3')).toBe(false);
    expect(folder.hasStudyFile('https://fia.bible/b.jpg')).toBe(false);
    expect(givenKept()).toEqual([]);
    expect(links.stage('https://fia.bible/a.mp3')!.maxBytes).toBeLessThanOrEqual(8 * MB);
  });

  it('writes the address down before the file takes its name: if it cannot, the file is not kept', async () => {
    const { folder, links } = await load();
    folder.setStudyWanted(new Map([['luke1', ['https://fia.bible/a.mp3']]]), false, null, ['luke1']);
    links.lacking(['https://fia.bible/a.mp3']);
    kvFails.set = true;
    await expect(give(links, 'https://fia.bible/a.mp3')).rejects.toThrow();
    expect(folder.hasStudyFile('https://fia.bible/a.mp3')).toBe(false);
  });

  it("a teammate's file is under its address's name by the time it is said to be here, and so is the one fetched in its place", async () => {
    const { folder, links } = await load();
    const url = 'https://fia.bible/a.mp3';
    // Whether the disk had the file, each time the folder was told it is here.
    const had: boolean[] = [];
    const { present } = folder.studyFolder;
    const set = present.set.bind(present);
    present.set = (name, uri) => { had.push(disk.has(name)); return set(name, uri); };
    folder.setStudyWanted(new Map([['luke1', [url]]]), false, null, ['luke1']);
    links.lacking([url]);
    await give(links, url);
    expect(had).toEqual([true]);
    folder.setStudyWanted(new Map([['luke1', [url]]]), true, null, ['luke1']);
    await vi.waitFor(() => { expect(had.length).toBe(2); }, { timeout: folder.STUDY_NEWS_MS + 1000 });
    expect(had).toEqual([true, true]);
  });

  it('a phone under a cover takes only what its own kept passages need (decision 171)', async () => {
    const { folder, links } = await load();
    folder.setStudyWanted(new Map([['luke1', ['https://fia.bible/a.mp3']]]), false, null, ['luke1']);
    cover.worn = true;
    expect(links.lacking(['https://fia.bible/z.jpg', 'https://fia.bible/a.mp3'])).toEqual(['https://fia.bible/a.mp3']);
    expect(links.stage('https://fia.bible/z.jpg')).toBeNull();
    expect(links.stage('https://fia.bible/a.mp3')).not.toBeNull();
  });

  // Carl, 2026-12-09: a phone that keeps one book is not filled with the others' guides.
  it('lists only what a kept passage needs, takes it under its address, and serves it on', async () => {
    const { folder, links } = await load();
    folder.setStudyWanted(new Map([['luke1', ['https://fia.bible/a.mp3']]]), false, null, ['luke1']);
    expect(links.lacking(['https://fia.bible/z.jpg', 'https://fia.bible/a.mp3'])).toEqual(['https://fia.bible/a.mp3']);
    expect(await give(links, 'https://fia.bible/a.mp3')).toBe(true);
    // The guide's screen finds it as if this phone had downloaded it.
    expect(folder.studyUri('https://fia.bible/a.mp3')).toMatch(/^file:\/\/\/documents\/study\//);
    expect(links.held(['https://fia.bible/a.mp3', 'https://fia.bible/z.jpg'])).toEqual(['https://fia.bible/a.mp3']);
    expect(links.serve('https://fia.bible/a.mp3')).toMatchObject({ uri: folder.studyUri('https://fia.bible/a.mp3') });
    expect(links.serve('https://fia.bible/z.jpg')).toBeNull();
    expect(givenKept()).toEqual(['https://fia.bible/a.mp3']);
  });

  // On a newcomer's join the app has not yet worked out what its passages need: what the inviter offered is its work.
  it('on a join lists every address offered, and takes each as a kept passage\'s, in the room of its own', async () => {
    const { links } = await load();
    const spare = Array.from({ length: 32 }, (_, i) => `https://fia.bible/x${i}.jpg`);
    links.lacking(spare);
    for (const url of spare) expect(await give(links, url, 8 * MB)).toBe(true);
    // The spare room is used up; what the inviter offered still comes.
    expect(links.lacking(['https://fia.bible/z.jpg', 'https://fia.bible/a.mp3'], { join: true })).toEqual(['https://fia.bible/z.jpg', 'https://fia.bible/a.mp3']);
    expect(links.stage('https://fia.bible/z.jpg')).not.toBeNull();
    // The next session is no join: an address no kept passage needs is neither listed nor taken.
    expect(links.lacking(['https://fia.bible/z.jpg'])).toEqual([]);
    expect(links.stage('https://fia.bible/z.jpg')).toBeNull();
  });

  // 2026-12-01: a teammate that said it holds one of these is worth a session.
  it('says the addresses kept passages need whose file is not here', async () => {
    const { folder, links } = await load();
    folder.setStudyWanted(new Map([['luke1', ['https://fia.bible/a.mp3', 'https://fia.bible/b.jpg']], ['luke2', ['https://fia.bible/a.mp3']]]), false, null, ['luke1', 'luke2']);
    expect([...links.neededMissing!()].sort()).toEqual(['https://fia.bible/a.mp3', 'https://fia.bible/b.jpg']);
    // A session lists what it lacks before it takes anything.
    links.lacking(['https://fia.bible/a.mp3']);
    expect(await give(links, 'https://fia.bible/a.mp3')).toBe(true);
    expect(links.neededMissing!()).toEqual(['https://fia.bible/b.jpg']);
  });

  // Carl's test of 2026-12-29: a book's study files downloaded here are news a teammate hears only when the two meet again.
  it('says when the files kept by address changed, and stays the same while they do not', async () => {
    const { folder, links } = await load();
    folder.setStudyWanted(new Map([['luke1', ['https://fia.bible/a.mp3', 'https://fia.bible/b.jpg']]]), false, null, ['luke1']);
    links.lacking(['https://fia.bible/a.mp3', 'https://fia.bible/b.jpg']);
    const none = links.fingerprint!();
    expect(await give(links, 'https://fia.bible/a.mp3')).toBe(true);
    const one = links.fingerprint!();
    expect(one).not.toBe(none);
    expect(links.fingerprint!()).toBe(one);
    expect(await give(links, 'https://fia.bible/b.jpg')).toBe(true);
    expect(links.fingerprint!()).not.toBe(one);
  });

  // 2026-12-01: a file its source refused is one no teammate holds: no reason to meet, nor to bring up the link that moves
  // files. What this phone's source refused it tells a teammate, and a teammate's word stops it waiting.
  it('a refused address is no reason to meet, and refusals pass between this phone and a teammate\'s', async () => {
    const { folder, links } = await load();
    const a = 'https://fia.bible/a.mp3';
    const gone = 'https://fia.bible/gone.jpg';
    folder.setStudyWanted(new Map([['mat13', [a, gone]]]), false, null, ['mat13']);
    expect([...links.neededMissing!()].sort()).toEqual([a, gone]);
    links.noteRefused!([{ url: gone, at: 1000 }]);
    expect(links.neededMissing!()).toEqual([a]);
    expect(links.neededLacking!([gone])).toBe(false);
    expect(links.neededLacking!([a, gone])).toBe(true);
    expect(links.refused!([a, gone])).toEqual([{ url: gone, at: 1000 }]);
    expect(folder.studyCounts('mat13')).toMatchObject({ here: 0, total: 1, refused: 1 });
  });

  it("a teammate's word that a source refused an address stops this phone waiting for it, and online it is asked a day after", async () => {
    vi.useFakeTimers();
    const { folder: f, links } = await load();
    const want = new Map([['mat13', ['https://x/a.mp3', 'https://x/gone.mp3']]]);
    f.setStudyWanted(want, false, null, ['mat13']);
    await vi.advanceTimersByTimeAsync(10);
    expect(f.studyCounts('mat13')).toMatchObject({ here: 0, total: 2, refused: 0 });
    const heard = Date.now() - 60 * 60 * 1000;
    // A time ahead of this phone's clock is taken as now.
    links.noteRefused!([{ url: 'https://x/gone.mp3', at: heard }, { url: 'https://x/later.jpg', at: Date.now() + 10 ** 9 }]);
    expect(f.studyCounts('mat13')).toMatchObject({ here: 0, total: 1, refused: 1 });
    expect(links.refused!(['https://x/gone.mp3', 'https://x/a.mp3'])).toEqual([{ url: 'https://x/gone.mp3', at: heard }]);
    expect(links.refused!(['https://x/later.jpg'])[0]!.at).toBeLessThanOrEqual(Date.now());
    // Online, the file that can come comes; the refused one waits until a day after the teammate heard it refused.
    f.setStudyWanted(new Map(want), true, null, ['mat13']);
    await vi.advanceTimersByTimeAsync(10);
    expect(net.fetched).toEqual(['https://x/a.mp3']);
    await vi.advanceTimersByTimeAsync(23 * 60 * 60 * 1000 + 1000);
    f.setStudyWanted(new Map(want), true, null, ['mat13', 'x']);
    await vi.advanceTimersByTimeAsync(10);
    expect(net.fetched).toEqual(['https://x/a.mp3', 'https://x/gone.mp3']);
    expect(f.studyCounts('mat13')).toMatchObject({ here: 2, total: 2, refused: 0 });
  });

  it('takes files no kept passage needs only while the spare room lasts, and none when the phone is short of room', async () => {
    const { folder, links } = await load();
    folder.setStudyWanted(new Map([['luke1', ['https://fia.bible/a.mp3']]]), false, null, ['luke1']);
    // 255 MB of files no kept passage needs are here already.
    disk.set('old.jpg', 'x');
    sizes.set('old.jpg', 255 * MB);
    vi.resetModules();
    const again = await load();
    again.folder.setStudyWanted(new Map([['luke1', ['https://fia.bible/a.mp3']]]), false, null, ['luke1']);
    again.links.lacking(['https://fia.bible/b.jpg', 'https://fia.bible/c.jpg', 'https://fia.bible/a.mp3']);
    expect(await give(again.links, 'https://fia.bible/b.jpg', 2 * MB)).toBe(true);
    // The spare room is gone: another the passages do not need waits, and one they need still comes.
    expect(again.links.stage('https://fia.bible/c.jpg')).toBeNull();
    expect(await give(again.links, 'https://fia.bible/a.mp3')).toBe(true);
    room.free = 100 * MB;
    expect(again.links.stage('https://fia.bible/d.mp3')).toBeNull();
    void links;
  });

  // The 2026-11-24 review (item 22): a kept passage's files have their own room, bounded too.
  it('takes what a kept passage needs after the spare room is used, within a room of its own', async () => {
    const { folder, links } = await load();
    const spare = Array.from({ length: 32 }, (_, i) => `https://fia.bible/x${i}.jpg`);
    const need = Array.from({ length: 65 }, (_, i) => `https://fia.bible/n${i}.jpg`);
    folder.setStudyWanted(new Map([['luke1', need]]), false, null, ['luke1']);
    links.lacking([...spare, ...need]);
    // Files on a teammate's word no kept passage needs take the whole spare room (32 of 8 MB).
    for (const url of spare) expect(await give(links, url, 8 * MB)).toBe(true);
    expect(links.stage('https://fia.bible/y.jpg')).toBeNull();
    // A kept passage's still come, to a room of their own: 63 of 8 MB, then at most what is left.
    for (const url of need.slice(0, 63)) expect(await give(links, url, 8 * MB)).toBe(true);
    expect(links.stage(need[63]!)!.maxBytes).toBe(8 * MB);
    expect(await give(links, need[63]!, 8 * MB)).toBe(true);
    expect(links.stage(need[64]!)).toBeNull();
    // A later session works it out again from the files here, and finds the same.
    links.lacking(need);
    expect(links.stage(need[64]!)).toBeNull();
  });

  // Carl, 2026-12-02: with the spare room nearly used, a phone's radio refused every file after it, each one an ask.
  it('once one is bigger than the room left, that room takes no more until a session works it out again', async () => {
    const { folder, links } = await load();
    const spare = Array.from({ length: 32 }, (_, i) => `https://fia.bible/x${i}.jpg`);
    const need = ['https://fia.bible/n0.jpg'];
    folder.setStudyWanted(new Map([['luke1', need]]), false, null, ['luke1']);
    links.lacking([...spare, ...need, 'https://fia.bible/y.jpg', 'https://fia.bible/z.jpg']);
    // 31 of 8 MB and one of 7: one MB of the spare room is left.
    for (const url of spare.slice(0, 31)) expect(await give(links, url, 8 * MB)).toBe(true);
    expect(await give(links, spare[31]!, 7 * MB)).toBe(true);
    expect(links.stage('https://fia.bible/y.jpg')!.maxBytes).toBe(MB);
    expect(links.tooBig!('https://fia.bible/y.jpg')).toBe(true);
    expect(links.stage('https://fia.bible/z.jpg')).toBeNull();
    // A kept passage's own room is as it was, and a file over the most one may be is no room's doing.
    expect(links.stage(need[0]!)!.maxBytes).toBe(8 * MB);
    expect(links.tooBig!(need[0]!)).toBe(false);
    expect(await give(links, need[0]!, MB)).toBe(true);
    // The next session works the room out again from the files here.
    links.lacking(['https://fia.bible/z.jpg']);
    expect(links.stage('https://fia.bible/z.jpg')!.maxBytes).toBe(MB);
  });

  // The 2026-11-24 review (item 23): the count is worked out from the files here, so one the folder's clearing deleted no longer counts.
  it('counts only the teammates\' files still here, so room comes back once the folder clears one', async () => {
    const { folder, links } = await load();
    folder.setStudyWanted(new Map([['luke1', ['https://fia.bible/a.mp3']]]), false, null, ['luke1']);
    const spare = Array.from({ length: 32 }, (_, i) => `https://fia.bible/x${i}.jpg`);
    links.lacking(spare);
    for (const url of spare) expect(await give(links, url, 8 * MB)).toBe(true);
    expect(links.stage('https://fia.bible/y.jpg')).toBeNull();
    // The folder's clearing deletes one.
    const name = folder.studyFolder.nameOf(spare[0]!);
    disk.delete(name);
    folder.studyFolder.present.delete(name);
    links.lacking(['https://fia.bible/y.jpg']);
    expect(links.stage('https://fia.bible/y.jpg')).not.toBeNull();
  });

  // A book's guides name over a thousand files, and on an Android each cost half a second (docs/nearby-stability-plan.md).
  it('each file reads only its first bytes and writes only the last few addresses, and a new run knows them all', async () => {
    const { links } = await load();
    const urls = Array.from({ length: 100 }, (_, i) => `https://fia.bible/n${String(i).padStart(3, '0')}.mp3`);
    links.lacking(urls);
    for (const url of urls) expect(await give(links, url, 1000)).toBe(true);
    expect(new Set(reads)).toEqual(new Set([12, -1]));
    expect(reads.filter((n) => n === -1)).toHaveLength(100);
    expect(writes.filter((w) => w.key === 'study-files:nearby').length).toBeLessThanOrEqual(3);
    expect(givenKept()).toEqual(urls);
  });

  // Why: each telling has the book's screen work out its counts again, and a teammate's phone gives several files a second.
  it('tells of a teammate\'s files at once and then every two seconds, and holds back no other news of the folder', async () => {
    const { folder, links } = await load();
    const { TEAMMATE_NEWS_MS } = await import('../src/study/nearbyStudyFiles.native');
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const urls = Array.from({ length: 6 }, (_, i) => `https://fia.bible/quick${i}.mp3`);
    links.lacking(urls);
    let told = 0;
    const off = folder.onStudyFiles(() => { told += 1; });
    for (const url of urls) {
      expect(await give(links, url)).toBe(true);
      await vi.advanceTimersByTimeAsync(TEAMMATE_NEWS_MS / 10);
    }
    expect(told).toBe(1);
    folder.studyFolder.changed();
    expect(told).toBe(2);
    await vi.advanceTimersByTimeAsync(TEAMMATE_NEWS_MS);
    // The rest of the teammate's, together.
    expect(told).toBe(3);
    await vi.advanceTimersByTimeAsync(3 * TEAMMATE_NEWS_MS);
    expect(told).toBe(3);
    off();
    vi.useRealTimers();
  });

  it('a file whose address cannot be written down is not kept', async () => {
    const { links } = await load();
    links.lacking(['https://fia.bible/a.mp3']);
    kvFails.set = true;
    await expect(give(links, 'https://fia.bible/a.mp3')).rejects.toThrow('storage full');
    expect(links.held(['https://fia.bible/a.mp3'])).toEqual([]);
    kvFails.set = false;
    expect(await give(links, 'https://fia.bible/a.mp3')).toBe(true);
    expect(givenKept()).toEqual(['https://fia.bible/a.mp3']);
  });

  it('a file staged for one address never becomes another\'s', async () => {
    const { links } = await load();
    links.lacking([]);
    const stage = links.stage('https://fia.bible/a.mp3')!;
    await expect(links.adopt('https://fia.bible/b.mp3', stage.stagingUri, MB)).rejects.toThrow();
  });

  it('once online, each is fetched again from its address, and one its source refuses goes', async () => {
    const { folder, links } = await load();
    const urls = ['https://fia.bible/a.mp3', 'https://fia.bible/gone.jpg'];
    folder.setStudyWanted(new Map([['luke1', urls]]), false, null, ['luke1']);
    links.lacking(urls);
    for (const url of urls) await give(links, url);
    net.refused.set('https://fia.bible/gone.jpg', 404);
    // Offline: nothing is fetched.
    await new Promise((r) => setTimeout(r, folder.STUDY_NEWS_MS + 50));
    expect(net.fetched).toEqual([]);
    // Online: the folder's news, told at most every STUDY_NEWS_MS, sets it going.
    folder.setStudyWanted(new Map([['luke1', urls]]), true, null, ['luke1']);
    await new Promise((r) => setTimeout(r, folder.STUDY_NEWS_MS + 50));
    for (let i = 0; i < 20 && kv.get('study-files:nearby') !== '[]'; i++) await settle();
    expect(net.fetched).toEqual(expect.arrayContaining(urls));
    expect(givenKept()).toEqual([]);
    // The source's copy replaced the teammate's, and the refused one is gone.
    expect([...disk.values()]).toContain('https://fia.bible/a.mp3');
    expect(folder.hasStudyFile('https://fia.bible/gone.jpg')).toBe(false);
    expect(folder.hasStudyFile('https://fia.bible/a.mp3')).toBe(true);
  });

  // LAN-440: a fetch that fails in a way no class places keeps the platform's own name for it, not only 'other'.
  it('a fetch again that fails with a native error is counted under that error\'s name, and the file is kept to try later', async () => {
    const { folder, links } = await load();
    const url = 'https://fia.bible/a.mp3';
    folder.setStudyWanted(new Map([['luke1', [url]]]), false, null, ['luke1']);
    links.lacking([url]);
    await give(links, url);
    // How Android's file download rejects: Expo's code, and the native exception after "Caused by:".
    net.failWith.set(url, Object.assign(new Error('Unable to download a file: → Caused by: java.io.IOException: closed'), { code: 'ERR_UNEXPECTED' }));
    folder.setStudyWanted(new Map([['luke1', [url]]]), true, null, ['luke1']);
    await new Promise((r) => setTimeout(r, folder.STUDY_NEWS_MS + 50));
    const where = 'study files: a teammate\'s, fetched again';
    for (let i = 0; i < 20 && !noted.some((n) => n.where === where); i++) await settle();
    expect(net.fetched).toContain(url);
    expect(noted).toContainEqual({ where, code: 'IOException' });
    expect(folder.hasStudyFile(url)).toBe(true);
  });

  // The 2026-11-24 review (P12): online, only what a kept passage needs is fetched again; the rest goes once the wish list is whole.
  it('once online, fetches again only what a kept passage needs and lets the rest go', async () => {
    const { folder, links } = await load();
    const need = 'https://fia.bible/a.mp3';
    const spare = 'https://fia.bible/other.jpg';
    folder.setStudyWanted(new Map([['luke1', [need]]]), false, null, ['luke1']);
    links.lacking([need, spare]);
    expect(await give(links, need)).toBe(true);
    expect(await give(links, spare)).toBe(true);
    folder.setStudyWanted(new Map([['luke1', [need]]]), true, { orgId: 'o', languageId: 'l' }, ['luke1'], true);
    await new Promise((r) => setTimeout(r, folder.STUDY_NEWS_MS + 50));
    for (let i = 0; i < 20 && kv.get('study-files:nearby') !== '[]'; i++) await settle();
    expect(net.fetched).toContain(need);
    expect(net.fetched).not.toContain(spare);
    expect(folder.hasStudyFile(spare)).toBe(false);
    expect(givenKept()).toEqual([]);
  });
});
