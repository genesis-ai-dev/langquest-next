import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HlcClock } from '@langquest-next/core';
import { MemoryStore, OfflineError, SyncClient, type Transport } from '@langquest-next/sync';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeServer } from '../../../packages/sync/src/testing/fakeServer';

/**
 * Why: the app keeps a language's passages on disk, and a client that holds
 * the whole language in memory cannot read that checkpoint. Its `load` drops
 * it, so looking at another language's key terms with no connection took that
 * language off the phone, and "Recordings our teams made before" said that the
 * open language had none of its passages (LAN-722).
 */
const phone = vi.hoisted(() => ({ store: null as unknown, transport: null as unknown }));
vi.mock('../src/storage/store', () => ({ getStore: async () => phone.store }));
vi.mock('../src/sync/serverTransport', () => ({ serverTransport: () => phone.transport }));
vi.mock('../src/diagnostics/appBuild', () => ({ DEV_LAUNCH: undefined }));
vi.mock('../src/diagnostics/diagnostics', () => ({ diagnostics: undefined }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => {} }));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));

import { clientFor, passagesIn } from '../src/ownContent/recordingLanguages';
import { termsOnPhone } from '../src/reference/otherLanguageTerms';
import { appendToLanguage } from '../src/sync/languageWriter';

const ORG = 'org1', LANGUAGE = 'p1', ACTOR = 'ada', PASSAGES = 12;
const noAnswer = async () => { throw new OfflineError('no connection'); };
const offline = new Proxy({}, { get: () => noAnswer }) as Transport;

let server: FakeServer;
let store: MemoryStore;
let ticks = 0;

/** The language as the app opens it (openLanguage.ts). */
const opened = (transport: Transport) => new SyncClient({
  orgId: ORG, streamId: LANGUAGE, actorId: ACTOR, deviceId: 'phone', store, transport, clock: new HlcClock('phone', () => ++ticks), newId: () => `phone-${++ticks}`, keepOnDisk: true
});
/** How many passages the phone shows when the app opens the language with no connection. */
async function passagesHeld(): Promise<number> {
  const again = opened(offline);
  await again.load();
  return Object.keys(again.getState().units).length;
}

beforeEach(async () => {
  server = new FakeServer();
  store = new MemoryStore();
  phone.store = store;
  phone.transport = server.transportFor();
  const team = new SyncClient({ orgId: ORG, streamId: LANGUAGE, actorId: 'lead', deviceId: 'lead', store: new MemoryStore(), transport: server.transportFor(), clock: new HlcClock('lead', () => ++ticks), newId: () => `lead-${++ticks}` });
  await team.load();
  for (let i = 0; i < PASSAGES; i++) await team.append('v1.UnitAdded', { unitId: `u${i}`, parentUnitId: null, kind: 'passage', label: `Luke 13:${i + 1}`, order: `a${String(i).padStart(2, '0')}` });
  await team.append('v1.KeyTermDefined', { termId: 'priest', term: 'priest', gloss: 'serves in the temple', unitScope: [] });
  await team.sync();
  server.makeSnapshot(ORG, LANGUAGE);
});

describe('a language kept on the phone, read or written by more than its own session', () => {
  it('stays on the phone when another language shows its key terms with no connection', async () => {
    const was = opened(server.transportFor());
    await was.load();
    await was.sync();
    phone.transport = offline;
    const got = await termsOnPhone({ orgId: ORG, languageId: LANGUAGE, actorId: ACTOR });
    expect(got?.terms.map((x) => x.term)).toEqual(['priest']);
    expect(await passagesHeld()).toBe(PASSAGES);
  });

  it('stays on the phone when the app writes into it with no connection, with what was written', async () => {
    const was = opened(server.transportFor());
    await was.load();
    await was.sync();
    phone.transport = offline;
    await appendToLanguage({ orgId: ORG, languageId: LANGUAGE, actorId: ACTOR, specs: [{ id: 'new', type: 'v1.UnitAdded', payload: { unitId: 'new', parentUnitId: null, kind: 'passage', label: 'Luke 14:1', order: 'b' } }] });
    expect(await passagesHeld()).toBe(PASSAGES + 1);
  });

  it('is read whole for recordings made before while its own session syncs, and the session keeps its place', async () => {
    const open = opened(server.transportFor());
    await open.load();
    await open.sync();
    const kept = async () => [await store.meta(`snapshotSeq:${ORG}/${LANGUAGE}`), await store.cursor(ORG, LANGUAGE)];
    const before = await kept();
    const reading = clientFor(ORG, LANGUAGE, ACTOR);
    // The open language's own syncs, each waiting for the stream's next turn.
    const syncs = (async () => { for (let i = 0; i < 20; i++) await open.sync(); })();
    const read = passagesIn(await reading);
    await syncs;
    expect(read.units).toHaveLength(PASSAGES);
    expect(await kept()).toEqual(before);
    expect(await passagesHeld()).toBe(PASSAGES);
  });

  it('every client of a language in the app keeps it on disk, as the open one does', () => {
    const src = join(__dirname, '..', 'src');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
    const clients = files.flatMap((f) => readFileSync(join(src, f), 'utf8').split(/new SyncClient\b/).slice(1).map((code) => ({ f, options: code.slice(0, code.indexOf('});') + 1) })));
    expect(clients.length).toBeGreaterThan(3);
    // An organization's and a person's streams have a materializer of their own, and no passages.
    expect(clients.filter((c) => !/\bmaterializer:/.test(c.options) && !/\bkeepOnDisk: true\b/.test(c.options)).map((c) => c.f)).toEqual([]);
  });
});
