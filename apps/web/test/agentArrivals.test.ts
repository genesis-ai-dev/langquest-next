import { describe, expect, it } from 'vitest';
import { encodeHlc } from '@langquest-next/core';
import { Arrivals, wantOrigin, wantV2Audio, wantV2Review, wantV2Version } from '../worker/agent/viewReads';

/**
 * A page of the passage list is held whole until its one question about when
 * the server and v2's server received each thing. LAN-399: a language the v2
 * import brought over has up to 79 versions of a chapter, each naming the
 * same recordings, and listing them with include=versions asked about each
 * recording once for every version that named it: about 2.5 million entries
 * held for one page, and the organization's Durable Object ran out of memory
 * on every try. The audio lists (include=audio and approvedAudio) asked the
 * same way, one use for each part. What a page holds must grow with the
 * recordings it names and the lists it builds, not with how often a
 * recording is named.
 */

type Origin = 'app_recording' | 'web_upload' | 'mixed';
const T0 = 1_790_000_000_000;
const imported = (n: number) => encodeHlc(T0 + n, 0, 'v2import');
const hashOf = (i: number) => i.toString(16).padStart(64, '0');
const item = () => ({ v2UploadedAt: null as string | null, origin: 'app_recording' as Origin });
const card = (hash: string) => ({ hash, v2UploadedAt: null as string | null, origin: 'app_recording' as 'app_recording' | 'web_upload' });

describe('the times a page of passages asks for', () => {
  it('holds each recording once, however many versions name it', async () => {
    const VERSIONS = 79;
    const PARTS = 300;
    const parts = Array.from({ length: PARTS }, (_, i) => hashOf(i));
    const arrivals = new Arrivals();
    const versions = Array.from({ length: VERSIONS }, (_, v) => {
      const out = item();
      const ver = { hlc: imported(v), cardHashes: [...parts] };
      wantV2Version(arrivals, ver, out);
      wantOrigin(arrivals, ver, out);
      return out;
    });
    // Three keys a recording (its segment, its file, its upload mark), one kept copy of its hash, and one use a version:
    // not three for each recording in each version.
    expect(arrivals.held).toBe(3 * PARTS + PARTS + 2 * VERSIONS);

    const asked: string[][] = [];
    await arrivals.stamp(async (keys) => {
      asked.push([...keys]);
      return new Map([
        [`v2:segment:${parts[7]}`, '2025-02-02T08:00:00.000Z'],
        [`v2:file:${parts[9]}`, '2025-02-03T08:00:00.000Z'],
        [`v2:upload:${parts[0]}`, '2025-02-01T00:00:00.000Z']
      ]);
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toHaveLength(3 * PARTS);
    // Every version still reads the newest of its recordings' stamps, and one uploaded part of many makes it mixed.
    expect(new Set(versions.map((v) => v.v2UploadedAt))).toEqual(new Set(['2025-02-03T08:00:00.000Z']));
    expect(new Set(versions.map((v) => v.origin))).toEqual(new Set(['mixed']));
  });

  it('reads each version from the one answer: every part uploaded, a part named twice, and work made in Next', async () => {
    const [a, b] = [hashOf(1), hashOf(2)];
    const arrivals = new Arrivals();
    const both = item();
    wantV2Version(arrivals, { hlc: imported(0), cardHashes: [a, b, a] }, both);
    wantOrigin(arrivals, { cardHashes: [a, b, a] }, both);
    const recorded = item();
    wantOrigin(arrivals, { cardHashes: [b, hashOf(3)] }, recorded);
    // A version made in Next asks nothing about v2.
    const madeHere = item();
    wantV2Version(arrivals, { hlc: encodeHlc(T0, 0, 'phone-1'), cardHashes: [hashOf(4)] }, madeHere);
    const asked: string[] = [];
    await arrivals.stamp(async (keys) => {
      asked.push(...keys);
      return new Map([
        [`v2:upload:${a}`, '2025-01-01T00:00:00.000Z'],
        [`v2:upload:${b}`, '2025-01-01T00:00:00.000Z'],
        [`v2:file:${a}`, '2025-01-05T00:00:00.000Z']
      ]);
    });
    expect(both).toEqual({ v2UploadedAt: '2025-01-05T00:00:00.000Z', origin: 'web_upload' });
    expect(recorded.origin).toBe('mixed');
    expect(madeHere.v2UploadedAt).toBeNull();
    expect(asked.filter((k) => k.endsWith(hashOf(4)))).toEqual([]);
  });

  it('holds one use for each audio list, not two for each part', async () => {
    const PASSAGES = 500;
    const PARTS = 90;
    const arrivals = new Arrivals();
    // include=audio and include=approvedAudio on the same imported version: two lists of the same parts a passage.
    const lists = Array.from({ length: PASSAGES }, (_, p) => {
      const hashes = Array.from({ length: PARTS }, (_, i) => hashOf(p * PARTS + i));
      const heard = hashes.map(card);
      const approved = hashes.map(card);
      wantV2Audio(arrivals, heard);
      wantV2Audio(arrivals, approved);
      return [heard, approved];
    });
    // Two keys a part (its file, its upload mark) and one use a list.
    expect(arrivals.held).toBe(2 * PASSAGES * PARTS + 2 * PASSAGES);

    const first = hashOf(0);
    const second = hashOf(1);
    await arrivals.stamp(async () => new Map([
      [`v2:file:${first}`, '2025-03-01T00:00:00.000Z'],
      [`v2:upload:${second}`, '2025-03-02T00:00:00.000Z']
    ]));
    for (const list of lists[0]!) {
      expect(list[0]).toEqual({ hash: first, v2UploadedAt: '2025-03-01T00:00:00.000Z', origin: 'app_recording' });
      expect(list[1]).toEqual({ hash: second, v2UploadedAt: null, origin: 'web_upload' });
      expect(list[2]).toEqual(card(hashOf(2)));
    }
  });

  it('stamps an imported review with v2 time, and asks nothing for a review made in Next', async () => {
    const arrivals = new Arrivals();
    const fromV2 = { v2UploadedAt: null as string | null };
    const madeHere = { v2UploadedAt: null as string | null };
    wantV2Review(arrivals, { id: 'r-v2', hlc: imported(0) }, fromV2);
    wantV2Review(arrivals, { id: 'r-next', hlc: encodeHlc(T0, 0, 'phone-1') }, madeHere);
    const asked: string[] = [];
    await arrivals.stamp(async (keys) => {
      asked.push(...keys);
      return new Map([['v2:review:r-v2', '2025-04-01T00:00:00.000Z']]);
    });
    expect(asked).toEqual(['v2:review:r-v2']);
    expect(fromV2.v2UploadedAt).toBe('2025-04-01T00:00:00.000Z');
    expect(madeHere.v2UploadedAt).toBeNull();
  });

  it('asks nothing when no item wants a time', async () => {
    let asked = 0;
    await new Arrivals().stamp(async () => { asked += 1; return new Map(); });
    await (() => { const a = new Arrivals(); wantV2Audio(a, []); return a.stamp(async () => { asked += 1; return new Map(); }); })();
    expect(asked).toBe(0);
  });
});
