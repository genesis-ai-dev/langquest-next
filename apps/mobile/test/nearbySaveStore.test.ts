import type { NearbyRoomEvent, NearbySessionReport } from '@langquest-next/sync/nearby';
import type { NearbyLanguage } from '../src/sync/useLanguage';
import { NEARBY_SAVE_SHOWN_MS } from '../src/nearby/nearbySaveModel';

/**
 * The store the Map reads for a book still waiting for its files (2026-11-30, Carl's offline test
 * of Share nearby): what the quiet room's sessions are doing for them. Why: the book said "Waiting
 * for a teammate's phone" whether files were coming or had stopped, so the room's events must reach
 * the Map as who the session is with, when its last file came, and how it ended, for the language
 * it was in, and an outcome must outlast the room's stop for a while, then go.
 */

type Store = typeof import('../src/nearby/nearbySave.native');

const NOW = Date.UTC(2026, 10, 30, 12);
const open = { client: { nearbyMeta: async () => null, writeNearbyMeta: async () => undefined } } as unknown as NearbyLanguage;
const room = { ask: () => undefined, letGo: () => undefined };
const names = new Map([['sam', 'p-sam']]);

const report = (over: Partial<NearbySessionReport> & { got?: number; lib?: number }): NearbySessionReport => ({
  ended: { how: 'done' }, peer: { installKey: 'sam', profileId: 'p-sam', deviceId: 'd-sam', tag: 't-sam' }, names: [],
  files: { got: over.got ?? 0, served: 0, answeredNo: 0, toldNo: 0, failed: 0, noRoom: false, cutBackups: false, capped: false },
  libraryFiles: over.lib === undefined ? null : { held: 0, theirs: 0, got: over.lib, served: 0, short: 0 },
  ...over
}) as NearbySessionReport;

describe('what the quiet room is doing for this phone\'s files, as the Map reads it', () => {
  let store: Store;
  const heard = (e: NearbyRoomEvent) => store.nearbySaveHeard(e, names, open, 'o1', 'L1');

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.resetModules();
    store = await import('../src/nearby/nearbySave.native');
    await store.nearbySaveRoomStarted(room, open, 'o1', 'L1');
    await heard({ t: 'teammates', seen: [{ tag: 't-sam', key: 'sam', older: false }] });
  });

  afterEach(() => {
    store.nearbySaveRoomStopped();
    vi.useRealTimers();
  });

  it('a session names the teammate heard under its tag, and each file that comes says when', async () => {
    await heard({ t: 'session', tag: 't-sam', role: 'i' });
    expect(store.nearbyTransferFor('o1', 'L1')).toEqual({ phase: 'meeting', key: 'sam', tag: 't-sam', profileId: 'p-sam', got: 0, lastFileAt: null, at: NOW });
    vi.setSystemTime(NOW + 5_000);
    store.nearbySaveProgress(report({ got: 1, lib: 2 }));
    expect(store.nearbyTransferFor('o1', 'L1')).toMatchObject({ phase: 'meeting', got: 3, lastFileAt: NOW + 5_000 });
    // Another language's Map hears nothing of it.
    expect(store.nearbyTransferFor('o1', 'L2')).toBeNull();
  });

  it('a session cut partway says so, and so it stays a while after the room stops, then goes', async () => {
    await heard({ t: 'session', tag: 't-sam', role: 'i' });
    store.nearbySaveProgress(report({ got: 1 }));
    await heard({ t: 'ended', tag: 't-sam', report: report({ ended: { how: 'dropped' }, got: 1 }) });
    expect(store.nearbyTransferFor('o1', 'L1')).toMatchObject({ phase: 'cut', key: 'sam', got: 1 });
    store.nearbySaveRoomStopped();
    expect(store.nearbyTransferFor('o1', 'L1')).toMatchObject({ phase: 'cut' });
    store.nearbySaveTick(NOW + NEARBY_SAVE_SHOWN_MS, false);
    expect(store.nearbyTransferFor('o1', 'L1')).toBeNull();
  });

  it('a session under way ends with the room; one that ended done says nothing', async () => {
    await heard({ t: 'session', tag: 't-sam', role: 'r' });
    store.nearbySaveRoomStopped();
    expect(store.nearbyTransferFor('o1', 'L1')).toBeNull();
    await store.nearbySaveRoomStarted(room, open, 'o1', 'L1');
    await heard({ t: 'session', tag: null, role: 'r' });
    await heard({ t: 'ended', tag: null, report: report({ got: 4 }) });
    expect(store.nearbyTransferFor('o1', 'L1')).toBeNull();
  });

  it('a session that used its share while LangQuest is open says the rest waits', async () => {
    await heard({ t: 'session', tag: 't-sam', role: 'i' });
    const capped = report({ got: 30 });
    capped.files.capped = true;
    await heard({ t: 'ended', tag: 't-sam', report: capped });
    expect(store.nearbyTransferFor('o1', 'L1')).toMatchObject({ phase: 'capped', got: 30, key: 'sam' });
  });
});
