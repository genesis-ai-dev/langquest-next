import { canonicalJson, type LanguageState, type LibraryDoc, type OrgState } from '@langquest-next/core';
import { bytesToHex, nearbyDocHeadOf, utf8Encode } from '@langquest-next/core/nearby';
import type { NearbyLibrary } from '../src/nearbyCopy';
import { nearbyLibraryKeyOf, type NearbyLibraryHeld } from '../src/nearbyKeep';
import { packMessage } from '../src/nearbyPack';
import { DOCS_AFTER_EVENTS_ABILITY, LIBRARY_LIST_ABILITY, type NearbySessionReport } from '../src/nearbySessionTypes';
import { encodeMessage, NEARBY_LIBRARY_LIST_MAX, NEARBY_LIBRARY_LIST_MESSAGE, parseMessage, type Message } from '../src/nearbyWire';
import { FakeServer } from '../src/testing/fakeServer';
import { fakeSha256, memoryNearbyAir, memoryNearbyPair, type MemoryFiles, type MemoryNearbyAir } from '../src/testing/memoryNearbyLink';
import { STORES, teammate } from './nearbyFixtures';
import { newTime, roomFacts, roomFor, sessionFor, settled, testPhone, turn, unit, type TestPhone, type TestRoom } from './nearbyKit';

/**
 * What each phone holds of the library, said on any link (`lib-list`, docs/nearby-sync-plan.md 15.35). Why: Carl's test of
 * 2026-12-29. An iPhone downloaded Galatians online; offline, an Android up to date with it was asked for the book and never
 * offered it, since phones said what they hold only over the Wi-Fi link they bring up when one wants a file, and the
 * Android's person had to be offered the book before it could want one.
 */

const h = (doc: unknown) => bytesToHex(fakeSha256(utf8Encode(canonicalJson(doc))));
const reg = <V>(value: V) => ({ value, hlc: '001800000000000:000000:dA', eventId: 'e' });
const bytesOf = (name: string) => new TextEncoder().encode(`picture ${name}`);
const fileHash = (name: string) => bytesToHex(fakeSha256(bytesOf(name)));

/** A team's guide whose steps' audio are these files, one document of the language's list. */
const guideOf = (title: string, files: readonly string[]) => ({
  format: 'study@2', title, links: [], deps: [], resources: [], steps: files.map((x, i) => ({ id: `s${i}`, title: 'Listen', text: 'Water.', audio: { hash: x, format: 'm4a' } })), terms: []
});

/**
 * The library both phones read, and, on a phone that holds only some of its documents, `held`. `linked`: every document is
 * a passage's own, so it is asked for before the files, not after them.
 */
function libraryOf(docs: readonly unknown[], held: readonly unknown[] = docs, linked = false): NearbyLibrary {
  const byHash = new Map(docs.map((d) => [h(d), d]));
  const here = new Set(held.map(h));
  const org = {
    library: Object.fromEntries(docs.map((d, i) => [`item${i}`, {
      kind: reg('material'), name: reg('Guide'), description: reg(''), copiedFrom: reg(null), versions: { [h(d)]: { docHash: h(d), hlc: 'x', eventId: 'e', actorId: 'a' } },
      sharing: reg({ shared: false, subscribable: false }), archived: reg(false), subscription: reg(null), pinned: reg(null)
    }])), recommendations: {}, members: {}, roles: {}, languages: {}
  } as unknown as OrgState;
  const language = { template: null, templateHistory: {}, flow: null, passageLinks: linked ? { u1: Object.fromEntries(docs.map((_d, i) => [`item${i}`, reg(true)])) } : {}, languageReferences: {}, checkHelps: {} } as unknown as LanguageState;
  return {
    org: () => org, language: () => language,
    docs: {
      head: async (x) => (here.has(x) ? nearbyDocHeadOf(byHash.get(x) as LibraryDoc) : null), text: async (x) => (here.has(x) ? canonicalJson(byHash.get(x)) : null),
      keep: async (x) => { here.add(x); return true; }
    }
  };
}

