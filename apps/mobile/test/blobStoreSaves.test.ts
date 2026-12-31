// A phone's file store says a file is here only once it is, under its own name (blobs.ts). Why: `File.move` answers
// before the file has moved, and it was not waited for, so a recording whose move failed was called saved, its journal
// entry went, and nothing would have looked for it again (2026-12-24).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => ({ files: new Map<string, Uint8Array>(), full: false }));

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digest: (algorithm: string, bytes: Uint8Array<ArrayBuffer>) => crypto.subtle.digest(algorithm, bytes)
}));
vi.mock('../src/storage/store', () => ({ getFileLedger: async () => null }));
vi.mock('../src/sync/wake', () => ({ onWake: () => () => undefined }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined, reportError: () => 'E-0' }));
vi.mock('expo-file-system', () => {
  class File {
    readonly uri: string;
    constructor(dir: string | { uri: string }, name?: string) { this.uri = name === undefined ? String(dir) : `${(dir as { uri: string }).uri}${name}`; }
    get exists() { return disk.files.has(this.uri); }
    get size() { return disk.files.get(this.uri)?.byteLength ?? 0; }
    async bytes() { return disk.files.get(this.uri)!; }
    delete() { disk.files.delete(this.uri); }
    /** As the library's: the file moves on another thread, some time after this answers. */
    async move(to: File) { await new Promise((done) => { setTimeout(done, 50); }); this.moveSync(to); }
    moveSync(to: File) {
      if (disk.full) throw new Error('ENOSPC');
      disk.files.set(to.uri, disk.files.get(this.uri)!);
      disk.files.delete(this.uri);
    }
  }
  class Directory { exists = true; uri = 'file:///blobs/'; create() {} }
  return { File, Directory, Paths: { document: 'documents', availableDiskSpace: 1e12 } };
});
vi.mock('expo-file-system/legacy', () => ({ readDirectoryAsync: async () => [] }));

const { BlobStore } = await import('../src/sync/blobs');

const RECORDED = 'file:///cache/take.m4a';
const bytes = new TextEncoder().encode('a verse, read aloud');

async function started() {
  const store = new BlobStore(null, null);
  await store.init();
  return store;
}

describe('a file a phone calls saved', () => {
  beforeEach(() => { disk.files.clear(); disk.full = false; });

  it('a recording is under its own name by the time it is called saved', async () => {
    const store = await started();
    disk.files.set(RECORDED, bytes);
    const { ref } = await store.ingest(RECORDED, 'm4a');
    expect(store.exists(ref)).toBe(true);
    expect(store.storedSize(ref)).toBe(bytes.byteLength);
    expect(disk.files.has(RECORDED)).toBe(false);
  });

  it('a recording that could not be moved is not called saved, and is still where it was recorded', async () => {
    const store = await started();
    disk.files.set(RECORDED, bytes);
    disk.full = true;
    await expect(store.ingest(RECORDED, 'm4a')).rejects.toThrow('ENOSPC');
    expect(store.presentView().size).toBe(0);
    expect(disk.files.get(RECORDED)).toEqual(bytes);
    // Tried again once there is room, it is saved.
    disk.full = false;
    const { ref } = await store.ingest(RECORDED, 'm4a');
    expect(store.exists(ref)).toBe(true);
  });

  it.each([['a download', false], ["a teammate's or a backup's file", true]])('%s is here by the time the store says so, and not when its move failed', async (_what, nearby) => {
    const store = await started();
    const ref = { hash: 'a'.repeat(64), format: 'm4a' as const };
    disk.files.set(store.stagingFor(ref, nearby).uri, bytes);
    disk.full = true;
    expect(() => store.commitStaged(ref, bytes.byteLength, nearby)).toThrow('ENOSPC');
    expect(store.has(ref.hash)).toBe(false);
    disk.full = false;
    store.commitStaged(ref, bytes.byteLength, nearby);
    expect(store.has(ref.hash)).toBe(true);
    expect(store.exists(ref)).toBe(true);
  });
});
