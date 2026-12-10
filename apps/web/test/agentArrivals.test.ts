import { encodeHlc, type Version } from '@langquest-next/core';
import { Arrivals, wantOrigin, wantV2Version, type VersionOrigin } from '../worker/agent/view';

/**
 * What a page of passages asks the database about when each was received
 * (decisions.md 188). A chapter the v2 import brought over can have dozens
 * of versions of the same recordings; a page of such chapters must keep
 * each question once, not once for each version that names it (LAN-399:
 * the second page of a large imported language ran the object out of memory).
 */

const hash = (i: number) => i.toString(16).padStart(64, '0');
const imported = (n: number, hashes: string[]): Version => ({
  takeId: `take-${n}`, n, by: 'v2', hlc: encodeHlc(1_700_000_000_000 + n, 0, 'v2import'), cardHashes: hashes, parentTakeId: null
});

describe('the receipts a page asks for', () => {
  it('keeps each key once when many versions share their recordings', async () => {
    const parts = Array.from({ length: 100 }, (_, i) => hash(i));
    const arrivals = new Arrivals();
    const items = Array.from({ length: 40 }, (_, i) => {
      const item = { uploadedAt: null as string | null, v2UploadedAt: null as string | null, origin: 'app_recording' as VersionOrigin };
      const ver = imported(i + 1, parts);
      arrivals.want(`submitted:${ver.takeId}`, item);
      wantV2Version(arrivals, ver, item);
      wantOrigin(arrivals, ver, item);
      return item;
    });
    // 100 recordings, three questions each, and one submission per version: not 40 times each recording.
    expect(arrivals.keys).toBe(100 * 3 + 40);

    const asked: string[][] = [];
    const times = new Map<string, string>([
      ['submitted:take-1', '2026-01-01T00:00:00.000Z'],
      [`v2:segment:${hash(0)}`, '2025-02-01T00:00:00.000Z'],
      [`v2:file:${hash(99)}`, '2025-02-09T00:00:00.000Z'],
      ...parts.slice(0, 50).map((h) => [`v2:upload:${h}`, '2025-02-02T00:00:00.000Z'] as [string, string])
    ]);
    await arrivals.stamp(async (keys) => { asked.push([...keys]); return times; });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toHaveLength(340);
    // Every version still gets its own answer: the newest v2 stamp of its parts, and half its parts uploaded.
    expect(items.map((x) => x.v2UploadedAt)).toEqual(items.map(() => '2025-02-09T00:00:00.000Z'));
    expect(items.map((x) => x.origin)).toEqual(items.map(() => 'mixed'));
    expect(items.map((x) => x.uploadedAt)).toEqual(['2026-01-01T00:00:00.000Z', ...items.slice(1).map(() => null)]);
  });

  it('calls a version web_upload only when every one of its parts was uploaded', async () => {
    const arrivals = new Arrivals();
    const both = { origin: 'app_recording' as VersionOrigin };
    const one = { origin: 'app_recording' as VersionOrigin };
    wantOrigin(arrivals, imported(1, [hash(1), hash(2)]), both);
    wantOrigin(arrivals, imported(2, [hash(1), hash(3)]), one);
    const at = '2025-02-02T00:00:00.000Z';
    await arrivals.stamp(async () => new Map([[`v2:upload:${hash(1)}`, at], [`v2:upload:${hash(2)}`, at]]));
    expect([both.origin, one.origin]).toEqual(['web_upload', 'mixed']);
  });
});
