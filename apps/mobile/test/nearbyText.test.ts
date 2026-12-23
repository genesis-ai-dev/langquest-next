import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrgState } from '@langquest-next/core';
import type { NearbyLibrary } from '@langquest-next/sync/nearby';

/**
 * The text this phone lacks and a teammate's holds (Carl, 2026-12-22): two phones offline with Share nearby on, one of which
 * switched a type on in a kept book's list. Why: the room reads this at every turn, every two seconds, so it must cost
 * nothing while nothing changed, and yet answer at once when the choice changes or documents come; and it must want only
 * what that teammate said it holds, or two phones meet for text neither has.
 */

const lacking = { now: ['g1', 'g2', 'nobody'], added: ['g1', 'g2'] as string[] };
const walks = { n: 0 };
const offers = new Map<string, string[]>();
const reads = { n: 0 };
const world = { told: 0, noted: 0, choices: {} as object };
const here = new Set<string>();
let hearDocs: () => void = () => undefined;

vi.mock('@langquest-next/sync/nearby', async (original) => ({
  ...(await original<object>()),
  docsLackingOf: async () => { walks.n += 1; return lacking.now; },
  docsLackingSince: async () => ({ lacking: lacking.now, added: lacking.added })
}));
vi.mock('../src/library/docStore', () => ({ docsTold: () => world.told, docHere: (h: string) => here.has(h), onDocs: (f: () => void) => { hearDocs = f; return () => { hearDocs = () => undefined; }; } }));
vi.mock('../src/sync/contentChoice', () => ({ contentChoices: () => world.choices }));
vi.mock('../src/nearby/nearbySizes.native', () => ({
  sizesNoted: () => world.noted,
  offersByTeammate: async () => { reads.n += 1; return [...offers].map(([key, units]) => ({ key, units })); },
  teammateOffers: async (_o: string, _l: string, key: string) => new Map((offers.get(key) ?? []).map((h) => [h, {}]))
}));

const org = { library: {} } as unknown as OrgState;
const library = { org: () => org } as unknown as NearbyLibrary;
const text = await import('../src/nearby/nearbyText.native');
const store = await import('../src/nearby/nearbySave.native');

describe('the room\'s want of text a teammate\'s phone holds', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    offers.clear();
    offers.set('sam', ['g1', 'g2', 'here-already']);
    offers.set('ana', []);
    Object.assign(world, { told: 0, noted: 0, choices: {} });
    lacking.now = ['g1', 'g2', 'nobody'];
    walks.n = 0; reads.n = 0;
    return () => { vi.useRealTimers(); };
  });

  it('is what that teammate said it holds of what this phone lacks, and nothing of anyone else', async () => {
    const wanted = await text.docsWantedBy(library, 'o1', 'L1')();
    expect(wanted('sam')).toEqual(['g1', 'g2']);
    expect(wanted('ana')).toEqual([]);
    expect(wanted('new')).toEqual([]);
  });

  it('is worked out once while nothing changes, and again as documents come, the choice changes, a teammate answers or time passes', async () => {
    const read = text.docsWantedBy(library, 'o1', 'L1');
    for (let i = 0; i < 10; i++) await read();
    expect([walks.n, reads.n]).toEqual([1, 1]);
    world.told = 1;
    lacking.now = ['g2'];
    expect((await read())('sam')).toEqual(['g2']);
    world.choices = {};
    await read();
    expect([walks.n, reads.n]).toEqual([3, 1]);
    offers.set('ana', ['g2']);
    world.noted = 1;
    expect((await read())('ana')).toEqual(['g2']);
    expect([walks.n, reads.n]).toEqual([3, 2]);
    vi.advanceTimersByTime(30_000);
    await read();
    expect(walks.n).toBe(4);
  });

  it('works nothing out where no teammate described a document', async () => {
    offers.clear();
    expect((await text.docsWantedBy(library, 'o1', 'L1')())('sam')).toEqual([]);
    expect(walks.n).toBe(0);
  });

  it('tells the Map whose phone holds it, in the room\'s own language alone', async () => {
    const client = { nearbyMeta: async () => null, writeNearbyMeta: async () => undefined };
    await store.nearbySaveRoomStarted({ ask: () => undefined, letGo: () => undefined }, { client } as never, 'o1', 'L1');
    await text.docsWantedBy(library, 'o1', 'L2')();
    expect([...store.nearbySaveState().textFrom]).toEqual([]);
    const read = text.docsWantedBy(library, 'o1', 'L1');
    await read();
    expect([...store.nearbySaveState().textFrom]).toEqual(['sam']);
    lacking.now = [];
    world.told = 1;
    await read();
    expect([...store.nearbySaveState().textFrom]).toEqual([]);
    store.nearbySaveRoomStopped();
  });
});

