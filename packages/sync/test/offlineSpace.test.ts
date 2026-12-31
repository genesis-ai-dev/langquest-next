import { HlcClock, type BlobRef } from '@langquest-next/core';
import { LanguageSession } from '../src/languageSession';
import { MemoryStore } from '../src/memoryStore';
import { languagesHere, readClosedLanguage } from '../src/offlineSpace';
import { FakeServer } from '../src/testing/fakeServer';
import { SimFiles } from '../src/testing/fleet/device';

/**
 * Why: a person short of room, or done with a language, removes its offline content themselves. What they removed must
 * not come back by itself a minute later, must come back when they want it, and must never be the only copy
 * (docs/decisions/2026-12-31-a-person-removes-offline-content-by-hand.md).
 */
const SIZE = 100;

async function until(ok: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
}
/** Long enough for a download pass and a recount to have run. */
const settle = () => new Promise((r) => setTimeout(r, 1600));

function phone(keepOnDisk: boolean) {
  const server = new FakeServer();
  const store = new MemoryStore();
  const freed: string[] = [];
  const files = new SimFiles(1_000_000, (hash) => freed.push(hash));
  const fetched: string[] = [];
  const wall = { t: 0 };
  /** Files the server refuses for now: they stay unconfirmed. */
  const refuse = new Set<string>();
  const open = (languageId = 'luke') => LanguageSession.open({
    orgId: 'org1', languageId, actorId: 'akol', deviceId: 'phone', store, transport: server.transportFor(), files,
    upload: async (ref: BlobRef) => {
      if (refuse.has(ref.hash)) throw new Error('no answer');
      server.storeBlob('org1', languageId, ref.hash, files.sizeOf(ref.hash)!);
    },
    download: async (ref: BlobRef) => { fetched.push(ref.hash); files.put(ref.hash, SIZE); },
    limits: { minFreeBytes: 0, maxTotalBytes: Number.MAX_SAFE_INTEGER },
    client: { clock: new HlcClock('phone', () => (wall.t += 1)), newId: () => `e${(wall.t += 1)}` },
    keepOnDisk
  });
  const closed = (languageId = 'luke') => readClosedLanguage({
    orgId: 'org1', languageId, actorId: 'akol', deviceId: 'phone', store, files, client: { transport: server.transportFor() }, keepOnDisk
  });
  const record = async (session: LanguageSession, u: string) => {
    files.put(`h-${u}`, SIZE);
    await session.append('v1.UnitAdded', { unitId: u, parentUnitId: null, kind: 'passage', label: u, order: u });
    await session.append('v1.RecordingAdded', { recordingId: `r-${u}`, unitId: u, kind: 'target', cards: [{ hash: `h-${u}`, durationMs: 1000 }] });
    await session.append('v1.TakeComposed', { takeId: `t-${u}`, unitId: u, cardHashes: [`h-${u}`], parentTakeId: null });
    await session.append('v1.TakeSubmitted', { takeId: `t-${u}` });
  };
  /** Everything the server takes is up and confirmed here. */
  const sent = async (session: LanguageSession) => {
    await session.sync();
    session.triggerUpload();
    await until(() => [...files.present].every((h) => refuse.has(h) || server.blobs.has(h)));
    await session.sync();
    await session.sync();
  };
  return { server, store, files, freed, fetched, refuse, open, closed, record, sent };
}

describe.each([['held in memory', false], ['kept on disk', true]] as const)('removing offline content by hand, a language %s', (_how, keepOnDisk) => {
  it('takes the passages asked for, says what waits to upload, and deletes none of that', async () => {
    const p = phone(keepOnDisk);
    p.refuse.add('h-a1');
    const session = await p.open();
    session.start();
    for (const u of ['a1', 'a2', 'a3']) await p.record(session, u);
    await p.sent(session);

    const files = await session.space.files();
    expect(new Map(files.byUnit)).toEqual(new Map([['a1', ['h-a1']], ['a2', ['h-a2']], ['a3', ['h-a3']]]));
    expect([...files.waiting]).toEqual(['a1']);

    await session.space.remove(['a2']);
    expect(p.freed).toEqual(['h-a2']);
    const told = await session.space.removable('all');
    expect(told.waiting).toEqual(['a1']);
    expect(told.files.map((f) => f.hash)).toEqual(['h-a3']);
    await session.space.remove('all');
    expect(p.freed).toEqual(['h-a2', 'h-a3']);
    expect([...p.files.present]).toEqual(['h-a1']);

    // It goes up once the server takes it, removal or not.
    p.refuse.clear();
    session.triggerUpload();
    await until(() => p.server.blobs.has('h-a1'));
    session.close();
  });

  it('does not bring a removed passage back by itself, after a restart either', async () => {
    const p = phone(keepOnDisk);
    let session = await p.open();
    session.start();
    for (const u of ['a1', 'a2']) await p.record(session, u);
    await p.sent(session);
    await session.keepOffline('a1', true);
    await session.space.remove(['a1']);
    await settle();
    expect(p.fetched).toEqual([]);
    expect(session.status.scope.has('a1')).toBe(false);
    expect(session.status.keptUnits.has('a1')).toBe(false);
    expect(session.status.keptOffline?.has('a1')).toBe(false);
    session.close();
    session = await p.open();
    session.start();
    await session.sync();
    await settle();
    expect(p.fetched).toEqual([]);
    expect([...p.files.present]).toEqual(['h-a2']);
    session.close();
  });

  it('brings it back when the person downloads it, works on it again, or is asked anew', async () => {
    const p = phone(keepOnDisk);
    const session = await p.open();
    session.start();
    for (const u of ['a1', 'a2', 'a3', 'a4']) await p.record(session, u);
    const ask = (unitId: string, requestId: string) => session.append('v1.RequestMade', { requestId, unitId, what: 'record', profileId: 'akol' });
    await ask('a3', 'before');
    await p.sent(session);
    await session.space.remove(['a1', 'a2', 'a3', 'a4']);
    await settle();
    // A request made before the removal does not bring it back.
    expect(p.fetched).toEqual([]);

    await session.keepOffline('a1', true);
    await until(() => p.fetched.includes('h-a1'));
    await session.append('v1.TakeComposed', { takeId: 'again', unitId: 'a2', cardHashes: ['h-a2'], parentTakeId: 't-a2' });
    session.triggerDownload();
    await until(() => p.fetched.includes('h-a2'));
    await ask('a3', 'after');
    session.triggerDownload();
    await until(() => p.fetched.includes('h-a3'));
    await settle();
    expect(p.fetched).not.toContain('h-a4');
    session.close();
  });

  it('removes from a language that is not open, by the same rule, and it stays removed when opened', async () => {
    const p = phone(keepOnDisk);
    p.refuse.add('h-a1');
    let session = await p.open();
    session.start();
    for (const u of ['a1', 'a2']) await p.record(session, u);
    await p.sent(session);
    session.close();

    expect(await languagesHere(p.store, '_org')).toEqual(new Map([['org1', ['luke']]]));
    const space = await p.closed();
    expect([...(await space.files()).waiting]).toEqual(['a1']);
    expect((await space.remove('all')).waiting).toEqual(['a1']);
    expect([...p.files.present]).toEqual(['h-a1']);

    session = await p.open();
    session.start();
    await session.sync();
    await settle();
    expect(p.fetched).toEqual([]);
    expect(session.status.scope.has('a1')).toBe(true);
    expect(session.status.scope.has('a2')).toBe(false);
    session.close();
  });
});
