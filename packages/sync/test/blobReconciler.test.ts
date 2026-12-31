import { HlcClock, isStored } from '@langquest-next/core';
import { reconcileBlobs, reconcilerDeps, runBlobReconciler, type BlobObject, type ReconcilerDeps } from '../src/blobReconciler';
import type { BlobFiles } from '../src/workerBlobs';
import { fakeSupabase } from './fakeSupabase';
import { MemoryStore } from '../src/memoryStore';
import { SyncClient } from '../src/syncClient';
import { FakeServer } from '../src/testing/fakeServer';

/**
 * The reconciler is the server's own check on the bucket, independent of the
 * Worker's confirmation: every object gets one even if it was never
 * recorded, and bytes that do not match their name are invalidated.
 */
async function language(server: FakeServer) {
  const wall = { t: 0 };
  const client = new SyncClient({
    orgId: 'org1', streamId: 'p1', actorId: 'lead', deviceId: 'dA', store: new MemoryStore(),
    transport: server.transportFor(), clock: new HlcClock('dA', () => (wall.t += 1))
  });
  await client.load();
  await client.append('v1.RecordingAdded', {
    recordingId: 'r1', unitId: 'u1', kind: 'target',
    cards: [{ hash: sha('good'), durationMs: 1 }, { hash: sha('other'), durationMs: 1 }]
  });
  await client.sync();
  return client;
}

// Test digest: deterministic stand-in for SHA-256 over the bytes' text.
function sha(text: string): string {
  return `h_${text}`;
}
const digest = async (bytes: Uint8Array) => sha(new TextDecoder().decode(bytes));

function deps(server: FakeServer, objects: BlobObject[], removed: string[] = []): ReconcilerDeps {
  const verdicts: string[] = [];
  return {
    streams: async () => [{ orgId: 'org1', streamId: 'p1' }],
    transport: server.transportFor(),
    listObjects: async () => objects,
    download: async (o) => new TextEncoder().encode(o.hash === sha('good') ? 'good' : 'garbage'),
    remove: async (o) => { removed.push(o.hash); },
    recordBlob: async (_o, _p, hash, size) => {
      verdicts.push(`stored:${hash}:${size}`);
      server.serviceEvent('v1.BlobStored', { hash, size });
    },
    invalidateBlob: async (_o, _p, hash, reason) => {
      verdicts.push(`invalid:${hash}:${reason}`);
      server.serviceEvent('v1.BlobInvalidated', { hash, reason });
    },
    digest,
    verdicts
  } as ReconcilerDeps & { verdicts: string[] };
}

