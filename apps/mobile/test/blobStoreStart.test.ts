// A phone's file store at startup: the folder is listed by name alone, and
// each file's size is read afterwards (blobs.ts). Why: a native object and a
// size for every kept file held up each launch, longer the more was kept.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => ({ files: new Map<string, number>(), sized: [] as string[], made: 0, free: 0 }));

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-crypto', () => ({ CryptoDigestAlgorithm: { SHA256: 'SHA-256' } }));
vi.mock('../src/storage/store', () => ({ getFileLedger: async () => null }));
vi.mock('../src/sync/wake', () => ({ onWake: () => () => undefined }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined, reportError: () => 'E-0' }));
vi.mock('expo-file-system', () => {
  class File {
    private readonly name: string;
    constructor(_dir: unknown, name: string) { this.name = name; disk.made++; }
    get uri() { return `file:///blobs/${this.name}`; }
    get exists() { return disk.files.has(this.name); }
    get size() { disk.sized.push(this.name); return disk.files.get(this.name) ?? null; }
    delete() { disk.files.delete(this.name); }
  }
  class Directory {
    exists = true;
    uri = 'file:///blobs/';
    create() {}
    list() { throw new Error('the folder was listed as native objects'); }
  }
  return { File, Directory, Paths: { document: 'documents', get availableDiskSpace() { return disk.free; } } };
});
vi.mock('expo-file-system/legacy', () => ({ readDirectoryAsync: async () => [...disk.files.keys()] }));

const { BlobStore } = await import('../src/sync/blobs');

const GB = 1024 ** 3;
const LIMITS = { minFreeBytes: GB, maxTotalBytes: 2 * GB };
const hash = (n: number) => n.toString(16).padStart(64, '0');
const ref = (n: number) => ({ hash: hash(n), format: 'm4a' as const });

async function started() {
  const store = new BlobStore(null, null);
  await store.init();
  disk.made = 0;
  disk.sized.length = 0;
  return store;
}

describe('a phone\'s file store at startup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    disk.files.clear();
    disk.sized.length = 0;
    disk.made = 0;
    disk.free = 8 * GB;
    for (let i = 1; i <= 100; i++) disk.files.set(`${hash(i)}.m4a`, 1000 + i);
  });

  it('knows every file from its name, with no call to the disk for any of them', async () => {
    const store = new BlobStore(null, null);
    await store.init();
    expect([...store.presentView()].sort()).toEqual(Array.from({ length: 100 }, (_, i) => hash(i + 1)).sort());
    expect(disk.sized).toEqual([]);
    expect(disk.made).toBe(0);
  });

  it('deletes an unfinished download and never counts it', async () => {
    disk.files.set(`${hash(200)}.m4a.part`, 5);
    disk.files.set(`${hash(201)}.wav.nearby.part`, 5);
    disk.files.set('notes.txt', 5);
    const store = await started();
    expect(store.presentView().size).toBe(100);
    expect([...disk.files.keys()].filter((n) => n.endsWith('.part'))).toEqual([]);
  });

  it('reads every size soon after, and tells those that were waiting for them', async () => {
    const store = await started();
    const told = vi.fn();
    store.onChange(told);
    expect(store.sizes().size).toBe(0);
    // A total now would be short, so nothing reports one.
    expect(store.sized).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(store.sizes().size).toBe(100);
    expect(store.sized).toBe(true);
    expect(store.sizes().get(hash(7))).toBe(1007);
    expect(disk.sized).toHaveLength(100);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('answers for one file at once, and reads it once', async () => {
    const store = await started();
    expect(store.sizeOf(hash(3))).toBe(1003);
    expect(store.sizeOf(hash(3))).toBe(1003);
    expect(store.sizeOf(hash(999))).toBeUndefined();
    expect(disk.sized).toEqual([`${hash(3)}.m4a`]);
  });

  it('frees nothing until every size is known, then only what is needed', async () => {
    // Why: a size not yet read counts as nothing freed, so every file on the list would go to make room for one.
    disk.free = GB - 2500;
    const store = await started();
    const list = [ref(1), ref(2), ref(3), ref(4)];
    expect(store.short(LIMITS)).toBe(false);
    expect(store.reclaim([list], LIMITS)).toEqual([]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(store.short(LIMITS)).toBe(true);
    expect(store.reclaim([list], LIMITS)).toEqual([hash(1), hash(2), hash(3)]);
  });

  it('is not short of room while the disk and the cap both have some', async () => {
    const store = await started();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(store.short(LIMITS)).toBe(false);
    expect(store.short({ ...LIMITS, maxTotalBytes: 5000 })).toBe(true);
  });
});
