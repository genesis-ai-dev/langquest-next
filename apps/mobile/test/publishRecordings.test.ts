import { HlcClock } from '@langquest-next/core';
import type { GivenFile, PassagePlan } from '@langquest-next/own-content';
import { MemoryStore, SyncClient, type Transport } from '@langquest-next/sync';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeServer } from '../../../packages/sync/src/testing/fakeServer';

/**
 * Why: the page reads and writes the language in memory alone (LAN-722), so an
 * event that the server has not taken when publishing ends is gone. "The
 * recordings are in the app" must be true.
 */
vi.mock('../src/server/blobTransport', () => ({ uploadBlob: async () => {} }));
vi.mock('../src/storage/storedFile', () => ({ hashOf: async (b: Uint8Array) => `source-of-the-file-${b[0]}-is-long-enough` }));
vi.mock('../src/sync/blobs', () => ({ getBlobStore: async () => ({ ingestBytes: async (b: Uint8Array) => ({ hash: `hash-${b[0]}` }), remove: () => {} }) }));
vi.mock('../src/ownContent/soundFiles', () => ({ SoundRefused: class extends Error {}, phoneSound: async (g: GivenFile) => ({ bytes: await g.read(), durationMs: 1000 }) }));

import { publishRecordings } from '../src/ownContent/publishRecordings';

const ORG = 'org1', LANGUAGE = 'p1';
let server: FakeServer;
let ticks = 0;
const device = (id: string, transport: Transport, keepOnDisk: boolean) => new SyncClient({
  orgId: ORG, streamId: LANGUAGE, actorId: id, deviceId: id, store: new MemoryStore(), transport, clock: new HlcClock(id, () => ++ticks), newId: () => `${id}-${++ticks}`, ...(keepOnDisk ? { keepOnDisk } : {})
});
const file: GivenFile = { path: 'Luke 13.wav', bytes: 1, read: async () => new Uint8Array([7]) } as GivenFile;
const plan: PassagePlan = { key: 'k', languageId: LANGUAGE, unitId: 'u1', title: 'Luke 13:1-9', versions: [{ parts: [{ path: file.path, mark: null }] }], look: [] };
const publish = (transport: Transport) => publishRecordings({
  orgId: ORG, actorId: 'ada', passages: [plan], given: new Map([[file.path, file]]), onProgress: () => {}, stopped: () => false,
  clientFor: async () => { const c = device('ada', transport, true); await c.load(); await c.sync(); return c; }
});
const published = () => server.stream(ORG, LANGUAGE).filter((e) => e.type === 'v1.TakeSubmitted').length;

beforeEach(async () => {
  server = new FakeServer();
  const team = device('lead', server.transportFor(), false);
  await team.load();
  await team.append('v1.UnitAdded', { unitId: 'u1', parentUnitId: null, kind: 'passage', label: 'Luke 13:1-9', order: 'a' });
  await team.append('v1.TakeComposed', { takeId: 'before', unitId: 'u1', cardHashes: ['c'], parentTakeId: null });
  await team.append('v1.TakeSubmitted', { takeId: 'before' });
  await team.sync();
  server.makeSnapshot(ORG, LANGUAGE);
});

describe('publishing recordings that a team made before', () => {
  it('puts a new version after the one the passage has', async () => {
    await expect(publish(server.transportFor())).resolves.toEqual({ passages: 1, refused: [] });
    const composed = server.stream(ORG, LANGUAGE).filter((e) => e.type === 'v1.TakeComposed').at(-1)!;
    expect(composed.payload).toMatchObject({ unitId: 'u1', parentTakeId: 'before' });
    expect(published()).toBe(2);
  });

  it('sends again when the server says that the clock of the computer runs ahead', async () => {
    const real = server.transportFor();
    let calls = 0;
    const append: Transport['append'] = async (events) => (calls++ === 0 ? events.map((e) => ({ id: e.id, accepted: false, reason: `clock ahead: server time ${Date.now()}` })) as never : real.append(events));
    await expect(publish({ ...real, append })).resolves.toEqual({ passages: 1, refused: [] });
    expect(calls).toBe(2);
    expect(published()).toBe(2);
  });

  it('does not say a passage is published when the server never takes it', async () => {
    const real = server.transportFor();
    const append: Transport['append'] = async (events) => events.map((e) => ({ id: e.id, accepted: false, reason: `clock ahead: server time ${Date.now()}` })) as never;
    await expect(publish({ ...real, append })).rejects.toThrow('not confirmed');
    expect(published()).toBe(1);
  });
});