describe('blob reconciler', () => {
  it('confirms objects in the bucket that have no confirmation in the log', async () => {
    const server = new FakeServer();
    await language(server);
    const d = deps(server, [{ orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'wav', size: 4 }]);
    const report = await reconcileBlobs(d, { verify: false });
    expect(report.confirmed).toBe(1);
    expect((d as unknown as { verdicts: string[] }).verdicts).toEqual([`stored:${sha('good')}:4`]);
    // Second pass: nothing to do.
    expect((await reconcileBlobs(d, { verify: false })).confirmed).toBe(0);
  });

  it('counts files the log holds as stored that the bucket does not list, by the rule it repairs with', async () => {
    const server = new FakeServer();
    await language(server);
    server.serviceEvent('v1.BlobStored', { hash: sha('other'), size: 7 });
    const d = deps(server, [{ orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'wav', size: 4 }]);
    const report = await reconcileBlobs(d, { verify: false, countMissing: true });
    expect(report.missing).toBe(1);
    expect(report.confirmed).toBe(1);
  });

  it('counts a stream whose files are all gone when asked, and skips a stream with no files otherwise', async () => {
    const server = new FakeServer();
    await language(server);
    server.serviceEvent('v1.BlobStored', { hash: sha('other'), size: 7 });
    const d = deps(server, []);
    expect((await reconcileBlobs(d, { verify: false, countMissing: true })).missing).toBe(1);
    const quick = await reconcileBlobs(d, { verify: false });
    expect(quick.missing).toBe(0);
    expect(quick.objects).toBe(0);
  });

  it('stops before the next stream when told to, keeping the counts so far in the report it was given', async () => {
    const server = new FakeServer();
    await language(server);
    const d = { ...deps(server, []), streams: async () => [{ orgId: 'org1', streamId: 'p1' }, { orgId: 'org1', streamId: 'p2' }] };
    const report = { streams: 0, objects: 0, missing: 0, confirmed: 0, verified: 0, invalidated: 0, unreadable: [] as string[] };
    let calls = 0;
    await reconcileBlobs(d, { verify: false, report, shouldStop: () => calls++ > 0 });
    expect(report.streams).toBe(1);
  });

  it('with verify on, bytes that do not hash to their name are removed and invalidated', async () => {
    const server = new FakeServer();
    const client = await language(server);
    server.serviceEvent('v1.BlobStored', { hash: sha('other'), size: 7 }); // trigger already confirmed it
    const removed: string[] = [];
    const d = deps(server, [
      { orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'wav', size: 4 },
      { orgId: 'org1', streamId: 'p1', hash: sha('other'), format: 'wav', size: 7 }
    ], removed);
    const report = await reconcileBlobs(d, { verify: true });
    expect(report.invalidated).toBe(1);
    expect(removed).toEqual([sha('other')]);
    await client.sync();
    expect(isStored(client.getState(), sha('good'))).toBe(true);
    expect(isStored(client.getState(), sha('other'))).toBe(false);
  });
});

