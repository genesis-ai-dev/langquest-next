import { ORG_STREAM } from '@langquest-next/core';
import type { BlobStore } from '../src/sync/blobs';

// A guide file that failed is not asked for again for a minute (`guideFileWaiting`). That is for a reason of
// the file's own. No connection or no sign-in is about the phone: the download ahead waits for it
// (`offlineRetryMs`, half a minute first), and on 2026-12-04 found such files still held back, so nothing
// asked for them again until the kept passages changed.

let fail: Error | null = null;
let downloads = 0;

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('../src/server/blobTransport', () => ({
  downloadBlob: async (_org: string, stream: string) => {
    expect(stream).toBe(ORG_STREAM);
    downloads++;
    if (fail) throw fail;
  }
}));
vi.mock('../src/diagnostics/diagnostics', () => ({ timedTransfer: async (_d: string, _w: unknown, run: () => Promise<unknown>) => run() }));
vi.mock('../src/library/libraryOrigins', () => ({ noteLibraryFiles: () => {} }));

const ref = { hash: 'a'.repeat(64), format: 'jpg' as const };
const store = { sizeOf: () => 0 } as unknown as BlobStore;

describe('when a guide file is asked for again', () => {
  beforeEach(() => { fail = null; downloads = 0; vi.resetModules(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('holds back a file that failed for a reason of its own for a minute', async () => {
    const { fetchGuideFile, guideFileWaiting, GuideFileHeld } = await import('../src/study/guideFileFetch');
    fail = new Error('Download failed (404)');
    await expect(fetchGuideFile('org1', ref, store)).rejects.toThrow('404');
    expect(guideFileWaiting(ref.hash)).toBe(true);
    // Its own class, so a screen asking meanwhile does not note the failure again (useStudyFileUri.ts).
    await expect(fetchGuideFile('org1', ref, store)).rejects.toBeInstanceOf(GuideFileHeld);
    expect(downloads).toBe(1);
    vi.advanceTimersByTime(60_001);
    expect(guideFileWaiting(ref.hash)).toBe(false);
    fail = null;
    await fetchGuideFile('org1', ref, store);
    expect(downloads).toBe(2);
  });

  it('asks again at once for a file that failed for want of a connection or a sign-in', async () => {
    const { fetchGuideFile, guideFileWaiting } = await import('../src/study/guideFileFetch');
    for (const e of [new Error('Network request failed'), new Error('Not signed in.')]) {
      fail = e;
      await expect(fetchGuideFile('org1', ref, store)).rejects.toThrow(e.message);
      expect(guideFileWaiting(ref.hash)).toBe(false);
    }
    fail = null;
    await fetchGuideFile('org1', ref, store);
    expect(downloads).toBe(3);
  });
});