describe('a save from a teammate\'s phone that needs text', () => {
  const asked: (string | null)[] = [];
  const room = { ask: (key: string | null) => { asked.push(key); }, letGo: () => undefined };
  const open = { client: { nearbyMeta: async () => null, writeNearbyMeta: async () => undefined } } as never;
  const heard = (e: unknown) => store.nearbySaveHeard(e as never, new Map([['sam', 'p-sam']]), open, 'o1', 'L1');
  const report = (kept: number, got = 0) => ({
    ended: { how: 'done' }, peer: { installKey: 'sam', profileId: 'p-sam', deviceId: 'd', tag: 't-sam' }, names: [], libraryFiles: null,
    files: { got, served: 0, answeredNo: 0, toldNo: 0, failed: 0, noRoom: false, cutBackups: false, capped: false }, topUp: { kept, refused: 0, missing: 0, capped: false }
  });
  const save = () => store.nearbySaveState().save;
  const session = async (kept: number, got = 0) => {
    await heard({ t: 'session', tag: 't-sam', role: 'i' });
    vi.advanceTimersByTime(2_000);
    await heard({ t: 'ended', tag: 't-sam', report: report(kept, got) });
  };
  const start = (needs?: Promise<readonly string[]>) => store.nearbySaveStart({
    orgId: 'o1', languageId: 'L1', holder: { key: 'sam', tag: 't-sam', profileId: 'p-sam' }, what: 'Genesis', unitIds: ['GEN.1'], added: [], ...(needs ? { text: needs } : {})
  });
  let stop: () => void;

  beforeEach(async () => {
    vi.useFakeTimers();
    here.clear();
    asked.length = 0;
    stop = text.followSaveText();
    store.nearbyLibraryNeedsAre(new Map(), new Set());
    await store.nearbySaveRoomStarted(room, open, 'o1', 'L1');
    await heard({ t: 'teammates', seen: [{ tag: 't-sam', key: 'sam', older: false }] });
    return () => { store.nearbySaveStop(); store.nearbySaveRoomStopped(); stop(); vi.useRealTimers(); };
  });

  // The whole of it, as two phones do it: the text, then the files it names, then done.
  it('asks for the text at once, then again for its files once this phone worked them out, and is done with both', async () => {
    // Every passage it covers reads as worked out and whole: nothing here knows yet what the new type needs.
    store.nearbyLibraryNeedsAre(new Map(), new Set(['GEN.1']));
    start(Promise.resolve(['g1', 'g2']));
    expect(asked).toEqual([]);
    store.nearbySaveTick(Date.now(), true);
    expect(save()?.phase).toBe('waiting');
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toEqual(['sam']);
    await session(2);
    expect(save()).toMatchObject({ phase: 'waiting', asked: null });
    // The documents are kept, and the screens told.
    here.add('g1').add('g2');
    hearDocs();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(save()?.text).toEqual({ left: [], asked: true });
    store.nearbySaveTick(Date.now(), true);
    expect(save()?.phase).toBe('waiting');
    // What they name is worked out some seconds later, and the save asks for it with no other news.
    store.nearbyLibraryNeedsAre(new Map([['GEN.1', ['f1']]]), new Set(['GEN.1']));
    expect(asked).toEqual(['sam']);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked).toEqual(['sam', 'sam']);
    expect([...store.askedLibraryFor('o1', 'L1')]).toEqual(['f1']);
    await session(0, 1);
    store.nearbySaveTick(Date.now(), true);
    expect(save()?.phase).toBe('done');
  });

  it('is wanted of that teammate alone while it lasts, though it described none of it: the link that moves files comes up for it', async () => {
    offers.clear();
    const read = text.docsWantedBy(library, 'o1', 'L1');
    expect((await read())('sam')).toEqual([]);
    start(Promise.resolve(['g1', 'g2']));
    await vi.advanceTimersByTimeAsync(0);
    expect((await read())('sam')).toEqual(['g1', 'g2']);
    expect((await read())('ana')).toEqual([]);
    expect((await text.docsWantedBy(library, 'o1', 'L2')())('sam')).toEqual([]);
    store.nearbySaveStop();
    expect((await read())('sam')).toEqual([]);
  });

  it('asks again by itself where what the text names is never worked out', async () => {
    start(Promise.resolve(['g1']));
    await vi.advanceTimersByTimeAsync(0);
    await session(1);
    asked.length = 0;
    await vi.advanceTimersByTimeAsync(29_000);
    expect(asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(asked).toEqual(['sam']);
  });

  it('holds nothing back where it needs no text, or what it needs could not be worked out', async () => {
    store.nearbyLibraryNeedsAre(new Map(), new Set(['GEN.1']));
    start(Promise.resolve([]));
    await vi.advanceTimersByTimeAsync(0);
    expect(save()).not.toHaveProperty('text');
    expect(asked).toEqual(['sam']);
    store.nearbySaveStop();
    asked.length = 0;
    start(Promise.reject(new Error('unreadable')));
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toEqual(['sam']);
  });

  it('text worked out for a save that was stopped is not the next one\'s', async () => {
    let answer: (left: string[]) => void = () => undefined;
    start(new Promise((resolve) => { answer = resolve; }));
    store.nearbySaveStop();
    start(new Promise(() => undefined));
    answer(['g1']);
    await vi.advanceTimersByTimeAsync(0);
    expect(save()?.text).toBe('working');
  });

  it('waits for what the choice just added, less what is here already', async () => {
    offers.clear();
    lacking.now = ['g1', 'g2', 'nobody'];
    expect(await text.saveTextOf({ library, orgId: 'o1', languageId: 'L1', key: 'sam', was: () => false, still: [] })).toEqual(['g1', 'g2']);
  });
});
