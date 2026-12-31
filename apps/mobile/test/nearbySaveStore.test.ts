import { nearbyKeepOf, type NearbyRoomEvent, type NearbySessionReport } from '@langquest-next/sync/nearby';
import type { NearbyLanguage } from '../src/sync/useLanguage';
import { NEARBY_SAVE_SETTLE_MS, NEARBY_SAVE_SHOWN_MS, NEARBY_SAVE_TEXT_SETTLE_MS, NEARBY_SAVE_WAIT_MS } from '../src/nearby/nearbySaveModel';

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

  // Each telling redraws the book's map: on an Android that took longer than the file (docs/nearby-stability-plan.md).
  it('files that come several a second are told every two seconds, and the end says them all', async () => {
    await heard({ t: 'session', tag: 't-sam', role: 'i' });
    let told = 0;
    const off = store.onNearbySave(() => { told += 1; });
    for (let i = 1; i <= 100; i++) {
      vi.setSystemTime(NOW + i * 100);
      store.nearbySaveProgress(report({ lib: i }));
    }
    off();
    expect(told).toBe(5);
    expect(store.nearbyTransferFor('o1', 'L1')).toMatchObject({ got: 81 });
    await heard({ t: 'ended', tag: 't-sam', report: report({ ended: { how: 'dropped' }, lib: 100 }) });
    expect(store.nearbyTransferFor('o1', 'L1')).toMatchObject({ phase: 'cut', got: 100 });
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

  // 2026-12-02, Carl's offline save of Matthew: a session cut mid-way, after files moved, read "Carl Sauder's phone went out
  // of range" with the phones inches apart. The save waits on and the room is asked to meet them again; out of range is the
  // teammate not heard for a while.
  it('a save whose session was cut after files moved waits on, asks the room again, and is gone only once the teammate goes unheard', async () => {
    const asked: (string | null)[] = [];
    await store.nearbySaveRoomStarted({ ask: (key) => { asked.push(key); }, letGo: () => undefined }, open, 'o1', 'L1');
    store.nearbySaveStart({ orgId: 'o1', languageId: 'L1', holder: { key: 'sam', tag: 't-sam', profileId: 'p-sam' }, what: 'Matthew', unitIds: ['MAT.1'], added: ['MAT.1'] });
    // The passage is worked out, so the save asks the room at once.
    store.nearbyLibraryNeedsAre(new Map(), new Set(['MAT.1']));
    await heard({ t: 'session', tag: 't-sam', role: 'i' });
    expect(store.nearbySaveState().save?.phase).toBe('moving');
    asked.length = 0;
    vi.setSystemTime(NOW + 60_000);
    await heard({ t: 'ended', tag: 't-sam', report: report({ ended: { how: 'said', reason: 'protocol' }, got: 7, lib: 30 }) });
    expect(store.nearbySaveState().save).toMatchObject({ phase: 'waiting', at: NOW + 60_000 });
    expect(asked).toEqual(['sam']);
    // Heard again a minute later: still waiting once two minutes have passed since the cut.
    vi.setSystemTime(NOW + 120_000);
    await heard({ t: 'teammates', seen: [{ tag: 't-sam', key: 'sam', older: false }] });
    store.nearbySaveTick(NOW + 60_000 + NEARBY_SAVE_WAIT_MS, false);
    expect(store.nearbySaveState().save?.phase).toBe('waiting');
    // Not heard for two minutes: out of range.
    store.nearbySaveTick(NOW + 120_000 + NEARBY_SAVE_WAIT_MS, false);
    expect(store.nearbySaveState().save?.phase).toBe('gone');
  });

  it('a save whose session ended with nothing moved waits on without asking again: the room still holds the ask', async () => {
    const asked: (string | null)[] = [];
    await store.nearbySaveRoomStarted({ ask: (key) => { asked.push(key); }, letGo: () => undefined }, open, 'o1', 'L1');
    store.nearbySaveStart({ orgId: 'o1', languageId: 'L1', holder: { key: 'sam', tag: 't-sam', profileId: 'p-sam' }, what: 'Matthew', unitIds: ['MAT.1'], added: ['MAT.1'] });
    // The passage is worked out, so the save asks the room at once.
    store.nearbyLibraryNeedsAre(new Map(), new Set(['MAT.1']));
    asked.length = 0;
    await heard({ t: 'ended', tag: 't-sam', report: report({ ended: { how: 'heard', reason: 'busy' }, got: 0 }) });
    expect(store.nearbySaveState().save?.phase).toBe('waiting');
    expect(asked).toEqual([]);
  });

  // A session asks for a new guide's files only once the app said which they are (sync's `settled`, 2026-12-23).
  it('says when the files new text names are worked out: each passage looked up, and the last change a moment ago', () => {
    store.nearbyLibraryNeedsAre(new Map(), new Set(['MAT.1']), new Map(), 2);
    expect(store.libraryNeedsSettled(NEARBY_SAVE_TEXT_SETTLE_MS)).toBe(false);
    vi.setSystemTime(NOW + 9_000);
    store.nearbyLibraryNeedsAre(new Map([['MAT.2', ['k2']]]), new Set(['MAT.1', 'MAT.2']), new Map(), 2);
    expect(store.libraryNeedsSettled(NEARBY_SAVE_TEXT_SETTLE_MS)).toBe(false);
    vi.setSystemTime(NOW + 12_000);
    expect(store.libraryNeedsSettled(NEARBY_SAVE_TEXT_SETTLE_MS)).toBe(true);
  });

  // Turned away before Hello, the report names nobody: the tag this phone connected to says who it was.
  it('a save whose teammate answers busy waits, and says that phone is busy', async () => {
    store.nearbySaveStart({ orgId: 'o1', languageId: 'L1', holder: { key: 'sam', tag: 't-sam', profileId: 'p-sam' }, what: 'Matthew', unitIds: ['MAT.1'], added: ['MAT.1'] });
    await heard({ t: 'session', tag: 't-sam', role: 'i' });
    await heard({ t: 'ended', tag: 't-sam', report: report({ peer: null, ended: { how: 'heard', reason: 'busy' } }) });
    expect(store.nearbySaveState().save).toMatchObject({ phase: 'waiting', busy: true });
  });

  it('a session that used its share while LangQuest is open says the rest waits', async () => {
    await heard({ t: 'session', tag: 't-sam', role: 'i' });
    const capped = report({ got: 30 });
    capped.files.capped = true;
    await heard({ t: 'ended', tag: 't-sam', report: capped });
    expect(store.nearbyTransferFor('o1', 'L1')).toMatchObject({ phase: 'capped', got: 30, key: 'sam' });
  });
});

