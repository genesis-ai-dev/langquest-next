import { describe, expect, it } from 'vitest';
import { encodeHlc } from '@langquest-next/core';
import { Arrivals, wantOrigin, wantV2Version, type Receipts, type VersionOrigin } from '../worker/agent/view';

// LAN-399: a language the v2 import brought over keeps dozens of versions of each chapter, and each version names
// the same parts as the one before. A page of 500 such chapters names hundreds of thousands of parts, three keys
// each, for a tenth as many distinct keys; kept one entry per part until the page was stamped, it ran the
// organization's object out of its 128 MB every time a partner asked for that page.

const imported = (n: number) => encodeHlc(Date.UTC(2025, 1, 1) + n, 0, 'v2import');
const hash = (i: number) => i.toString(16).padStart(64, '0');

/** `versions` versions of one passage, each naming `parts` parts; each version records one part anew, as a re-recorded verse. */
function versionsOf(versions: number, parts: number) {
  return Array.from({ length: versions }, (_, v) => ({
    hlc: imported(v),
    cardHashes: Array.from({ length: parts }, (_, p) => hash(p === v % parts ? 100_000 + v : p))
  }));
}

describe('Arrivals (the times a page asks the database for)', () => {
  it('keeps each key once and one answer per version, however many parts its versions share (LAN-399)', async () => {
    const arrivals = new Arrivals();
    const items = versionsOf(60, 80).map((ver) => {
      const item = { v2UploadedAt: null as string | null, origin: 'app_recording' as VersionOrigin };
      wantV2Version(arrivals, ver, item);
      wantOrigin(arrivals, ver, item);
      return item;
    });
    // 4,800 part references, three keys each: kept per part, 14,400 answers waiting; per version, 120.
    const held = arrivals.held();
    expect(held.answers).toBeLessThanOrEqual(60 * 2);
    // 80 shared parts and 60 re-recorded ones, three keys each.
    expect(held.keys).toBe((80 + 60) * 3);
    let asked: readonly string[] = [];
    const received: Receipts = async (keys) => {
      asked = keys;
      return new Map();
    };
    await arrivals.stamp(received);
    expect(asked).toHaveLength(held.keys);
    expect(new Set(asked).size).toBe(asked.length);
    expect(items.every((i) => i.v2UploadedAt === null && i.origin === 'app_recording')).toBe(true);
  });

  it("gives a version the newest of its parts' v2 stamps, and says uploaded, mixed or recorded from its parts' marks", async () => {
    const arrivals = new Arrivals();
    const [a, b, c] = [hash(1), hash(2), hash(3)];
    const both = { v2UploadedAt: null as string | null, origin: 'app_recording' as VersionOrigin };
    const one = { v2UploadedAt: null as string | null, origin: 'app_recording' as VersionOrigin };
    const made = { v2UploadedAt: null as string | null, origin: 'app_recording' as VersionOrigin };
    wantV2Version(arrivals, { hlc: imported(1), cardHashes: [a, b] }, both);
    wantOrigin(arrivals, { cardHashes: [a, b, a] }, both);
    wantV2Version(arrivals, { hlc: imported(2), cardHashes: [b, c] }, one);
    wantOrigin(arrivals, { cardHashes: [b, c] }, one);
    // Work made in Next asks nothing about v2.
    wantV2Version(arrivals, { hlc: encodeHlc(Date.UTC(2026, 0, 1), 0, 'phone'), cardHashes: [c] }, made);
    const plain = { uploadedAt: null as string | null };
    arrivals.want('submitted:t1', plain);
    const times = new Map([
      [`v2:segment:${a}`, '2025-02-02T08:00:00.000Z'], [`v2:file:${a}`, '2025-02-02T08:05:00.000Z'],
      [`v2:segment:${b}`, '2025-02-03T08:00:00.000Z'],
      [`v2:upload:${a}`, '2025-02-03T08:00:00.000Z'], [`v2:upload:${b}`, '2025-02-03T08:00:00.000Z'],
      ['submitted:t1', '2026-01-01T00:00:00.000Z']
    ]);
    await arrivals.stamp(async (keys) => new Map(keys.flatMap((k) => (times.has(k) ? [[k, times.get(k)!] as const] : []))));
    expect(both).toEqual({ v2UploadedAt: '2025-02-03T08:00:00.000Z', origin: 'web_upload' });
    expect(one).toEqual({ v2UploadedAt: '2025-02-03T08:00:00.000Z', origin: 'mixed' });
    expect(made).toEqual({ v2UploadedAt: null, origin: 'app_recording' });
    expect(plain.uploadedAt).toBe('2026-01-01T00:00:00.000Z');
  });
});
