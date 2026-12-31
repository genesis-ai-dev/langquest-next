import { base64urlEncode, concatBytes, utf8Encode } from '@langquest-next/core/nearby';
import { nearbyDayOf } from '../src/nearbyKeep';
import { channelKeysOf } from '../src/nearbyOpening';
import type { NearbyCapabilities, SeenPhone } from '../src/nearbyLink';
import { ALONE_TAG, NEARBY_ROOM_DEFAULTS, type NearbyCadence, type NearbyRoomFacts, type NearbyRoomTunables } from '../src/nearbyRoom';
import { FakeServer } from '../src/testing/fakeServer';
import { fakeSha256, fakeSigner, memoryNearbyAir, memoryNearbyPair, type MemoryFiles, type MemoryNearbyAir, type MemoryRadioKnobs } from '../src/testing/memoryNearbyLink';
import type { EventStore } from '../src/types';
import { LANG, ORG, STORES, teammate, type Teammate } from './nearbyFixtures';
import { DISCOVERY, FIND, LONG, newTime, record, roomFacts, roomFor, sessionFor, settled, testPhone, turn, unit, type TestRoom } from './nearbyKit';

/**
 * The room's loop (docs/nearby-sync-plan.md 5.8, 5.11, 5.12), on memory radios and simulated
 * time. Why: a played-back advert must draw no connection and show nobody, no mask may repeat
 * under a salt, a phone talks to one teammate at a time, a phone behind a generation is still
 * met, and the radios stop by themselves where a stranger cannot hold them on.
 */

const idsOf = async (store: EventStore) => (await store.page(ORG, LANG, null, 10_000)).map((l) => l.event.id).sort();
const shown = (r: TestRoom) => r.events.filter((e) => e.t === 'teammates').at(-1);
const stopped = (r: TestRoom) => r.events.find((e) => e.t === 'stopped');