// Carl's offline test of 2026-12-02: a newcomer saved Matthew from the carrier's phone, and the room met that phone before
// this one had looked up the guides of the passages just kept. The session asked for their recordings alone, the save said
// it was done, and the book read 2 of 28 on this device, 300 to 400 study files short, which the carrier held. Why: the
// save must ask the room only once it knows what its passages need, and a session that began before then must not end it.
describe('a save asks the room only once this phone knows what its passages need', () => {
  let store: Store;
  const asks: (string | null)[] = [];
  const askingRoom = { ask: (key: string | null) => { asks.push(key); }, letGo: () => undefined };
  const heard = (e: NearbyRoomEvent) => store.nearbySaveHeard(e, names, open, 'o1', 'L1');
  const start = () => store.nearbySaveStart({
    orgId: 'o1', languageId: 'L1', holder: { key: 'sam', tag: 't-sam', profileId: 'p-sam' }, what: 'Matthew', unitIds: ['MAT.1', 'MAT.2'], added: ['MAT.1', 'MAT.2']
  });

  beforeEach(async () => {
    asks.length = 0;
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.resetModules();
    store = await import('../src/nearby/nearbySave.native');
    await store.nearbySaveRoomStarted(askingRoom, open, 'o1', 'L1');
    await heard({ t: 'teammates', seen: [{ tag: 't-sam', key: 'sam', older: false }] });
  });

  afterEach(() => {
    store.nearbySaveRoomStopped();
    vi.useRealTimers();
  });

  it('asks once every passage is worked out, for the library files they lack', () => {
    start();
    expect(asks).toEqual([]);
    store.nearbyLibraryNeedsAre(new Map([['MAT.1', ['k1']]]), new Set(['MAT.1']));
    expect(asks).toEqual([]);
    store.nearbyLibraryNeedsAre(new Map([['MAT.1', ['k1']], ['MAT.2', ['k2', 'k3']]]), new Set(['MAT.1', 'MAT.2']));
    expect(asks).toEqual(['sam']);
    expect(store.askedLibraryFor('o1', 'L1')).toEqual(new Set(['k1', 'k2', 'k3']));
  });

  it('asks after a while with what it knows, so a passage it cannot work out does not hold back the rest', () => {
    start();
    vi.advanceTimersByTime(NEARBY_SAVE_SETTLE_MS - 1);
    expect(asks).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(asks).toEqual(['sam']);
  });

  it('a session that began before the ask leaves the save waiting and the room asked again; the next one ends it', async () => {
    start();
    await heard({ t: 'session', tag: 't-sam', role: 'i' });
    vi.setSystemTime(NOW + 1_000);
    store.nearbyLibraryNeedsAre(new Map([['MAT.2', ['k2']]]), new Set(['MAT.1', 'MAT.2']));
    expect(asks).toEqual(['sam']);
    vi.setSystemTime(NOW + 5_000);
    await heard({ t: 'ended', tag: 't-sam', report: report({ got: 38 }) });
    expect(store.nearbySaveState().save?.phase).toBe('waiting');
    // The room lets an ask go once a session with that teammate moves a file: it is asked again.
    expect(asks).toEqual(['sam', 'sam']);
    await heard({ t: 'session', tag: 't-sam', role: 'i' });
    await heard({ t: 'ended', tag: 't-sam', report: report({ lib: 300 }) });
    expect(store.nearbySaveState().save?.phase).toBe('partial');
  });
});

