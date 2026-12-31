import { measureUploads } from '../src/testing/uploadPile';

/**
 * A pile of recordings that wait to upload (docs/blobs.md rule 13, LAN-58). The numbers counted
 * here are the same on every run; time is not, so `npm run bench:uploads` says it and this does not.
 */
describe('a pile of recordings that wait to upload', () => {
  it('sends each recording at a cost that does not grow with how many wait', async () => {
    // Why: the old app's work for each file grew with every file still waiting, so a pile cost the
    // square of its size. 8,000 wait here, on a link where each answer takes longer than an upload,
    // which is where every file used to stop the pass and have the whole list worked out again.
    const r = await measureUploads({ recordings: 8000, records: 3, files: 30, callMs: 1500 });
    expect(r.file.count).toBeGreaterThanOrEqual(30);
    // It was the whole list of what waits, 590 KB of it, after each file.
    expect(r.file.writtenKb).toBeLessThan(150);
    // And again for each part recorded with no signal.
    expect(r.record.writtenKb).toBeLessThan(20);
    // Three lists of all 8,000 were made for each file.
    expect(r.workLists).toBeLessThan(r.file.count * 1.5);
  }, 60_000);

  it('sends every recording of the pile, and those recorded last', async () => {
    // Why: a pass goes on with its last list instead of a new one, which must leave no file behind.
    const r = await measureUploads({ recordings: 600, records: 5 });
    expect(r.stored).toBe(605);
  }, 60_000);
});