describe.each(STORES)('a room on the %s store', (_name, make) => {
  let server: FakeServer;
  let shelf: MemoryFiles;
  let time: ReturnType<typeof newTime>;
  let air: MemoryNearbyAir;
  let people: Teammate[];

  beforeEach(async () => {
    server = new FakeServer();
    shelf = new Map();
    time = newTime();
    air = memoryNearbyAir({ time, files: shelf });
    people = [await teammate('ana'), await teammate('sam'), await teammate('cy')];
  });

  const rooms = async (n: number, o: Parameters<typeof roomFor>[3][] = []) => {
    const out: TestRoom[] = [];
    for (let i = 0; i < n; i++) out.push(roomFor(await testPhone(server, make(), people[i]!, shelf), air, time, o[i] ?? {}));
    for (const r of out) await r.room.start(time.now());
    return out;
  };

  // Found on two emulators: a start held on its summary stayed on "Starting…", and a stop meanwhile let it turn the radios on after.
  it('a room stopped while its start waits turns no radio on once the wait ends, and says where it waited', async () => {
    const p = await testPhone(server, make(), people[0]!, shelf);
    const real = roomFacts(p);
    let release!: () => void;
    const held = new Promise<void>((done) => { release = done; });
    const r = roomFor(p, air, time, { room: { facts: { ...real, summary: async () => { await held; return real.summary(); } } } });
    const starting = r.room.start(time.now());
    for (let i = 0; i < 100 && r.room.startingAt !== 'summary'; i++) await new Promise((done) => setTimeout(done, 0));
    expect(r.room.startingAt).toBe('summary');
    await r.room.stop();
    expect(stopped(r)).toEqual({ t: 'stopped', why: 'asked' });
    release();
    await starting;
    expect(r.radio.calls.startFind).toBe(0);
    expect(r.room.isRunning).toBe(false);
    expect(r.room.startingAt).toBeNull();
  });

  // The security review's: a stop while the radio's abilities or the keys were still being read found nothing running to stop.
  it('a room stopped before its start has read the radio and the keys turns no radio on after', async () => {
    const p = await testPhone(server, make(), people[0]!, shelf);
    const r = roomFor(p, air, time);
    const capabilities = r.radio.capabilities.bind(r.radio);
    let release!: () => void;
    const held = new Promise<void>((done) => { release = done; });
    r.radio.capabilities = async () => { await held; return capabilities(); };
    const starting = r.room.start(time.now());
    await r.room.stop();
    release();
    await starting;
    expect(r.radio.calls.startFind).toBe(0);
    expect(r.room.isRunning).toBe(false);
    // A later start, as Look again makes, still runs.
    await r.room.start(time.now());
    expect(r.room.isRunning).toBe(true);
    expect(r.radio.calls.startFind).toBe(1);
    await r.room.stop();
  });

  it('two teammates show only once echoed, the lower tag connects, and both end up to date', async () => {
    const [a, b] = await rooms(2);
    await unit(a!.phone, 'a1');
    await unit(b!.phone, 'b1');
    // The first burst: each hears the other, and neither has been echoed yet.
    air.scan();
    expect(shown(a!)).toBeUndefined();
    expect(air.pipes).toEqual([]);
    for (let i = 0; i < 10; i++) await turn(air, time, [a!, b!]);
    expect(air.pipes.length).toBe(1);
    const tags = [a!, b!].map((r) => (shown(r) as { seen: readonly { tag: string }[] }).seen[0]!.tag);
    // The lower tag connected: the one the other phone shows is the higher.
    expect(air.pipes[0]!.from).toBe(tags[0]! > tags[1]! ? a!.radio.name : b!.radio.name);
    expect(await idsOf(a!.phone.store)).toEqual(await idsOf(b!.phone.store));
    expect(a!.events.some((e) => e.t === 'level')).toBe(true);
    expect(b!.events.some((e) => e.t === 'level')).toBe(true);
    expect(air.maskRepeats).toEqual([]);
  });

  // 2026-11-25: a phone that gained files since it last finished with a teammate (a library version's chapters filed under
  // their hashes, recordings downloaded online) said nothing new in its summary, so the two never met again for them.
  it('two teammates that finished meet once more when one gains a file, then are up to date again', async () => {
    const [a, b] = await rooms(2);
    await unit(a!.phone, 'a1');
    for (let i = 0; i < 10; i++) await turn(air, time, [a!, b!]);
    expect(air.pipes.length).toBe(1);
    const [record] = await a!.phone.keep.peers();
    expect(record?.files).toBe(a!.phone.files.fingerprint!());
    // Nothing changed: no second session, however long they stay together.
    for (let i = 0; i < 60; i++) await turn(air, time, [a!, b!]);
    expect(air.pipes.length).toBe(1);
    // A gains a file outside any session, as a download online or a library file filed under its hash would.
    shelf.set(`${a!.phone.who.deviceId}/f00d`, new Uint8Array([1]));
    a!.phone.files.here.add('f00d');
    for (let i = 0; i < 60; i++) await turn(air, time, [a!, b!]);
    expect(air.pipes.length).toBe(2);
    expect((await a!.phone.keep.peers())[0]?.files).toBe(a!.phone.files.fingerprint!());
    // And then no third.
    for (let i = 0; i < 60; i++) await turn(air, time, [a!, b!]);
    expect(air.pipes.length).toBe(2);
  });

  // 2026-11-30, Carl's offline test of Share nearby: a phone kept a book while offline, its files began to come from a
  // teammate's phone, and the link went partway. Every summary heard from the teammate before the cut was stale, and a
  // file moving changes no summary, so the room never picked the pair again: the Map said "Waiting for a teammate's
  // phone" for ever, with the teammate right there. A cut session is worth another, after the back-off, until it moves
  // nothing a few times running.
  describe('a transfer cut partway', () => {
    const WIFI = { arrange: true, room: { radios: () => ({ directByName: true, band5: false, hotspot: false, joinHotspot: false }) } };

    /** A's three recordings, which B (once it keeps their passage) needs; neither phone has any in holdings, as when the server has them. */
    const keptFromA = async (oa: Parameters<typeof roomFor>[3] = WIFI, ob = oa) => {
      const [a, b] = await rooms(2, [oa, ob]);
      const hashes: string[] = [];
      for (let i = 0; i < 3; i++) hashes.push(await record(a!.phone, shelf, `r${i}`));
      for (const r of [a!, b!]) r.phone.files.held = async () => [];
      let wants = false;
      b!.phone.files.wanted = async () => (wants ? hashes.filter((h) => !b!.phone.files.here.has(h)).map((hash) => ({ hash, format: 'm4a', group: 'needed' as const })) : []);
      // Up to date first: one session, with no file wanted.
      for (let i = 0; i < 40; i++) await turn(air, time, [a!, b!]);
      expect(air.pipes.length).toBe(1);
      expect(b!.phone.files.here.size).toBe(0);
      // B keeps the passage now, and A gains a file outside any session, which brings the two together again.
      wants = true;
      shelf.set(`${a!.phone.who.deviceId}/f00d`, new Uint8Array([1]));
      a!.phone.files.here.add('f00d');
      return { a: a!, b: b!, hashes };
    };

    const endings = (r: TestRoom) => r.events.flatMap((e) => (e.t === 'ended' ? [e.report.ended.how] : []));

    it('a link that drops after the first file is picked up again, and the rest come', async () => {
      const { a, b, hashes } = await keptFromA();
      // The link goes as soon as the first file has landed.
      const landed = b.phone.files.landed.bind(b.phone.files);
      let cut = false;
      b.phone.files.landed = async (file, staging, size) => {
        await landed(file, staging, size);
        if (!cut) {
          cut = true;
          air.links.at(-1)!.pair.drop();
        }
      };
      for (let i = 0; i < 40 && !cut; i++) await turn(air, time, [a, b]);
      expect(cut).toBe(true);
      for (let i = 0; i < 20 && !endings(b).includes('dropped'); i++) await turn(air, time, [a, b]);
      expect(endings(b)).toContain('dropped');
      expect(hashes.filter((h) => b.phone.files.here.has(h)).length).toBe(1);
      // Neither summary moved, and the two meet again after the back-off; the rest come.
      for (let i = 0; i < 60 && !hashes.every((h) => b.phone.files.here.has(h)); i++) await turn(air, time, [a, b]);
      expect(hashes.every((h) => b.phone.files.here.has(h))).toBe(true);
      expect(endings(b).at(-1)).toBe('done');
      // Then up to date: no more sessions.
      const sessions = air.pipes.length;
      for (let i = 0; i < 60; i++) await turn(air, time, [a, b]);
      expect(air.pipes.length).toBe(sessions);
    });

    // 2026-12-07 (LAN-388): recording cuts the session under way, and the phone recording counted the pair as up to date.
    // Only its teammate met again, and where the tags said the recording phone connects, only after `waitToConnectMs`.
    it.each(['sender', 'receiver'] as const)('a session cut because the %s began recording is met again by the tags, and the rest come', async (who) => {
      // The phone that does not record waits an hour before it connects where it is not the lower tag, so in one of the two
      // cases only the recording phone can bring the two together again soon: it must count the cut too.
      const waitLong = { ...WIFI, room: { ...WIFI.room, tunables: { waitToConnectMs: 60 * 60_000 } } };
      const { a, b, hashes } = who === 'sender' ? await keptFromA(WIFI, waitLong) : await keptFromA(waitLong, WIFI);
      const recorder = who === 'sender' ? a : b;
      // B gains a file of its own too, so either phone has a reason to meet now, and the lower tag connects at once.
      shelf.set(`${b.phone.who.deviceId}/f00e`, new Uint8Array([2]));
      b.phone.files.here.add('f00e');
      const landed = b.phone.files.landed.bind(b.phone.files);
      let cut = false;
      b.phone.files.landed = async (file, staging, size) => {
        await landed(file, staging, size);
        if (!cut) {
          cut = true;
          await recorder.room.hold(true);
        }
      };
      for (let i = 0; i < 40 && !cut; i++) await turn(air, time, [a, b]);
      expect(cut).toBe(true);
      for (let i = 0; i < 5; i++) await turn(air, time, [a, b]);
      expect(hashes.every((h) => b.phone.files.here.has(h))).toBe(false);
      await recorder.room.release();
      // A few minutes at most: the back-off, never the hour a phone that is not the lower tag waits before it connects.
      for (let i = 0; i < 90 && !hashes.every((h) => b.phone.files.here.has(h)); i++) await turn(air, time, [a, b]);
      expect(hashes.every((h) => b.phone.files.here.has(h))).toBe(true);
    });

    it('a pair whose link goes before anything moves tries a few times, backed off, then waits for its summaries', async () => {
      const { a, b } = await keptFromA();
      // Each time B asks for a file the link goes, before a byte of it moves.
      const stage = b.phone.files.fetchFile.bind(b.phone.files);
      b.phone.files.fetchFile = async (file) => {
        air.links.at(-1)?.pair.drop();
        return stage(file);
      };
      for (let i = 0; i < 300; i++) await turn(air, time, [a, b]);
      const cut = endings(b).filter((how) => how === 'dropped');
      expect(cut.length).toBe(NEARBY_ROOM_DEFAULTS.cutAgainMax);
      expect(b.phone.files.here.size).toBe(0);
      // The session that made them level, and the cut ones: none since, though B still wants the files.
      expect(b.events.filter((e) => e.t === 'session').length).toBe(1 + NEARBY_ROOM_DEFAULTS.cutAgainMax);
    });

    // Carl's test had three phones: a teammate already in a session answers `busy`, and the plan says it is tried again
    // later, but its summary was stale by then, so the want waited for the next run.
    it('a teammate that answered busy is asked again once the back-off is over, and the files come', async () => {
      let busy = false;
      const [a, b] = await rooms(2, [{ ...WIFI, busy: () => busy }, WIFI]);
      const hashes: string[] = [];
      for (let i = 0; i < 3; i++) hashes.push(await record(a!.phone, shelf, `r${i}`));
      for (const r of [a!, b!]) r.phone.files.held = async () => [];
      let wants = false;
      b!.phone.files.wanted = async () => (wants ? hashes.filter((h) => !b!.phone.files.here.has(h)).map((hash) => ({ hash, format: 'm4a', group: 'needed' as const })) : []);
      // Work of B's own, so each hears the other's summary move after their first session.
      await unit(b!.phone, 'b1');
      for (let i = 0; i < 40; i++) await turn(air, time, [a!, b!]);
      expect(air.pipes.length).toBe(1);
      // B keeps the passage and gains a file of its own, which makes A worth a session to B alone: A has no reason to meet B.
      wants = true;
      busy = true;
      shelf.set(`${b!.phone.who.deviceId}/f00d`, new Uint8Array([1]));
      b!.phone.files.here.add('f00d');
      for (let i = 0; i < 40 && !endings(b!).some((how) => how === 'heard'); i++) await turn(air, time, [a!, b!]);
      expect(b!.events.flatMap((e) => (e.t === 'ended' ? [e.report.ended] : [])).at(-1)).toEqual({ how: 'heard', reason: 'busy' });
      busy = false;
      for (let i = 0; i < 60 && !hashes.every((h) => b!.phone.files.here.has(h)); i++) await turn(air, time, [a!, b!]);
      expect(hashes.every((h) => b!.phone.files.here.has(h))).toBe(true);
    });

    // Carl's test, 2026-12-23: a new person's phone looked for a teammate to finish its copy while the two others shared a
    // book. Each time it was turned away it waited twice as long, and each time the two finished they began again at once.
    describe('a phone turned away while two others share', () => {
      /**
       * Three teammates, up to date; then two share, over and over, since more work comes to one of them each time they
       * finish (`first` begins, `again` of the pair goes on). The third hears them and is not heard, as a phone out of
       * their antennas' way is, so only its own tries bring it in.
       */
      const three = async (first: number, again: number) => {
        const all = await rooms(3, [WIFI, WIFI, { ...WIFI, caps: { advertise: false } }]);
        await unit(all[1]!.phone, 'b0');
        for (let i = 0; i < 60; i++) await turn(air, time, all);
        // From here a file takes 20 seconds, and each round is four: longer than anyone waits before trying the busy ones.
        for (const r of all) {
          const fetch = r.phone.files.fetchFile.bind(r.phone.files);
          r.phone.files.fetchFile = async (file) => { await time.sleep(20_000); return fetch(file); };
        }
        const count = (r: TestRoom, t: 'session' | 'ended') => r.events.filter((e) => e.t === t).length;
        const from = all.map((r) => [count(r, 'session'), count(r, 'ended')] as const);
        let made = 0;
        const more = async (r: TestRoom) => { for (let i = 0; i < 4; i++) await record(r.phone, shelf, `more${++made}`); };
        await more(all[first]!);
        const busyNow = () => all.filter((r, k) => count(r, 'session') > from[k]![0] && r.events.filter((e) => e.t === 'session' || e.t === 'ended').at(-1)!.t === 'session');
        for (let i = 0; i < 60 && busyNow().length < 2; i++) await turn(air, time, all);
        const pair = busyNow();
        expect(pair.length).toBe(2);
        const waits = all.find((r) => !pair.includes(r))!;
        const ends = (r: TestRoom) => r.events.slice().flatMap((e) => (e.t === 'ended' ? [e.report.ended] : [])).slice(from[all.indexOf(r)]![1]);
        const done = (r: TestRoom) => ends(r).filter((e) => e.how === 'done').length;
        let rounds = 0;
        for (let i = 0; i < 1_000 && done(waits) === 0; i++) {
          if (done(pair[0]!) > rounds) { rounds = done(pair[0]!); await more(pair[again]!); }
          await turn(air, time, all);
        }
        return { met: done(waits) > 0, rounds, busy: ends(waits).filter((e) => e.how === 'heard' && e.reason === 'busy').length };
      };

      it.each([[0, 0], [0, 1], [1, 0], [1, 1]])('goes next when the two finish, before another round of theirs (%i, %i)', async (first, again) => {
        const got = await three(first, again);
        expect(got.busy).toBeGreaterThan(0);
        expect(got).toMatchObject({ met: true, rounds: 1 });
      });
    });

    // The test of 2026-12-24 (docs/nearby-stability-plan.md): two phones shared a book for 18 minutes. The third was turned
    // away, said "Up to date" with a whole book missing, and was forgotten.
    describe('a phone that waits while two others share a book', () => {
      const TURN = { turnMs: 60_000, stallMs: 1_000_000 };
      const BOOK = 24;
      /** A holds a book that B and C lack, half a minute a file: twelve minutes for each. C opens LangQuest after `late` turns. */
      const book = async (late: number, o: Partial<NearbyRoomTunables> = {}) => {
        const each = { ...WIFI, session: { tunables: TURN }, room: { ...WIFI.room, tunables: o } };
        const [a, b] = await rooms(2, [each, each]);
        // Its radios start only as it comes, so nobody heard it before.
        const c = roomFor(await testPhone(server, make(), people[2]!, shelf), air, time, each);
        const all = [a!, b!, c];
        const hashes: string[] = [];
        for (let i = 0; i < BOOK; i++) hashes.push(await record(a!.phone, shelf, `r${i}`));
        for (const r of all) {
          const fetch = r.phone.files.fetchFile.bind(r.phone.files);
          r.phone.files.fetchFile = async (file) => { await time.sleep(30_000); return fetch(file); };
        }
        const has = (r: TestRoom) => hashes.filter((h) => r.phone.files.here.has(h)).length;
        const seen = { turns: 0, firstOf: [null, null, null] as (number | null)[], falseLevel: 0 };
        for (; seen.turns < 900 && all.some((r) => has(r) < BOOK); seen.turns++) {
          if (seen.turns === late) await c.room.start(time.now());
          await turn(air, time, seen.turns < late ? [a!, b!] : all);
          all.forEach((r, k) => { if (r !== a && has(r) > 0) seen.firstOf[k] ??= seen.turns; });
        }
        const lacking = (r: TestRoom) => r.events.findIndex((e) => e.t === 'ended' && e.report.files.got > 0);
        for (const r of [b!, c]) {
          const before = r.events.slice(0, lacking(r));
          const heardBusy = before.findIndex((e) => e.t === 'ended' && e.report.ended.how === 'heard' && e.report.ended.reason === 'busy');
          if (heardBusy >= 0) seen.falseLevel += before.slice(heardBusy).filter((e) => e.t === 'level').length;
        }
        return { ...seen, whole: all.map(has), ended: all.flatMap((r) => r.events.flatMap((e) => (e.t === 'ended' ? [e.report] : []))) };
      };

      it('has its first files after one turn, not after the whole book, and both end with all of it', async () => {
        const got = await book(0);
        expect(got.whole).toEqual([BOOK, BOOK, BOOK]);
        expect(got.ended.some((r) => r.files.turn)).toBe(true);
        // Two-second turns: a minute's files, the pair's end, and the moment they leave each other alone.
        expect(Math.max(...got.firstOf.map((n) => n ?? 0))).toBeLessThan(75);
      });

      it('never says "Up to date" from when it was told busy until its files come', async () => {
        expect((await book(0)).falseLevel).toBe(0);
      });

      it('says so for as long as it is told busy again, not only for a while after the first time', async () => {
        // A is in a session with someone else all the while: it answers busy, and calls nobody.
        const pa = await testPhone(server, make(), people[0]!, shelf);
        const a = roomFor(pa, air, time, { busy: () => true, room: { facts: { ...roomFacts(pa), listed: () => true } } });
        const b = roomFor(await testPhone(server, make(), people[1]!, shelf), air, time, { room: { tunables: { busyWaitMs: 60_000 } } });
        for (const r of [a, b]) await r.room.start(time.now());
        await unit(a.phone, 'a1');
        const busies = () => b.events.filter((e) => e.t === 'ended' && e.report.ended.how === 'heard' && e.report.ended.reason === 'busy').length;
        for (let i = 0; i < 40 && busies() === 0; i++) await turn(air, time, [a, b]);
        const from = b.events.length;
        for (let i = 0; i < 90; i++) await turn(air, time, [a, b]);
        expect(busies()).toBeGreaterThan(5);
        expect(b.events.slice(from).some((e) => e.t === 'level')).toBe(false);
      });

      it('that opened LangQuest after they began is noticed too, since a phone in a session looks up now and then', async () => {
        const got = await book(20);
        expect(got.whole).toEqual([BOOK, BOOK, BOOK]);
        // Within a look, a turn and a moment of the time it came; with no looking up it waits for the whole book.
        expect(got.firstOf[2]!).toBeLessThan(20 + 85);
      });

      /**
       * A holds a book's guide files, which B and C lack and know from its list that it holds: no summary says so, as in the
       * test, where one phone lacked 719 of them. A quarter of a minute each, three-minute turns. C comes after `late` turns.
       */
      const guides = async (o: { late?: number; iphones?: number[]; order?: number[]; idleLimitMs?: number; files?: number; turns?: number } = {}) => {
        const { late = 8, iphones = [], files = 36, turns = 900 } = o;
        const phones = [];
        for (const k of o.order ?? [0, 1, 2]) phones.push(await testPhone(server, make(), people[k]!, shelf));
        const [holder] = phones;
        const hashes: string[] = [];
        for (let i = 0; i < files; i++) hashes.push(await record(holder!, shelf, `g${i}`));
        // Text first, so that no summary differs from the start.
        for (const p of phones.slice(1)) {
          const pair = memoryNearbyPair({ time, files: shelf, kind: 'bluetooth', canMoveFiles: false });
          await settled(time, sessionFor(holder!, 'i', pair.a, time).run(), sessionFor(p, 'r', pair.b, time).run());
        }
        const all = phones.map((p, k) => {
          const lacks = () => hashes.filter((h) => !p.files.here.has(h));
          p.files.held = async () => [];
          if (k > 0) p.files.wanted = async () => lacks().map((hash) => ({ hash, format: 'm4a', group: 'needed' as const }));
          const serve = p.files.serveFile.bind(p.files);
          p.files.serveFile = async (f) => { const got = await serve(f); if (!('no' in got)) await time.sleep(15_000); return got; };
          const facts: NearbyRoomFacts = k === 0 ? roomFacts(p) : { ...roomFacts(p), unitsWanted: async () => (key: string) => (key === holder!.who.key ? lacks() : []) };
          return roomFor(p, air, time, {
            ...WIFI, session: { tunables: { turnMs: 180_000, stallMs: 1_000_000 } }, room: { ...WIFI.room, facts, idleLimitMs: o.idleLimitMs ?? 600_000 },
            ...(iphones.includes(k) ? { caps: { scanResponse: false } } : {})
          });
        });
        const [a, b, c] = all;
        for (const r of [a!, b!]) await r.room.start(time.now());
        const has = (r: TestRoom) => hashes.filter((h) => r.phone.files.here.has(h)).length;
        // The longest each went with nothing arriving, in turns of two seconds.
        const last = [0, 0, late];
        const had = [0, 0, 0];
        const gap = [0, 0, 0];
        for (let n = 0; n < turns && all.some((r) => has(r) < files); n++) {
          if (n === late) await c!.room.start(time.now());
          await turn(air, time, n < late ? [a!, b!] : all);
          all.forEach((r, k) => {
            if (has(r) === had[k] && has(r) < files) gap[k] = Math.max(gap[k]!, n - last[k]!);
            else [had[k], last[k]] = [has(r), n];
          });
        }
        return { whole: all.map(has), gap, all };
      };
      /** A turn of three minutes, and forty seconds for its end and the next one's beginning. */
      const A_TURN = (180 + 40) / 2;

      // The iPhone of that test was told `busy` by nobody in the 40 minutes it waited, so nobody would have ended a turn for it.
      it.each([56, 68])('an iPhone has its turn too, though it leaves an Android to connect to it and is turned away by nobody (it comes after %i)', async (late) => {
        const got = await guides({ late, iphones: [2] });
        expect(got.whole).toEqual([36, 36, 36]);
        expect(Math.max(got.gap[1]!, got.gap[2]!)).toBeLessThan(A_TURN);
      });

      // An iPhone that connects to an Android 16 KB1004S is made to pair (2026-11-30), so the Android is to come back.
      it('after a turn, an Android comes back to the iPhone it was giving to, which does not connect for its files', async () => {
        const got = await guides({ iphones: [2], order: [1, 2, 0] });
        expect(got.whole).toEqual([36, 36, 36]);
        const roles = got.all[2]!.events.flatMap((e) => (e.t === 'session' ? [e.role] : []));
        const files = got.all[2]!.events.flatMap((e) => (e.t === 'ended' ? [e.report.files.got] : []));
        expect(files.length).toBe(roles.length);
        expect(files.filter((n) => n > 0).length).toBeGreaterThan(1);
        expect(files.flatMap((n, k) => (n > 0 ? [roles[k]] : []))).not.toContain('i');
        expect(Math.max(...got.gap)).toBeLessThan(A_TURN);
      });

      // It waited 20 seconds again after each `busy` for the other to connect, and called every 36, while a pair steps aside for 25.
      it('a phone told busy calls again before the pair that made room for it goes on', async () => {
        const got = await guides({ order: [0, 2, 1] });
        expect(got.whole).toEqual([36, 36, 36]);
        expect(Math.max(...got.gap)).toBeLessThan(A_TURN + 5);
      });

      it('a phone that only gives stays for its team\'s next turn, though nothing ever comes to it', async () => {
        const got = await guides({ idleLimitMs: 240_000 });
        expect(got.whole).toEqual([36, 36, 36]);
        expect(got.all[0]!.room.isRunning).toBe(true);
      });
    });

    // The same test: the newcomer's phone met an iPhone, which never gives a copy, while the Android that could waited.
    it('a phone here only to finish its copy passes an iPhone by, and meets the Android', async () => {
      const [n, i] = await rooms(2, [{ room: { copyOnly: true } }, { caps: { scanResponse: false } }]);
      await unit(i!.phone, 'i1');
      // Short of the minute and a half after which the iPhone calls by itself, which is answered.
      for (let k = 0; k < 30; k++) await turn(air, time, [n!, i!]);
      expect(n!.events.some((e) => e.t === 'session')).toBe(false);
      const a = roomFor(await testPhone(server, make(), people[2]!, shelf), air, time);
      await a.room.start(time.now());
      for (let k = 0; k < 12; k++) await turn(air, time, [n!, i!, a]);
      expect(n!.events.flatMap((e) => (e.t === 'ended' ? [e.report.peer?.profileId] : []))).toEqual(['cy']);
    });

    it('"Try again" on the Map meets the teammate at once, past the back-off of the cut it tries again', async () => {
      const { a, b, hashes } = await keptFromA();
      const stage = b.phone.files.fetchFile.bind(b.phone.files);
      let cutting = true;
      b.phone.files.fetchFile = async (file) => {
        if (cutting) air.links.at(-1)?.pair.drop();
        return stage(file);
      };
      for (let i = 0; i < 40 && !endings(b).includes('dropped'); i++) await turn(air, time, [a, b]);
      expect(endings(b)).toEqual(['done', 'dropped']);
      // Backed off a while from the cut: a moment later, no session yet.
      cutting = false;
      await turn(air, time, [a, b]);
      expect(b.events.filter((e) => e.t === 'session').length).toBe(2);
      b.room.ask(a.phone.who.key);
      for (let i = 0; i < 3; i++) await turn(air, time, [a, b]);
      expect(b.events.filter((e) => e.t === 'session').length).toBe(3);
      for (let i = 0; i < 20 && !hashes.every((h) => b.phone.files.here.has(h)); i++) await turn(air, time, [a, b]);
      expect(hashes.every((h) => b.phone.files.here.has(h))).toBe(true);
    });
  });

  // 2026-11-30, after the transfer cut partway: a phone's own reasons to meet a teammate (files gained here, a passage kept
  // here that the teammate's phone said it holds whole) were weighed only after the rule that passes over a teammate whose
  // advert was heard before the last session with it, so they counted only when that advert happened to move. A phone
  // that kept a book while up to date with the teammate who held it never asked for it.
  describe('a phone\'s own reasons to meet', () => {
    const WIFI = { arrange: true, room: { radios: () => ({ directByName: true, band5: false, hotspot: false, joinHotspot: false }) } };
    const endings = (r: TestRoom) => r.events.flatMap((e) => (e.t === 'ended' ? [e.report.ended.how] : []));
    const sessions = (r: TestRoom) => r.events.filter((e) => e.t === 'session').length;

    it('a file gained here meets a teammate whose advert has not moved since the two finished, once', async () => {
      const [a, b] = await rooms(2);
      // Only A has work, so after their session B's advert moves and A's does not: B hears A's advert from before.
      await unit(a!.phone, 'a1');
      for (let i = 0; i < 20; i++) await turn(air, time, [a!, b!]);
      expect(air.pipes.length).toBe(1);
      // B gains a file outside any session.
      shelf.set(`${b!.phone.who.deviceId}/f00d`, new Uint8Array([1]));
      b!.phone.files.here.add('f00d');
      for (let i = 0; i < 60; i++) await turn(air, time, [a!, b!]);
      expect(air.pipes.length).toBe(2);
      expect((await b!.phone.keep.peers())[0]?.files).toBe(b!.phone.files.fingerprint!());
      // Finished with it: no third.
      for (let i = 0; i < 120; i++) await turn(air, time, [a!, b!]);
      expect(air.pipes.length).toBe(2);
    });

    /**
     * A's recordings of u1; B, up to date with A, keeps u1 and knows from A's list that A holds it whole. Neither has any
     * recording in holdings, as when the server has them, so no summary or holdings entry says B wants anything.
     */
    const keptHeldByA = async (o: { bOptions?: Parameters<typeof roomFor>[3]; files?: number } = {}) => {
      let kept = false;
      const hashes: string[] = [];
      const pa = await testPhone(server, make(), people[0]!, shelf);
      const pb = await testPhone(server, make(), people[1]!, shelf);
      // What the app works out from the lists teammates said (`units-held`) and the passages kept here not held whole.
      const unitsWanted = async () => (key: string) => (kept && key === pa.who.key && !hashes.every((h) => pb.files.here.has(h)) ? ['u1'] : []);
      const a = roomFor(pa, air, time, WIFI);
      const b = roomFor(pb, air, time, { ...WIFI, ...o.bOptions, room: { ...WIFI.room, facts: { ...roomFacts(pb), unitsWanted } } });
      for (const r of [a, b]) await r.room.start(time.now());
      for (let i = 0; i < (o.files ?? 3); i++) hashes.push(await record(pa, shelf, `r${i}`));
      for (const p of [pa, pb]) p.files.held = async () => [];
      pb.files.wanted = async () => (kept ? hashes.filter((h) => !pb.files.here.has(h)).map((hash) => ({ hash, format: 'm4a', group: 'needed' as const })) : []);
      for (let i = 0; i < 40; i++) await turn(air, time, [a, b]);
      expect(air.pipes.length).toBe(1);
      return { a, b, hashes, keep: () => { kept = true; } };
    };

    it('a passage kept here that a teammate\'s phone holds whole meets that teammate, and its files come', async () => {
      const { a, b, hashes, keep } = await keptHeldByA();
      // Up to date: nothing more, however long.
      for (let i = 0; i < 60; i++) await turn(air, time, [a, b]);
      expect(air.pipes.length).toBe(1);
      keep();
      for (let i = 0; i < 60 && !hashes.every((h) => b.phone.files.here.has(h)); i++) await turn(air, time, [a, b]);
      expect(hashes.every((h) => b.phone.files.here.has(h))).toBe(true);
      // Then nothing more is wanted from it.
      const n = air.pipes.length;
      for (let i = 0; i < 120; i++) await turn(air, time, [a, b]);
      expect(air.pipes.length).toBe(n);
    });

    it('a want that brought no file from that teammate is not tried again in the run', async () => {
      const { a, b, keep } = await keptHeldByA();
      // A's phone said it held them, but they are gone from it.
      for (const h of [...a.phone.files.here]) a.phone.files.here.delete(h);
      keep();
      for (let i = 0; i < 300; i++) await turn(air, time, [a, b]);
      expect(air.pipes.length).toBe(2);
      expect(endings(b)).toEqual(['done', 'done']);
    });

    // 2026-12-01, Carl's offline test: a book let go offline lost 51 study files to the room the phone keeps for files no
    // kept passage needs, was kept again, and waited for the teammate's phone that held them, up to date with it, with
    // nothing to make them meet. A recording on the teammate's phone did, and the files came.
    it('a library file a kept passage lacks, that a teammate said its phone holds, meets that teammate, once for the same want', async () => {
      const want = { now: [] as string[] };
      const pa = await testPhone(server, make(), people[0]!, shelf);
      const pb = await testPhone(server, make(), people[1]!, shelf);
      // What the app works out from the library files teammates said they hold (`lib-held`) and those kept passages lack.
      const libraryWanted = async () => (key: string) => (key === pa.who.key ? want.now : []);
      const a = roomFor(pa, air, time, WIFI);
      const b = roomFor(pb, air, time, { ...WIFI, room: { ...WIFI.room, facts: { ...roomFacts(pb), libraryWanted } } });
      for (const r of [a, b]) await r.room.start(time.now());
      await record(pa, shelf, 'r0');
      for (let i = 0; i < 30; i++) await turn(air, time, [a, b]);
      expect(air.pipes.length).toBe(1);
      // Up to date: nothing more. The rooms stop by themselves after five idle minutes, so each wait here is short.
      for (let i = 0; i < 10; i++) await turn(air, time, [a, b]);
      expect(air.pipes.length).toBe(1);
      want.now = ['f1', 'f2'];
      for (let i = 0; i < 20 && air.pipes.length < 2; i++) await turn(air, time, [a, b]);
      expect(air.pipes.length).toBe(2);
      for (let i = 0; i < 5; i++) await turn(air, time, [a, b]);
      expect(endings(b)).toEqual(['done', 'done']);
      // These phones move no library file, so the session brought none: the same want is not met again in the run.
      for (let i = 0; i < 10; i++) await turn(air, time, [a, b]);
      expect(air.pipes.length).toBe(2);
      // Another book kept is another want.
      want.now = ['f1', 'f2', 'f3'];
      for (let i = 0; i < 20 && air.pipes.length < 3; i++) await turn(air, time, [a, b]);
      expect(b.events.some((e) => e.t === 'stopped')).toBe(false);
      expect(air.pipes.length).toBe(3);
    });

    it('a want stopped at the 100 MB of a session while LangQuest is open meets as often as before, and no more', async () => {
      // More files than the sessions a run gives a capped pair can bring, one each past a limit of a byte.
      const { a, b, hashes, keep } = await keptHeldByA({ bOptions: { session: { fileBytes: 1 } }, files: 6 });
      keep();
      for (let i = 0; i < 400; i++) await turn(air, time, [a, b]);
      // The want's session, then as many as a capped session gets in a run (`docsAgainMax`): the rest waits for the next run.
      expect(sessions(b)).toBe(1 + 1 + NEARBY_ROOM_DEFAULTS.docsAgainMax);
      expect(hashes.filter((h) => b.phone.files.here.has(h)).length).toBe(1 + NEARBY_ROOM_DEFAULTS.docsAgainMax);
    });
  });

  // docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md: the person asks on the Map to save passages from a
  // teammate's phone, and the two meet at once though they are up to date.
  describe('saving from a teammate\'s phone', () => {
    const level = async (a: TestRoom, b: TestRoom) => {
      await unit(a.phone, 'a1');
      await unit(b.phone, 'b1');
      for (let i = 0; i < 20; i++) await turn(air, time, [a, b]);
      for (let i = 0; i < 30; i++) await turn(air, time, [a, b]);
      expect(air.pipes.length).toBe(1);
    };

    it('asked, a phone meets a teammate it is up to date with at once, connecting itself, and only once', async () => {
      const [a, b] = await rooms(2);
      await level(a!, b!);
      a!.room.ask(b!.phone.who.key);
      for (let i = 0; i < 5; i++) await turn(air, time, [a!, b!]);
      expect(air.pipes.length).toBe(2);
      expect(air.pipes[1]!.from).toBe(a!.radio.name);
      // The session answered the ask.
      for (let i = 0; i < 40; i++) await turn(air, time, [a!, b!]);
      expect(air.pipes.length).toBe(2);
    });

    it('an ask let go before the two meet brings no session', async () => {
      const [a, b] = await rooms(2);
      await level(a!, b!);
      a!.room.ask(b!.phone.who.key);
      a!.room.letGo(b!.phone.who.key);
      for (let i = 0; i < 40; i++) await turn(air, time, [a!, b!]);
      expect(air.pipes.length).toBe(1);
    });

    it('a teammate whose passages held whole were never said here is met for them once a run, and a list kept ends that', async () => {
      const pa = await testPhone(server, make(), people[0]!, shelf);
      const pb = await testPhone(server, make(), people[1]!, shelf);
      await unit(pa, 'a1');
      await unit(pb, 'b1');
      const known = new Set<string>();
      const run = async (turns: number) => {
        const there = memoryNearbyAir({ time, files: shelf });
        const rs = [roomFor(pa, there, time, { room: { facts: { ...roomFacts(pa), unitsKnown: async () => (key: string) => known.has(key) } } }), roomFor(pb, there, time)];
        for (const r of rs) await r.room.start(time.now());
        for (let i = 0; i < turns; i++) await turn(there, time, rs);
        for (const r of rs) await r.room.stop();
        return there.pipes.length;
      };
      // The first meeting, for the events; then, finished, once more only because no list was kept; then none.
      expect(await run(20)).toBe(1);
      expect(await run(40)).toBe(1);
      known.add(pb.who.key);
      expect(await run(40)).toBe(0);
    });
  });

  it('stops scanning during a session and keeps advertising, and holds the salt only while the responder\'s pipe is open', async () => {
    const [a, b] = await rooms(2);
    await unit(a!.phone, 'a1');
    await unit(b!.phone, 'b1');
    const seen: { scan: boolean[]; salt: boolean[] } = { scan: [], salt: [] };
    for (const r of [a!, b!]) {
      const { holdScan, holdSalt } = r.radio;
      r.radio.holdScan = async (held) => { seen.scan.push(held); await holdScan(held); };
      r.radio.holdSalt = async (held) => { seen.salt.push(held); await holdSalt(held); };
    }
    air.scan();
    for (let i = 0; i < 10; i++) await turn(air, time, [a!, b!]);
    expect(air.pipes.length).toBe(1);
    // Each side held the scan for its session and let it go after, and the responder held its salt and let it go.
    expect(seen.scan.filter((h) => h).length).toBe(2);
    expect(seen.scan.filter((h) => !h).length).toBe(2);
    expect(seen.salt).toEqual([true, false]);
    for (const r of [a!, b!]) {
      expect(r.radio.scanHeld).toBe(false);
      expect(r.radio.saltHeld).toBe(false);
      expect(r.radio.find).not.toBeNull();
    }
  });

  it('a rotation waits while the salt is held, and runs once it is released; a held scan hears nobody', async () => {
    const [a, b] = await rooms(2);
    const before = a!.radio.salt;
    await a!.radio.holdSalt(true);
    air.rotate(a!.radio.name);
    expect(a!.radio.salt).toBe(before);
    await a!.radio.holdSalt(false);
    expect(a!.radio.salt).not.toBe(before);
    let heard = 0;
    b!.radio.onFound(() => { heard += 1; });
    await b!.radio.holdScan(true);
    air.scan();
    expect(heard).toBe(0);
    await b!.radio.holdScan(false);
    air.scan();
    expect(heard).toBe(1);
  });

  it('stops at "Up to date" when told to, and only Look again starts it', async () => {
    const [a, b] = await rooms(2, [{ room: { stopWhenLevel: true } }, {}]);
    await unit(a!.phone, 'a1');
    for (let i = 0; i < 10 && !stopped(a!); i++) await turn(air, time, [a!, b!]);
    expect(stopped(a!)).toEqual({ t: 'stopped', why: 'level' });
    const calls = a!.radio.calls.updateFind;
    await turn(air, time, [a!]);
    expect(a!.radio.calls.updateFind).toBe(calls);
    await a!.room.lookAgain(time.now());
    expect(a!.room.isRunning).toBe(true);
    expect(a!.radio.calls.startFind).toBe(2);
  });

  // The 2026-11-24 review (P2): a reviewer plays clip after clip; each used to stop the room and build it again.
  it('held for audio, it finds nobody and starts no session, and runs on; released, it meets its teammate', async () => {
    const [a, b] = await rooms(2);
    await unit(a!.phone, 'a1');
    await unit(b!.phone, 'b1');
    await a!.room.hold(false);
    await b!.room.hold(false);
    expect(a!.radio.find).toBeNull();
    for (let i = 0; i < 20; i++) await turn(air, time, [a!, b!]);
    expect(air.pipes).toEqual([]);
    expect(a!.room.isRunning).toBe(true);
    expect(stopped(a!)).toBeUndefined();
    await a!.room.release();
    await b!.room.release();
    expect(a!.room.held).toBe(false);
    for (let i = 0; i < 20; i++) await turn(air, time, [a!, b!]);
    expect(air.pipes.length).toBe(1);
    expect(await idsOf(a!.phone.store)).toEqual(await idsOf(b!.phone.store));
  });

  // Carl's test of 2026-12-29: a person began to record while their phone shared over Bluetooth. Their phone turned its radio
  // off before its goodbye had gone, and its teammate's waited on nothing for a minute before it shared again. On two
  // emulators the goodbye never went either, and a clip played on the phone that was called ended the session the same way.
  describe.each(['called', 'calling'] as const)('on Bluetooth, the phone that was %s', (side) => {
    /** Two rooms with work for each other; `then` runs once on the phone of this side, in the middle of their session. */
    const midSession = async (then: (r: TestRoom) => void) => {
      const both: TestRoom[] = [];
      let at: number | null = null;
      const o = (i: number) => ({
        session: {
          onProgress: (report: { peer: unknown }) => {
            const { from, to } = air.pipes.at(-1)!;
            if (at !== null || !report.peer || both[i]!.radio.name !== (side === 'called' ? to : from)) return;
            at = time.now();
            // Bluetooth is busy with what this phone was saying: anything more takes a moment to go.
            const { pair } = air.pipes.at(-1)!;
            const link = side === 'called' ? pair.b : pair.a;
            const { send } = link;
            link.send = async (m) => { await time.sleep(400); await send(m); };
            then(both[i]!);
          }
        }
      });
      both.push(...await rooms(2, [o(0), o(1)]));
      await unit(both[0]!.phone, 'a1');
      await unit(both[1]!.phone, 'b1');
      for (let i = 0; i < 20 && at === null; i++) await turn(air, time, both);
      expect(at).not.toBeNull();
      const { from, to } = air.pipes.at(-1)!;
      const here = both.find((r) => r.radio.name === (side === 'called' ? to : from))!;
      return { here, other: both.find((r) => r !== here)!, both };
    };
    const ended = (r: TestRoom) => r.events.flatMap((e) => (e.t === 'ended' ? [e.report.ended] : []));

    it.each(['begins to record', 'stops sharing'] as const)('%s: its teammate hears so within seconds, and then its radio is off', async (what) => {
      let over = false;
      const { here, other, both } = await midSession((r) => { void (what === 'stops sharing' ? r.room.stop() : r.room.hold(true)).then(() => { over = true; }); });
      for (let i = 0; i < 3; i++) await turn(air, time, both, false);
      expect(ended(other)).toEqual([{ how: 'heard', reason: 'stopped' }]);
      expect([over, here.radio.find, here.room.radiosOn]).toEqual([true, null, false]);
      expect(here.radio.calls[what === 'stops sharing' ? 'stopAll' : 'stopFind']).toBe(1);
    });

    it('plays a clip: the session finishes, and then its radio is off until the clip is over', async () => {
      const { here, other, both } = await midSession((r) => { void r.room.hold(false); });
      for (let i = 0; i < 10; i++) await turn(air, time, both, false);
      expect([ended(here), ended(other)]).toEqual([[{ how: 'done' }], [{ how: 'done' }]]);
      expect(await idsOf(here.phone.store)).toEqual(await idsOf(other.phone.store));
      expect([here.radio.find, here.room.radiosOn, here.room.held]).toEqual([null, false, true]);
      await here.room.release();
      expect([here.radio.find !== null, here.room.radiosOn]).toEqual([true, true]);
    });

    it('plays a clip that is over before the session is: its radio finds all along, and the session finishes', async () => {
      const { here, other, both } = await midSession((r) => { void r.room.hold(false); void r.room.release(); void r.room.hold(false); void r.room.release(); });
      for (let i = 0; i < 10; i++) await turn(air, time, both, false);
      expect([ended(here), ended(other)]).toEqual([[{ how: 'done' }], [{ how: 'done' }]]);
      expect([here.radio.calls.stopFind, here.radio.calls.startFind, here.room.radiosOn, here.room.held]).toEqual([0, 1, true, false]);
    });
  });

  // 2026-12-02: the room said who it heard only when the list changed, so the Map's "heard lately" for a teammate who stayed
  // in range stopped at the first hearing, and a save waiting on them read "went out of range" two minutes on.
  it('a teammate heard all along is said again every little while, though the list is the same', async () => {
    const [a, b] = await rooms(2);
    for (let i = 0; i < 10; i++) await turn(air, time, [a!, b!]);
    const before = a!.events.filter((e) => e.t === 'teammates').length;
    const list = JSON.stringify(shown(a!));
    for (let i = 0; i < 40; i++) await turn(air, time, [a!, b!]);
    const again = a!.events.filter((e) => e.t === 'teammates').slice(before);
    // About every 30 s over 80 s, with the same teammates each time.
    expect(again.length).toBeGreaterThanOrEqual(2);
    expect(again.every((e) => JSON.stringify(e) === list)).toBe(true);
    await a!.room.stop();
    await b!.room.stop();
  });

  it('a played-back advert draws no connection and shows nobody, and the screen offers a tap after a while', async () => {
    const [a, b] = await rooms(2);
    await unit(b!.phone, 'b1');
    await b!.room.tick(time.now());
    const recorded = air.adverts.find((ad) => ad.peer === b!.radio.name)!;
    await b!.room.stop();
    for (let i = 0; i < 40; i++) {
      air.replay(recorded);
      await turn(air, time, [a!], false);
    }
    expect(air.pipes).toEqual([]);
    expect(shown(a!)).toBeUndefined();
    expect(a!.events.some((e) => e.t === 'maybe')).toBe(true);
    // Waiting on a tap holds off nothing.
    expect(a!.events.some((e) => e.t === 'level')).toBe(true);
    // The slot changes at the same rate with or without the replay.
    expect(a!.radio.calls.updateFind).toBe(40);
    expect(air.maskRepeats).toEqual([]);
  });

  it('a disguised room that heard only a played-back advert does not stop at "Up to date"; a tap on it, like a real teammate, counts as met', async () => {
    // Why: any phone heard counted as met, so a replay alone stopped a disguised phone at level with nobody found.
    const [a, b] = await rooms(2, [{ room: { stopWhenLevel: true } }, {}]);
    await unit(b!.phone, 'b1');
    await b!.room.tick(time.now());
    const recorded = air.adverts.find((ad) => ad.peer === b!.radio.name)!;
    await b!.room.stop();
    for (let i = 0; i < 40; i++) {
      air.replay(recorded);
      await turn(air, time, [a!], false);
    }
    expect(a!.events.some((e) => e.t === 'level')).toBe(true);
    expect(stopped(a!)).toBeUndefined();
    expect(a!.room.isRunning).toBe(true);
    // The person answered "A teammate may be nearby": that is someone met, and level now stops it.
    const maybe = a!.events.find((e) => e.t === 'maybe') as { tag: string };
    // It tries the tapped phone, which is gone, and once nobody is left to try it is level and stops.
    a!.room.tap(maybe.tag);
    for (let i = 0; i < 40 && !stopped(a!); i++) await turn(air, time, [a!], false);
    expect(stopped(a!)).toEqual({ t: 'stopped', why: 'level' });
  });

  it('an echo holds only while it names this phone\'s current or previous salt: a replay after two rotations draws no connection', async () => {
    // Why: an echo once heard stood for the whole run, so a recording made while the teammate was live drew a connection for good.
    const [a, b] = await rooms(2);
    await unit(b!.phone, 'b1');
    // Sam's phone hears Ana's salt and echoes it in its next advert, which a scanner far away records; then it goes.
    air.scan();
    await b!.room.tick(time.now());
    const recorded = air.adverts.filter((ad) => ad.peer === b!.radio.name).at(-1)!;
    await b!.room.stop();
    const replayed = async (rotations: number) => {
      for (let i = 0; i < rotations; i++) air.rotate(a!.radio.name);
      const before = a!.radio.calls.openPipe;
      for (let i = 0; i < 15; i++) {
        air.replay(recorded);
        await turn(air, time, [a!], false);
      }
      return a!.radio.calls.openPipe - before;
    };
    // While it names Ana's salt, it is an echo, and Ana tries to connect; after two rotations it names neither of her salts.
    expect(await replayed(0)).toBeGreaterThan(0);
    expect(await replayed(2)).toBe(0);
  });

  it('a tap connects where no echo came', async () => {
    const [a, b] = await rooms(2, [{}, { caps: { advertise: true } }]);
    await unit(b!.phone, 'b1');
    // Sam's phone hears nothing, so it never echoes; only a tap gets Ana's phone to connect.
    b!.room['found'] = () => undefined;
    for (let i = 0; i < 40 && !a!.events.some((e) => e.t === 'maybe'); i++) await turn(air, time, [a!, b!]);
    const maybe = a!.events.find((e) => e.t === 'maybe') as { tag: string };
    expect(air.pipes).toEqual([]);
    a!.room.tap(maybe.tag);
    for (let i = 0; i < 20 && air.pipes.length === 0; i++) await turn(air, time, [a!, b!]);
    for (let i = 0; i < 5; i++) await turn(air, time, [a!, b!]);
    expect(air.pipes.length).toBe(1);
    expect(await idsOf(a!.phone.store)).toEqual(await idsOf(b!.phone.store));
  });

  // 2026-12-10, Carl's test of two Android tablets: the header's button said "needs you" a few times and then stopped by
  // itself. A phone's salt turns every few minutes and at each start of Find; a teammate listening in bursts at "Up to
  // date" echoes the new salt only at its next burst. The wait before a tap counted from when the teammate was first heard,
  // long before, so "A teammate may be nearby" came at once for a teammate met minutes ago, and went with its next echo.
  describe('a teammate that answered, whose echo lapses as this phone\'s salt turns', () => {
    const LONG = { room: { idleLimitMs: Number.POSITIVE_INFINITY } };

    /** Ana and Sam meet and are up to date, heard well past `tapAfterMs`; then Sam's phone stops hearing Ana's and her salt turns twice. */
    const lapsed = async () => {
      const [a, b] = await rooms(2, [LONG, LONG]);
      await unit(a!.phone, 'a1');
      for (let i = 0; i < 40; i++) await turn(air, time, [a!, b!]);
      expect(air.pipes.length).toBe(1);
      const sam = (shown(a!) as { seen: readonly { tag: string }[] }).seen[0]!.tag;
      const hear = b!.room['found'];
      b!.room['found'] = () => undefined;
      air.rotate(a!.radio.name);
      air.rotate(a!.radio.name);
      return { a: a!, b: b!, sam, hearAgain: () => { b!.room['found'] = hear; } };
    };
    const offered = (r: TestRoom) => r.events.some((e) => e.t === 'maybe');
    const shows = (r: TestRoom, tag: string) => (shown(r) as { seen: readonly { tag: string }[] }).seen.some((s) => s.tag === tag);

    it('is offered no tap and still shows until it echoes the new salt', async () => {
      const { a, b, sam, hearAgain } = await lapsed();
      // A minute and more with no echo of Ana's current or previous salt, as a teammate's minute between bursts.
      for (let i = 0; i < 40; i++) {
        await turn(air, time, [a, b]);
        expect(offered(a)).toBe(false);
        expect(shows(a, sam)).toBe(true);
      }
      hearAgain();
      for (let i = 0; i < 10; i++) await turn(air, time, [a, b]);
      expect(offered(a)).toBe(false);
      expect(shows(a, sam)).toBe(true);
      expect(air.pipes.length).toBe(1);
    });

    it('is offered a tap once it has not echoed for tapAfterLapseMs', async () => {
      const { a, b } = await lapsed();
      const from = time.now();
      for (let i = 0; i < 200 && !offered(a); i++) await turn(air, time, [a, b]);
      expect(offered(a)).toBe(true);
      expect(time.now() - from).toBeGreaterThanOrEqual(NEARBY_ROOM_DEFAULTS.tapAfterLapseMs - 4_000);
      expect(time.now() - from).toBeLessThan(NEARBY_ROOM_DEFAULTS.tapAfterLapseMs + 6_000);
    });
  });

  // 2026-12-29: at "Up to date" a phone echoed only the first teammate it heard, turn after turn. Of three phones, one
  // whose salt had turned was echoed by nobody, and a book it asked for waited five minutes for a phone beside it.
  it('three teammates up to date each echo both others, so one whose salt turned is echoed again within a few turns', async () => {
    const LONG = { room: { idleLimitMs: Number.POSITIVE_INFINITY } };
    const all = await rooms(3, [LONG, LONG, LONG]);
    await unit(all[0]!.phone, 'a1');
    for (let i = 0; i < 60; i++) await turn(air, time, all);
    const echoes = (r: TestRoom) => [...r.room['heard'].values()].map((h) => h.echoed);
    for (const r of all) {
      expect(r.room['level']).toBe(true);
      air.rotate(r.radio.name);
      air.rotate(r.radio.name);
      expect(echoes(r)).toEqual([false, false]);
      for (let i = 0; i < 6; i++) await turn(air, time, all);
      expect(echoes(r)).toEqual([true, true]);
    }
  });

  it('refreshes the scan response every tick with a new mask, never repeated under a salt', async () => {
    const [a] = await rooms(1);
    for (let i = 0; i < 300; i++) await a!.room.tick(time.now() + i);
    expect(a!.radio.calls.updateFind).toBe(300);
    expect(air.maskRepeats).toEqual([]);
    expect(a!.radio.find!.payload.length).toBe(14);
  });

  it('a phone ahead hears one behind, is echoed through a salt no key matched, connects whatever the tags, and hands on its key', async () => {
    const sha = (x: Uint8Array) => fakeSha256(x);
    const key5 = DISCOVERY;
    const older = (k: Uint8Array) => sha(concatBytes(utf8Encode('lq-nearby-gen-v1'), k));
    const key4 = older(key5);
    const [a, b] = await rooms(2, [
      { keys: { gen: 5, key: base64urlEncode(key5), floor: 1, direct: true, certOrgSeq: 0 } },
      { keys: { gen: 4, key: base64urlEncode(key4), floor: 1, direct: true, certOrgSeq: 0 } }
    ]);
    // Ana scans down to her floor, Sam only from his generation.
    expect(a!.radio.find!.scanKeys.length).toBe(5);
    expect(b!.radio.find!.scanKeys.length).toBe(4);
    await unit(b!.phone, 'b1');
    for (let i = 0; i < 10 && air.pipes.length === 0; i++) await turn(air, time, [a!, b!]);
    expect(air.pipes[0]?.from).toBe(a!.radio.name);
    for (let i = 0; i < 6; i++) await turn(air, time, [a!, b!]);
    const ended = a!.events.find((e) => e.t === 'ended') as { report: { ended: { how: string } } };
    expect(ended.report.ended.how).toBe('done');
    expect(typesSent(air.pipes[0]!.pair.sent.a.frames)[0]).toBe('you-first');
    // Sam took generation 5 by hand-on, and Find runs under it now.
    expect(b!.keys.current).toMatchObject({ gen: 5, key: base64urlEncode(key5), direct: false });
    expect(b!.radio.calls.startFind).toBe(2);
    expect(b!.radio.find!.kFind).toEqual(channelKeysOf(fakeSigner('x'), key5).kFind);
  });

  it('scans at most 16 generations, and none below the floor', async () => {
    const [a, b] = await rooms(2, [{ keys: { gen: 40, key: base64urlEncode(DISCOVERY), floor: 1 } }, { keys: { gen: 9, key: base64urlEncode(DISCOVERY), floor: 7 } }]);
    expect(a!.radio.find!.scanKeys.length).toBe(16);
    expect(b!.radio.find!.scanKeys.length).toBe(3);
  });

  it('talks to one teammate at a time, and three phones all end with everything', async () => {
    const all = await rooms(3);
    for (const [i, r] of all.entries()) await unit(r.phone, `u${i}`);
    for (let i = 0; i < 40; i++) await turn(air, time, all);
    for (const r of all) {
      let open = 0;
      for (const e of r.events) {
        if (e.t === 'session') open += 1;
        if (e.t === 'ended') open -= 1;
        expect(open).toBeLessThanOrEqual(1);
      }
    }
    const ids = await idsOf(all[0]!.phone.store);
    expect(ids.length).toBe(3);
    for (const r of all) expect(await idsOf(r.phone.store)).toEqual(ids);
  });

  it('a refused phone is not picked again', async () => {
    const [a, b] = await rooms(2);
    a!.phone.people = { privilegesIn: () => new Set(), languageListed: () => true };
    b!.phone.people = { privilegesIn: () => new Set(), languageListed: () => true };
    for (let i = 0; i < 30; i++) await turn(air, time, [a!, b!]);
    expect(air.pipes.length).toBe(1);
    expect(a!.events.some((e) => e.t === 'level')).toBe(true);
  });

  it('a phone that cannot advertise still connects', async () => {
    const [a, b] = await rooms(2, [{ caps: { advertise: false } }, {}]);
    await unit(b!.phone, 'b1');
    for (let i = 0; i < 20 && air.pipes.length === 0; i++) await turn(air, time, [a!, b!]);
    expect(air.pipes[0]?.from).toBe(a!.radio.name);
  });

  // An iPhone sends no scan response: its name carries it (docs/decisions/2026-11-30-iphones-send-their-scan-response-as-their-name.md),
  // so others know it by tag, summary and echo. One whose name does not come whole is known by its salt alone until Hello,
  // as before (docs/nearby-sync-plan.md section 7, phase 5): the tests that use `IPHONE` hold that fallback.
  describe('iPhones', () => {
    /** An iPhone whose name does not come whole: heard by its advert alone. */
    const IPHONE = { caps: { scanResponse: false }, knobs: { noName: true } };
    /** An iPhone heard by its name, as one is today. */
    const NAMED = { caps: { scanResponse: false } };
    const maybeOf = (r: TestRoom) => r.events.find((e) => e.t === 'maybe') as { tag: string } | undefined;
    const until = async (all: TestRoom[], done: () => boolean, most = 60) => {
      for (let i = 0; i < most && !done(); i++) await turn(air, time, all);
    };

    // 2026-11-30: an iPhone connecting to an Android 16 KB1004S was made to pair, and the link died; the other way round worked.
    it('an Android hears an iPhone by its name and connects to it, with no tap, and both end with everything', async () => {
      const [android, iphone] = await rooms(2, [{}, NAMED]);
      await unit(android!.phone, 'a1');
      await unit(iphone!.phone, 'i1');
      await until([android!, iphone!], () => air.pipes.length > 0, 20);
      expect(air.pipes[0]?.from).toBe(android!.radio.name);
      for (let i = 0; i < 6; i++) await turn(air, time, [android!, iphone!]);
      expect(await idsOf(android!.phone.store)).toEqual(await idsOf(iphone!.phone.store));
      expect((await idsOf(android!.phone.store)).length).toBe(2);
      expect([...android!.events, ...iphone!.events].some((e) => e.t === 'maybe')).toBe(false);
      expect(air.pipes.length).toBe(1);
      expect(air.maskRepeats).toEqual([]);
    });

    it('two iPhones hear each other by name and meet with no tap, one connecting once', async () => {
      const [x, y] = await rooms(2, [NAMED, NAMED]);
      await unit(x!.phone, 'x1');
      await unit(y!.phone, 'y1');
      await until([x!, y!], () => air.pipes.length > 0, 20);
      for (let i = 0; i < 6; i++) await turn(air, time, [x!, y!]);
      expect(air.pipes.length).toBe(1);
      expect(await idsOf(x!.phone.store)).toEqual(await idsOf(y!.phone.store));
      expect((await idsOf(x!.phone.store)).length).toBe(2);
      expect([...x!.events, ...y!.events].some((e) => e.t === 'maybe')).toBe(false);
    });

    // 2026-12-11: the wait was the 20 seconds two phones going by tag wait, so an Android only busy, or listening in bursts,
    // was often connected to as well. An iPhone now waits `waitForAndroidMs` for an Android.
    it('an iPhone leaves an Android to connect, and connects itself after the longer wait when the Android cannot read its name', async () => {
      const [android, iphone] = await rooms(2, [{ knobs: { noNameRead: true } }, NAMED]);
      await unit(android!.phone, 'a1');
      await unit(iphone!.phone, 'i1');
      // The Android, hearing it alone, leaves it to connect; the iPhone, echoed, waits first for the Android, past the wait by tag.
      const from = time.now();
      await until([android!, iphone!], () => air.pipes.length > 0 || time.now() - from >= 60_000, 40);
      expect(air.pipes).toEqual([]);
      await until([android!, iphone!], () => air.pipes.length > 0, 40);
      expect(air.pipes[0]?.from).toBe(iphone!.radio.name);
      expect(time.now() - from).toBeGreaterThanOrEqual(90_000);
      for (let i = 0; i < 6; i++) await turn(air, time, [android!, iphone!]);
      expect(await idsOf(android!.phone.store)).toEqual(await idsOf(iphone!.phone.store));
    });

    /** An Android and an iPhone heard by name that have met once and are up to date. */
    const metOnce = async () => {
      const [android, iphone] = await rooms(2, [{}, NAMED]);
      await unit(android!.phone, 'a1');
      await unit(iphone!.phone, 'i1');
      await until([android!, iphone!], () => air.pipes.length > 0, 20);
      for (let i = 0; i < 40; i++) await turn(air, time, [android!, iphone!]);
      expect(air.pipes.length).toBe(1);
      return { android: android!, iphone: iphone! };
    };

    // 2026-12-16: asked to save from an Android, an iPhone connected to it at once, and the Android 16 KB1004S's pairing
    // request came, as decision 2026-11-30 found. The Android, up to date, had nothing new to connect for.
    it('asked to save from an Android, an iPhone calls it with its name, and the Android connects at once', async () => {
      const { android, iphone } = await metOnce();
      iphone.room.ask(android.phone.who.key);
      const from = time.now();
      await until([android, iphone], () => air.pipes.length > 1, 40);
      expect(air.pipes[1]?.from).toBe(android.radio.name);
      expect(time.now() - from).toBeLessThan(30_000);
      // The session answered the ask: the name calls no more, and nobody connects again.
      for (let i = 0; i < 40; i++) await turn(air, time, [android, iphone]);
      expect(air.pipes.length).toBe(2);
    });

    it('asked to save from an Android that cannot read its name, an iPhone connects itself after its wait for an Android', async () => {
      const knobs: MemoryRadioKnobs = {};
      const [android, iphone] = await rooms(2, [{ knobs }, NAMED]);
      await unit(android!.phone, 'a1');
      await unit(iphone!.phone, 'i1');
      await until([android!, iphone!], () => air.pipes.length > 0, 20);
      for (let i = 0; i < 40; i++) await turn(air, time, [android!, iphone!]);
      knobs.noNameRead = true;
      iphone!.room.ask(android!.phone.who.key);
      const from = time.now();
      await until([android!, iphone!], () => air.pipes.length > 1, 80);
      expect(air.pipes[1]?.from).toBe(iphone!.radio.name);
      expect(time.now() - from).toBeGreaterThanOrEqual(90_000);
    });

    // 2026-12-16: an iPhone's tap on Share recordings waited for an Android that had nothing new, then connected itself.
    it('an iPhone sharing at full speed for an Android calls it with its name, and the Android connects at once, once', async () => {
      const { android, iphone } = await metOnce();
      await iphone.room.stop();
      const run = roomFor(iphone.phone, air, time, { ...NAMED, room: { mode: 'run', callFor: (key) => key === android.phone.who.key } });
      await run.room.start(time.now());
      const from = time.now();
      await until([android, run], () => air.pipes.length > 1, 40);
      expect(air.pipes[1]?.from).toBe(android.radio.name);
      expect(time.now() - from).toBeLessThan(30_000);
      for (let i = 0; i < 40; i++) await turn(air, time, [android, run]);
      expect(air.pipes.length).toBe(2);
    });

    it('an iPhone sharing at full speed calls no Android it is not for', async () => {
      const { android, iphone } = await metOnce();
      await iphone.room.stop();
      const run = roomFor(iphone.phone, air, time, { ...NAMED, room: { mode: 'run', callFor: () => false } });
      await run.room.start(time.now());
      for (let i = 0; i < 40; i++) await turn(air, time, [android, run]);
      expect(air.pipes.length).toBe(1);
    });

    // 2026-12-21: two iPhones with Wi-Fi off have Bluetooth alone, so the changes went and the recording waited. The pair
    // counted as finished, so Share recordings, tapped once Wi-Fi was on, met nobody.
    // Why (2026-12-29): the two swap no lists of what each holds over Bluetooth, so a phone that gave a recording is not told
    // that it landed. That must neither bring them together again and again nor ask anyone for Wi-Fi.
    it('short recordings of an iPhone and an Android cross in one session with nobody asked, and the two then leave each other be', async () => {
      const IOS = { directByName: false, band5: true, hotspot: false, joinHotspot: true, joinDirect: true };
      const [android, iphone] = await rooms(2, [{ arrange: true, room: { idleLimitMs: Number.POSITIVE_INFINITY } }, { ...NAMED, arrange: true, room: { radios: () => IOS, idleLimitMs: Number.POSITIVE_INFINITY } }]);
      const all = [android!, iphone!];
      const whole = () => all.every((r) => r.phone.files.here.size === hashes.length);
      const hashes = [await record(android!.phone, shelf, 'ra', 'u1', 90_000), await record(iphone!.phone, shelf, 'ri', 'u2', 90_000)];
      await until(all, whole, 120);
      expect(whole()).toBe(true);
      for (let i = 0; i < 300; i++) await turn(air, time, all);
      const met = air.pipes.length;
      expect(met).toBeLessThanOrEqual(2);
      // One made later crosses the same way.
      hashes.push(await record(iphone!.phone, shelf, 'ri2', 'u3', 90_000));
      await until(all, whole, 120);
      expect(whole()).toBe(true);
      for (let i = 0; i < 300; i++) await turn(air, time, all);
      expect(air.pipes.length).toBeLessThanOrEqual(met + 2);
      expect(air.links).toEqual([]);
      for (const r of all) expect(r.events.some((e) => e.t === 'level')).toBe(true);
    });

    describe('recordings that waited for Wi-Fi between two iPhones', () => {
      const IOS = { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };
      /** Both with Wi-Fi off: Apple's direct Wi-Fi never comes up. Clearing `off` turns it on. */
      const waited = async () => {
        const off: ('awdl')[] = ['awdl'];
        // No idle stop, as the switch's room and a tapped share's have none (`roomLimitsFor`).
        const o = { ...NAMED, knobs: { neverUp: off }, arrange: true, room: { radios: () => IOS, idleLimitMs: Number.POSITIVE_INFINITY } };
        const [x, y] = await rooms(2, [o, o]);
        await record(x!.phone, shelf, 'rx', 'u1', LONG);
        // Work of each phone's, so each knows the other's key, as the app does from names.
        await unit(y!.phone, 'y1');
        const ended = () => x!.events.find((e) => e.t === 'ended') as { report: { linkKind: string; files: { waiting?: unknown } } } | undefined;
        await until([x!, y!], () => ended() !== undefined, 120);
        expect(ended()!.report.linkKind).toBe('bluetooth');
        expect(ended()!.report.files.waiting).toEqual({ mine: 1, theirs: 0, tap: null, wifi: true });
        for (let i = 0; i < 40; i++) await turn(air, time, [x!, y!]);
        expect(air.pipes.length).toBe(1);
        expect(y!.phone.files.here.size).toBe(0);
        return { x: x!, y: y!, off, o };
      };

      /** Share recordings tapped on this phone for that one: its room stops, and the share's starts. */
      const tapped = async (tapper: TestRoom, other: TestRoom, o: Parameters<typeof roomFor>[3]) => {
        await tapper.room.stop();
        const run = roomFor(tapper.phone, air, time, { ...o, room: { ...o?.room, mode: 'run', radios: () => ({ ...IOS, run: true }), callFor: (key) => key === other.phone.who.key } });
        await run.room.start(time.now());
        return run;
      };

      it.each(['x', 'y'] as const)('come across once Wi-Fi is on and %s taps Share recordings, in one session', async (who) => {
        const { x, y, off, o } = await waited();
        off.length = 0;
        const [tapper, other] = who === 'x' ? [x, y] : [y, x];
        const run = await tapped(tapper, other, o);
        await until([run, other], () => y.phone.files.here.size === 1, 60);
        expect(y.phone.files.here.size).toBe(1);
        for (let i = 0; i < 40; i++) await turn(air, time, [run, other]);
        expect(air.pipes.length).toBe(2);
      });

      // The card asks for a tap on both phones: the tags say who connects, so the two never both connect and turn each other away.
      it('come across when both tap at once', async () => {
        const { x, y, off, o } = await waited();
        off.length = 0;
        const [a, b] = [await tapped(x, y, o), await tapped(y, x, o)];
        await until([a, b], () => y.phone.files.here.size === 1, 60);
        expect(y.phone.files.here.size).toBe(1);
        expect([...a.events, ...b.events].filter((e) => e.t === 'ended').map((e) => (e as { report: { ended: { how: string } } }).report.ended.how)).toEqual(['done', 'done']);
      });

      // Carl's second test, 2026-12-21: both tapped, the first try at direct Wi-Fi did not come up, and nothing tried again.
      it.each(['both', 'x', 'y'] as const)('are tried again while the share goes on: Wi-Fi comes on after a first try failed, %s tapped', async (who) => {
        const { x, y, off, o } = await waited();
        const a = who === 'y' ? x : await tapped(x, y, o);
        const b = who === 'x' ? y : await tapped(y, x, o);
        await until([a, b], () => air.pipes.length === 2, 60);
        for (let i = 0; i < 20; i++) await turn(air, time, [a, b]);
        expect(y.phone.files.here.size).toBe(0);
        const from = time.now();
        off.length = 0;
        await until([a, b], () => y.phone.files.here.size === 1, 60);
        expect(y.phone.files.here.size).toBe(1);
        // Within the longest wait between tries, the wait for the one that is to connect, and a session.
        expect(time.now() - from).toBeLessThanOrEqual(120_000);
        // Then up to date, and no more tries.
        const pipes = air.pipes.length;
        for (let i = 0; i < 60; i++) await turn(air, time, [a, b]);
        expect(air.pipes.length).toBe(pipes);
        expect((who === 'y' ? b : a).events.at(-1)?.t).not.toBe('session');
        expect((who === 'y' ? b : a).events.some((e) => e.t === 'level')).toBe(true);
      });

      it('with Wi-Fi still off, are tried again further and further apart, and never called up to date', async () => {
        const { x, y, o } = await waited();
        const run = await tapped(x, y, o);
        const at: number[] = [];
        for (let i = 0; i < 300; i++) {
          const before = air.pipes.length;
          await turn(air, time, [run, y]);
          if (air.pipes.length > before) at.push(time.now());
        }
        // Ten minutes: the first soon, then no closer than the shortest wait and no further than the longest, the wait to connect and the try itself.
        expect(at.length).toBeGreaterThanOrEqual(5);
        expect(at.length).toBeLessThanOrEqual(12);
        const gaps = at.slice(1).map((t, i) => t - at[i]!);
        expect(Math.min(...gaps)).toBeGreaterThanOrEqual(10_000);
        expect(Math.max(...gaps)).toBeLessThanOrEqual(130_000);
        expect(run.events.find((e) => e.t === 'ended')).toMatchObject({ report: { files: { waiting: { mine: 1, tap: null, wifi: true } } } });
        expect(run.events.some((e) => e.t === 'level')).toBe(false);
      });

      it('are tried no more once the share is over, and the room is up to date', async () => {
        const { x, y, o } = await waited();
        let on = true;
        await x.room.stop();
        const run = roomFor(x.phone, air, time, { ...o, room: { ...o.room, mode: 'run', radios: () => ({ ...IOS, run: true }), callFor: (key) => on && key === y.phone.who.key } });
        await run.room.start(time.now());
        await until([run, y], () => run.events.some((e) => e.t === 'ended'), 90);
        on = false;
        const pipes = air.pipes.length;
        for (let i = 0; i < 90; i++) await turn(air, time, [run, y]);
        expect(air.pipes.length).toBe(pipes);
        expect(run.events.some((e) => e.t === 'level')).toBe(true);
      });

      it('hold nothing up once the teammate leaves: the room is up to date with whoever is left', async () => {
        const { x, y, o } = await waited();
        const run = await tapped(x, y, o);
        await until([run, y], () => run.events.some((e) => e.t === 'ended'), 90);
        await y.room.stop();
        for (let i = 0; i < 40; i++) await turn(air, time, [run]);
        expect(run.events.some((e) => e.t === 'level')).toBe(true);
      });
    });

    it('two iPhones going by tag still wait only the shorter time', async () => {
      const LONG = { ...NAMED, room: { tunables: { waitForAndroidMs: 60 * 60_000 } } };
      const [x, y] = await rooms(2, [LONG, LONG]);
      // The one that is to connect never can: the other waits the wait by tag, and connects itself.
      let first: string | null = null;
      for (const r of [x!, y!]) {
        const openPipe = r.radio.openPipe.bind(r.radio);
        r.radio.openPipe = (...to) => {
          first ??= r.radio.name;
          return first === r.radio.name ? Promise.reject(new Error('nobody there')) : openPipe(...to);
        };
      }
      await unit(x!.phone, 'x1');
      await unit(y!.phone, 'y1');
      const from = time.now();
      await until([x!, y!], () => air.pipes.length > 0, 30);
      expect(first).not.toBeNull();
      expect(air.pipes[0]?.from).not.toBe(first);
      expect(time.now() - from).toBeLessThan(60_000);
    });

    // The time a phone began to wait was kept after the Android connected, so the next wait for it was over before it began.
    it('an iPhone waits afresh for an Android that connected to it before', async () => {
      const knobs: MemoryRadioKnobs = { noNameRead: true };
      const [android, iphone] = await rooms(2, [{ knobs }, NAMED]);
      await unit(android!.phone, 'a1');
      await unit(iphone!.phone, 'i1');
      // The iPhone begins to wait; then the Android reads its name and connects.
      for (let i = 0; i < 4; i++) await turn(air, time, [android!, iphone!]);
      expect(air.pipes).toEqual([]);
      knobs.noNameRead = false;
      await until([android!, iphone!], () => air.pipes.length > 0, 20);
      expect(air.pipes[0]?.from).toBe(android!.radio.name);
      // Long after, the iPhone has something new, and the Android cannot read its name again.
      for (let i = 0; i < 60; i++) await turn(air, time, [android!, iphone!]);
      expect(await idsOf(android!.phone.store)).toEqual(await idsOf(iphone!.phone.store));
      knobs.noNameRead = true;
      for (let i = 0; i < 20; i++) await turn(air, time, [android!, iphone!]);
      const pipes = air.pipes.length;
      await unit(iphone!.phone, 'i2');
      const from = time.now();
      await until([android!, iphone!], () => air.pipes.length > pipes, 80);
      expect(air.pipes[pipes]?.from).toBe(iphone!.radio.name);
      expect(time.now() - from).toBeGreaterThanOrEqual(90_000);
    });

    // The iPhone cannot know its name did not come whole, so it waits for this Android as for any (2026-12-11).
    it('an Android echoes an iPhone heard by its advert alone, and the iPhone connects after its wait for an Android, with no tap', async () => {
      const [android, iphone] = await rooms(2, [{}, IPHONE]);
      await unit(android!.phone, 'a1');
      await unit(iphone!.phone, 'i1');
      await until([android!, iphone!], () => air.pipes.length > 0, 60);
      expect(air.pipes[0]?.from).toBe(iphone!.radio.name);
      for (let i = 0; i < 6; i++) await turn(air, time, [android!, iphone!]);
      expect(await idsOf(android!.phone.store)).toEqual(await idsOf(iphone!.phone.store));
      expect((await idsOf(android!.phone.store)).length).toBe(2);
      expect([...android!.events, ...iphone!.events].some((e) => e.t === 'maybe')).toBe(false);
      // The Android shows nobody it cannot name before a session, and never offers a tap for an iPhone on its own generation.
      expect(air.pipes.length).toBe(1);
      expect(air.maskRepeats).toEqual([]);
    });

    it('an Android on older code never echoes an iPhone: the iPhone offers a tap, and the tap connects', async () => {
      const [android, iphone] = await rooms(2, [{ knobs: { noAdvertAlone: true } }, IPHONE]);
      await unit(android!.phone, 'a1');
      await until([android!, iphone!], () => maybeOf(iphone!) !== undefined);
      expect(air.pipes).toEqual([]);
      iphone!.room.tap(maybeOf(iphone!)!.tag);
      await until([android!, iphone!], () => air.pipes.length > 0, 20);
      for (let i = 0; i < 6; i++) await turn(air, time, [android!, iphone!]);
      expect(air.pipes[0]?.from).toBe(iphone!.radio.name);
      expect(await idsOf(iphone!.phone.store)).toEqual(await idsOf(android!.phone.store));
    });

    it('iPhones offer a tap for each other, one tap covers every iPhone in range, and each is tried again only under its next salt', async () => {
      const all = await rooms(3, [IPHONE, IPHONE, IPHONE]);
      const [x, y, z] = all;
      for (const [i, r] of all.entries()) await unit(r.phone, `u${i}`);
      await until(all, () => maybeOf(x!) !== undefined);
      expect(air.pipes).toEqual([]);
      expect(maybeOf(x!)!.tag.startsWith(ALONE_TAG)).toBe(true);
      x!.room.tap(maybeOf(x!)!.tag);
      await until(all, () => air.pipes.length >= 2, 40);
      for (let i = 0; i < 10; i++) await turn(air, time, all);
      // Only Ana's phone tapped, so only it connected, to both others, once each.
      expect(air.pipes.map((p) => p.from)).toEqual([x!.radio.name, x!.radio.name]);
      expect(new Set(air.pipes.map((p) => p.to))).toEqual(new Set([y!.radio.name, z!.radio.name]));
      // Whoever it met first missed the third's work; under that phone's next salt it is tried again.
      air.rotate(y!.radio.name);
      air.rotate(z!.radio.name);
      await until(all, () => air.pipes.length >= 4, 40);
      for (let i = 0; i < 10; i++) await turn(air, time, all);
      const ids = await idsOf(x!.phone.store);
      expect(ids.length).toBe(3);
      for (const r of all) expect(await idsOf(r.phone.store)).toEqual(ids);
    });

    // Why: two iPhones hear only each other's bare adverts, and no echo can ever come from an
    // iPhone, so waiting the full minute for one only delayed Connect; in the first real-phone
    // test (Carl, 2026-11-19) people gave up before it showed.
    it('an iPhone offers a tap for another iPhone after a short while, since no echo can come from one', async () => {
      const [x, y] = await rooms(2, [IPHONE, IPHONE]);
      const from = time.now();
      await until([x!, y!], () => maybeOf(x!) !== undefined);
      const after = time.now() - from;
      expect(NEARBY_ROOM_DEFAULTS.tapAfterAloneMs).toBeLessThan(NEARBY_ROOM_DEFAULTS.tapAfterMs);
      expect(after).toBeGreaterThanOrEqual(NEARBY_ROOM_DEFAULTS.tapAfterAloneMs);
      expect(after).toBeLessThan(NEARBY_ROOM_DEFAULTS.tapAfterAloneMs + 8_000);
    });

    it('an iPhone still waits the full while for an Android, whose echo may yet come', async () => {
      const [android, iphone] = await rooms(2, [{ knobs: { noAdvertAlone: true } }, IPHONE]);
      await unit(android!.phone, 'a1');
      const from = time.now();
      await until([android!, iphone!], () => maybeOf(iphone!) !== undefined);
      expect(time.now() - from).toBeGreaterThanOrEqual(NEARBY_ROOM_DEFAULTS.tapAfterMs);
    });

    it('of two iPhones that both tapped, the lower salt connects', async () => {
      const [x, y] = await rooms(2, [IPHONE, IPHONE]);
      await unit(x!.phone, 'x1');
      await until([x!, y!], () => maybeOf(x!) !== undefined && maybeOf(y!) !== undefined);
      x!.room.tap(maybeOf(x!)!.tag);
      y!.room.tap(maybeOf(y!)!.tag);
      await until([x!, y!], () => air.pipes.length > 0, 20);
      const lower = x!.radio.salt! < y!.radio.salt! ? x! : y!;
      expect(air.pipes[0]?.from).toBe(lower.radio.name);
    });

    it('an Android ahead on its key hears an iPhone behind by its advert alone, offers a tap, and the tap connects and hands on its key', async () => {
      const key5 = DISCOVERY;
      const key4 = fakeSha256(concatBytes(utf8Encode('lq-nearby-gen-v1'), key5));
      const [android, iphone] = await rooms(2, [
        { keys: { gen: 5, key: base64urlEncode(key5), floor: 1, direct: true, certOrgSeq: 0 } },
        { ...IPHONE, keys: { gen: 4, key: base64urlEncode(key4), floor: 1, direct: true, certOrgSeq: 0 } }
      ]);
      await unit(iphone!.phone, 'i1');
      await until([android!, iphone!], () => maybeOf(android!) !== undefined);
      expect(air.pipes).toEqual([]);
      expect(maybeOf(android!)!.tag.startsWith(ALONE_TAG)).toBe(true);
      android!.room.tap(maybeOf(android!)!.tag);
      await until([android!, iphone!], () => air.pipes.length > 0, 20);
      for (let i = 0; i < 6; i++) await turn(air, time, [android!, iphone!]);
      expect(air.pipes[0]?.from).toBe(android!.radio.name);
      expect(iphone!.keys.current).toMatchObject({ gen: 5, key: base64urlEncode(key5), direct: false });
      expect(await idsOf(android!.phone.store)).toEqual(await idsOf(iphone!.phone.store));
    });
  });

  // Sharing while LangQuest is open (docs/nearby-sync-plan.md 15.6): nobody is looking, so no tap is
  // offered, "Up to date" never stops it (the screen going off does), and level it scans in bursts.
  describe('while LangQuest is open', () => {
    const OPEN = { taps: false, idleLimitMs: Number.POSITIVE_INFINITY, levelScan: { onMs: 6_000, everyMs: 60_000 }, mode: 'open' as const };
    /** An iPhone whose name does not come whole: heard by its advert alone. */
    const IPHONE = { caps: { scanResponse: false }, knobs: { noName: true } };
    /** An iPhone heard by its name, as one is today. */
    const NAMED = { caps: { scanResponse: false } };

    // 2026-11-30: an iPhone's name carries its scan response, so two iPhones no longer need a tap nobody is there to give.
    it('two iPhones heard by name meet while LangQuest is open, with nobody to tap', async () => {
      const [x, y] = await rooms(2, [{ ...NAMED, room: OPEN }, { ...NAMED, room: OPEN }]);
      await unit(x!.phone, 'x1');
      for (let i = 0; i < 40 && air.pipes.length === 0; i++) await turn(air, time, [x!, y!]);
      for (let i = 0; i < 6; i++) await turn(air, time, [x!, y!]);
      expect(air.pipes.length).toBe(1);
      expect(await idsOf(x!.phone.store)).toEqual(await idsOf(y!.phone.store));
      expect([...x!.events, ...y!.events].some((e) => e.t === 'maybe')).toBe(false);
    });

    it('never offers a tap, and a played-back advert neither draws a connection nor keeps it from "Up to date"', async () => {
      const [a, b] = await rooms(2, [{ room: OPEN }, {}]);
      await unit(b!.phone, 'b1');
      await b!.room.tick(time.now());
      const recorded = air.adverts.find((ad) => ad.peer === b!.radio.name)!;
      await b!.room.stop();
      for (let i = 0; i < 90; i++) {
        air.replay(recorded);
        await turn(air, time, [a!], false);
      }
      expect(air.pipes).toEqual([]);
      expect(a!.events.some((e) => e.t === 'maybe')).toBe(false);
      expect(a!.events.some((e) => e.t === 'level')).toBe(true);
      expect(a!.room.isRunning).toBe(true);
    });

    it('"Up to date" with nobody near never stops it, and it scans six seconds a minute while advertising all along', async () => {
      const [a] = await rooms(1, [{ room: OPEN }]);
      let scanning = 0;
      const ticks = 300;
      for (let i = 0; i < ticks; i++) {
        await turn(air, time, [a!]);
        if (!a!.radio.scanHeld) scanning += 1;
      }
      expect(stopped(a!)).toBeUndefined();
      expect(a!.room.isRunning).toBe(true);
      // Ten minutes in two-second ticks: a burst is three ticks of every thirty.
      expect(scanning).toBeGreaterThanOrEqual(25);
      expect(scanning).toBeLessThanOrEqual(40);
      expect(a!.radio.find).not.toBeNull();
      expect(a!.radio.calls.updateFind).toBe(ticks);
    });

    it('two phones both open and bursting still meet within minutes, and both end up to date', async () => {
      const [a, b] = await rooms(2, [{ room: OPEN }, { room: OPEN }]);
      // Both are level first, with nobody near.
      for (let i = 0; i < 40; i++) await turn(air, time, [a!, b!], false);
      await unit(a!.phone, 'a1');
      await unit(b!.phone, 'b1');
      // The air carries only what a phone hears while it scans.
      let i = 0;
      for (; i < 150 && air.pipes.length === 0; i++) await turn(air, time, [a!, b!]);
      expect(air.pipes.length).toBe(1);
      expect(i * 2_000).toBeLessThanOrEqual(3 * 60_000);
      for (let j = 0; j < 10; j++) await turn(air, time, [a!, b!]);
      expect(await idsOf(a!.phone.store)).toEqual(await idsOf(b!.phone.store));
      expect([...a!.events, ...b!.events].some((e) => e.t === 'maybe')).toBe(false);
    });

    // Carl, 2026-11-24: in place of a run cut at 30 minutes and a 10-minute rest, the same share of time on the
    // air at "Up to date", never cutting work short and never keeping a teammate who arrives waiting long.
    const PAUSED = { ...OPEN, levelPause: { onMs: 180_000, everyMs: 240_000 } };

    it('at "Up to date" its radios are off one minute of every four, advertising nothing, and the run goes on', async () => {
      const [a] = await rooms(1, [{ room: PAUSED }]);
      let off = 0;
      let scanning = 0;
      const ticks = 600;
      for (let i = 0; i < ticks; i++) {
        await turn(air, time, [a!]);
        if (a!.radio.find === null) off += 1;
        else if (!a!.radio.scanHeld) scanning += 1;
      }
      // Twenty minutes in two-second ticks: a quarter off, and the scan's bursts only while on.
      expect(off).toBeGreaterThanOrEqual(140);
      expect(off).toBeLessThanOrEqual(160);
      expect(scanning).toBeGreaterThanOrEqual(40);
      expect(scanning).toBeLessThanOrEqual(70);
      expect(a!.radio.calls.stopFind).toBe(5);
      expect(stopped(a!)).toBeUndefined();
      expect(a!.room.isRunning).toBe(true);
    });

    // 2026-11-30: the header's Share nearby button shows whether the radios run now, filled or pale.
    it('says each time its radios start or stop: on from the start, off while paused or held for audio, and off at a stop', async () => {
      const [a] = await rooms(1, [{ room: PAUSED }]);
      const said = () => a!.events.flatMap((e) => (e.t === 'radios' ? [e.on] : []));
      expect(said()).toEqual([true]);
      expect(a!.room.radiosOn).toBe(true);
      // Ten minutes in two-second ticks: each pause says off and each end of one says on, as the radio did.
      for (let i = 0; i < 300; i++) {
        await turn(air, time, [a!]);
        expect(a!.room.radiosOn).toBe(a!.radio.find !== null);
      }
      expect(said().filter((on) => !on)).toHaveLength(a!.radio.calls.stopFind);
      expect(said().every((on, i) => i === 0 || on !== said()[i - 1])).toBe(true);
      for (let i = 0; i < 60 && !a!.room.radiosOn; i++) await turn(air, time, [a!]);
      await a!.room.hold(false);
      expect(a!.room.radiosOn).toBe(false);
      await a!.room.release();
      expect(a!.room.radiosOn).toBe(true);
      await a!.room.stop();
      expect(a!.room.radiosOn).toBe(false);
      expect(said().at(-1)).toBe(false);
    });

    it('a teammate who arrives while it is off meets it within minutes, and the two never pause with work to do', async () => {
      const [a, b] = await rooms(2, [{ room: PAUSED }, { room: PAUSED }]);
      // Both level and alone for a while: b's radio is gone, as if b were not yet there.
      await b!.room.stop();
      for (let i = 0; i < 100; i++) await turn(air, time, [a!], false);
      expect(a!.radio.find).toBeNull();
      const late = roomFor(b!.phone, air, time, { room: PAUSED });
      await late.room.start(time.now());
      await unit(late.phone, 'b1');
      await unit(a!.phone, 'a1');
      let i = 0;
      for (; i < 150 && air.pipes.length === 0; i++) await turn(air, time, [a!, late]);
      expect(air.pipes.length).toBe(1);
      expect(i * 2_000).toBeLessThanOrEqual(3 * 60_000);
      for (let j = 0; j < 10; j++) await turn(air, time, [a!, late]);
      expect(await idsOf(a!.phone.store)).toEqual(await idsOf(late.phone.store));
      expect([a!, late].some((r) => stopped(r))).toBe(false);
    });

    it('an Android and an iPhone meet with no tap; two iPhones never do, and pass each other over', async () => {
      const [android, iphone] = await rooms(2, [{ room: OPEN }, { ...IPHONE, room: OPEN }]);
      await unit(android!.phone, 'a1');
      await unit(iphone!.phone, 'i1');
      // The iPhone, its name not come whole, connects after its wait for an Android (`waitForAndroidMs`).
      for (let i = 0; i < 70 && air.pipes.length === 0; i++) await turn(air, time, [android!, iphone!]);
      for (let i = 0; i < 6; i++) await turn(air, time, [android!, iphone!]);
      expect(air.pipes.length).toBe(1);
      expect(await idsOf(android!.phone.store)).toEqual(await idsOf(iphone!.phone.store));

      const air2 = memoryNearbyAir({ time, files: shelf });
      air = air2;
      const [x, y] = await rooms(2, [{ ...IPHONE, room: OPEN }, { ...IPHONE, room: OPEN }]);
      await unit(x!.phone, 'x1');
      for (let i = 0; i < 120; i++) await turn(air2, time, [x!, y!]);
      expect(air2.pipes).toEqual([]);
      expect([...x!.events, ...y!.events].some((e) => e.t === 'maybe')).toBe(false);
      // Passed over, each is level and scanning in bursts, not all the time.
      expect(x!.events.some((e) => e.t === 'level')).toBe(true);
      expect(x!.room.isRunning && y!.room.isRunning).toBe(true);
    });
  });

  // Carl, 2026-11-29 (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md): sharing nearby is one switch, and
  // the room times its radios in three steps, to catch teammates who gather and to save the battery when nobody comes.
  describe('with the one switch\'s cadence', () => {
    const MIN = 60_000;
    const PAUSE = { onMs: 3 * MIN, everyMs: 4 * MIN };
    const CADENCE: NearbyCadence = {
      meetupMs: 10 * MIN, sleepAfterMs: 30 * MIN,
      steady: { levelScan: { onMs: 6_000, everyMs: MIN }, levelPause: PAUSE },
      sleep: { levelScan: { onMs: 6_000, everyMs: 3 * MIN }, levelPause: PAUSE }
    };
    // The room's own timings, which a cadence overrides: read, they would hold its scan and stop its radios two seconds in.
    const OWN = {
      taps: false, idleLimitMs: Number.POSITIVE_INFINITY, mode: 'open' as const,
      levelScan: { onMs: 2_000, everyMs: 1_000 * MIN }, levelPause: { onMs: 2_000, everyMs: 1_000 * MIN }
    };
    const SWITCH = { ...OWN, cadence: CADENCE };

    /** Turns for this long, counting after each whether the radios were off or scanning, and the steps the room was on. */
    const watch = async (all: TestRoom[], r: TestRoom, ms: number) => {
      const seen = { ticks: 0, off: 0, scanning: 0, steps: new Set<string | null>() };
      for (const end = time.now() + ms; time.now() < end;) {
        await turn(air, time, all);
        seen.ticks += 1;
        if (r.radio.find === null) seen.off += 1;
        else if (!r.radio.scanHeld) seen.scanning += 1;
        seen.steps.add(r.room.cadenceStep);
      }
      return seen;
    };
    const turnsWhile = async (all: TestRoom[], going: () => boolean, most = 120) => {
      for (let i = 0; i < most && going(); i++) await turn(air, time, all);
    };
    /** A phone that only advertises, under a tag of its own and never echoing: a teammate as a room hears it. An iPhone's goes alone. */
    const beacon = async (name: string, kFind: Uint8Array, tag: number, caps: Partial<NearbyCapabilities> = {}, knobs: MemoryRadioKnobs = {}) => {
      const radio = air.radio(name, caps, knobs);
      await radio.startFind({ kFind, scanKeys: [], payload: new Uint8Array(14).fill(tag, 0, 6), r: new Uint8Array(2), tunables: FIND });
      return radio;
    };
    /** A room on the switch whose scan responses the test can also hand it, as one that arrives as its radios go off. */
    const lateRoom = async (wrap: (facts: NearbyRoomFacts) => NearbyRoomFacts = (facts) => facts) => {
      const p = await testPhone(server, make(), people[0]!, shelf);
      const r = roomFor(p, air, time, { room: { ...SWITCH, facts: wrap(roomFacts(p)) } });
      const late: { found?: (seen: SeenPhone) => void } = {};
      const onFound = r.radio.onFound.bind(r.radio);
      r.radio.onFound = (h) => {
        late.found = h;
        return onFound(h);
      };
      await r.room.start(time.now());
      return { r, late: (tag: string) => late.found!({ peer: 'gone', salt: 'AAAAAAAA', r: 'AAA', tag, summary: '00000000', echo: 'AAAAAA', connectable: true, scan: 0 }) };
    };

    it('scans all the time for ten minutes from its start, its own timings unread, then in bursts with a minute off in four', async () => {
      const [a] = await rooms(1, [{ room: SWITCH }]);
      const meetup = await watch([a!], a!, 10 * MIN);
      expect(meetup.steps).toEqual(new Set(['meetup']));
      expect(a!.events.some((e) => e.t === 'level')).toBe(true);
      expect(meetup.scanning).toBe(meetup.ticks);
      expect(a!.radio.calls.stopFind).toBe(0);
      const steady = await watch([a!], a!, 10 * MIN);
      expect(steady.steps).toEqual(new Set(['steady']));
      // Ten minutes in two-second ticks: three minutes off, and a six-second burst each minute it is on.
      expect(steady.off).toBe(90);
      expect(steady.scanning).toBeGreaterThanOrEqual(15);
      expect(steady.scanning).toBeLessThanOrEqual(30);
      expect(a!.radio.calls.stopFind).toBe(3);
    });

    // 2026-11-30: LangQuest brought back to the front carries on with the timing it had, so a person who flips in and out
    // of the app does not scan all the time each time they come back.
    it('carried on from where an earlier run stopped, a meetup ends when it would have, and time away counts', async () => {
      const [a] = await rooms(1, [{ room: SWITCH }]);
      await watch([a!], a!, 4 * MIN);
      await a!.room.stop();
      const kept = a!.room.cadenceState!;
      await time.runFor(2 * MIN);
      await a!.room.start(time.now(), kept);
      expect(a!.room.cadenceStep).toBe('meetup');
      // Ten minutes from the first start, not from this one: four minutes of meetup are left, then steady.
      const rest = await watch([a!], a!, 4 * MIN + 10_000);
      expect([...rest.steps]).toEqual(['meetup', 'steady']);
      expect(a!.room.cadenceStep).toBe('steady');
    });

    it('carried on after half an hour away with nobody heard, it sleeps; started afresh, it begins a meetup', async () => {
      const [a] = await rooms(1, [{ room: SWITCH }]);
      await watch([a!], a!, 5 * MIN);
      await a!.room.stop();
      const kept = a!.room.cadenceState!;
      await time.runFor(30 * MIN);
      await a!.room.start(time.now(), kept);
      expect(a!.room.cadenceStep).toBe('sleep');
      await a!.room.stop();
      await a!.room.start(time.now());
      expect(a!.room.cadenceStep).toBe('meetup');
    });

    it('carried on, a teammate heard lately begins no new meetup, and only tags heard within half an hour are kept', async () => {
      const [a] = await rooms(1, [{ room: SWITCH }]);
      await a!.room.stop();
      const at = time.now();
      await time.runFor(12 * MIN);
      await a!.room.start(time.now(), { meetupUntil: at, lastHeardAt: at, recent: [['000000000b0b', at], ['000000000c0c', at - 40 * MIN]] });
      expect(a!.room.cadenceStep).toBe('steady');
      expect(a!.room.cadenceState!.recent).toEqual([['000000000b0b', at]]);
    });

    it('with nobody heard for half an hour it scans six seconds every three minutes, and a new teammate heard starts a meetup at once', async () => {
      const [a] = await rooms(1, [{ room: SWITCH }]);
      const kFind = a!.radio.find!.kFind;
      await watch([a!], a!, 30 * MIN);
      const asleep = await watch([a!], a!, 12 * MIN);
      expect(asleep.steps).toEqual(new Set(['sleep']));
      expect(asleep.scanning).toBeGreaterThanOrEqual(3);
      expect(asleep.scanning).toBeLessThanOrEqual(12);
      expect(asleep.off).toBe(90);
      await beacon('b', kFind, 0x0b);
      await turnsWhile([a!], () => a!.room.cadenceStep === 'sleep');
      expect(a!.room.cadenceStep).toBe('meetup');
      const met = await watch([a!], a!, 9 * MIN);
      expect(met.steps).toEqual(new Set(['meetup']));
      expect(met.scanning).toBe(met.ticks);
    });

    it('a teammate heard again within half an hour begins no second meetup, and keeps it from sleep; a new one begins one', async () => {
      const [a] = await rooms(1, [{ room: SWITCH }]);
      const kFind = a!.radio.find!.kFind;
      await beacon('b', kFind, 0x0b);
      const first = await watch([a!], a!, 11 * MIN);
      expect(first.steps).toEqual(new Set(['meetup', 'steady']));
      // Heard in each burst, it is never new again, and never gone long enough for sleep.
      const along = await watch([a!], a!, 40 * MIN);
      expect(along.steps).toEqual(new Set(['steady']));
      await beacon('c', kFind, 0x0c);
      await turnsWhile([a!], () => a!.room.cadenceStep === 'steady');
      expect(a!.room.cadenceStep).toBe('meetup');
    });

    // 2026-11-30: one heard by its name has a tag that stays, and is a teammate like any other: it begins a meetup.
    it('an iPhone heard by its name ends sleep and begins a meetup, as an Android does', async () => {
      const [a] = await rooms(1, [{ room: SWITCH }]);
      const kFind = a!.radio.find!.kFind;
      await watch([a!], a!, 31 * MIN);
      expect(a!.room.cadenceStep).toBe('sleep');
      await beacon('iphone', kFind, 0x1f, { scanResponse: false });
      await turnsWhile([a!], () => a!.room.cadenceStep === 'sleep');
      expect(a!.room.cadenceStep).toBe('meetup');
    });

    it('an iPhone heard by its advert alone ends sleep and keeps it from sleep, and begins no meetup', async () => {
      const [a] = await rooms(1, [{ room: SWITCH }]);
      const kFind = a!.radio.find!.kFind;
      await watch([a!], a!, 31 * MIN);
      expect(a!.room.cadenceStep).toBe('sleep');
      const iphone = await beacon('iphone', kFind, 0x1f, { scanResponse: false }, { noName: true });
      await turnsWhile([a!], () => a!.room.cadenceStep === 'sleep');
      expect(a!.room.cadenceStep).toBe('steady');
      const along = await watch([a!], a!, 40 * MIN);
      expect(along.steps).toEqual(new Set(['steady']));
      // Gone, it is missed after half an hour, and nothing about it began a meetup.
      await iphone.stopAll();
      const gone = await watch([a!], a!, 32 * MIN);
      expect(gone.steps).toEqual(new Set(['steady', 'sleep']));
    });

    it('a new teammate heard as its radios go off, or as its scan stops between bursts, starts them again, and a meetup', async () => {
      const { r: a, late } = await lateRoom();
      await watch([a], a, 10 * MIN);
      await turnsWhile([a], () => a.radio.find !== null);
      expect(a.radio.find).toBeNull();
      expect(a.room.cadenceStep).toBe('steady');
      late('0b0b0b0b0b0b');
      await turn(air, time, [a]);
      expect(a.room.cadenceStep).toBe('meetup');
      expect(a.radio.find).not.toBeNull();
      expect(a.radio.scanHeld).toBe(false);
      // Ten minutes on, steady again, and between two bursts.
      await watch([a], a, 10 * MIN);
      await turnsWhile([a], () => a.radio.find === null || !a.radio.scanHeld);
      expect(a.room.cadenceStep).toBe('steady');
      expect(a.radio.scanHeld).toBe(true);
      late('0c0c0c0c0c0c');
      await turn(air, time, [a]);
      expect(a.room.cadenceStep).toBe('meetup');
      expect(a.radio.scanHeld).toBe(false);
    });

    it('a step that never pauses starts radios the step before left off, and they stay on', async () => {
      // Sleep begins in steady's minute off, and this sleep never pauses.
      const restless: NearbyCadence = { ...CADENCE, sleepAfterMs: 31.5 * MIN, sleep: { levelScan: CADENCE.sleep.levelScan } };
      const [a] = await rooms(1, [{ room: { ...SWITCH, cadence: restless } }]);
      await watch([a!], a!, 31.5 * MIN);
      expect(a!.room.cadenceStep).toBe('steady');
      expect(a!.radio.find).toBeNull();
      const asleep = await watch([a!], a!, 10 * MIN);
      expect(asleep.steps).toEqual(new Set(['sleep']));
      expect(asleep.off).toBe(0);
      expect(asleep.scanning).toBeGreaterThan(0);
    });

    it('held for audio, its radios stay off whatever the step, even when the hold lands mid-turn in a meetup or a new teammate is heard', async () => {
      // The hold lands while a turn works out whom to meet, as audio may start at any moment.
      const audio: { room?: TestRoom['room']; now?: boolean } = {};
      const { r: a, late } = await lateRoom((facts) => ({
        ...facts,
        async knownKeys() {
          if (audio.now) {
            audio.now = false;
            await audio.room!.hold(false);
          }
          return facts.knownKeys();
        }
      }));
      audio.room = a.room;
      await turn(air, time, [a]);
      audio.now = true;
      await turn(air, time, [a]);
      expect(a.room.held).toBe(true);
      expect(a.radio.find).toBeNull();
      const held = await watch([a], a, 35 * MIN);
      expect(held.steps).toEqual(new Set(['meetup', 'steady', 'sleep']));
      expect(held.off).toBe(held.ticks);
      late('0b0b0b0b0b0b');
      await turn(air, time, [a]);
      expect(a.room.cadenceStep).toBe('meetup');
      expect(a.radio.find).toBeNull();
      await a.room.release();
      expect(a.radio.find).not.toBeNull();
    });

    it('a session is a teammate heard, though nothing scans meanwhile, so one longer than half an hour does not end in sleep', async () => {
      const [a, b] = await rooms(2, [{ room: SWITCH }, { room: SWITCH }]);
      await unit(a!.phone, 'a1');
      // Sam's phone takes over half an hour to keep what it is sent, and the session waits on it.
      const inner = b!.phone.client.receiveNearby.bind(b!.phone.client);
      let slow = true;
      b!.phone.client.receiveNearby = async (page, intake) => {
        if (slow) {
          slow = false;
          await time.sleep(31 * MIN);
        }
        return inner(page, intake);
      };
      await turnsWhile([a!, b!], () => !b!.events.some((e) => e.t === 'session'), 30);
      const from = time.now();
      await turnsWhile([a!, b!], () => !b!.events.some((e) => e.t === 'ended'), 1_000);
      expect(time.now() - from).toBeGreaterThan(30 * MIN);
      // Heard all along as far as the timing goes: not asleep, and hearing its partner again after begins no meetup.
      expect(b!.room.cadenceStep).toBe('steady');
      const after = await watch([a!, b!], b!, 5 * MIN);
      expect(after.steps).toEqual(new Set(['steady']));
    });

    it('without a cadence it has no step, and its own timings decide, as before', async () => {
      const [a] = await rooms(1, [{ room: OWN }]);
      for (let i = 0; i < 3; i++) await turn(air, time, [a!]);
      expect(a!.room.cadenceStep).toBeNull();
      expect(a!.radio.find).toBeNull();
    });
  });

  // Carl, 2026-11-24 (decision 230 as amended): Share nearby notes the day each teammate is met, so the quiet mode
  // goes on taking a teammate whose certificate is older than its window. A gathering must greet every pair that is due.
  describe('on Share nearby where the quiet mode may run', () => {
    const WINDOW = 14 * 86_400_000;

    it('notes the day each pair met, greets a pair that is up to date only once its days are half gone, and once a run', async () => {
      const [a, b] = await rooms(2, [{ notesMetForMs: WINDOW }, { notesMetForMs: WINDOW }]);
      await unit(a!.phone, 'a1');
      await unit(b!.phone, 'b1');
      for (let i = 0; i < 12; i++) await turn(air, time, [a!, b!]);
      expect(air.pipes.length).toBe(1);
      const today = nearbyDayOf(a!.phone.client.nearbyHelloNow);
      expect(await a!.phone.keep.met(0)).toEqual([{ key: people[1]!.key, profileId: 'sam', day: today }]);
      expect(await b!.phone.keep.met(0)).toEqual([{ key: people[0]!.key, profileId: 'ana', day: today }]);
      // Up to date, finished, and met today: nothing more.
      for (let i = 0; i < 12; i++) await turn(air, time, [a!, b!]);
      expect(air.pipes.length).toBe(1);
      await a!.room.stop();
      await b!.room.stop();

      // A later run where both days are eight days old: the two greet once, with nothing to swap, and the days are today's again.
      await a!.phone.keep.noteMet({ key: people[1]!.key, profileId: 'sam', day: today - 8 }, 0);
      await b!.phone.keep.noteMet({ key: people[0]!.key, profileId: 'ana', day: today - 8 }, 0);
      const later = memoryNearbyAir({ time, files: shelf });
      const records: { t: Record<string, string>; n?: Record<string, number> }[] = [];
      const again = [a!, b!].map((r) => roomFor(r.phone, later, time, { notesMetForMs: WINDOW, room: { diag: (x) => records.push(x) } }));
      for (const r of again) await r.room.start(time.now());
      for (let i = 0; i < 24; i++) await turn(later, time, again);
      expect(later.pipes.length).toBe(1);
      // The phone that began it counts it as a greeting, for the room's record.
      for (const r of again) await r.room.stop();
      expect(records.filter((x) => x.t.event === 'room').map((x) => x.n?.greets).sort()).toEqual([0, 1]);
      expect((await a!.phone.keep.met(0)).map((m) => m.day)).toEqual([today]);
      expect((await b!.phone.keep.met(0)).map((m) => m.day)).toEqual([today]);

      // Plain Share nearby, where the quiet mode may not run, greets nobody and notes nothing.
      await a!.phone.keep.noteMet({ key: people[1]!.key, profileId: 'sam', day: today - 8 }, 0);
      const plain = memoryNearbyAir({ time, files: shelf });
      const off = [roomFor(a!.phone, plain, time), roomFor(b!.phone, plain, time)];
      for (const r of off) await r.room.start(time.now());
      for (let i = 0; i < 24; i++) await turn(plain, time, off);
      expect(plain.pipes).toEqual([]);
      expect((await a!.phone.keep.met(0)).map((m) => m.day)).toEqual([today - 8]);
    });
  });

  describe('stopping by itself', () => {
    it('stops at the idle limit with nobody in range, and stays stopped', async () => {
      const [a] = await rooms(1, [{ room: { idleLimitMs: 60_000 } }]);
      for (let i = 0; i < 40 && !stopped(a!); i++) await turn(air, time, [a!]);
      expect(stopped(a!)).toEqual({ t: 'stopped', why: 'idle' });
      expect(a!.radio.calls.stopAll).toBe(1);
    });

    it('a stranger\'s connection does not hold the radios on', async () => {
      const lone = await rooms(1, [{ room: { idleLimitMs: 60_000 } }]);
      let quiet = 0;
      for (; !stopped(lone[0]!); quiet++) await turn(air, time, lone);
      const busy = memoryNearbyAir({ time, files: shelf });
      air = busy;
      const [a] = await rooms(1, [{ room: { idleLimitMs: 60_000 } }]);
      const stranger = busy.radio('stranger');
      let ticks = 0;
      for (; !stopped(a!); ticks++) {
        const pipe = await stranger.openPipe(a!.radio.name, a!.radio.salt!, 0);
        await pipe.sendOpening(fakeSigner(`s${ticks}`).randomBytes(80));
        await turn(busy, time, [a!]);
      }
      expect(ticks).toBe(quiet);
      expect(busy.pipes.every((p) => p.pair.sent.b.opening === 0 && p.pair.sent.b.frames.length === 0)).toBe(true);
    });

    // The audit of 2026-12-11: each connection that said nothing held a session of its own, with no limit to how many.
    it('holds only so many connections that have not opened, and closes the rest unanswered', async () => {
      const [a] = await rooms(1, [{ room: { tunables: { strangersMax: 3 } } }]);
      await turn(air, time, [a!]);
      const stranger = air.radio('stranger');
      // None of them says a word, so each waits out its reply time.
      for (let i = 0; i < 10; i++) await stranger.openPipe(a!.radio.name, a!.radio.salt!, 0);
      await Promise.resolve();
      expect(air.pipes).toHaveLength(10);
      expect(air.pipes.map((p) => p.pair.closedBy.b)).toEqual([false, false, false, true, true, true, true, true, true, true]);
      // Once those went, the next is heard again.
      for (let i = 0; i < 20 && air.pipes.slice(0, 3).some((p) => !p.pair.closedBy.b); i++) await turn(air, time, [a!]);
      expect(air.pipes.slice(0, 3).every((p) => p.pair.closedBy.b)).toBe(true);
      await stranger.openPipe(a!.radio.name, a!.radio.salt!, 0);
      await Promise.resolve();
      expect(air.pipes.at(-1)!.pair.closedBy.b).toBe(false);
      await a!.room.stop();
    });

    it('stops at the run limit even during a session', async () => {
      const [a, b] = await rooms(2, [{ room: { runLimitMs: 20_000 } }, {}]);
      for (let i = 0; i < 30; i++) await unit(a!.phone, `a${i}`);
      // Sam's phone takes its time over each page, so the session is running at the limit.
      const inner = b!.phone.client.receiveNearby.bind(b!.phone.client);
      b!.phone.client.receiveNearby = async (page, intake) => { await time.sleep(30_000); return inner(page, intake); };
      for (let i = 0; i < 30 && !stopped(a!); i++) await turn(air, time, [a!, b!]);
      expect(stopped(a!)).toEqual({ t: 'stopped', why: 'run' });
      const aEnded = a!.events.find((e) => e.t === 'ended') as { report: { ended: unknown } };
      expect(aEnded.report.ended).toEqual({ how: 'said', reason: 'stopped' });
      for (let i = 0; i < 120 && !b!.events.some((e) => e.t === 'ended'); i++) await turn(air, time, [b!]);
      const ended = b!.events.filter((e) => e.t === 'ended').map((e) => (e as { report: { ended: { how: string; reason?: string } } }).report.ended);
      expect(ended.some((e) => (e.how === 'heard' && e.reason === 'stopped') || e.how === 'dropped')).toBe(true);
    });
  });
});

function typesSent(frames: readonly Uint8Array[]): string[] {
  return frames.map((f) => (JSON.parse(new TextDecoder().decode(f)) as { t: string }).t);
}