// 2026-12-02: the save's "out of range" clock read the last time the room's list of teammates changed, or a session ended,
// not the last time the teammate was heard. A save left waiting while its teammate stayed in range, or tapped while a
// session with that teammate was already moving files, read "went out of range" two minutes on, the files still coming.
describe('a save hears its teammate for as long as the room does', () => {
  let store: Store;
  const heard = (e: NearbyRoomEvent) => store.nearbySaveHeard(e, names, open, 'o1', 'L1');
  const start = () => store.nearbySaveStart({
    orgId: 'o1', languageId: 'L1', holder: { key: 'sam', tag: 't-sam', profileId: 'p-sam' }, what: 'Matthew', unitIds: ['MAT.1'], added: ['MAT.1']
  });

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

  it('the same list said again is the teammate heard again: a waiting save stays, and goes once they are not', async () => {
    start();
    for (let t = 30_000; t <= 4 * 60_000; t += 30_000) {
      vi.setSystemTime(NOW + t);
      await heard({ t: 'teammates', seen: [{ tag: 't-sam', key: 'sam', older: false }] });
      store.nearbySaveTick(NOW + t, false);
    }
    expect(store.nearbySaveState().save?.phase).toBe('waiting');
    expect(store.nearbySaveState().heard.has('sam')).toBe(true);
    store.nearbySaveTick(NOW + 4 * 60_000 + NEARBY_SAVE_WAIT_MS, false);
    expect(store.nearbySaveState().save?.phase).toBe('gone');
  });

  it('a save tapped while a session with that teammate moves files is moving, and a session under way is the teammate heard', async () => {
    await heard({ t: 'session', tag: 't-sam', role: 'i' });
    store.nearbySaveProgress(report({ lib: 40 }));
    vi.setSystemTime(NOW + 10_000);
    start();
    expect(store.nearbySaveState().save?.phase).toBe('moving');
    // The room stops scanning for the session and its list goes quiet: four minutes on, it is still the teammate there.
    for (let t = 15_000; t <= 4 * 60_000; t += 15_000) store.nearbySaveTick(NOW + t, false);
    expect(store.nearbySaveState().save?.phase).toBe('moving');
    expect(store.nearbySaveState().heard.get('sam')?.at).toBe(NOW + 4 * 60_000);
  });

  it('a save tapped while a session with another teammate is under way waits for its own', async () => {
    await heard({ t: 'teammates', seen: [{ tag: 't-sam', key: 'sam', older: false }, { tag: 't-ana', key: 'ana', older: false }] });
    await heard({ t: 'session', tag: 't-ana', role: 'i' });
    start();
    expect(store.nearbySaveState().save?.phase).toBe('waiting');
  });
});