describe.each(STORES)('what each phone holds of the library, on the %s store', (_name, make) => {
  let shelf: MemoryFiles;
  let time: ReturnType<typeof newTime>;
  /** The iPhone that downloaded the book, and the Android asked for it. */
  let iphone: TestPhone;
  let android: TestPhone;
  /** Passages of the book are kept offline on the Android. */
  let kept: boolean;
  const NAMES = ['one', 'two', 'three'];
  const BOOK = NAMES.map(fileHash);
  const guide = guideOf('Galatians', BOOK);

  /** As the app's file moves: a library file is here once on the shelf, and only a kept passage's is wanted. */
  function withLibrary(p: TestPhone, keeps: () => boolean) {
    const at = (x: string) => `${p.who.deviceId}/${x}`;
    const lacks = (files: readonly { hash: string }[]) => (keeps() ? files.filter((f) => !p.files.here.has(f.hash)) : []);
    // The server has them all: nothing here is a backup.
    p.files.held = async () => [];
    p.files.wanted = async () => [];
    p.files.reference = {
      held: async (hashes) => hashes.filter((x) => p.files.here.has(x)), lacking: (files) => lacks(files) as never, neededLacking: async (files) => lacks(files).length > 0,
      sizes: async (hashes) => new Map(hashes.map((x) => [x, 40_000])),
      serve: async (f) => (p.files.here.has(f.hash) ? { uri: at(f.hash), size: shelf.get(at(f.hash))!.length } : null)
    };
  }
  const download = (p: TestPhone, ...names: string[]) => { for (const n of names) { shelf.set(`${p.who.deviceId}/${fileHash(n)}`, bytesOf(n)); p.files.here.add(fileHash(n)); } };

  beforeEach(async () => {
    const server = new FakeServer();
    shelf = new Map();
    time = newTime();
    kept = false;
    iphone = await testPhone(server, make(), await teammate('ana'), shelf);
    android = await testPhone(server, make(), await teammate('sam'), shelf);
    withLibrary(iphone, () => false);
    withLibrary(android, () => kept);
  });

  const said = (frames: readonly Uint8Array[]): Message[] => frames.map((f) => parseMessage(f)).flatMap((p) => (p.kind === 'message' ? [p.message] : []));
  const of = <T extends Message['t']>(frames: readonly Uint8Array[], t: T) => said(frames).filter((m): m is Extract<Message, { t: T }> => m.t === t);
  const listOf = async (p: TestPhone, of_: TestPhone): Promise<NearbyLibraryHeld | undefined> => (await p.keep.libraryHeld!()).find((l) => l.key === of_.who.key);
  const older = (link: { send(bytes: Uint8Array): Promise<void> }, ability: string) => {
    const send = link.send.bind(link);
    link.send = async (bytes) => {
      const p = parseMessage(bytes);
      return send(p.kind === 'message' && p.message.t === 'hello' ? encodeMessage({ ...p.message, can: p.message.can.filter((c) => c !== ability) }) : bytes);
    };
  };
  /** Two phones that can never bring up Wi-Fi, over the Bluetooth pipe. */
  async function meet(o: { library?: NearbyLibrary; androids?: NearbyLibrary; without?: string } = {}) {
    const pair = memoryNearbyPair({ time, files: shelf, kind: 'bluetooth' });
    if (o.without) { older(pair.a, o.without); older(pair.b, o.without); }
    const library = o.library ?? libraryOf([guide]);
    const [ri, ra] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(iphone, 'i', pair.a, time, { library }).run(), sessionFor(android, 'r', pair.b, time, { library: o.androids ?? library }).run());
    expect([ri.ended, ra.ended]).toEqual([{ how: 'done' }, { how: 'done' }]);
    return { ri, ra, iphone: pair.sent.a.frames, android: pair.sent.b.frames };
  }

  it('is said over Bluetooth though neither wants a file, with each one\'s size', async () => {
    download(iphone, ...NAMES);
    const { ra, iphone: sent } = await meet();
    expect(await listOf(android, iphone)).toEqual({
      key: iphone.who.key, files: BOOK.map(nearbyLibraryKeyOf).sort(), sizes: [40_000, 40_000, 40_000], print: of(sent, 'lib-print')[0]!.mine, at: expect.any(Number) as number
    });
    // And the iPhone knows the Android holds none, which is not the same as not knowing.
    expect(await listOf(iphone, android)).toMatchObject({ files: [] });
    expect(ra.libraryFiles).toEqual({ held: 0, theirs: 3, got: 0, served: 0, short: 0 });
  });

  it('is said again only once it changed, and an unchanged one counts as said now', async () => {
    download(iphone, 'one');
    await meet();
    const first = (await listOf(android, iphone))!;
    await time.runFor(60_000);
    const again = await meet();
    expect(of(again.iphone, 'lib-list')).toEqual([]);
    expect(of(again.android, 'lib-list')).toEqual([]);
    const second = (await listOf(android, iphone))!;
    expect(second).toEqual({ ...first, at: expect.any(Number) as number });
    expect(second.at).toBeGreaterThan(first.at);
    download(iphone, 'two');
    const changed = await meet();
    expect(of(changed.iphone, 'lib-list')).toHaveLength(1);
    expect(of(changed.android, 'lib-list')).toEqual([]);
    expect((await listOf(android, iphone))!.files).toHaveLength(2);
  });

  it('names files this phone\'s documents do not name yet, so documents that come later find them on it', async () => {
    download(iphone, ...NAMES);
    // The Android reads a library with another guide only: Galatians has not reached it.
    await meet({ androids: libraryOf([guideOf('Mark', [])]) });
    expect((await listOf(android, iphone))!.files).toHaveLength(3);
  });

  it('goes unsaid with a phone from before it, whose list stays unknown', async () => {
    download(iphone, ...NAMES);
    const { iphone: sent, ra } = await meet({ without: LIBRARY_LIST_ABILITY });
    expect(said(sent).some((m) => m.t === 'lib-print' || m.t === 'lib-list')).toBe(false);
    expect(await listOf(android, iphone)).toBeUndefined();
    expect(ra.libraryFiles).toBeNull();
  });

  it('is taken while this phone still asks for documents', async () => {
    download(iphone, ...NAMES);
    const more = Array.from({ length: 6 }, (_, i) => guideOf(`Guide ${i}`, []));
    const all = [guide, ...more];
    // The iPhone lacks no document, so it says what it holds while the Android still asks for its six.
    const { ra, iphone: sent } = await meet({ library: libraryOf(all, all, true), androids: libraryOf(all, [guide], true) });
    expect(ra.topUp?.kept).toBe(6);
    expect((await listOf(android, iphone))!.files).toHaveLength(3);
    const order = said(sent).map((m) => m.t);
    expect(order.indexOf('lib-print')).toBeLessThan(order.indexOf('copy-part'));
    expect(order.indexOf('lib-list')).toBeGreaterThan(order.lastIndexOf('copy-part'));
    // And with a phone that asks before the events, as an older one does.
    await meet({ library: libraryOf(all, all, true), androids: libraryOf(all, [guide], true), without: DOCS_AFTER_EVENTS_ABILITY });
  });

  it('of a whole book takes a few seconds of a slow Bluetooth pipe, and one too long to say leaves the last one kept', async () => {
    const many = Array.from({ length: NEARBY_LIBRARY_LIST_MAX + 1 }, (_, i) => bytesToHex(fakeSha256(utf8Encode(`file ${i}`))));
    for (const x of many.slice(0, 4_400)) iphone.files.here.add(x);
    const library = libraryOf([guideOf('Exodus', many)]);
    const { iphone: sent } = await meet({ library });
    const lists = of(sent, 'lib-list');
    expect(lists.map((m) => m.files.length)).toEqual([NEARBY_LIBRARY_LIST_MESSAGE, NEARBY_LIBRARY_LIST_MESSAGE, 400]);
    expect((await listOf(android, iphone))!.files).toHaveLength(4_400);
    let packed = 0;
    for (const m of lists) packed += (await packMessage(m.t, encodeMessage(m), async () => undefined)).length;
    // 16 KB a second is the slowest pipe the field records show (docs/fleet-simulation.md).
    expect(packed / 16_000).toBeLessThan(4);
    for (const x of many) iphone.files.here.add(x);
    const over = await meet({ library });
    expect(of(over.iphone, 'lib-print')[0]!.mine).toBe('');
    expect(of(over.iphone, 'lib-list')).toEqual([]);
    expect((await listOf(android, iphone))!.files).toHaveLength(4_400);
  });

  it('a phone asks for Wi-Fi only for what the other can bring', async () => {
    kept = true;
    const wants = async (news: string) => {
      await unit(android, news);
      const air = memoryNearbyAir({ time, files: shelf });
      const { a, i } = rooms(air, false);
      await until(air, [a, i], () => a.events.some((e) => e.t === 'ended'));
      return report(a).files.wanted?.mine;
    };
    expect(await wants('x1')).toBe(false);
    download(iphone, 'one');
    expect(await wants('x2')).toBe(true);
  });

  it('a download that ends after the list was said brings the two together again', async () => {
    download(iphone, 'one');
    await unit(iphone, 'y1');
    const note = iphone.keep.noteLibraryHeld!.bind(iphone.keep);
    // The iPhone hears the Android's list once it has said its own: its last file comes down just then.
    iphone.keep.noteLibraryHeld = async (l) => { await note(l); download(iphone, 'two'); };
    const records: (string | undefined)[] = [];
    const record = iphone.keep.recordPeer.bind(iphone.keep);
    iphone.keep.recordPeer = async (r) => { records.push(r.files); await record(r); };
    const air = memoryNearbyAir({ time, files: shelf });
    const { a, i } = rooms(air, false);
    await until(air, [a, i], () => records.length > 0);
    expect(records[0]).toBeDefined();
    expect(records[0]).not.toBe(iphone.files.fingerprint!());
    await until(air, [a, i], () => records.length > 1, 200);
    expect((await listOf(android, iphone))!.files).toHaveLength(2);
  });

  // ---- two phones in a room, as the app runs one -------------------------------------------------

  /** What the app works out for the room (apps/mobile/src/nearby/nearbyRoomFacts.native.ts). */
  function facts(p: TestPhone, keeps: () => boolean) {
    const lacks = () => (keeps() ? BOOK.filter((x) => !p.files.here.has(x)) : []);
    return {
      ...roomFacts(p), swap: () => ({ hasWhatIWant: false, wantsWhatIHave: false }),
      async libraryWanted() {
        const lists = await p.keep.libraryHeld!();
        const want = lacks();
        return (key: string) => want.filter((x) => lists.find((l) => l.key === key)?.files.includes(nearbyLibraryKeyOf(x)));
      },
      async libraryKnown() {
        if (lacks().length === 0) return null;
        const keys = new Set((await p.keep.libraryHeld!()).map((l) => l.key));
        return (key: string) => keys.has(key);
      }
    };
  }
  function rooms(air: MemoryNearbyAir, wifi: boolean) {
    const of_ = (p: TestPhone, keeps: () => boolean) => roomFor(p, air, time, {
      arrange: true, session: { library: libraryOf([guide]) },
      room: { radios: () => ({ directByName: wifi, band5: false, hotspot: false, joinHotspot: false }), idleLimitMs: Number.POSITIVE_INFINITY, facts: facts(p, keeps) }
    });
    return { a: of_(android, () => kept), i: of_(iphone, () => false) };
  }
  const started = new WeakSet<TestRoom>();
  async function until(air: MemoryNearbyAir, all: readonly TestRoom[], done: () => boolean, turns = 60) {
    for (const r of all) if (!started.has(r)) { started.add(r); await r.room.start(time.now()); }
    for (let n = 0; n < turns && !done(); n++) await turn(air, time, all);
    expect(done()).toBe(true);
  }
  const run = async (air: MemoryNearbyAir, all: readonly TestRoom[], turns: number) => { for (let n = 0; n < turns; n++) await turn(air, time, all); };
  const report = (r: TestRoom) => r.events.flatMap((e) => (e.t === 'ended' ? [e.report] : [])).at(-1)!;
  const ended = (r: TestRoom) => r.events.filter((e) => e.t === 'ended').length;

  it('Carl\'s test: a book one phone downloaded is known on the other at their first meeting, and comes once it is kept', async () => {
    download(iphone, ...NAMES);
    await unit(android, 'x1');
    await unit(iphone, 'y1');
    const air = memoryNearbyAir({ time, files: shelf });
    const { a, i } = rooms(air, true);
    await until(air, [a, i], () => ended(a) > 0 && ended(i) > 0);
    expect((await listOf(android, iphone))!.files).toHaveLength(3);
    expect(report(a).linkKind).toBe('bluetooth');
    // Up to date, nothing kept: they leave each other alone.
    await run(air, [a, i], 30);
    expect(air.pipes.length).toBe(1);
    kept = true;
    await until(air, [a, i], () => BOOK.every((x) => android.files.here.has(x)));
    expect(air.pipes.length).toBe(2);
  });

  it('a book downloaded after the two finished is heard of too', async () => {
    await unit(iphone, 'y1');
    const air = memoryNearbyAir({ time, files: shelf });
    const { a, i } = rooms(air, false);
    await until(air, [a, i], () => ended(a) > 0 && ended(i) > 0);
    expect((await listOf(android, iphone))!.files).toEqual([]);
    download(iphone, ...NAMES);
    await until(air, [a, i], () => ended(a) > 1 && ended(i) > 1, 200);
    expect((await listOf(android, iphone))!.files).toHaveLength(3);
  });

  /** The two finished with each other on a build that says no list over Bluetooth, and then both updated. */
  async function finishedOnOlderBuild() {
    download(iphone, ...NAMES);
    await unit(iphone, 'y1');
    const { libraryHeld, noteLibraryHeld } = android.keep;
    delete android.keep.libraryHeld;
    delete android.keep.noteLibraryHeld;
    const air = memoryNearbyAir({ time, files: shelf });
    const before = rooms(air, false);
    // What the older build worked out: nothing of lists.
    const bare = { ...facts(android, () => false), libraryKnown: async () => null, libraryWanted: async () => () => [] };
    const a = roomFor(android, air, time, { arrange: true, session: { library: libraryOf([guide]) }, room: { facts: bare } });
    await until(air, [a, before.i], () => ended(a) > 0 && ended(before.i) > 0);
    a.room.stop();
    before.i.room.stop();
    await run(air, [a, before.i], 3);
    return () => { android.keep.libraryHeld = libraryHeld!; android.keep.noteLibraryHeld = noteLibraryHeld!; };
  }

  it('a phone that never said what it holds is met once a book is kept, and not before', async () => {
    (await finishedOnOlderBuild())();
    const air = memoryNearbyAir({ time, files: shelf });
    const { a, i } = rooms(air, true);
    await until(air, [a, i], () => true);
    await run(air, [a, i], 30);
    expect(air.pipes.length).toBe(0);
    kept = true;
    await until(air, [a, i], () => BOOK.every((x) => android.files.here.has(x)));
    // The one meeting said what the iPhone holds, and brought it.
    expect(air.pipes.length).toBe(1);
  });

  it('a phone that still says nothing of it is met once a run for a kept book, and no more', async () => {
    await finishedOnOlderBuild();
    kept = true;
    const air = memoryNearbyAir({ time, files: shelf });
    const { i } = rooms(air, false);
    // This phone keeps lists, and its teammate's build says none.
    const known = { ...facts(android, () => kept), libraryWanted: async () => () => [], libraryKnown: async () => () => false };
    const a = roomFor(android, air, time, { arrange: true, session: { library: libraryOf([guide]) }, room: { facts: known, idleLimitMs: Number.POSITIVE_INFINITY } });
    await until(air, [a, i], () => ended(a) > 0);
    await run(air, [a, i], 120);
    expect(ended(a)).toBe(1);
  });
});