describe('blob reconciler repair (docs/nearby-sync-plan.md section 6)', () => {
  it('copies a file stored under a format the log does not name to the name it does, does not count it missing once copied, and does it once', async () => {
    // Why: v1.BlobStored records only hash and size, so bytes PUT as H.m4a when phones ask for
    // H.wav would count as safe, and phones would free a copy the server cannot serve.
    const server = new FakeServer();
    await language(server);
    server.serviceEvent('v1.BlobStored', { hash: sha('good'), size: 4 });
    const objects: BlobObject[] = [{ orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'm4a', size: 4 }];
    const copies: string[] = [];
    const d: ReconcilerDeps = {
      ...deps(server, objects),
      copy: async (from, to) => {
        copies.push(`${from.hash}.${from.format}>${to.hash}.${to.format}`);
        objects.push(to);
      }
    };
    // Why missing is 0: the nightly run counted the file before copying it, so a night that
    // repaired everything still said partial (Nov 15 and 16, 2026: 3,329 and 45).
    const first = await reconcileBlobs(d, { verify: false, countMissing: true });
    expect(first.missing).toBe(0);
    expect(first.repaired).toBe(1);
    expect(copies).toEqual([`${sha('good')}.m4a>${sha('good')}.wav`]);
    const second = await reconcileBlobs(d, { verify: false, countMissing: true });
    expect(second.missing).toBe(0);
    expect(second.repaired ?? 0).toBe(0);
    expect(copies).toHaveLength(1);
  });

  it('counts a file missing when its copy still fails after its tries, and reports the failure', async () => {
    const server = new FakeServer();
    await language(server);
    server.serviceEvent('v1.BlobStored', { hash: sha('good'), size: 4 });
    let tries = 0;
    const d: ReconcilerDeps = {
      ...deps(server, [{ orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'm4a', size: 4 }]),
      copy: async () => { tries += 1; throw new Error('Internal Server Error'); }
    };
    const report = await reconcileBlobs(d, { verify: false, countMissing: true, copyRetryMs: [0, 0] });
    expect(tries).toBe(3);
    expect(report.missing).toBe(1);
    expect(report.repaired ?? 0).toBe(0);
    expect(report.unreadable).toEqual([`org1/p1/${sha('good')}: Internal Server Error`]);
  });

  it('tries a failed copy again, so a passing refusal from R2 does not leave a file missing for a day', async () => {
    // Why: Nov 17, 2026 R2 refused 7 of 222 copies with the Worker's 502 "Try again", and phones
    // asked for those 7 files by name and found nothing until the next night.
    const server = new FakeServer();
    await language(server);
    server.serviceEvent('v1.BlobStored', { hash: sha('good'), size: 4 });
    let tries = 0;
    const d: ReconcilerDeps = {
      ...deps(server, [{ orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'm4a', size: 4 }]),
      copy: async () => {
        tries += 1;
        if (tries < 3) throw new Error('upload (502): The file could not be stored just now. Try again.');
      }
    };
    const report = await reconcileBlobs(d, { verify: false, countMissing: true, copyRetryMs: [0, 0] });
    expect(tries).toBe(3);
    expect(report).toMatchObject({ missing: 0, repaired: 1, unreadable: [] });
  });

  it('makes one copy for a name the bucket lacks, when the bytes sit under two other formats', async () => {
    const server = new FakeServer();
    await language(server);
    server.serviceEvent('v1.BlobStored', { hash: sha('good'), size: 4 });
    const copies: string[] = [];
    const d: ReconcilerDeps = {
      ...deps(server, [
        { orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'm4a', size: 4 },
        { orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'mp3', size: 4 }
      ]),
      copy: async (from, to) => { copies.push(`${from.format}>${to.format}`); }
    };
    const report = await reconcileBlobs(d, { verify: false, countMissing: true });
    expect(copies).toEqual(['m4a>wav']);
    expect(report).toMatchObject({ missing: 0, repaired: 1 });
  });

  it('keeps a few copies in flight at once, so thousands fit in the nightly time limit', async () => {
    // Why: Nov 14, 2026 the run copied about 18,000 files one at a time and was stopped at the
    // job's 2-hour limit with 56 languages not looked at.
    const server = new FakeServer();
    const wall = { t: 0 };
    const client = new SyncClient({
      orgId: 'org1', streamId: 'p1', actorId: 'lead', deviceId: 'dA', store: new MemoryStore(),
      transport: server.transportFor(), clock: new HlcClock('dA', () => (wall.t += 1))
    });
    await client.load();
    const hashes = Array.from({ length: 10 }, (_, i) => sha(`part${i}`));
    await client.append('v1.RecordingAdded', { recordingId: 'r1', unitId: 'u1', kind: 'target', cards: hashes.map((hash) => ({ hash, durationMs: 1 })) });
    await client.sync();
    for (const hash of hashes) server.serviceEvent('v1.BlobStored', { hash, size: 4 });
    let inFlight = 0;
    let most = 0;
    const d: ReconcilerDeps = {
      ...deps(server, hashes.map((hash) => ({ orgId: 'org1', streamId: 'p1', hash, format: 'm4a', size: 4 }))),
      copy: async () => {
        most = Math.max(most, ++inFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        inFlight -= 1;
      }
    };
    const report = await reconcileBlobs(d, { verify: false, countMissing: true });
    expect(report).toMatchObject({ missing: 0, repaired: 10 });
    expect(most).toBe(4);
  });
});

describe('blob reconciler, files the bucket lost (LAN-683)', () => {
  /** What the bucket holds now, by a look at one file's names; `listed` is what the pass's listing said before it. */
  function lost(server: FakeServer, listed: BlobObject[], now: BlobObject[] = listed) {
    const asked: string[] = [];
    const d = deps(server, listed) as ReconcilerDeps & { verdicts: string[] };
    d.find = async (_o, _s, hash) => { asked.push(hash); return now.filter((o) => o.hash === hash); };
    return { d, asked };
  }
  const file = (hash: string, format = 'wav'): BlobObject => ({ orgId: 'org1', streamId: 'p1', hash, format, size: 4 });

  it('tells phones once that a file is gone, and counts it missing each night until it is back', async () => {
    const server = new FakeServer();
    const client = await language(server);
    server.serviceEvent('v1.BlobStored', { hash: sha('good'), size: 4 });
    server.serviceEvent('v1.BlobStored', { hash: sha('other'), size: 4 });
    const { d } = lost(server, [file(sha('good'))]);
    expect(await reconcileBlobs(d, { verify: false, countMissing: true })).toMatchObject({ missing: 1, marked: 1 });
    await client.sync();
    expect(isStored(client.getState(), sha('other'))).toBe(false);
    expect(isStored(client.getState(), sha('good'))).toBe(true);
    // Why: the ops dashboard's urgent line reads the last night's count; a file still lost must not clear it.
    expect(await reconcileBlobs(d, { verify: false, countMissing: true })).toMatchObject({ missing: 1, marked: 0 });
    expect(d.verdicts).toHaveLength(1);
    const back = lost(server, [file(sha('good')), file(sha('other'))]).d;
    expect(await reconcileBlobs(back, { verify: false, countMissing: true })).toMatchObject({ missing: 0, confirmed: 1 });
    await client.sync();
    expect(isStored(client.getState(), sha('other'))).toBe(true);
  });

  it('looks again before it says a file is gone: one that arrived since the listing is not missing', async () => {
    const server = new FakeServer();
    await language(server);
    server.serviceEvent('v1.BlobStored', { hash: sha('good'), size: 4 });
    const { d, asked } = lost(server, [], [file(sha('good'))]);
    expect(await reconcileBlobs(d, { verify: false, countMissing: true })).toMatchObject({ missing: 0, marked: 0 });
    expect(asked).toEqual([sha('good')]);
    expect(d.verdicts).toEqual([]);
  });

  it('does not say a file is gone while its bytes sit under another format', async () => {
    const server = new FakeServer();
    await language(server);
    server.serviceEvent('v1.BlobStored', { hash: sha('good'), size: 4 });
    const { d } = lost(server, [file(sha('good'), 'm4a')]);
    d.copy = async () => { throw new Error('Internal Server Error'); };
    expect(await reconcileBlobs(d, { verify: false, countMissing: true, copyRetryMs: [] })).toMatchObject({ missing: 1, marked: 0 });
    expect(d.verdicts).toEqual([]);
  });

  it('marks no more files in one pass than its limit, and counts them all', async () => {
    // Why: a verdict makes every phone that holds the file send it, on its person's data. A wrong bucket would name them all.
    const server = new FakeServer();
    await language(server);
    for (let i = 0; i < 10; i += 1) server.serviceEvent('v1.BlobStored', { hash: sha(`f${i}`), size: 4 });
    const { d } = lost(server, []);
    expect(await reconcileBlobs(d, { verify: false, countMissing: true, lookAtMost: 6 })).toMatchObject({ missing: 10, marked: 6 });
    expect(await reconcileBlobs(d, { verify: false, countMissing: true, lookAtMost: 6 })).toMatchObject({ missing: 10, marked: 4 });
  });
});

describe('blob reconciler, a lost file the second copy has (docs/decisions/2026-12-31-a-lost-recording-comes-back-from-the-second-copy-first.md)', () => {
  const file = (hash: string, format = 'wav'): BlobObject => ({ orgId: 'org1', streamId: 'p1', hash, format, size: 4 });

  /** A bucket that holds `bucket`, and a second copy that holds `second`, or gives no answer. */
  async function nights(o: { bucket?: BlobObject[]; second: string[] | 'down'; stored?: string[]; said?: string[] }) {
    const server = new FakeServer();
    const client = await language(server);
    for (const hash of o.stored ?? [sha('good'), sha('other')]) server.serviceEvent('v1.BlobStored', { hash, size: 4 });
    for (const hash of o.said ?? []) server.serviceEvent('v1.BlobInvalidated', { hash, reason: 'not in the bucket' });
    const bucket = o.bucket ?? [];
    const second = { has: o.second, asked: [] as { hash: string; format: string | undefined }[] };
    const d = deps(server, bucket) as ReconcilerDeps & { verdicts: string[] };
    d.listObjects = async () => [...bucket];
    d.find = async (_o, _s, hash) => bucket.filter((x) => x.hash === hash);
    d.bringBack = async ({ hash, format }) => {
      second.asked.push({ hash, format });
      if (second.has === 'down') return 'no answer';
      if (!second.has.includes(hash)) return 'none';
      bucket.push(file(hash));
      return { size: 4 };
    };
    d.payloadsOf = async (_o, _s, ids) => server.stream('org1', 'p1').filter((e) => ids.includes(e.id)).map((e) => e.payload);
    const night = (more: Partial<Parameters<typeof reconcileBlobs>[1]> = {}) => reconcileBlobs(d, { verify: false, countMissing: true, ...more });
    return { server, client, bucket, second, verdicts: d.verdicts, night };
  }

  it('puts it back and tells phones nothing, so no phone sends it on its person\'s data', async () => {
    const n = await nights({ bucket: [file(sha('good'))], second: [sha('other')] });
    expect(await n.night()).toMatchObject({ objects: 2, missing: 0, restored: 1, marked: 0, confirmed: 0 });
    // It asks for the file under the format the log names it with.
    expect(n.second.asked).toEqual([{ hash: sha('other'), format: 'wav' }]);
    expect(n.verdicts).toEqual([]);
    await n.client.sync();
    expect(isStored(n.client.getState(), sha('other'))).toBe(true);
    expect(await n.night()).toMatchObject({ missing: 0, restored: 0 });
  });

  it('tells phones only when the second copy has none either', async () => {
    const n = await nights({ second: [sha('good')] });
    expect(await n.night()).toMatchObject({ missing: 1, restored: 1, marked: 1, notAsked: 0 });
    expect(n.verdicts).toEqual([`invalid:${sha('other')}:not in the bucket`]);
  });

  it('says nothing of a file when the second copy gives no answer, counts it, and asks again the next night', async () => {
    // Why: Backblaze down is no word on the file. Telling phones on a guess spends their people's data on what is safe there.
    const n = await nights({ second: 'down' });
    expect(await n.night()).toMatchObject({ missing: 2, notAsked: 2, restored: 0, marked: 0 });
    expect(n.verdicts).toEqual([]);
    n.second.has = [sha('good'), sha('other')];
    expect(await n.night()).toMatchObject({ missing: 0, notAsked: 0, restored: 2, marked: 0 });
    expect(n.verdicts).toEqual([]);
  });

  it('says that a file is stored again when the log said it was gone and it came back', async () => {
    // Why: until the log says so, every phone that holds the file goes on sending it.
    const n = await nights({ bucket: [file(sha('good'))], second: [sha('other')], said: [sha('other')] });
    expect(await n.night()).toMatchObject({ missing: 0, restored: 1, marked: 0 });
    expect(n.verdicts).toEqual([`stored:${sha('other')}:4`]);
    await n.client.sync();
    expect(isStored(n.client.getState(), sha('other'))).toBe(true);
    await n.night();
    expect(n.verdicts).toHaveLength(1);
  });

  it('brings back no more files in one pass than its limit, and leaves the rest missing for the next', async () => {
    // Why: a wrong bucket or a listing that came back empty would name every file there is.
    const all = Array.from({ length: 10 }, (_, i) => sha(`f${i}`));
    const n = await nights({ second: all, stored: all });
    expect(await n.night({ lookAtMost: 6 })).toMatchObject({ missing: 4, restored: 6, marked: 0, notAsked: 0 });
    expect(await n.night({ lookAtMost: 6 })).toMatchObject({ missing: 0, restored: 4 });
    expect(n.verdicts).toEqual([]);
  });

  it('files nobody has take no turn from the files lost since', async () => {
    const gone = Array.from({ length: 5 }, (_, i) => sha(`gone${i}`));
    const n = await nights({ second: [sha('new')], stored: [...gone, sha('new')], said: gone });
    expect(await n.night({ lookAtMost: 3 })).toMatchObject({ missing: 5, restored: 1, marked: 0 });
    // Those are asked for too, a few each night: the second copy may have one by now.
    expect(n.second.asked).toHaveLength(4);
  });

  it('stops at the next file when the job must stop or its time is up, and counts the rest as missing', async () => {
    const all = Array.from({ length: 20 }, (_, i) => sha(`f${i}`));
    for (const stop of ['shouldStop', 'timeUp'] as const) {
      const n = await nights({ second: all, stored: all });
      const r = await n.night({ [stop]: () => n.second.asked.length >= 5 });
      expect(r.restored, stop).toBeGreaterThanOrEqual(5);
      expect(r.restored, stop).toBeLessThan(10);
      expect(r.missing, stop).toBe(20 - r.restored!);
      expect(n.verdicts, stop).toEqual([]);
    }
  });

  it.each([
    ['a version a moderator took out of the record', 'v1.TakeComposed'],
    ['a recording deleted in LangQuest v2', 'v1.RecordingAdded']
  ] as const)('never brings back %s, nor calls it lost, nor asks phones for it', async (_what, type) => {
    // Why: someone asked for it to go (docs/blobs.md, When a file must go for good), and the log says so: an event that named it is redacted.
    const n = await nights({ second: [sha('good'), sha('other')] });
    await n.client.append('v1.TakeComposed', { takeId: 't1', unitId: 'u1', cardHashes: [sha('good'), sha('other')], parentTakeId: null });
    await n.client.sync();
    const take = n.server.stream('org1', 'p1').find((e) => e.type === 'v1.TakeComposed')!;
    const said = n.server.stream('org1', 'p1').find((e) => e.type === type)!;
    for (const eventId of new Set([take.id, said.id])) await n.client.append('v1.Redacted', { eventId, reason: 'reported' });
    // Another version still plays one of the two files.
    await n.client.append('v1.TakeComposed', { takeId: 't2', unitId: 'u1', cardHashes: [sha('good')], parentTakeId: null });
    await n.client.sync();
    expect(await n.night()).toMatchObject({ missing: 0, restored: 1, marked: 0 });
    expect(n.second.asked.map((x) => x.hash)).toEqual([sha('good')]);
    expect(n.verdicts).toEqual([]);
  });

  it('brings back a part no version plays yet, in a language where something else was removed', async () => {
    const n = await nights({ second: [sha('good'), sha('other')] });
    await n.client.append('v1.NoteAdded', { noteId: 'n1', unitId: 'u1', anchor: { kind: 'passage' }, text: 'words' });
    await n.client.sync();
    await n.client.append('v1.Redacted', { eventId: n.server.stream('org1', 'p1').find((e) => e.type === 'v1.NoteAdded')!.id });
    await n.client.sync();
    expect(await n.night()).toMatchObject({ missing: 0, restored: 2 });
  });
});

describe('blob reconciler caution', () => {
  it('an object it cannot download is reported, not invalidated', async () => {
    // Why: a transient storage error must never make the server disown
    // good audio. Only bytes that were read and hash wrong are invalidated.
    const server = new FakeServer();
    await language(server);
    const removed: string[] = [];
    const d = deps(server, [{ orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'wav', size: 4 }], removed);
    d.download = async () => { throw new Error('Internal Server Error'); };
    const report = await reconcileBlobs(d, { verify: true });
    expect(report.invalidated).toBe(0);
    expect(removed).toEqual([]);
    expect(report.unreadable).toHaveLength(1);
  });

  it('a confirmation with a different size than the object is recorded again; one that matches is left alone', async () => {
    const server = new FakeServer();
    await language(server);
    server.serviceEvent('v1.BlobStored', { hash: sha('good'), size: 4 });
    server.serviceEvent('v1.BlobStored', { hash: sha('other'), size: 7 });
    const d = deps(server, [
      { orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'wav', size: 4 },
      { orgId: 'org1', streamId: 'p1', hash: sha('other'), format: 'wav', size: 9 }
    ]);
    const report = await reconcileBlobs(d, { verify: false });
    expect(report.confirmed).toBe(1);
    expect((d as unknown as { verdicts: string[] }).verdicts).toEqual([`stored:${sha('other')}:9`]);
  });

  it('without verify nothing is downloaded, hashed or removed', async () => {
    const server = new FakeServer();
    await language(server);
    const removed: string[] = [];
    const d = deps(server, [{ orgId: 'org1', streamId: 'p1', hash: sha('other'), format: 'wav', size: 7 }], removed);
    d.download = async () => { throw new Error('must not download'); };
    const report = await reconcileBlobs(d, { verify: false });
    expect(report).toMatchObject({ streams: 1, objects: 1, verified: 0, invalidated: 0, unreadable: [] });
    expect(removed).toEqual([]);
  });

  it('an invalidated object is not also confirmed, and a stream with no objects is just counted', async () => {
    const server = new FakeServer();
    await language(server);
    const d = deps(server, [{ orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'wav', size: 4 }]);
    d.download = async () => new TextEncoder().encode('garbage');
    const report = await reconcileBlobs(d, { verify: true });
    expect(report).toMatchObject({ verified: 1, invalidated: 1, confirmed: 0 });
    expect((d as unknown as { verdicts: string[] }).verdicts[0]).toBe(`invalid:${sha('good')}:hash mismatch: bytes hash to ${sha('garbage')}`);
    expect(await reconcileBlobs(deps(server, []), { verify: true })).toMatchObject({ streams: 1, objects: 0 });
  });

  it('reads the stream through its snapshot and the pages after it', async () => {
    const server = new FakeServer();
    await language(server);
    server.serviceEvent('v1.BlobStored', { hash: sha('good'), size: 4 });
    server.makeSnapshot('org1', 'p1');
    server.serviceEvent('v1.BlobStored', { hash: sha('other'), size: 7 });
    const d = deps(server, [
      { orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'wav', size: 4 },
      { orgId: 'org1', streamId: 'p1', hash: sha('other'), format: 'wav', size: 7 }
    ]);
    expect((await reconcileBlobs(d, { verify: false, pageSize: 1 })).confirmed).toBe(0);
  });
});

describe('blob reconciler work saved', () => {
  it('folds no stream that has no files, and none whose log holds no BlobStored', async () => {
    // Why: performance-audit-2026-10-26.md C5. Every stream, organization and person streams too, was folded each pass.
    const server = new FakeServer();
    await language(server);
    let folded = 0;
    const d = deps(server, []);
    const pull = d.transport.pull.bind(d.transport);
    d.transport = { ...d.transport, pull: async (...a: Parameters<typeof pull>) => { folded += 1; return pull(...a); } } as typeof d.transport;
    expect(await reconcileBlobs(d, { verify: false })).toMatchObject({ streams: 1, objects: 0, confirmed: 0 });
    expect(folded).toBe(0);

    // With files but no BlobStored in the log: confirmed without reading the stream.
    const objects = [{ orgId: 'org1', streamId: 'p1', hash: sha('good'), format: 'wav', size: 4 }];
    const none = deps(server, objects);
    none.hasStoredBlobs = async () => false;
    none.transport = d.transport;
    expect((await reconcileBlobs(none, { verify: false })).confirmed).toBe(1);
    expect(folded).toBe(0);
  });

  it('confirms the unconfirmed objects a few at a time, and a refusal stops the stream', async () => {
    const server = new FakeServer();
    await language(server);
    const objects = Array.from({ length: 10 }, (_, i) => ({ orgId: 'org1', streamId: 'p1', hash: sha(`f${i}`), format: 'wav', size: 1 }));
    const d = deps(server, objects);
    let inFlight = 0;
    let most = 0;
    const record = d.recordBlob;
    d.recordBlob = async (...a) => { inFlight += 1; most = Math.max(most, inFlight); await new Promise((r) => setTimeout(r, 1)); await record(...a); inFlight -= 1; };
    expect((await reconcileBlobs(d, { verify: false })).confirmed).toBe(10);
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(4);

    const fresh = new FakeServer();
    await language(fresh);
    const refusing = deps(fresh, objects);
    refusing.recordBlob = async () => { throw new Error('nope'); };
    await expect(reconcileBlobs(refusing, { verify: false })).rejects.toThrow('nope');
  });
});

describe('runBlobReconciler (wired to a service client and the file store)', () => {
  function files(objects: Record<string, string>): BlobFiles & { removed: string[] } {
    const removed: string[] = [];
    return {
      removed,
      list: async (prefix) => Object.entries(objects).filter(([k]) => k.startsWith(prefix)).map(([key, v]) => ({ key, size: v.length })),
      get: async (key) => new TextEncoder().encode(objects[key]),
      put: async () => {},
      remove: async (key) => { removed.push(key); }
    };
  }
  const sha256 = async (text: string) =>
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))).map((b) => b.toString(16).padStart(2, '0')).join('');

  it('confirms a good file through record_blob, and removes and invalidates one that hashes wrong', async () => {
    const server = new FakeServer();
    await language(server);
    const good = await sha256('good bytes');
    const bad = await sha256('what it should have been');
    const f = files({ [`org1/p1/${good}.wav`]: 'good bytes', [`org1/p1/${bad}.m4a`]: 'garbage', 'org1/p1/stray': 'ignored' });
    const fake = fakeSupabase(server);
    const report = await runBlobReconciler(fake.client, f, { verify: true });
    expect(report).toMatchObject({ streams: 1, objects: 2, verified: 2, confirmed: 1, invalidated: 1 });
    expect(f.removed).toEqual([`org1/p1/${bad}.m4a`]);
    expect(fake.calls.map((c) => c.fn).filter((fn) => fn.endsWith('_blob')).sort()).toEqual(['invalidate_blob', 'record_blob']);
    expect(fake.calls.find((c) => c.fn === 'record_blob')!.args).toEqual({ p_org: 'org1', p_stream: 'p1', p_hash: good, p_size: 10 });
  });

  it('a refused record_blob or invalidate_blob stops the pass with the RPC named', async () => {
    const server = new FakeServer();
    await language(server);
    const good = await sha256('good bytes');
    const fake = fakeSupabase(server);
    fake.fail.set('record_blob', 'nope');
    await expect(runBlobReconciler(fake.client, files({ [`org1/p1/${good}.wav`]: 'good bytes' }), { verify: false })).rejects.toThrow('record_blob: nope');
    const bad = fakeSupabase(server);
    bad.fail.set('invalidate_blob', 'nope');
    await expect(runBlobReconciler(bad.client, files({ [`org1/p1/${good}.wav`]: 'tampered' }), { verify: true })).rejects.toThrow('invalidate_blob: nope');
  });

  it('reads what the redacted events named from the log, so a removed recording stays gone', async () => {
    const server = new FakeServer();
    const client = await language(server);
    for (const text of ['good', 'other']) server.storeBlob('org1', 'p1', sha(text), 4);
    await client.append('v1.Redacted', { eventId: server.stream('org1', 'p1').find((e) => e.type === 'v1.RecordingAdded')!.id });
    await client.sync();
    const d = reconcilerDeps(fakeSupabase(server).client, files({}));
    expect(await reconcileBlobs(d, { verify: false, countMissing: true })).toMatchObject({ missing: 0, marked: 0 });
  });
});