// Carl's test of 2026-12-16, an iPhone saving from an Android: their sessions were over Bluetooth, which moves no files, and
// only the iPhone's tap on Share recordings brings a faster link. The save waited, said the Android's phone "did not have
// all of" the book, and the sheet never learned the sizes. Why: the person's tap on Download is that tap, so the save starts
// the full-speed share with its teammate, as the card would; where the teammate's tap is needed, the sheet says so.
describe('a save whose files wait for a faster link', () => {
  let store: Store;
  let share: typeof import('../src/nearby/shareRun');
  let cards: typeof import('../src/nearby/nearbyCards');
  const heard = (e: NearbyRoomEvent) => store.nearbySaveHeard(e, names, open, 'o1', 'L1');
  const start = () => store.nearbySaveStart({
    orgId: 'o1', languageId: 'L1', holder: { key: 'sam', tag: 't-sam', profileId: 'p-sam' }, what: 'Matthew', unitIds: ['MAT.1'], added: ['MAT.1']
  });
  const waitingFor = (tap: 'here' | 'there' | 'either') => {
    const r = report({});
    r.files.waiting = { mine: 0, theirs: 3, tap };
    return r;
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.resetModules();
    store = await import('../src/nearby/nearbySave.native');
    share = await import('../src/nearby/shareRun');
    cards = await import('../src/nearby/nearbyCards');
    await store.nearbySaveRoomStarted(room, open, 'o1', 'L1');
    await heard({ t: 'teammates', seen: [{ tag: 't-sam', key: 'sam', older: false }] });
  });

  afterEach(() => {
    store.nearbySaveRoomStopped();
    share.endShareRun();
    vi.useRealTimers();
  });

  it('a session that left its files for this phone\'s tap starts the full-speed share with that teammate, once, and the save waits', async () => {
    start();
    store.nearbyLibraryNeedsAre(new Map(), new Set(['MAT.1']));
    await heard({ t: 'session', tag: 't-sam', role: 'r' });
    expect(share.shareRunNow()).toBeNull();
    await heard({ t: 'ended', tag: 't-sam', report: waitingFor('here') });
    expect(store.nearbySaveState().save).toMatchObject({ phase: 'waiting', tap: 'here', shared: true });
    expect(share.shareRunNow()).toMatchObject({ card: 'recordings', keys: ['sam'] });
    // Ended, and the next session still left them: no second share.
    share.endShareRun();
    await heard({ t: 'ended', tag: 't-sam', report: waitingFor('here') });
    expect(share.shareRunNow()).toBeNull();
    expect(store.nearbySaveState().save?.phase).toBe('waiting');
  });

  it('tapped where a session already left files for this phone\'s tap, the share starts at once', () => {
    cards.cardsSessionEnded(waitingFor('either'));
    start();
    expect(share.shareRunNow()).toMatchObject({ card: 'recordings', keys: ['sam'] });
    expect(store.nearbySaveState().save).toMatchObject({ tap: 'here', shared: true });
  });

  it('where the teammate\'s tap is needed, no share starts here, and the save waits for it', async () => {
    start();
    await heard({ t: 'ended', tag: 't-sam', report: waitingFor('there') });
    expect(share.shareRunNow()).toBeNull();
    expect(store.nearbySaveState().save).toMatchObject({ phase: 'waiting', tap: 'there' });
    expect(store.nearbySaveState().save).not.toHaveProperty('shared');
  });
});

// Carl's test of 2026-12-29: a phone let in offline met its teammate twice, neither time in a way that says what a phone
// holds of the library, so the third meeting, which brought a book of 442 files, was the first to say it. Why: that list
// is said seconds into the session and gives the sheet its total, so it is read then, not once the last file has come.
describe('what a teammate\'s phone holds, as it says it', () => {
  let store: Store;
  const rows = new Map<string, string>();
  const reads = { fail: false };
  const client = {
    nearbyMeta: async (k: string) => { if (reads.fail) throw new Error('locked'); return rows.get(k) ?? null; },
    writeNearbyMeta: async (r: Record<string, string>) => { for (const [k, v] of Object.entries(r)) rows.set(k, v); }
  };
  const language = { client } as unknown as NearbyLanguage;
  const list = { key: 'sam', files: ['a'.repeat(64), 'b'.repeat(64)], sizes: [500, 0], at: NOW };
  const failures: unknown[] = [];
  const keepFor = (languageId: string) => store.keepTellingSave(nearbyKeepOf(client, { orgId: 'o1', streamId: languageId }), 'o1', languageId, (e) => { failures.push(e); });

  beforeEach(async () => {
    rows.clear();
    reads.fail = false;
    failures.length = 0;
    vi.resetModules();
    store = await import('../src/nearby/nearbySave.native');
    await store.nearbySaveRoomStarted(room, language, 'o1', 'L1');
    await store.nearbySaveHeard({ t: 'session', tag: 't-sam', role: 'i' }, names, language, 'o1', 'L1');
  });

  afterEach(() => { store.nearbySaveRoomStopped(); });

  it('is known while the session goes on, with the sizes it said, and told to the Map', async () => {
    let told = 0;
    const off = store.onNearbySave(() => { told += 1; });
    expect(store.nearbySaveState().libLists.get('sam')).toBeUndefined();
    await keepFor('L1').noteLibraryHeld!(list);
    off();
    expect([...store.nearbySaveState().libLists.get('sam')!]).toEqual(['a'.repeat(16), 'b'.repeat(16)]);
    expect([...store.nearbySaveState().libSizes.get('sam')!]).toEqual([['a'.repeat(16), 500]]);
    expect(store.nearbySaveState().libHeard.get('sam')).toBe(NOW);
    expect(told).toBe(1);
    // Text that came names more: said again in the same session.
    await keepFor('L1').noteLibraryHeld!({ ...list, files: [...list.files, 'c'.repeat(64)], sizes: [500, 0, 20] });
    expect(store.nearbySaveState().libLists.get('sam')!.size).toBe(3);
  });

  // 2026-12-29: every session says it now, mostly the same: a new list has the Map read every guide of a book again.
  it('said again unchanged, is the same list with a later time; changed, a new one', async () => {
    await keepFor('L1').noteLibraryHeld!(list);
    const { libLists, libSizes } = store.nearbySaveState();
    await keepFor('L1').noteLibraryHeld!({ ...list, at: NOW + 60_000 });
    expect(store.nearbySaveState().libLists).toBe(libLists);
    expect(store.nearbySaveState().libSizes).toBe(libSizes);
    expect(store.nearbySaveState().libHeard.get('sam')).toBe(NOW + 60_000);
    await keepFor('L1').noteLibraryHeld!({ ...list, sizes: [500, 700] });
    expect(store.nearbySaveState().libLists).not.toBe(libLists);
    expect(store.nearbySaveState().libSizes.get('sam')!.get('b'.repeat(16))).toBe(700);
    const { libLists: before } = store.nearbySaveState();
    await keepFor('L1').noteLibraryHeld!({ ...list, key: 'ana' });
    expect([...store.nearbySaveState().libLists.keys()].sort()).toEqual(['ana', 'sam']);
    expect(store.nearbySaveState().libLists.get('sam')).toBe(before.get('sam'));
  });

  it('of another language stays out of this one', async () => {
    await keepFor('L2').noteLibraryHeld!(list);
    expect(store.nearbySaveState().libLists.get('sam')).toBeUndefined();
  });

  it('that cannot be read back is noted and never ends the session', async () => {
    const keep = store.keepTellingSave({ ...nearbyKeepOf(client, { orgId: 'o1', streamId: 'L1' }), noteLibraryHeld: async () => undefined }, 'o1', 'L1', (e) => { failures.push(e); });
    reads.fail = true;
    await expect(keep.noteLibraryHeld!(list)).resolves.toBeUndefined();
    expect(failures).toHaveLength(1);
    expect(store.nearbySaveState().libLists.get('sam')).toBeUndefined();
  });
});
