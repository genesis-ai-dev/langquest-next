import { createHmac, hkdfSync } from 'node:crypto';
import {
  base64urlEncode, concatBytes, isCounted, issueInviteLink, joinPassBody, NEARBY_CERTIFICATE_MS, NEARBY_OPENING_I_BYTES, NEARBY_OPENING_R_BYTES, nearbyBytes, newcomerProfileId, openingMaskInfo, openingTagInputI, revocationText, utf8Encode,
  withMyHolding, type HoldingEntry, type RevocationList, type WorkerLink
} from '@langquest-next/core/nearby';
import * as v from '../../core/test/nearbyVectors';
import { nearbyDayOf } from '../src/nearbyKeep';
import { arrangePlan, mayHandOn } from '../src/nearbyArrange';
import type { NearbySessionOptions, NearbySessionTunables } from '../src/nearbySessionOptions';
import { NEARBY_OPEN_FILE_BYTES, PACKED_ABILITY, SHORT_FILES_ABILITY, type NearbySessionReport } from '../src/nearbySessionTypes';
import { NEARBY_UNITS_HELD_MESSAGE } from '../src/nearbyWire';
import { attemptKeysOf, checkOpeningI, checkOpeningR, findTagOf, makeOpeningI, makeOpeningR, openingKeyOf, sessionKeysOfI, sessionKeysOfR } from '../src/nearbyOpening';
import type { NearbyCrypto } from '../src/nearbyLink';
import { parseMessage, encodeMessage, type Message } from '../src/nearbyWire';
import { FakeServer } from '../src/testing/fakeServer';
import { fakeSha256, fakeSigner, memoryNearbyAir, memoryNearbyPair, type MemoryFiles, type MemoryNearbyPair } from '../src/testing/memoryNearbyLink';
import type { NearbyLink } from '../src/nearbyLink';
import { OfflineError, type EventStore } from '../src/types';
import { LANG, NOW, ORG, STORES, pageOf, teammate, wallClock, worker, type Teammate } from './nearbyFixtures';
import { keys, LONG, newTime, record, SALT, sessionFor, settled, testPhone, unit, type TestPhone } from './nearbyKit';

/**
 * A session between two phones on memory links (docs/nearby-sync-plan.md 5.3, 5.12).
 * Why: a nearby phone is not a server, so nothing a teammate sends may throw out of a
 * session, move a cursor or skip work; a stranger must get silence; and a drop anywhere
 * must resume from the vector with nothing lost or doubled.
 */

const typesOf = (frames: readonly Uint8Array[]) => frames.map((f) => { const p = parseMessage(f); return p.kind === 'message' ? p.message.t : p.kind; });
const idsOf = async (store: EventStore) => (await store.page(ORG, LANG, null, 10_000)).map((l) => l.event.id).sort();

describe.each(STORES)('a session on the %s store', (_name, make) => {
  let server: FakeServer;
  let shelf: MemoryFiles;
  let time: ReturnType<typeof newTime>;
  let ana: Teammate;
  let sam: Teammate;

  beforeEach(async () => {
    server = new FakeServer();
    shelf = new Map();
    time = newTime();
    ana = await teammate('ana');
    sam = await teammate('sam');
  });

  const two = async () => [await testPhone(server, make(), ana, shelf), await testPhone(server, make(), sam, shelf)] as const;
  const pairOf = (o: Partial<Parameters<typeof memoryNearbyPair>[0]> = {}) => memoryNearbyPair({ time, files: shelf, ...o });
  const run = (a: TestPhone, b: TestPhone, pair: MemoryNearbyPair, oa = {}, ob = {}) =>
    settled<[NearbySessionReport, NearbySessionReport]>(time, sessionFor(a, 'i', pair.a, time, oa).run(), sessionFor(b, 'r', pair.b, time, ob).run());

  it('swaps events and files both ways, and both end with the same final summary', async () => {
    const [a, b] = await two();
    await unit(a, 'a1');
    const ah = await record(a, shelf, 'ra');
    await unit(b, 'b1');
    const bh = await record(b, shelf, 'rb');
    const [ra, rb] = await run(a, b, pairOf());
    expect(ra.ended).toEqual({ how: 'done' });
    expect(rb.ended).toEqual({ how: 'done' });
    expect(await idsOf(a.store)).toEqual(await idsOf(b.store));
    expect(ra.got.events).toBe(2);
    expect(rb.got.events).toBe(2);
    expect(a.files.here).toEqual(new Set([ah, bh]));
    expect(b.files.here).toEqual(new Set([ah, bh]));
    expect(ra.files.got).toBe(1);
    expect(ra.finals).toEqual({ mine: rb.finals!.theirs, theirs: rb.finals!.mine });
    expect(ra.finals!.mine).toBe(ra.finals!.theirs);
    expect(ra.peer).toMatchObject({ profileId: 'sam', installKey: sam.key, tag: findTagOf(sam.crypto, keys.kFind, sam.key) });
    expect(ra.changed).toBe(true);
    // Each records the pair in `nearbyPeers`, under the tag from Hello's chain.
    // With the files this phone held as the two finished (2026-11-25).
    expect(await a.keep.peers()).toEqual([{ tag: ra.peer!.tag, gen: 0, mine: ra.finals!.mine, theirs: ra.finals!.theirs, files: a.files.fingerprint!() }]);
    // Signing came first: the rows went as batches, so their numbers count on the other side.
    expect(isCounted((await b.client.nearbyHave()).vector, ana.key, 1)).toBe(true);
    // A teammate's rows are nearby, never pending: only the author pushes.
    expect((await b.store.getMany([(await a.store.page(ORG, LANG, null, 1))[0]!.event.id]))[0]?.status).toBe('nearby');
  });

  it('a second session moves nothing', async () => {
    const [a, b] = await two();
    await unit(a, 'a1');
    await record(b, shelf, 'rb');
    await run(a, b, pairOf());
    const [ra, rb] = await run(a, b, pairOf());
    expect(ra.sent).toMatchObject({ batches: 0, claims: 0 });
    expect(rb.sent).toMatchObject({ batches: 0, claims: 0 });
    expect(ra.files.got + rb.files.got).toBe(0);
    expect(ra.changed || rb.changed).toBe(false);
  });

  // 2026-12-04 (decision 235 as amended): the record said the client's running list, so every later session repeated an
  // author an earlier one took, and summaries multiplied it.
  it('counts for diagnostics only the authors stamped far ahead this session took work from, and keeps the whole list for the screen', async () => {
    const a = await testPhone(server, make(), ana, shelf);
    const ahead = wallClock(NOW + 30 * 24 * 3_600_000);
    const b = await testPhone(server, make(), sam, shelf, { now: ahead.read });
    await unit(b, 'b1');
    const [first] = await run(a, b, pairOf());
    expect(first.farAhead.map((f) => f.actorId)).toEqual(['sam']);
    expect(first.farAheadTaken).toBe(1);
    // Nothing new from Sam: the list still names them for the screen, and this session took none.
    const [second] = await run(a, b, pairOf());
    expect(second.farAhead.map((f) => f.actorId)).toEqual(['sam']);
    expect(second.farAheadTaken).toBe(0);
    // Newer work from Sam, still far ahead: taken again.
    ahead.now += 60_000;
    await unit(b, 'b2');
    const [third] = await run(a, b, pairOf());
    expect(third.farAheadTaken).toBe(1);
  });

  it('a drop at any message resumes next time with nothing lost or doubled', async () => {
    // Why: a radio can go at any moment, and each page commits whole, so the vector says where to start again.
    const full = async (dropAt?: number) => {
      const [a, b] = await two();
      await unit(a, 'a1');
      await unit(a, 'a2');
      await record(a, shelf, 'ra');
      await unit(b, 'b1');
      await record(b, shelf, 'rb');
      const pair = pairOf({ capacity: 1 });
      if (dropAt !== undefined) pair.dropAt(dropAt);
      const first = await run(a, b, pair);
      return { a, b, first, messages: pair.messages() };
    };
    const whole = await full();
    expect(whole.messages).toBeGreaterThan(10);
    for (let at = 1; at <= whole.messages; at++) {
      const { a, b, first } = await full(at);
      for (const r of first) expect(['dropped', 'done']).toContain(r.ended.how);
      const [ra, rb] = await run(a, b, pairOf());
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(await idsOf(a.store)).toEqual(await idsOf(b.store));
      expect((await idsOf(a.store)).length).toBe(5);
      expect(a.files.here.size).toBe(2);
      expect(b.files.here.size).toBe(2);
      expect(ra.finals!.mine).toBe(rb.finals!.mine);
    }
  });

  it('both sides fill their queues at once and still finish', async () => {
    const [a, b] = await two();
    for (let i = 0; i < 12; i++) {
      await unit(a, `a${i}`);
      await a.client.signUnsigned({ publicKey: ana.key, sign: ana.crypto.sign, sha256: ana.crypto.sha256, chainFor: () => ana.chain });
      await unit(b, `b${i}`);
      await b.client.signUnsigned({ publicKey: sam.key, sign: sam.crypto.sign, sha256: sam.crypto.sha256, chainFor: () => sam.chain });
    }
    const [ra, rb] = await run(a, b, pairOf({ capacity: 1 }));
    expect(ra.sent.batches).toBe(12);
    expect(rb.sent.batches).toBe(12);
    expect(rb.got.counted).toBe(12);
  });

  it('never awaits the link inside the stream\'s turn: a stuck teammate leaves this phone free to work', async () => {
    const [a, b] = await two();
    for (let i = 0; i < 6; i++) {
      await unit(a, `a${i}`);
      await a.client.signUnsigned({ publicKey: ana.key, sign: ana.crypto.sign, sha256: ana.crypto.sha256, chainFor: () => ana.chain });
    }
    let release!: () => void;
    const stuck = new Promise<void>((r) => { release = r; });
    const inner = b.client.receiveNearby.bind(b.client);
    b.client.receiveNearby = async (page, intake) => { await stuck; return inner(page, intake); };
    const pair = pairOf({ capacity: 1 });
    const sa = sessionFor(a, 'i', pair.a, time).run();
    const sb = sessionFor(b, 'r', pair.b, time).run();
    await time.runFor(1_000);
    // Ana's session is parked on a full queue; her phone still writes.
    const more = await settled(time, unit(a, 'while'));
    expect(more[0]).toBeTruthy();
    release();
    const [ra] = await settled(time, sa, sb);
    expect(ra.ended.how).toBe('done');
  });

  describe('strangers get silence', () => {
    const responderAlone = async (b: TestPhone, link: NearbyLink, seen = new Set<string>()) => {
      let closedAt = -1;
      const close = link.close.bind(link);
      link.close = async () => { if (closedAt < 0) closedAt = time.now(); return close(); };
      const started = time.now();
      const s = sessionFor(b, 'r', link, time, { opening: { kSess: keys.kSess, salt: SALT, kFind: keys.kFind, seen } });
      return { done: s.run(), closedAfter: () => closedAt - started };
    };

    const offerOf = (crypto: NearbyCrypto, kSess = keys.kSess) => makeOpeningI(crypto, openingKeyOf(crypto, kSess), SALT).bytes;
    const changed = (bytes: Uint8Array, at: number) => {
      const out = bytes.slice();
      out[at] = out[at]! ^ 0x01;
      return out;
    };
    /** What a build before 2026-12-10 sends: 80 bytes, its X25519 key masked and tagged under `lq-nearby-open-v1`. */
    const olderOpening = () => {
      const kOpen = new Uint8Array(hkdfSync('sha256', keys.kSess, new Uint8Array(0), 'lq-nearby-open-v1', 32));
      const hmac = (m: Uint8Array) => new Uint8Array(createHmac('sha256', kOpen).update(m).digest());
      const nonce = fakeSigner('older').randomBytes(32);
      const masked = fakeSigner('older').x25519Pair().public.map((x, k) => x ^ hmac(concatBytes(utf8Encode('eph-i'), SALT, nonce))[k]!);
      return concatBytes(nonce, masked, hmac(openingTagInputI(SALT, nonce, masked)).slice(0, 16));
    };

    const cases: [string, (pair: MemoryNearbyPair) => Promise<void>][] = [
      ['a wrong key', async (pair) => { await pair.a.sendOpening(offerOf(fakeSigner('x'), new Uint8Array(32).fill(9))); }],
      ['random bytes', async (pair) => { await pair.a.sendOpening(fakeSigner('noise').randomBytes(NEARBY_OPENING_I_BYTES)); }],
      ['bytes after the opening, a few at a time', async (pair) => { for (let i = 0; i < 5; i++) await pair.a.sendOpening(fakeSigner(`n${i}`).randomBytes(NEARBY_OPENING_I_BYTES)); }],
      ['an opening with one byte of its ML-KEM key changed', async (pair) => { await pair.a.sendOpening(changed(offerOf(fakeSigner('x')), 180)); }],
      ['an opening with one byte of its X25519 key changed', async (pair) => { await pair.a.sendOpening(changed(offerOf(fakeSigner('x')), NEARBY_OPENING_I_BYTES - 20)); }],
      ['an opening with its tag changed', async (pair) => { await pair.a.sendOpening(changed(offerOf(fakeSigner('x')), NEARBY_OPENING_I_BYTES - 1)); }],
      ['the first 80 bytes of an opening, and no more', async (pair) => { await pair.a.sendOpening(offerOf(fakeSigner('x')).slice(0, 80)); }],
      ['an opening whose rest comes after the deadline', async (pair) => {
        const offer = offerOf(fakeSigner('x'));
        await pair.a.sendOpening(offer.slice(0, 80));
        void time.sleep(3_500).then(() => pair.a.sendOpening(offer.slice(80))).catch(() => undefined);
      }],
      // A build from before 2026-12-10 is a stranger to this one, and this one to it: neither reaches Hello.
      ['an opening from a build before X25519MLKEM768', async (pair) => { await pair.a.sendOpening(olderOpening()); }],
      ['a silent connection', async () => undefined]
    ];
    it.each(cases)('%s draws zero bytes and the same close', async (_label, act) => {
      const [, b] = await two();
      const pair = pairOf();
      const responder = await responderAlone(b, pair.b);
      await act(pair);
      const [report] = await settled(time, responder.done);
      expect(report.ended).toEqual({ how: 'silent' });
      expect(pair.sent.b).toEqual({ opening: 0, frames: [] });
      expect(responder.closedAfter()).toBe(3_000);
    });

    it('a replayed opening draws zero bytes, though the first drew a reply', async () => {
      const [a, b] = await two();
      const seen = new Set<string>();
      const first = pairOf();
      let recorded: Uint8Array | null = null;
      const send = first.a.sendOpening.bind(first.a);
      first.a.sendOpening = async (bytes) => { recorded = bytes; return send(bytes); };
      await settled(time, sessionFor(a, 'i', first.a, time).run(), sessionFor(b, 'r', first.b, time, { opening: { kSess: keys.kSess, salt: SALT, kFind: keys.kFind, seen } }).run());
      expect(first.sent.b.opening).toBe(NEARBY_OPENING_R_BYTES);
      const again = pairOf();
      const responder = await responderAlone(b, again.b, seen);
      await again.a.sendOpening(recorded!);
      const [report] = await settled(time, responder.done);
      expect(report.ended).toEqual({ how: 'silent' });
      expect(again.sent.b.opening).toBe(0);
      expect(responder.closedAfter()).toBe(3_000);
    });

    it('a reflected opening is no reply: the initiator says nothing and closes', async () => {
      const [a] = await two();
      const pair = pairOf();
      const s = sessionFor(a, 'i', pair.a, time).run();
      await time.runFor(10);
      const mine = await pair.b.receiveOpening(NEARBY_OPENING_I_BYTES, 1000);
      await pair.b.sendOpening(mine!);
      const [report] = await settled(time, s);
      expect(report.ended).toEqual({ how: 'silent' });
      expect(pair.sent.a.frames).toEqual([]);
    });

    it('a reply that does not check is no session: the initiator says nothing and closes', async () => {
      const [a] = await two();
      const pair = pairOf();
      const s = sessionFor(a, 'i', pair.a, time).run();
      await time.runFor(10);
      await pair.b.receiveOpening(NEARBY_OPENING_I_BYTES, 1000);
      await pair.b.sendOpening(fakeSigner('noise').randomBytes(NEARBY_OPENING_R_BYTES));
      const [report] = await settled(time, s);
      expect(report.ended).toEqual({ how: 'silent' });
      expect(pair.sent.a.frames).toEqual([]);
    });

    it('no reply by the deadline is no answer, which the room counts as busy', async () => {
      const [a] = await two();
      const pair = pairOf();
      const [report] = await settled(time, sessionFor(a, 'i', pair.a, time).run());
      expect(report.ended).toEqual({ how: 'no-answer' });
    });

    it('no byte of an opening stays the same across sessions', async () => {
      const openings = Array.from({ length: 8 }, (_v, i) => offerOf(fakeSigner(`o${i}`)));
      for (let at = 0; at < NEARBY_OPENING_I_BYTES; at++) expect(new Set(openings.map((o) => o[at])).size).toBeGreaterThan(1);
    });
  });

  describe('hello', () => {
    it('a removed member gets `bye` `not-member` and no chain', async () => {
      const [a, b] = await two();
      b.people = { privilegesIn: (p) => new Set(p === 'ana' ? [] : ['read_language' as never]), languageListed: () => true };
      const pair = pairOf();
      const [ra, rb] = await run(a, b, pair);
      expect(rb.ended).toEqual({ how: 'said', reason: 'not-member' });
      expect(ra.ended).toEqual({ how: 'heard', reason: 'not-member' });
      expect(typesOf(pair.sent.b.frames)).toEqual(['bye']);
    });

    it('a chain for another organization is refused as identity', async () => {
      const [a, b] = await two();
      a.who = { ...ana, chain: await worker.certify({ installKey: ana.key, profileId: 'ana', deviceId: ana.deviceId }, { orgId: 'org2' }) };
      const pair = pairOf();
      const [ra, rb] = await run(a, b, pair);
      expect(rb.ended).toMatchObject({ how: 'said', reason: 'identity', detail: 'wrong organization' });
      expect(ra.ended).toEqual({ how: 'heard', reason: 'identity' });
    });

    // The security review of 2026-11-23 (docs/nearby-sync-plan.md 15.8): while LangQuest is open, a lost or
    // taken phone still signed in collects nothing quietly once its certificate is older than the window.
    it('while LangQuest is open, a certificate signed longer ago than the window is refused as identity; a recent one, or Share nearby, passes', async () => {
      const DAY = 86_400_000;
      const [a, b] = await two();
      const signedAgo = async (ms: number) => worker.certify(
        { installKey: ana.key, profileId: 'ana', deviceId: ana.deviceId }, { orgId: ORG }, { expiresAt: b.client.nearbyHelloNow - ms + NEARBY_CERTIFICATE_MS }
      );
      a.who = { ...ana, chain: await signedAgo(15 * DAY) };
      const [ra, rb] = await run(a, b, pairOf(), {}, { freshWithinMs: 14 * DAY });
      expect(rb.ended).toMatchObject({ how: 'said', reason: 'identity', detail: 'certificate not recent' });
      expect(ra.ended).toEqual({ how: 'heard', reason: 'identity' });
      // Share nearby has no such rule: both people chose to open it.
      expect((await run(a, b, pairOf()))[1].ended).toEqual({ how: 'done' });
      a.who = { ...ana, chain: await signedAgo(13 * DAY) };
      expect((await run(a, b, pairOf(), {}, { freshWithinMs: 14 * DAY }))[1].ended).toEqual({ how: 'done' });
    });

    // Carl, 2026-11-24 (decision 230 as amended): a team may be out of reach for longer than the window, with one
    // person carrying the team's work online now and then. A Share nearby both people opened resets it, per pair.
    it('while LangQuest is open, a teammate met on Share nearby within the window passes with an old certificate; a quiet meeting notes nothing', async () => {
      const DAY = 86_400_000;
      const WINDOW = 14 * DAY;
      const [a, b] = await two();
      const quiet = { freshWithinMs: WINDOW };
      // A quiet meeting that passes a teammate notes no day, so it cannot keep a taken phone in by itself.
      expect((await run(a, b, pairOf(), { ...quiet, notesMetForMs: WINDOW }, { ...quiet, notesMetForMs: WINDOW }))[1].ended).toEqual({ how: 'done' });
      expect(await b.keep.met(0)).toEqual([]);
      a.who = { ...ana, chain: await worker.certify({ installKey: ana.key, profileId: 'ana', deviceId: ana.deviceId }, { orgId: ORG }, { expiresAt: b.client.nearbyHelloNow - 40 * DAY + NEARBY_CERTIFICATE_MS }) };
      expect((await run(a, b, pairOf(), {}, quiet))[1].ended).toMatchObject({ how: 'said', reason: 'identity', detail: 'certificate not recent' });
      // Nor does a refused one.
      expect(await b.keep.met(0)).toEqual([]);
      // Share nearby notes the day each side met the other, after the other's proof.
      expect((await run(a, b, pairOf(), { notesMetForMs: WINDOW }, { notesMetForMs: WINDOW }))[1].ended).toEqual({ how: 'done' });
      const today = nearbyDayOf(b.client.nearbyHelloNow);
      expect(await b.keep.met(0)).toEqual([{ key: ana.key, profileId: 'ana', day: today }]);
      expect(await a.keep.met(0)).toEqual([{ key: sam.key, profileId: 'sam', day: today }]);
      expect((await run(a, b, pairOf(), {}, quiet))[1].ended).toEqual({ how: 'done' });
      // The day counts from its start and no longer: met fifteen days ago is out, and is forgotten as it is read.
      await b.keep.noteMet({ key: ana.key, profileId: 'ana', day: today - 15 }, 0);
      expect((await run(a, b, pairOf(), {}, quiet))[1].ended).toMatchObject({ how: 'said', reason: 'identity', detail: 'certificate not recent' });
      expect(await b.keep.met(0)).toEqual([]);
      // Only the same key and person: someone else on that key is not who was met.
      await b.keep.noteMet({ key: ana.key, profileId: 'not-ana', day: today }, 0);
      expect((await run(a, b, pairOf(), {}, quiet))[1].ended).toMatchObject({ reason: 'identity' });
    });

    // One switch (2026-12-08): a share the person tapped for takes the teammates they saw whatever their certificate's age,
    // and notes the day, so the switch takes them again; anyone else is held to the window still.
    it('under the switch a teammate the person tapped for passes with an old certificate and its day is noted; nobody else is', async () => {
      const DAY = 86_400_000;
      const WINDOW = 14 * DAY;
      const [a, b] = await two();
      a.who = { ...ana, chain: await worker.certify({ installKey: ana.key, profileId: 'ana', deviceId: ana.deviceId }, { orgId: ORG }, { expiresAt: b.client.nearbyHelloNow - 40 * DAY + NEARBY_CERTIFICATE_MS }) };
      const quiet = { freshWithinMs: WINDOW, notesMetForMs: WINDOW };
      // Tapped for someone else: Ana is still held to the window, and nothing is noted.
      expect((await run(a, b, pairOf(), {}, { ...quiet, tappedFor: (k: string) => k === sam.key }))[1].ended).toMatchObject({ how: 'said', reason: 'identity', detail: 'certificate not recent' });
      expect(await b.keep.met(0)).toEqual([]);
      // Tapped for Ana: she passes, and the day is noted on this side.
      expect((await run(a, b, pairOf(), {}, { ...quiet, tappedFor: (k: string) => k === ana.key }))[1].ended).toEqual({ how: 'done' });
      expect(await b.keep.met(0)).toEqual([{ key: ana.key, profileId: 'ana', day: nearbyDayOf(b.client.nearbyHelloNow) }]);
      // The switch alone takes her now, by the day met; her side, under the switch with no tap, notes nothing: only a tap renews.
      expect((await run(a, b, pairOf(), quiet, quiet))[1].ended).toEqual({ how: 'done' });
      expect(await a.keep.met(0)).toEqual([]);
    });

    it('a chain naming another phone\'s key fails its proof', async () => {
      const [a, b] = await two();
      const cy = await teammate('cy');
      a.who = { ...ana, chain: cy.chain, deviceId: cy.deviceId };
      const [, rb] = await run(a, b, pairOf());
      expect(rb.ended).toMatchObject({ how: 'said', reason: 'identity', detail: 'bad proof' });
    });

    it('a listed key and person is refused at Hello, and another person on that key is not', async () => {
      const [a, b] = await two();
      await b.keep.saveRevoked(await signedList({ v: 1, kid: 'k1', orgId: ORG, seq: 2, keys: [[ana.key, 'ana', NOW]] }));
      const [, rb] = await run(a, b, pairOf());
      expect(rb.ended).toMatchObject({ how: 'said', reason: 'identity', detail: 'key revoked' });
      await b.keep.saveRevoked(await signedList({ v: 1, kid: 'k1', orgId: ORG, seq: 3, keys: [[ana.key, 'someone-else', NOW]] }));
      const [ra2] = await run(a, b, pairOf());
      expect(ra2.ended.how).toBe('done');
    });

    it('a tag that is not the one heard is not who it seemed', async () => {
      const [a, b] = await two();
      const [ra] = await run(a, b, pairOf(), { heardTag: '000000000000' });
      expect(ra.ended).toMatchObject({ how: 'said', reason: 'identity', detail: 'not the tag heard' });
    });

    it('under an older generation the initiator holds back its hello, so a lure with no chain learns no name', async () => {
      const [a, b] = await two();
      b.who = { ...sam, chain: [] };
      const pair = pairOf();
      const [ra] = await run(a, b, pair, { older: true });
      expect(ra.ended).toMatchObject({ how: 'said', reason: 'identity' });
      expect(typesOf(pair.sent.a.frames)).toEqual(['you-first', 'bye']);
      const ok = await run(a, { ...b, who: sam }, pairOf(), { older: true });
      expect(ok.map((r) => r.ended.how)).toEqual(['done', 'done']);
    });

    it('a range this build shares nothing with ends with protocol, and says a newer app is needed', async () => {
      const [a, b] = await two();
      const pair = pairOf();
      rewrite(pair.a, (m) => (m.t === 'hello' ? { ...m, protocol: { min: 7, max: 9 } } : m));
      const [, rb] = await run(a, b, pair);
      expect(rb.ended).toMatchObject({ how: 'said', reason: 'protocol' });
      expect(rb.newerAppNeeded).toBe(true);
    });

    it('a busy phone opens, then says busy, sealed', async () => {
      const [a, b] = await two();
      const pair = pairOf();
      const [ra, rb] = await run(a, b, pair, {}, { onOpened: () => false });
      expect(rb.ended).toEqual({ how: 'said', reason: 'busy' });
      expect(ra.ended).toEqual({ how: 'heard', reason: 'busy' });
      expect([pair.sent.a.opening, pair.sent.b.opening]).toEqual([NEARBY_OPENING_I_BYTES, NEARBY_OPENING_R_BYTES]);
    });
  });

  describe('revocation lists', () => {
    it('the side with the newer list sends it, and the other marks later-dated rows already taken', async () => {
      const [a, b] = await two();
      // Bob's phone gave Sam's two rows, one dated before his key was revoked and one after.
      const bob = await teammate('bob');
      const clock = wallClock();
      const bp = await testPhone(server, make(), bob, shelf, { now: clock.read });
      const early = await unit(bp, 'early');
      clock.now += 60_000;
      const late = await unit(bp, 'late');
      await settled(time, ...(() => { const p = pairOf(); return [sessionFor(bp, 'i', p.a, time).run(), sessionFor(b, 'r', p.b, time).run()]; })());
      expect((await b.store.getMany([early.id, late.id])).map((l) => l.status)).toEqual(['nearby', 'nearby']);
      await a.keep.saveRevoked(await signedList({ v: 1, kid: 'k1', orgId: ORG, seq: 5, keys: [[bob.key, 'bob', clock.now]] }));
      const pair = pairOf();
      const [ra, rb] = await run(a, b, pair);
      expect(typesOf(pair.sent.a.frames)).toContain('revoked');
      expect(rb.revokedTaken).toBe(5);
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect((await b.store.getMany([late.id]))[0]).toMatchObject({ status: 'rejected', rejectReason: 'dated after its key was revoked' });
      expect((await b.store.getMany([early.id]))[0]?.status).toBe('nearby');
      expect((await b.keep.revoked())?.list.seq).toBe(5);
      // Try again does not bring it back.
      expect(await b.client.retryNearby({ people: () => b.people, revoked: (await b.keep.revoked())!.list })).toBe(0);
    });

    it('a newer list naming this partner ends the session', async () => {
      const [a, b] = await two();
      await b.keep.saveRevoked(await signedList({ v: 1, kid: 'k1', orgId: ORG, seq: 5, keys: [[ana.key, 'ana', NOW + 10_000_000]] }));
      const [ra] = await run(a, b, pairOf(), {}, {});
      // Ana passed Sam's Hello under the list Sam held, which revokes her from a date: it names her, and Hello refuses a listed pair.
      expect(ra.ended).toEqual({ how: 'heard', reason: 'identity' });
    });

    it('a forged list is dropped and ends nothing', async () => {
      const [a, b] = await two();
      const forged = { ...(await signedList({ v: 1, kid: 'k1', orgId: ORG, seq: 9, keys: [] })), sig: base64urlEncode(new Uint8Array(64)) };
      await a.keep.saveRevoked(forged);
      // A list this phone holds was checked when it came, so a forged one only gets here by hand.
      const pair = pairOf();
      const [, rb] = await run(a, b, pair);
      expect(rb.revokedDropped).toBe(1);
      expect(rb.ended.how).toBe('done');
    });
  });

  describe('hostile messages never throw out of a session', () => {
    const hostile: [string, (m: Message) => Message | Uint8Array | null, string][] = [
      ['a `__proto__` key in have', (m) => (m.t === 'have' ? raw(JSON.stringify({ ...JSON.parse(new TextDecoder().decode(encodeMessage(m))), vector: JSON.parse(`{"__proto__":{"mark":1,"ahead":[]}}`) })) : m), 'protocol'],
      ['a holdings part over its list cap', (m) => (m.t === 'holdings-end' ? raw(JSON.stringify({ t: 'holdings', key: ana.key, counter: 1, files: Array.from({ length: 8_001 }, () => 'a'.repeat(64)), more: false })) : m), 'protocol'],
      ['bytes that are not UTF-8', (m) => (m.t === 'have' ? new Uint8Array([0xff, 0xfe, 0x00]) : m), 'protocol'],
      ['a message out of its step', (m) => (m.t === 'have' ? { t: 'file-ask', transferId: 'x', hash: 'a'.repeat(64), format: 'm4a' } : m), 'protocol']
    ];
    it.each(hostile)('%s ends with bye', async (_label, change, reason) => {
      const [a, b] = await two();
      await record(a, shelf, 'ra');
      const pair = pairOf();
      rewrite(pair.a, change);
      const [, rb] = await run(a, b, pair);
      expect(rb.ended).toMatchObject({ how: 'said', reason });
    });

    it('the same page sent again and again ends the session as busy, rather than holding it open', async () => {
      // The security review's (2026-11-10): a page already counted was ignored and never counted as a drop.
      const [a, b] = await two();
      await unit(a, 'a1');
      const pair = pairOf();
      const send = pair.a.send.bind(pair.a);
      pair.a.send = async (bytes) => {
        const p = parseMessage(bytes);
        if (p.kind === 'message' && p.message.t === 'batch') for (let i = 0; i < 40; i++) await send(bytes);
        return send(bytes);
      };
      const [, rb] = await run(a, b, pair);
      expect(rb.ended).toMatchObject({ how: 'said', reason: 'busy' });
      expect(rb.got.events).toBe(1);
    });

    it('a message no phone here knows is ignored, and so are phase 6\'s', async () => {
      const [a, b] = await two();
      await unit(a, 'a1');
      const pair = pairOf();
      let sent = false;
      rewrite(pair.a, (m) => {
        if (m.t !== 'have' || sent) return m;
        sent = true;
        void pair.a.send(utf8Encode(JSON.stringify({ t: 'from-the-future', x: 1 })));
        void pair.a.send(encodeMessage({ t: 'copy-no', reason: 'versions' }));
        return m;
      });
      const [ra, rb] = await run(a, b, pair);
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(rb.got.events).toBe(1);
    });

    it('events holding member names and garbage are refused one by one, and the rest of the page stands', async () => {
      const [a, b] = await two();
      await unit(a, 'a1');
      const pair = pairOf();
      rewrite(pair.a, (m) => (m.t === 'batch' ? { ...m, events: [...m.events, JSON.parse('{"__proto__":{"x":1},"id":"zz"}'), { id: 7 } as never] } : m));
      const [, rb] = await run(a, b, pair);
      expect(rb.ended.how).toBe('done');
      expect(rb.got.events).toBe(1);
      expect(rb.got.refused).toBe(2);
    });

    it('says busy after a few dozen dropped pages', async () => {
      const [a, b] = await two();
      await unit(a, 'a1');
      const pair = pairOf();
      let flooded = false;
      rewrite(pair.a, (m) => {
        if (m.t !== 'events-done' || flooded) return m;
        flooded = true;
        return m;
      });
      const inner = a.client.nearbyUncounted.bind(a.client);
      a.client.nearbyUncounted = async (them) => [...await inner(them), ...Array.from({ length: 40 }, (_v, i) => ({ key: ana.key, n: 100 + i }))];
      const page = a.client.nearbyBatchPage.bind(a.client);
      a.client.nearbyBatchPage = async (key, n) => (n >= 100 ? pageOf(ana, n, [], { signer: fakeSigner('not-ana') }) : page(key, n));
      const [, rb] = await run(a, b, pair, {}, { tunables: { openCloseMinMs: 3_000, openCloseMaxMs: 3_000, busyAfterDrops: 36 } });
      expect(rb.ended).toMatchObject({ how: 'said', reason: 'busy' });
      expect(rb.got.droppedPages).toBe(36);
    });

    it('counts pages dropped over budget', async () => {
      const [a, b] = await two();
      await unit(a, 'a1');
      await a.client.signUnsigned({ publicKey: ana.key, sign: ana.crypto.sign, sha256: ana.crypto.sha256, chainFor: () => ana.chain });
      await unit(a, 'a2');
      const [, rb] = await run(a, b, pairOf(), {}, { budget: { maxRows: 1, maxBytes: 50_000_000, maxManifestBytes: 50_000_000 } });
      expect(rb.got.overBudget).toBe(1);
      expect(rb.ended.how).toBe('done');
    });
  });

  it('a stop ends with bye stopped, and the next session resumes', async () => {
    const [a, b] = await two();
    await unit(a, 'a1');
    const pair = pairOf();
    const sa = sessionFor(a, 'i', pair.a, time);
    rewrite(pair.a, (m) => { if (m.t === 'have') sa.stop(); return m; });
    const [ra, rb] = await settled(time, sa.run(), sessionFor(b, 'r', pair.b, time).run());
    expect(ra.ended).toEqual({ how: 'said', reason: 'stopped' });
    expect(['heard', 'dropped']).toContain(rb.ended.how);
    const [again] = await run(a, b, pairOf());
    expect(again.ended.how).toBe('done');
    expect(await idsOf(b.store)).toEqual(await idsOf(a.store));
  });

  it('a teammate who goes quiet is stalled out', async () => {
    const [a, b] = await two();
    const pair = pairOf();
    b.client.nearbyHave = () => new Promise(() => undefined);
    void sessionFor(b, 'r', pair.b, time).run();
    const [ra] = await settled(time, sessionFor(a, 'i', pair.a, time).run());
    expect(ra.ended).toEqual({ how: 'stalled' });
  });

  // 2026-12-23: the clock was read once a minute, so a phone that had gone held the other for up to two (101 seconds in the
  // three-phone test, 120 in the field's records).
  it('a teammate who goes quiet is noticed at about a minute, and one slow for less than that is waited for', async () => {
    for (const goes of [false, true]) {
      const [a, b] = await two();
      const pair = pairOf();
      const have = b.client.nearbyHave.bind(b.client);
      let calls = 0;
      // Slow with the first, so its last word comes some way into the other's minute; the third, before `done`, never ends where it goes.
      b.client.nearbyHave = async () => {
        calls += 1;
        if (calls === 1) await time.sleep(goes ? 5_000 : 50_000);
        return calls === 3 && goes ? new Promise(() => undefined) : have();
      };
      const began = time.now();
      let tookMs = 0;
      void sessionFor(b, 'r', pair.b, time).run();
      const [ra] = await settled(time, sessionFor(a, 'i', pair.a, time).run().then((r) => { tookMs = time.now() - began; return r; }));
      // Whichever phone's clock runs out first closes the link, and the other hears it close.
      expect(goes ? ['stalled', 'dropped'] : ['done']).toContain(ra.ended.how);
      if (!goes) continue;
      expect(tookMs).toBeGreaterThanOrEqual(65_000);
      expect(tookMs).toBeLessThanOrEqual(80_000);
    }
  });

  it('a sender that could not send all it knows of says so', async () => {
    const [a, b] = await two();
    a.client.nearbyHoldsLess = async () => true;
    const [, rb] = await run(a, b, pairOf());
    expect(rb.older).toBe(true);
  });

  it('claims what it pulled and the Worker vouched for, to a teammate who has not', async () => {
    server.attester = worker.attestRows;
    const [a, b] = await two();
    const author = await testPhone(server, make(), await teammate('cy'), shelf);
    await unit(author, 'c1');
    await author.client.sync();
    await a.client.sync();
    const [ra, rb] = await run(a, b, pairOf());
    expect(ra.sent.claims).toBe(1);
    expect(rb.got.events).toBe(1);
    expect(rb.ended.how).toBe('done');
  });

  it('passes on a third phone\'s signed holdings, and drops a forged entry alone', async () => {
    const [a, b] = await two();
    const cy = await teammate('cy');
    const dan = await teammate('dan');
    const signedBy = async (who: Teammate, files: string[]) => (await withMyHolding(new Map(), files, { key: who.key, orgId: ORG, streamId: LANG, chain: who.chain, hold: false, sign: who.crypto.sign, sha256: fakeSha256 })).get(who.key)!;
    const cys = await signedBy(cy, ['c'.repeat(64)]);
    const forged = { ...(await signedBy(dan, ['d'.repeat(64)])), files: ['e'.repeat(64)] };
    await a.keep.saveHoldings(new Map([[cy.key, cys], [dan.key, forged]]));
    const [ra, rb] = await run(a, b, pairOf());
    expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
    expect(rb.holdings.dropped).toBe(1);
    const held = await b.keep.holdings();
    expect(held.get(cy.key)).toEqual(cys);
    expect(held.has(dan.key)).toBe(false);
  });

  it('drops an entry from a key on the revocation list, or from someone this phone no longer lets in', async () => {
    // Why: a taken phone's or a removed person's entry would count as a copy, so a teammate with the row off sheds the file it names.
    const [a, b] = await two();
    const cy = await teammate('cy');
    const dan = await teammate('dan');
    const signedBy = async (who: Teammate, files: string[]) => (await withMyHolding(new Map(), files, { key: who.key, orgId: ORG, streamId: LANG, chain: who.chain, hold: true, sign: who.crypto.sign, sha256: fakeSha256 })).get(who.key)!;
    await a.keep.saveHoldings(new Map([[cy.key, await signedBy(cy, ['c'.repeat(64)])], [dan.key, await signedBy(dan, ['d'.repeat(64)])]]));
    await b.keep.saveRevoked(await signedList({ v: 1, kid: 'k1', orgId: ORG, seq: 2, keys: [[cy.key, 'cy', NOW]] }));
    const removed = { privilegesIn: (id: string) => (id === 'dan' ? new Set<never>() : b.people.privilegesIn(id, LANG)), languageListed: () => true };
    const [ra, rb] = await run(a, b, pairOf(), {}, { gate: { people: () => removed } });
    expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
    expect(rb.holdings.dropped).toBe(2);
    expect((await b.keep.holdings()).size).toBe(0);
  });

  it('keeps no more newcomers\' entries under a pass than it lets in, and a member\'s whatever the pass has used', async () => {
    // Why: one pass can mint any number of newcomers offline. Their entries were kept for good and spread,
    // until Have grew past what a link carries and every session for the language failed (security review, 2026-11-10).
    const [a, b] = await two();
    const ana = await teammate('ana');
    ana.chain = await worker.certify({ installKey: ana.key, profileId: 'ana', deviceId: ana.deviceId }, { orgId: ORG, privileges: ['invite_members', 'translate', 'view_status'] });
    const body = (await joinPassBody({ orgId: ORG, languageId: LANG, inviter: 'ana', inviterKey: ana.key, roles: [{ roleId: 'translator', privileges: ['translate', 'view_status'] }], nowMs: NOW }, fakeSha256))!;
    const pass = await worker.signPass({ ...body, maxUses: 3 });
    const entries = new Map<string, HoldingEntry>();
    for (let i = 0; i < 5; i++) {
      const crypto = fakeSigner(`flood-${i}`);
      const idSalt = base64urlEncode(new Uint8Array(16).fill(i + 1));
      const profileId = (await newcomerProfileId(crypto.publicKey, idSalt, fakeSha256))!;
      const ask = { installKey: crypto.publicKey, idSalt, profileId, deviceId: `d-flood-${i}`, name: `Flood ${i}` };
      const link = await issueInviteLink({ inviterLink: ana.chain[0] as WorkerLink, pass, ask, roleId: 'translator', now: NOW, sha256: fakeSha256, sign: ana.crypto.sign });
      if (!link.ok) throw new Error(link.reason);
      const mine = await withMyHolding(new Map(), ['abcde'[i]!.repeat(64)], { key: crypto.publicKey, orgId: ORG, streamId: LANG, chain: [ana.chain[0]!, link.link], hold: false, sign: crypto.sign, sha256: fakeSha256 });
      entries.set(crypto.publicKey, mine.get(crypto.publicKey)!);
    }
    const cy = await teammate('cy');
    const cys = (await withMyHolding(new Map(), ['c'.repeat(64)], { key: cy.key, orgId: ORG, streamId: LANG, chain: cy.chain, hold: false, sign: cy.crypto.sign, sha256: fakeSha256 })).get(cy.key)!;
    await a.keep.saveHoldings(new Map([...entries, [cy.key, cys]]));
    const [ra, rb] = await run(a, b, pairOf());
    expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
    const held = await b.keep.holdings();
    // Three of the five under the pass, and a member's entry whatever the pass has used.
    expect([...entries.keys()].filter((k) => held.has(k))).toHaveLength(3);
    expect(held.get(cy.key)).toEqual(cys);
    expect(rb.holdings.dropped).toBe(2);
    // The names their chains give the three kept go to the screen, and only theirs (review item 12): a member's chain names nobody.
    expect(rb.names.map((n) => n.name).sort()).toEqual(['Flood 0', 'Flood 1', 'Flood 2']);
    expect(ra.names).toEqual([]);
  });

  it('a newcomer\'s batch carried by a teammate names them on the phone it reaches, which never met them (review item 12)', async () => {
    const [a, b] = await two();
    const ana = await teammate('ana');
    ana.chain = await worker.certify({ installKey: ana.key, profileId: 'ana', deviceId: ana.deviceId }, { orgId: ORG, privileges: ['invite_members', 'translate', 'view_status'] });
    const body = (await joinPassBody({ orgId: ORG, languageId: LANG, inviter: 'ana', inviterKey: ana.key, roles: [{ roleId: 'translator', privileges: ['translate', 'view_status'] }], nowMs: NOW }, fakeSha256))!;
    const pass = await worker.signPass(body);
    const crypto = fakeSigner('nyibol');
    const idSalt = base64urlEncode(new Uint8Array(16).fill(3));
    const profileId = (await newcomerProfileId(crypto.publicKey, idSalt, fakeSha256))!;
    const link = await issueInviteLink({ inviterLink: ana.chain[0] as WorkerLink, pass, ask: { installKey: crypto.publicKey, idSalt, profileId, deviceId: 'd-nyibol', name: '  Nyibol   Deng ' }, roleId: 'translator', now: NOW, sha256: fakeSha256, sign: ana.crypto.sign });
    if (!link.ok) throw new Error(link.reason);
    const nyibol: Teammate = { profileId, deviceId: 'd-nyibol', crypto, key: crypto.publicKey, chain: [ana.chain[0]!, link.link] };
    const intake = { people: () => a.people, rootKeys: worker.rootKeys, verify: crypto.verify, sha256: fakeSha256, budget: { maxRows: 1000, maxBytes: 1e7, maxManifestBytes: 1e7 }, peerKey: nyibol.key };
    const work = { id: `by:${profileId}:u-ny:0`, type: 'v1.UnitAdded', orgId: ORG, streamId: LANG, actorId: profileId, deviceId: 'd-nyibol', hlc: `${String(NOW + 5).padStart(15, '0')}:000000:d-nyibol`, payload: { unitId: 'u-ny', parentUnitId: null, kind: 'passage', label: 'u-ny', order: 'u-ny' } } as never;
    expect(await a.client.receiveNearby(await pageOf(nyibol, 1, [work]), intake)).toMatchObject({ outcome: 'taken', kept: 1, named: { profileId, name: 'Nyibol Deng' } });
    const [ra, rb] = await run(a, b, pairOf());
    expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
    expect(rb.got.events).toBeGreaterThan(0);
    expect(rb.names).toEqual([{ profileId, name: 'Nyibol Deng' }]);
  });

  it('drops an entry whose hold field was turned on after its owner signed it off, or that another key signed', async () => {
    const [a, b] = await two();
    const cy = await teammate('cy');
    const dan = await teammate('dan');
    const off = (await withMyHolding(new Map(), ['c'.repeat(64)], { key: cy.key, orgId: ORG, streamId: LANG, chain: cy.chain, hold: false, sign: cy.crypto.sign, sha256: fakeSha256 })).get(cy.key)!;
    // Dan signs an entry in Cy's name: the chain is Cy's, so the key it names did not sign it.
    const wrongKey = (await withMyHolding(new Map(), ['d'.repeat(64)], { key: cy.key, orgId: ORG, streamId: LANG, chain: cy.chain, hold: true, sign: dan.crypto.sign, sha256: fakeSha256 })).get(cy.key)!;
    await a.keep.saveHoldings(new Map([[cy.key, { ...off, hold: true }]]));
    const [, rb] = await run(a, b, pairOf());
    expect(rb.holdings.dropped).toBe(1);
    expect((await b.keep.holdings()).has(cy.key)).toBe(false);
    await a.keep.saveHoldings(new Map([[cy.key, wrongKey]]));
    const [, rb2] = await run(a, b, pairOf());
    expect(rb2.holdings.dropped).toBe(1);
    expect((await b.keep.holdings()).has(cy.key)).toBe(false);
  });

  describe('files', () => {
    it('a file whose bytes do not match its name is not kept', async () => {
      const [a, b] = await two();
      await record(a, shelf, 'ra');
      const pair = pairOf({ alterFile: (bytes) => concatBytes(bytes, new Uint8Array([1])) });
      const [, rb] = await run(a, b, pair);
      expect(rb.files.failed).toBe(1);
      expect(b.files.here.size).toBe(0);
      expect([...shelf.keys()].some((k) => k.endsWith('.nearby.part'))).toBe(false);
    });

    it('a file the other does not have is answered no', async () => {
      const [a, b] = await two();
      const hash = await record(a, shelf, 'ra');
      shelf.delete(`${ana.deviceId}/${hash}`);
      const [ra, rb] = await run(a, b, pairOf());
      expect(ra.files.answeredNo).toBe(1);
      expect(rb.files.toldNo).toBe(1);
    });

    // 2026-12-02, Carl's offline save of Matthew: the newcomer refused the last file it asked for (too big for the room left),
    // said `files-done` and moved on; Carl's phone heard the refusal a moment later and answered `file-no`, which came in
    // step 8 and ended the session with `bye` `protocol`, read on the Map as "went out of range".
    it('a teammate\'s no to a file this phone refused, coming after its files-done, does not end the session', async () => {
      const [a, b] = await two();
      await record(a, shelf, 'ra');
      b.files.fetchFile = async (file) => ({ stagingUri: `${sam.deviceId}/${file.hash}.${file.format}.nearby.part`, maxBytes: 1, minFreeBytes: 0 });
      const [ra, rb] = await run(a, b, pairOf({ refusalHeardAfterMs: 5_000 }));
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(rb.files.failed).toBe(1);
      expect(ra.files.answeredNo).toBe(1);
      expect(b.files.here.size).toBe(0);
    });

    it('a phone with no room stops asking, and says so', async () => {
      const [a, b] = await two();
      await record(a, shelf, 'ra');
      b.files.noRoom = true;
      const [, rb] = await run(a, b, pairOf());
      expect(rb.files.noRoom).toBe(true);
      expect(rb.ended.how).toBe('done');
    });

    it('backups stop after the limit when a teammate was waiting, and the pair is not recorded as finished', async () => {
      const [a, b] = await two();
      for (let i = 0; i < 3; i++) await record(a, shelf, `r${i}`);
      const at = { n: 0 };
      b.files.fetchFile = async (file) => { if (at.n++ > 0) await time.sleep(200_000); return { stagingUri: `${sam.deviceId}/${file.hash}.part`, maxBytes: 1e7, minFreeBytes: 0 }; };
      const slow = { openCloseMinMs: 3_000, openCloseMaxMs: 3_000, backupLimitMs: 120_000, stallMs: 1_000_000 };
      const [, rb] = await run(a, b, pairOf(), { tunables: slow }, { otherWaiting: () => true, tunables: slow });
      expect(rb.files.cutBackups).toBe(true);
      expect(rb.files.got).toBeLessThan(3);
      expect(await b.keep.peers()).toEqual([]);
    });
  });

  // The test of 2026-12-24: two phones shared a book for 18 minutes while a third, turned away, waited (docs/nearby-stability-plan.md).
  describe('a turn, while another phone waits', () => {
    /** B lacks six recordings of A's, half a minute each, and a turn is a minute. `waits` says who has turned someone away. */
    const sharing = async (waits: { a?: () => boolean; b?: () => boolean }, asked = false) => {
      const [a, b] = await two();
      const hashes: string[] = [];
      for (let i = 0; i < 6; i++) hashes.push(await record(a, shelf, `r${i}`));
      if (asked) b.files.asked = async () => new Set(hashes);
      const fetch = b.files.fetchFile.bind(b.files);
      b.files.fetchFile = async (file) => { await time.sleep(30_000); return fetch(file); };
      const tunables = { turnMs: 60_000, stallMs: 1_000_000 };
      const [ra, rb] = await run(a, b, pairOf(), { tunables, ...(waits.a ? { someoneWaits: waits.a } : {}) }, { tunables, ...(waits.b ? { someoneWaits: waits.b } : {}) });
      return { a, b, ra, rb };
    };

    it.each([['the phone that asks', { b: () => true }], ['the phone that only gives', { a: () => true }]])('ends for a phone %s turned away, and the pair is not done with each other', async (_who, waits) => {
      const { b, ra, rb } = await sharing(waits);
      expect(rb.ended.how).toBe('done');
      expect(rb.files.turn).toBe(true);
      expect(rb.files.got).toBeGreaterThan(0);
      expect(rb.files.got).toBeLessThan(6);
      expect(rb.workDone).toBeUndefined();
      expect([ra.someoneWaits, rb.someoneWaits]).toEqual([true, true]);
      expect(await b.keep.peers()).toEqual([]);
    });

    it('goes on to the end with nobody waiting, however long it takes', async () => {
      const { rb } = await sharing({});
      expect(rb.files.got).toBe(6);
      expect(rb.files.turn).toBeUndefined();
    });

    it('has its time though someone waited before it began, and ends for what the person asked to save too', async () => {
      const { rb } = await sharing({ b: () => true }, true);
      expect(rb.files.got).toBeGreaterThanOrEqual(2);
      expect(rb.files.turn).toBe(true);
    });
  });

  // The same test: a phone sat eleven minutes in a session with one that held all 719 files it wanted, having listed none
  // as the files began, and got them half an hour later.
  describe('what a phone comes to want while the other takes files from it', () => {
    /** A takes six recordings of B's, half a minute each; B wants A's two only once `wants` says so. */
    const giving = async (wants: (since: number) => boolean, tunables: Partial<NearbySessionTunables> = {}) => {
      const [a, b] = await two();
      for (let i = 0; i < 2; i++) await record(a, shelf, `a${i}`);
      for (let i = 0; i < 6; i++) await record(b, shelf, `b${i}`);
      const began = time.now();
      const pair = pairOf();
      const send = pair.b.sendFile.bind(pair.b);
      pair.b.sendFile = async (file) => { await time.sleep(30_000); return send(file); };
      const wanted = b.files.wanted.bind(b.files);
      let looked = 0;
      b.files.wanted = async (holdings) => { looked += 1; return wants(time.now() - began) ? wanted(holdings) : []; };
      const o = { tunables: { stallMs: 1_000_000, ...tunables } };
      const [ra, rb] = await run(a, b, pair, o, o);
      return { ra, rb, looked, ms: time.now() - began };
    };

    it('is asked for in the same session', async () => {
      const { ra, rb } = await giving((since) => since > 60_000);
      expect([ra.ended, rb.ended]).toEqual([{ how: 'done' }, { how: 'done' }]);
      expect([ra.files.got, rb.files.got]).toEqual([6, 2]);
    });

    it('waits for the next session where it does not look again, as before', async () => {
      expect((await giving((since) => since > 60_000, { lookAgainMs: 0 })).rb.files.got).toBe(0);
    });

    it('is looked for only while the other takes files: with neither wanting any more, both end at once', async () => {
      const { rb, looked, ms } = await giving(() => false);
      expect(rb.files.got).toBe(0);
      expect(looked).toBeGreaterThan(5);
      // Six files of half a minute, one after another, and no more than moments beside.
      expect(ms).toBeLessThan(6 * 30_000 + 10_000);
    });
  });

  // On emulators, 2026-12-23: a phone in the middle of sending to one that went out of range hears nothing of it, and
  // stayed in that session for the ten minutes any file gets, answering "busy" to everyone else.
  it('a file that goes nowhere ends the session in about the time its size needs', async () => {
    const lost = async (size: number) => {
      const [a, b] = await two();
      await record(a, shelf, 'ra');
      const pair = pairOf();
      const serve = a.files.serveFile.bind(a.files);
      a.files.serveFile = async (f) => { const got = await serve(f); return 'no' in got ? got : { ...got, size }; };
      let closed: () => void = () => undefined;
      const close = pair.a.close.bind(pair.a);
      pair.a.close = async () => { closed(); await close(); };
      pair.a.sendFile = () => new Promise((_, no) => { closed = () => no(new OfflineError('closed')); });
      const began = time.now();
      const [ra, rb] = await run(a, b, pair);
      // Either may be the first to notice.
      expect([ra.ended.how, rb.ended.how]).toContain('stalled');
      return time.now() - began;
    };
    expect(await lost(1_200_000)).toBeLessThan(90_000);
    // A chapter's audio held the phone for nearly eight minutes at 20 KB/s (emulators, 2026-12-24).
    expect(await lost(8_000_000)).toBeLessThan(180_000);
    // A film has longer, and never more than any file had before.
    const film = await lost(400_000_000);
    expect(film).toBeGreaterThan(500_000);
    expect(film).toBeLessThan(700_000);
  });

  // docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md: while LangQuest is open a session moves about 100 MB of
  // files with one teammate, most wanted first, and leaves the rest for the next meeting; Share nearby and a join have no limit.
  describe('a limit on file bytes, while LangQuest is open', () => {
    it('moves at least one file, stops asking once past the limit, says so, and does not record the pair as finished', async () => {
      const [a, b] = await two();
      for (let i = 0; i < 3; i++) await record(a, shelf, `r${i}`);
      const [, rb] = await run(a, b, pairOf(), {}, { fileBytes: 1 });
      expect(rb.files.got).toBe(1);
      expect(rb.files.capped).toBe(true);
      expect(rb.ended.how).toBe('done');
      expect(await b.keep.peers()).toEqual([]);
    });

    it('moves everything wanted with no limit, as Share nearby and a join do', async () => {
      const [a, b] = await two();
      for (let i = 0; i < 3; i++) await record(a, shelf, `r${i}`);
      const [, rb] = await run(a, b, pairOf());
      expect(rb.files.got).toBe(3);
      expect(rb.files.capped).toBe(false);
    });

    it('the limit is about 100 MB', () => {
      expect(NEARBY_OPEN_FILE_BYTES).toBe(100 * 1024 * 1024);
    });

    // docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md: what the person asked to save now comes first, and
    // the limit does not hold it back.
    it('files the person asked to save come first and outside the limit, and the rest stop at it', async () => {
      const [a, b] = await two();
      const hashes = [];
      for (let i = 0; i < 3; i++) hashes.push(await record(a, shelf, `r${i}`));
      const last = hashes[2]!;
      b.files.asked = async () => new Set([last]);
      const [, rb] = await run(a, b, pairOf(), {}, { fileBytes: 1 });
      expect(b.files.here.has(last)).toBe(true);
      // The asked file, then one more that went past the limit.
      expect(rb.files.got).toBe(2);
      expect(rb.files.capped).toBe(true);
    });
  });

  // docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md: after done, each phone says which passages it holds
  // whole, and keeps the other's, so its Map can offer to save them from that phone.
  describe('the passages each phone holds whole', () => {
    it('both say theirs after done, and each keeps the other\'s under its install key', async () => {
      const [a, b] = await two();
      a.files.unitsHeld = async () => ['u1', 'u2'];
      b.files.unitsHeld = async () => ['u3'];
      const [ra, rb] = await run(a, b, pairOf());
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(ra.unitsHeld).toEqual({ said: 2, heard: 1 });
      expect(rb.unitsHeld).toEqual({ said: 1, heard: 2 });
      expect((await b.keep.unitsHeld!()).map(({ key, units }) => ({ key, units }))).toEqual([{ key: rb.peer!.installKey, units: ['u1', 'u2'] }]);
      expect((await a.keep.unitsHeld!()).map(({ key, units }) => ({ key, units }))).toEqual([{ key: ra.peer!.installKey, units: ['u3'] }]);
    });

    it('in parts, and a teammate\'s new list takes the place of the one before', async () => {
      const [a, b] = await two();
      const many = Array.from({ length: NEARBY_UNITS_HELD_MESSAGE + 5 }, (_, i) => `u${i}`);
      a.files.unitsHeld = async () => many;
      b.files.unitsHeld = async () => [];
      await run(a, b, pairOf());
      expect((await b.keep.unitsHeld!())[0]!.units).toEqual(many);
      a.files.unitsHeld = async () => ['u9'];
      await unit(a, 'later');
      await run(a, b, pairOf());
      const kept = await b.keep.unitsHeld!();
      expect(kept.map((u) => u.units)).toEqual([['u9']]);
    });

    it('a phone that says it meets one that does not, and keeps none for it, so the room does not meet it again only to ask', async () => {
      const [a, b] = await two();
      b.files.unitsHeld = async () => ['u3'];
      const [ra, rb] = await run(a, b, pairOf());
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(rb.unitsHeld).toBeUndefined();
      expect((await b.keep.unitsHeld!()).map(({ key, units }) => ({ key, units }))).toEqual([{ key: rb.peer!.installKey, units: [] }]);
      expect(await a.keep.unitsHeld!()).toEqual([]);
    });
  });

  describe('a pipe, and the link it arranges', () => {
    it('a Bluetooth link leaves out holdings and files, and still moves events', async () => {
      const [a, b] = await two();
      await unit(a, 'a1');
      await record(a, shelf, 'ra');
      const pair = pairOf({ kind: 'bluetooth' });
      const [ra, rb] = await run(a, b, pair);
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(rb.got.events).toBe(2);
      expect(b.files.here.size).toBe(0);
      const said = [...typesOf(pair.sent.a.frames), ...typesOf(pair.sent.b.frames)];
      for (const t of ['holdings', 'holdings-end', 'file-ask', 'files-done']) expect(said).not.toContain(t);
      expect(said).toContain('host');
      expect(ra.linkKind).toBe('bluetooth');
    });

    // 2026-12-11: at 20 to 70 KB a second, a page of work sent as it is spelled took two or three times as long as it had to.
    describe('packs the long messages', () => {
      const PACKED = 1;
      async function withWork(kind: NearbyLink['kind'], older: ('a' | 'b')[] = []) {
        const [a, b] = await two();
        for (let i = 0; i < 30; i++) await unit(a, `a${i}`);
        const pair = pairOf({ kind });
        for (const side of older) {
          const link = pair[side];
          const send = link.send.bind(link);
          // An older build: its Hello says nothing of it, and it never unpacks.
          link.send = (bytes) => {
            const p = parseMessage(bytes);
            return send(p.kind === 'message' && p.message.t === 'hello' ? encodeMessage({ ...p.message, can: p.message.can.filter((c) => c !== PACKED_ABILITY) }) : bytes);
          };
        }
        const [ra, rb] = await run(a, b, pair);
        expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
        expect(rb.got.events).toBe(30);
        expect(await idsOf(b.store)).toEqual(await idsOf(a.store));
        return { packed: pair.sent.a.frames.filter((f) => f[0] === PACKED), frames: pair.sent.a.frames };
      }

      it('over the pipe, and they are read as they were', async () => {
        const { packed, frames } = await withWork('bluetooth');
        expect(typesOf(packed)).toContain('batch');
        expect(new Set(typesOf(packed))).not.toContain('malformed');
        const { frames: plain } = await withWork('bluetooth', ['a', 'b']);
        const size = (all: readonly Uint8Array[]) => all.reduce((n, f) => n + f.length, 0);
        expect(size(frames)).toBeLessThan(size(plain) * 0.7);
      });

      it('but not to a phone that does not say it reads them', async () => {
        expect((await withWork('bluetooth', ['b'])).packed).toEqual([]);
      });

      it('nor over Wi-Fi, where packing takes longer than sending', async () => {
        expect((await withWork('wifi-direct')).packed).toEqual([]);
      });
    });

    // Review P3: every session formed a Wi-Fi Direct group first, even one that moved a few KB of events.
    it('with only events to move, stays on the pipe and forms no group; both say so before Wi-Fi would come up', async () => {
      const [a, b] = await two();
      await unit(a, 'a1');
      const air = memoryNearbyAir({ time, files: shelf });
      const radios = { directByName: true, band5: false, hotspot: true, joinHotspot: true };
      const pipe = pairOf({ kind: 'bluetooth' });
      const [ra, rb] = await run(a, b, pipe, { arrange: { radio: air.radio('a'), radios } }, { arrange: { radio: air.radio('b'), radios } });
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(rb.got.events).toBeGreaterThan(0);
      expect([ra.linkKind, rb.linkKind]).toEqual(['bluetooth', 'bluetooth']);
      expect(ra.files.wanted).toEqual({ mine: false, theirs: false });
      expect(air.links).toEqual([]);
      const said = [...typesOf(pipe.sent.a.frames), ...typesOf(pipe.sent.b.frames)];
      expect(said.filter((t) => t === 'wants')).toHaveLength(2);
      for (const t of ['host', 'holdings', 'file-ask']) expect(said).not.toContain(t);
    });

    // One switch (2026-12-08): an iPhone and an Android under the switch make no Wi-Fi link, so the recordings wait, and
    // each report says how many and whose tap would bring one up, for the card that asks.
    it('files no Wi-Fi link could carry are counted as waiting, with whose tap would bring a link up', async () => {
      const [a, b] = await two();
      await record(a, shelf, 'ra', 'u1', LONG);
      const air = memoryNearbyAir({ time, files: shelf });
      const iphone = { directByName: false, band5: false, hotspot: false, joinHotspot: false, joinsInRun: true };
      const android = { directByName: true, band5: false, hotspot: false, joinHotspot: false, hostsForRun: true, joinsInRun: true };
      const pipe = pairOf({ kind: 'bluetooth' });
      const [ra, rb] = await run(a, b, pipe, { arrange: { radio: air.radio('a'), radios: iphone } }, { arrange: { radio: air.radio('b'), radios: android } });
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect([ra.linkKind, rb.linkKind]).toEqual(['bluetooth', 'bluetooth']);
      expect(ra.files.waiting).toEqual({ mine: 1, theirs: 0, tap: 'here' });
      expect(rb.files.waiting).toEqual({ mine: 0, theirs: 1, tap: 'there' });
      expect(ra.workDone).toBeUndefined();
      // Once the iPhone's person tapped, nothing more a tap brings: neither says one would.
      const [ra2] = await run(a, b, pairOf({ kind: 'bluetooth' }), { arrange: { radio: air.radio('a'), radios: { ...iphone, run: true } } }, { arrange: { radio: air.radio('b'), radios: { ...android, hostsForRun: false } } });
      expect(ra2.files.waiting?.tap).toBeNull();
    });

    // Why: in Carl's test of three phones (2026-12-29) an iPhone's owner was asked to join a Wi-Fi network for one recording
    // of 132 KB, which took 57 seconds to the first Android and 80 to the second. Bluetooth carries that in about ten.
    describe('a few short recordings go over the pipe itself', () => {
      const IPHONE = { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };
      const ANDROID = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
      type Said = NonNullable<NearbySessionOptions['arrange']>['radios'];
      /** A session of two phones on a pipe: both reports, what was said there, and how often a Wi-Fi link was joined. */
      const meet = async (a: TestPhone, b: TestPhone, [x, y]: [Said, Said], o: { older?: boolean; b?: Partial<NearbySessionOptions>; knobs?: Parameters<ReturnType<typeof memoryNearbyAir>['radio']>[2] } = {}) => {
        const air = memoryNearbyAir({ time, files: shelf });
        const [ra, rb] = [air.radio('a', {}, o.knobs), air.radio('b', {}, o.knobs)];
        let joins = 0;
        for (const r of [ra, rb]) {
          const join = r.join.bind(r);
          r.join = async (...args) => { joins += 1; return join(...args); };
        }
        const pair = pairOf({ kind: 'bluetooth' });
        // An older build neither says it nor knows it: here neither phone hears it of the other.
        for (const end of o.older ? [pair.a, pair.b] : []) {
          const send = end.send.bind(end);
          end.send = (bytes) => {
            const p = parseMessage(bytes);
            return send(p.kind === 'message' && p.message.t === 'hello' ? encodeMessage({ ...p.message, can: p.message.can.filter((c) => c !== SHORT_FILES_ABILITY) }) : bytes);
          };
        }
        const reports = await run(a, b, pair, { arrange: { radio: ra, radios: x } }, { arrange: { radio: rb, radios: y }, ...o.b });
        expect(reports.map((r) => r.ended)).toEqual([{ how: 'done' }, { how: 'done' }]);
        return { a: reports[0], b: reports[1], joins, said: [...typesOf(pair.sent.a.frames), ...typesOf(pair.sent.b.frames)] };
      };

      it('both ways at once, with nobody asked to join a network, and the work is across', async () => {
        const [a, b] = await two();
        const ah = [await record(a, shelf, 'ra', 'u1', 130_000), await record(a, shelf, 'ra2')];
        const bh = await record(b, shelf, 'rb', 'u2', 100_000);
        const s = await meet(a, b, [IPHONE, ANDROID]);
        expect([s.joins, s.a.linkKind, s.b.linkKind]).toEqual([0, 'bluetooth', 'bluetooth']);
        for (const p of [a, b]) expect([...p.files.here].sort()).toEqual([...ah, bh].sort());
        expect([s.a.files.got, s.a.files.served, s.b.files.got, s.b.files.served]).toEqual([1, 2, 2, 1]);
        // Nothing waits for Wi-Fi, so no card asks for a tap.
        expect([s.a.files.waiting, s.b.files.waiting]).toEqual([undefined, undefined]);
        expect([s.a.workDone, s.b.workDone]).toEqual([true, true]);
        for (const t of ['host', 'holdings', 'lib-held']) expect(s.said).not.toContain(t);
      });

      it('under the switch too, where an iPhone joins nothing until its person taps', async () => {
        const [a, b] = await two();
        const ah = await record(a, shelf, 'ra');
        const quiet = { directByName: false, band5: false, hotspot: false, joinHotspot: false, joinsInRun: true };
        const s = await meet(a, b, [quiet, { ...quiet, directByName: true, hostsForRun: true }]);
        expect(b.files.here.has(ah)).toBe(true);
        expect([s.a.files.waiting, s.b.files.waiting]).toEqual([undefined, undefined]);
      });

      it('but Wi-Fi carries them when they are long together, or more than a hundred, or one of the phones is from before', async () => {
        for (const [older, sizes] of [[false, [160_000, 160_000]], [false, Array<number>(101).fill(0)], [true, [0]]] as [boolean, number[]][]) {
          const [a, b] = await two();
          for (const [i, size] of sizes.entries()) await record(a, shelf, `r${i}`, 'u1', size);
          const s = await meet(a, b, [IPHONE, ANDROID], { older });
          expect([s.joins, s.b.linkKind, b.files.here.size]).toEqual([1, 'wifi-direct', sizes.length]);
          expect(s.said).not.toContain('file-ask');
          expect(s.said.includes('short-ask')).toBe(!older);
        }
      });

      it('asks nobody to join a network for a recording neither phone holds', async () => {
        const [a, b] = await two();
        const hash = await record(a, shelf, 'ra');
        a.files.here.delete(hash);
        const s = await meet(a, b, [IPHONE, ANDROID]);
        expect([s.joins, s.b.linkKind, s.b.files.wanted?.mine, b.files.here.size]).toEqual([0, 'bluetooth', false, 0]);
        // A file wanted for work, which a phone asks for though it knows of nobody that holds it.
        const wanted = b.files.wanted.bind(b.files);
        b.files.wanted = async (h) => (await wanted(h)).map((f) => ({ ...f, group: 'needed' as const }));
        const again = await meet(a, b, [IPHONE, ANDROID]);
        expect([again.joins, again.b.linkKind, again.b.files.wanted?.mine]).toEqual([0, 'bluetooth', true]);
        expect(again.said).toContain('short-held');
      });

      it('two Androids use Wi-Fi as before, and the pipe only where no Wi-Fi link comes up', async () => {
        for (const [knobs, kind] of [[{}, 'wifi-direct'], [{ neverUp: ['wifi-direct', 'hotspot'] }, 'bluetooth']] as [{ neverUp?: ('wifi-direct' | 'hotspot')[] }, string][]) {
          const [a, b] = await two();
          const ah = await record(a, shelf, 'ra');
          const s = await meet(a, b, [ANDROID, ANDROID], { knobs });
          expect([s.b.linkKind, b.files.here.has(ah), s.b.files.waiting]).toEqual([kind, true, undefined]);
        }
      });
    });

    // 2026-12-21: an iPhone cannot say its Wi-Fi is off, so the recordings of two iPhones waited and nothing said why.
    it('with no tap to help and an iPhone among the two, the report says Wi-Fi may be off; never where a tap helps, nor between two Androids', async () => {
      const iphone = { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };
      const quiet = { directByName: false, band5: true, hotspot: false, joinHotspot: false, joinsInRun: true };
      const android = { directByName: true, band5: true, hotspot: true, joinHotspot: true, run: true };
      const off = { neverUp: ['awdl', 'wifi-direct', 'hotspot'] as ('awdl' | 'wifi-direct' | 'hotspot')[] };
      type Said = NonNullable<NearbySessionOptions['arrange']>['radios'];
      const waitingOf = async (x: Said, y: Said) => {
        const [a, b] = await two();
        await record(a, shelf, 'ra', 'u1', LONG);
        const air = memoryNearbyAir({ time, files: shelf });
        const [ra, rb] = await run(a, b, pairOf({ kind: 'bluetooth' }), { arrange: { radio: air.radio('a', {}, off), radios: x } }, { arrange: { radio: air.radio('b', {}, off), radios: y } });
        return [ra.files.waiting, rb.files.waiting];
      };
      // Wi-Fi off on either of two iPhones, or Local Network not yet answered, so neither says Apple's direct Wi-Fi.
      for (const radios of [iphone, quiet]) {
        expect(await waitingOf(radios, radios)).toEqual([{ mine: 1, theirs: 0, tap: null, wifi: true }, { mine: 0, theirs: 1, tap: null, wifi: true }]);
      }
      // An iPhone whose person tapped, and still no link to the Android.
      expect((await waitingOf({ ...iphone, run: true }, android))[0]).toMatchObject({ tap: null, wifi: true });
      expect((await waitingOf(quiet, android))[0]).toEqual({ mine: 1, theirs: 0, tap: 'here' });
      // An Android reads whether its Wi-Fi is on, and says so before it shares.
      expect((await waitingOf(android, android))[0]).toEqual({ mine: 1, theirs: 0, tap: null });
    });

    it('arranges Wi-Fi Direct, moves files over it, and closes the pipe', async () => {
      const [a, b] = await two();
      await record(a, shelf, 'ra');
      const air = memoryNearbyAir({ time, files: shelf });
      const radios = { directByName: true, band5: false, hotspot: true, joinHotspot: true };
      const pipe = pairOf({ kind: 'bluetooth' });
      const [ra, rb] = await run(a, b, pipe, { arrange: { radio: air.radio('a'), radios } }, { arrange: { radio: air.radio('b'), radios } });
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(ra.linkKind).toBe('wifi-direct');
      expect(b.files.here.size).toBe(1);
      expect(pipe.closedBy.a || pipe.closedBy.b).toBe(true);
      // The link came up after the events, since a file waited (review P3).
      expect(ra.files.wanted).toEqual({ mine: true, theirs: false });
    });

    it('with no ready by the deadline it tries the hotspot, then stays on the pipe', async () => {
      const [a, b] = await two();
      await unit(a, 'a1');
      const air = memoryNearbyAir({ time, files: shelf });
      const radios = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
      const stuck = { neverUp: ['wifi-direct', 'hotspot'] as ('wifi-direct' | 'hotspot')[] };
      const [ra, rb] = await run(a, b, pairOf({ kind: 'bluetooth' }), { arrange: { radio: air.radio('a', {}, stuck), radios } }, { arrange: { radio: air.radio('b', {}, stuck), radios } });
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(ra.linkKind).toBe('bluetooth');
      expect(rb.got.events).toBe(1);
    });

    it('takes down every group hosted for an abandoned attempt, and keeps the one whose link won', async () => {
      const [a, b] = await two();
      // A file to move, so the link that moves files comes up (review P3).
      await record(a, shelf, 'ra');
      const air = memoryNearbyAir({ time, files: shelf });
      const radios = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
      // Wi-Fi Direct never comes up, at either band; the hotspot does.
      const stuck = { neverUp: ['wifi-direct'] as ('wifi-direct' | 'hotspot')[] };
      const ar = air.radio('a', {}, stuck);
      const br = air.radio('b', {}, stuck);
      const [ra, rb] = await run(a, b, pairOf({ kind: 'bluetooth' }), { arrange: { radio: ar, radios } }, { arrange: { radio: br, radios } });
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(ra.linkKind).toBe('hotspot');
      // The responder hosted both Wi-Fi Direct attempts and the hotspot: the two abandoned groups went, the hotspot stayed.
      expect(br.calls.takeDown).toBe(2);
      expect(ar.calls.takeDown).toBe(0);
    });

    it.each([
      ['no attempt', (m: Extract<Message, { t: 'host' }>) => { const { attempt: _, ...rest } = m; return rest; }],
      ['an attempt the plan does not hold', (m: Extract<Message, { t: 'host' }>) => ({ ...m, attempt: 5 })],
      ['an attempt of another kind', (m: Extract<Message, { t: 'host' }>) => ({ ...m, kind: 'hotspot' as const })]
    ])('a host with %s is a broken phone, and gets bye', async (_label, change) => {
      // Why: the attempt picks the link's keys, so the two sides must agree on it or not go on.
      const [a, b] = await two();
      await unit(a, 'a1');
      const pair = pairOf({ kind: 'bluetooth' });
      rewrite(pair.b, (m) => (m.t === 'host' ? change(m) : m));
      const [ra] = await run(a, b, pair);
      expect(ra.ended).toMatchObject({ how: 'said', reason: 'protocol' });
    });

    it('secures each attempt with keys of its own, the same on both sides', async () => {
      // Why: a link secured for an abandoned attempt, and its sealed goodbye, would otherwise
      // reuse the winning attempt's keys and nonces from counter 0.
      const [a, b] = await two();
      // A file to move, so the link that moves files comes up (review P3).
      await record(a, shelf, 'ra');
      const air = memoryNearbyAir({ time, files: shelf });
      const radios = { directByName: true, band5: true, hotspot: false, joinHotspot: false };
      const keysBy: { attempt: number; side: 'a' | 'b'; send: string; receive: string }[] = [];
      const watch = (link: NearbyLink, side: 'a' | 'b', attempt: number, failFirstSend: boolean): NearbyLink => {
        const secure = link.secure.bind(link);
        const send = link.send.bind(link);
        link.secure = async (k) => { keysBy.push({ attempt, side, send: Buffer.from(k.send).toString('hex'), receive: Buffer.from(k.receive).toString('hex') }); await secure(k); };
        if (failFirstSend) link.send = async () => { await link.close(); throw new OfflineError('dropped'); };
        else link.send = send;
        return link;
      };
      const ar = air.radio('a');
      const br = air.radio('b');
      let joins = 0;
      let hosts = 0;
      const join = ar.join.bind(ar);
      ar.join = async (kind, details) => { const n = joins++; return watch(await join(kind, details), 'a', n, n === 0); };
      const host = br.host.bind(br);
      br.host = async (kind, opts) => { const n = hosts++; const h = await host(kind, opts); return { ...h, link: h.link.then((l) => watch(l, 'b', n, false)) }; };
      const [ra, rb] = await run(a, b, pairOf({ kind: 'bluetooth' }), { arrange: { radio: ar, radios } }, { arrange: { radio: br, radios } });
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(ra.linkKind).toBe('wifi-direct');
      expect([ra.fallbacks, rb.fallbacks]).toEqual([1, 1]);
      const of = (attempt: number, side: 'a' | 'b') => keysBy.find((k) => k.attempt === attempt && k.side === side)!;
      for (const attempt of [0, 1]) {
        expect(of(attempt, 'a').send).toBe(of(attempt, 'b').receive);
        expect(of(attempt, 'a').receive).toBe(of(attempt, 'b').send);
      }
      expect(of(0, 'a').send).not.toBe(of(1, 'a').send);
      expect(of(0, 'a').receive).not.toBe(of(1, 'a').receive);
    });

    it('a stranger who connects first to the hotspot, and says nothing, does not take the link', async () => {
      // Why: a hotspot's server listens on every network the phone is on, so anyone there could
      // connect before the teammate; every connection is tried, and the one with the keys is the link.
      const [a, b] = await two();
      await record(a, shelf, 'ra');
      const air = memoryNearbyAir({ time, files: shelf });
      const radios = { directByName: false, band5: false, hotspot: true, joinHotspot: true };
      const strangers = { strangerFirst: ['hotspot'] as ('wifi-direct' | 'hotspot')[] };
      const [ra, rb] = await run(a, b, pairOf({ kind: 'bluetooth' }), { arrange: { radio: air.radio('a', {}, strangers), radios } }, { arrange: { radio: air.radio('b', {}, strangers), radios } });
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(ra.linkKind).toBe('hotspot');
      expect(ra.fallbacks).toBe(0);
      expect(b.files.here.size).toBe(1);
      // Every candidate shares the attempt's keys, so the host seals nothing on one until it has proven them with `ready`:
      // otherwise its frames there would repeat the link's nonces under the same key.
      expect(air.strangers.length).toBe(1);
      expect(air.strangers[0]!.pair.sent.a.frames).toEqual([]);
    });

    it('takes down a group whose attempt never came up, when the pipe carries on as the link', async () => {
      const [a, b] = await two();
      // A file to move, so the link that moves files comes up (review P3).
      await record(a, shelf, 'ra');
      const air = memoryNearbyAir({ time, files: shelf });
      const radios = { directByName: true, band5: false, hotspot: false, joinHotspot: false };
      const stuck = { neverUp: ['wifi-direct', 'hotspot'] as ('wifi-direct' | 'hotspot')[] };
      const br = air.radio('b', {}, stuck);
      const [ra] = await run(a, b, pairOf({ kind: 'bluetooth' }), { arrange: { radio: air.radio('a', {}, stuck), radios } }, { arrange: { radio: br, radios } });
      expect(ra.linkKind).toBe('bluetooth');
      expect(br.calls.takeDown).toBe(1);
    });

    it('works out who hosts from both radios, ending with the pipe', () => {
      const all = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
      expect(arrangePlan(all, all)).toEqual([
        { kind: 'wifi-direct', host: 'r', band5: true }, { kind: 'wifi-direct', host: 'r', band5: false }, { kind: 'hotspot', host: 'r', band5: false }, { kind: 'bluetooth', host: 'r', band5: false }
      ]);
      // A disguised phone never joins a hotspot, so the other joins and it hosts.
      expect(arrangePlan(all, { ...all, directByName: false, joinHotspot: false })).toEqual([{ kind: 'hotspot', host: 'r', band5: false }, { kind: 'bluetooth', host: 'r', band5: false }]);
      expect(arrangePlan({ ...all, joinHotspot: false, directByName: false }, { ...all, hotspot: false })).toEqual([{ kind: 'hotspot', host: 'i', band5: false }, { kind: 'bluetooth', host: 'r', band5: false }]);
      // Two disguised phones whose Wi-Fi Direct fails stay on Bluetooth.
      const worn = { directByName: false, band5: false, hotspot: true, joinHotspot: false };
      expect(arrangePlan(worn, worn)).toEqual([{ kind: 'bluetooth', host: 'r', band5: false }]);
    });

    // One switch (2026-12-08): under it a phone makes a hotspot only for a partner whose person tapped, and never joins one.
    it('under the switch a phone hosts a hotspot only for a partner that tapped, and never joins one', () => {
      const pipe = { kind: 'bluetooth', host: 'r', band5: false };
      const quiet = { directByName: false, band5: false, hotspot: false, joinHotspot: false, hostsForRun: true, joinsInRun: true };
      const tapped = { directByName: false, band5: false, hotspot: true, joinHotspot: true, run: true };
      // Neither tapped: no hotspot either way.
      expect(arrangePlan(quiet, quiet)).toEqual([pipe]);
      // The tapped one joins the one under the switch, as initiator or responder.
      expect(arrangePlan(tapped, quiet)).toEqual([{ kind: 'hotspot', host: 'r', band5: false }, pipe]);
      expect(arrangePlan(quiet, tapped)).toEqual([{ kind: 'hotspot', host: 'i', band5: false }, pipe]);
      // A partner that did not tap is never joined by a hotspot under the switch, and one that cannot join is not hosted for.
      expect(arrangePlan({ ...tapped, run: false }, quiet)).toEqual([pipe]);
      expect(arrangePlan({ ...tapped, joinHotspot: false }, quiet)).toEqual([pipe]);
    });

    it('offers awdl only between two phones that name it, and a plain client in a Wi-Fi Direct group only when both Hellos know it (phase 5)', () => {
      const android = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
      const iphone = { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };
      const pipe = { kind: 'bluetooth', host: 'r', band5: false };
      expect(arrangePlan(iphone, iphone, undefined, { joinDirect: true })).toEqual([{ kind: 'awdl', host: 'r', band5: false }, pipe]);
      // An Android on older code works the plan out without the plain client, so the iPhone does too, and both agree.
      expect(arrangePlan(iphone, android)).toEqual([{ kind: 'hotspot', host: 'r', band5: false }, pipe]);
      expect(arrangePlan(iphone, android, undefined, { joinDirect: true })).toEqual([
        { kind: 'wifi-direct', host: 'r', band5: true }, { kind: 'wifi-direct', host: 'r', band5: false }, { kind: 'hotspot', host: 'r', band5: false }, pipe
      ]);
      // An Android ahead on its key connects to an iPhone behind, and still hosts.
      expect(arrangePlan(android, iphone, undefined, { joinDirect: true })).toEqual([
        { kind: 'wifi-direct', host: 'i', band5: true }, { kind: 'wifi-direct', host: 'i', band5: false }, { kind: 'hotspot', host: 'i', band5: false }, pipe
      ]);
      // Two Androids and an iPhone that names nothing new are as before.
      expect(arrangePlan(android, android, undefined, { joinDirect: true })).toEqual(arrangePlan(android, android));
      expect(arrangePlan({ ...iphone, awdl: false }, iphone, undefined, { joinDirect: true })).toEqual([pipe]);
    });

    // Carl's test of three phones, 2026-12-23: an iPhone was asked up to three times for one share. Why: each network it
    // joins is a question of iOS's, and the two groups' times ran out while the first was on the screen.
    describe('an iPhone that joins an Android is asked for one Wi-Fi Direct network, and has time to answer', () => {
      const android = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
      const iphone = { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };
      const pipe = { kind: 'bluetooth', host: 'r', band5: false };
      const both = { joinDirect: true, oneAsk: true };

      it('one group, then the hotspot, whoever connected; between two of a kind nothing changes', () => {
        expect(arrangePlan(iphone, android, undefined, both)).toEqual([{ kind: 'wifi-direct', host: 'r', band5: true, asks: true }, { kind: 'hotspot', host: 'r', band5: false, asks: true }, pipe]);
        expect(arrangePlan(android, iphone, undefined, both)).toEqual([{ kind: 'wifi-direct', host: 'i', band5: true, asks: true }, { kind: 'hotspot', host: 'i', band5: false, asks: true }, pipe]);
        expect(arrangePlan(iphone, { ...android, band5: false }, undefined, both)[0]).toEqual({ kind: 'wifi-direct', host: 'r', band5: false, asks: true });
        expect(arrangePlan(android, android, undefined, both)).toEqual(arrangePlan(android, android));
        expect(arrangePlan(iphone, iphone, undefined, both)).toEqual(arrangePlan(iphone, iphone, undefined, { joinDirect: true }));
      });

      /** a, the iPhone, and b, the Android, with a file to move; `slow` is how long the iPhone's person takes over each question. */
      const meet = async (slow: number, older = false) => {
        const [a, b] = await two();
        await record(a, shelf, 'ra', 'u1', LONG);
        const air = memoryNearbyAir({ time, files: shelf });
        const [ar, br] = [air.radio('a'), air.radio('b')];
        const joins: { kind: string; deadlineMs: number | undefined }[] = [];
        const join = ar.join.bind(ar);
        ar.join = async (kind, details, deadlineMs) => {
          joins.push({ kind, deadlineMs });
          await time.sleep(Math.min(slow, deadlineMs ?? 25_000));
          if (slow > (deadlineMs ?? 25_000)) throw new OfflineError('JOIN_TIMEOUT');
          return join(kind, details);
        };
        const pair = pairOf({ kind: 'bluetooth' });
        if (older) for (const side of [pair.a, pair.b]) rewrite(side, (m) => (m.t === 'hello' ? { ...m, can: m.can.filter((c) => c !== 'one-ask') } : m));
        const [ra, rb] = await run(a, b, pair, { arrange: { radio: ar, radios: iphone } }, { arrange: { radio: br, radios: android } });
        return { ra, rb, joins, br };
      };

      it('takes 45 seconds over the question, and the first network is the link', async () => {
        const { ra, rb, joins } = await meet(45_000);
        expect([ra.ended.how, rb.ended.how, ra.linkKind, ra.fallbacks]).toEqual(['done', 'done', 'wifi-direct', 0]);
        expect(joins).toEqual([{ kind: 'wifi-direct', deadlineMs: 50_000 }]);
      });

      it('never answers: two questions, no stall, and the session goes on over Bluetooth', async () => {
        const { ra, rb, joins } = await meet(Number.POSITIVE_INFINITY);
        expect([ra.ended.how, rb.ended.how, ra.linkKind]).toEqual(['done', 'done', 'bluetooth']);
        expect(joins.map((j) => j.kind)).toEqual(['wifi-direct', 'hotspot']);
      });

      it('with a phone from before it, both work out the attempts and times of before', async () => {
        const { ra, rb, joins } = await meet(5_000, true);
        expect([ra.ended.how, rb.ended.how, ra.linkKind]).toEqual(['done', 'done', 'wifi-direct']);
        expect(joins).toEqual([{ kind: 'wifi-direct', deadlineMs: undefined }]);
      });

      // The next test that day: the iPhone's joins failed within seconds, and each time both phones waited out the minute the
      // question may take, about two minutes a session, since only the one that failed knew (Carl, 2026-12-23).
      describe('a join that fails is said to the other phone at once', () => {
        const failing = async (o: { deaf?: boolean; hostFails?: boolean } = {}) => {
          const [a, b] = await two();
          await record(a, shelf, 'ra', 'u1', LONG);
          const air = memoryNearbyAir({ time, files: shelf });
          const [ar, br] = [air.radio('a'), air.radio('b')];
          const joins: string[] = [];
          ar.join = async (kind) => { joins.push(kind); await time.sleep(3_000); throw new OfflineError('JOIN_FAILED'); };
          if (o.hostFails) br.host = async () => { throw new OfflineError('HOST_FAILED'); };
          const pair = pairOf({ kind: 'bluetooth' });
          // A phone from before it: the message is one it does not know, and does not send.
          if (o.deaf) for (const side of [pair.a, pair.b]) {
            const send = side.send.bind(side);
            side.send = async (bytes) => { const p = parseMessage(bytes); if (p.kind === 'message' && p.message.t === 'no-link') return; await send(bytes); };
          }
          const [ra, rb] = await run(a, b, pair, { arrange: { radio: ar, radios: iphone } }, { arrange: { radio: br, radios: android } });
          return { ra, rb, joins, b, pair };
        };

        it('both networks fail in seconds, and the work goes on over Bluetooth in seconds', async () => {
          const { ra, rb, joins } = await failing();
          expect([ra.ended, rb.ended, ra.linkKind]).toEqual([{ how: 'done' }, { how: 'done' }, 'bluetooth']);
          expect(joins).toEqual(['wifi-direct', 'hotspot']);
          expect(ra.spent.linkUpMs).toBeLessThan(10_000);
          expect(rb.spent.linkUpMs).toBeLessThan(10_000);
        });

        it('a phone from before it is waited for as it was', async () => {
          const { ra, rb, joins } = await failing({ deaf: true });
          expect([ra.ended, rb.ended, ra.linkKind]).toEqual([{ how: 'done' }, { how: 'done' }, 'bluetooth']);
          expect(joins).toEqual(['wifi-direct', 'hotspot']);
          expect(ra.spent.linkUpMs).toBeGreaterThan(100_000);
        });

        it('a host whose radio makes no network moves on without asking the iPhone\'s person anything', async () => {
          const { ra, rb, joins } = await failing({ hostFails: true });
          expect([ra.ended, rb.ended, ra.linkKind, joins]).toEqual([{ how: 'done' }, { how: 'done' }, 'bluetooth', []]);
          expect(ra.spent.linkUpMs).toBeLessThan(2_000);
        });
      });

      it('a host that cannot make its group at 5 GHz makes it on any band, with no question more', async () => {
        const [a, b] = await two();
        await record(a, shelf, 'ra', 'u1', LONG);
        const air = memoryNearbyAir({ time, files: shelf });
        const [ar, br] = [air.radio('a'), air.radio('b')];
        const bands: boolean[] = [];
        const host = br.host.bind(br);
        br.host = async (kind, opts) => { bands.push(opts.band5); if (opts.band5) throw new OfflineError('HOST_FAILED'); return host(kind, opts); };
        const [ra] = await run(a, b, pairOf({ kind: 'bluetooth' }), { arrange: { radio: ar, radios: iphone } }, { arrange: { radio: br, radios: android } });
        expect([ra.linkKind, ra.fallbacks, bands]).toEqual(['wifi-direct', 0, [true, false]]);
      });
    });

    // Two hosts in turn: the one whose turn is over is not always the one that hosts the next.
    it('an attempt over on the phone that does not host the next is said to the one that does, and one told late is ignored', async () => {
      const [a, b] = await two();
      await record(a, shelf, 'ra');
      const air = memoryNearbyAir({ time, files: shelf });
      const [ar, br] = [air.radio('a'), air.radio('b')];
      // a hosts a hotspot for b, who joins none that comes up; then the pipe, which b always announces.
      ar.host = async () => { throw new OfflineError('HOST_FAILED'); };
      const pair = pairOf({ kind: 'bluetooth' });
      // The word comes twice: the second finds the session past its attempts, where it says nothing.
      const send = pair.a.send.bind(pair.a);
      let said = 0;
      pair.a.send = async (bytes) => {
        await send(bytes);
        const p = parseMessage(bytes);
        if (p.kind === 'message' && p.message.t === 'no-link') { said += 1; await send(bytes); }
      };
      const hosts = { directByName: false, band5: false, hotspot: true, joinHotspot: false };
      const joiner = { directByName: false, band5: false, hotspot: false, joinHotspot: true };
      const [ra, rb] = await run(a, b, pair, { arrange: { radio: ar, radios: hosts } }, { arrange: { radio: br, radios: joiner } });
      expect(said).toBe(1);
      expect([ra.ended, rb.ended, ra.linkKind]).toEqual([{ how: 'done' }, { how: 'done' }, 'bluetooth']);
      expect(rb.spent.linkUpMs).toBeLessThan(2_000);
    });

    // Carl's test, 2026-12-23: a newcomer's phone, looking for a teammate to finish its copy, met an iPhone, which gives
    // none, and the iPhone's person was asked to join a network for nothing.
    describe('a phone here only to finish its starting copy', () => {
      const android = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
      const iphone = { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };
      const looks = async (o: { gives: boolean; theirs?: typeof iphone; wanted?: boolean }) => {
        const [a, b] = await two();
        const air = memoryNearbyAir({ time, files: shelf });
        const [ar, br] = [air.radio('a'), air.radio('b')];
        const joins: string[] = [];
        for (const r of [ar, br]) {
          const join = r.join.bind(r);
          r.join = async (kind, details, ms) => { joins.push(kind); return join(kind, details, ms); };
        }
        const takeCopy = {
          languageId: LANG, org: null, names: async () => undefined, ...(o.wanted !== undefined ? { wanted: async () => o.wanted! } : {}),
          language: { holdsCopy: async () => false, adoptStartingCopy: async () => 'kept' as const, state: () => a.client.getState() }
        };
        const [ra, rb] = await run(a, b, pairOf({ kind: 'bluetooth' }),
          { files: undefined, takeCopy, arrange: { radio: ar, radios: android } },
          { ...(o.gives ? { copy: { language: b.client, org: null, names: async () => ({}) } } : {}), arrange: { radio: br, radios: o.theirs ?? iphone } });
        return { ra, rb, joins };
      };

      it('brings up no Wi-Fi with a teammate that gives no copy, and nobody is asked to join a network', async () => {
        const { ra, rb, joins } = await looks({ gives: false });
        expect([ra.ended, rb.ended, ra.linkKind, joins]).toEqual([{ how: 'done' }, { how: 'done' }, 'bluetooth', []]);
      });

      it('still brings it up with one that does', async () => {
        const { ra, joins } = await looks({ gives: true, theirs: { ...android, awdl: false, joinDirect: false } as typeof iphone });
        expect([ra.ended, ra.linkKind, joins]).toEqual([{ how: 'done' }, 'wifi-direct', ['wifi-direct']]);
      });
    });

    // 2026-12-21, two iPhones on a table: Apple's direct Wi-Fi never came up, and every session then went quiet on
    // Bluetooth until the phone that had hosted stalled at two minutes, its teammate's next message lost to a read the
    // attempt had left open.
    it('two iPhones whose direct Wi-Fi never comes up go on over Bluetooth at once, and no message is lost', async () => {
      const [a, b] = await two();
      await record(a, shelf, 'ra', 'u1', LONG);
      const off = { neverUp: ['awdl'] as ('awdl')[] };
      const air = memoryNearbyAir({ time, files: shelf });
      const radios = { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };
      const began = time.now();
      let ended = 0;
      const [ra, rb] = await run(a, b, pairOf({ kind: 'bluetooth' }), { arrange: { radio: air.radio('a', {}, off), radios } }, {
        arrange: { radio: air.radio('b', {}, off), radios }, onProgress: () => { ended = time.now(); }
      });
      expect([ra.ended, rb.ended]).toEqual([{ how: 'done' }, { how: 'done' }]);
      expect([ra.linkKind, ra.fallbacks, rb.fallbacks]).toEqual(['bluetooth', 1, 1]);
      expect(ra.files.waiting).toMatchObject({ mine: 1, theirs: 0 });
      // The attempt's 30 seconds and nothing after them: the stall clock's minute never runs.
      expect(ended - began).toBeLessThan(35_000);
    });

    it('two iPhones arrange awdl and move files over it (phase 5)', async () => {
      const [a, b] = await two();
      await record(a, shelf, 'ra');
      const air = memoryNearbyAir({ time, files: shelf });
      const radios = { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };
      const [ra, rb] = await run(a, b, pairOf({ kind: 'bluetooth' }), { arrange: { radio: air.radio('a'), radios } }, { arrange: { radio: air.radio('b'), radios } });
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(ra.linkKind).toBe('awdl');
      expect(b.files.here.size).toBe(1);
    });

    it('an iPhone joins an Android\'s Wi-Fi Direct group as a plain client, and falls back to its hotspot (phase 5)', async () => {
      const [a, b] = await two();
      await record(a, shelf, 'ra', 'u1', LONG);
      const air = memoryNearbyAir({ time, files: shelf });
      const iphone = { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };
      const android = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
      const [ra, rb] = await run(a, b, pairOf({ kind: 'bluetooth' }), { arrange: { radio: air.radio('a'), radios: iphone } }, { arrange: { radio: air.radio('b'), radios: android } });
      expect([ra.ended.how, rb.ended.how]).toEqual(['done', 'done']);
      expect(ra.linkKind).toBe('wifi-direct');
      expect(b.files.here.size).toBe(1);
      const [c, d] = await two();
      await record(c, shelf, 'rc', 'u1', LONG);
      const stuck = { neverUp: ['wifi-direct'] as ('wifi-direct' | 'hotspot')[] };
      const [rc] = await run(c, d, pairOf({ kind: 'bluetooth' }), { arrange: { radio: air.radio('c', {}, stuck), radios: iphone } }, { arrange: { radio: air.radio('d', {}, stuck), radios: android } });
      expect(rc.linkKind).toBe('hotspot');
    });

    it('hands on a newer generation once the other\'s arrange has come, and the receiver checks it', async () => {
      const [a, b] = await two();
      const sha = (x: Uint8Array) => fakeSigner('h').sha256(x);
      const key5 = new Uint8Array(32).fill(5);
      const key4 = sha(concatBytes(utf8Encode('lq-nearby-gen-v1'), key5));
      const kept: unknown[] = [];
      const ahead = { sessionGen: 4, mine: () => ({ gen: 5, key: base64urlEncode(key5), direct: true, certOrgSeq: 3 }), orgSeqHere: () => 3, keep: async () => undefined };
      const behind = { sessionGen: 4, mine: () => ({ gen: 4, key: base64urlEncode(key4), direct: true, certOrgSeq: 0 }), orgSeqHere: () => 0, keep: async (k: unknown) => { kept.push(k); } };
      const pair = pairOf({ kind: 'bluetooth' });
      const [, rb] = await run(a, b, pair, { generations: ahead }, { generations: behind });
      const said = typesOf(pair.sent.a.frames);
      expect(said.indexOf('discovery-key')).toBeGreaterThan(said.indexOf('arrange'));
      expect(rb.handedKey).toEqual({ gen: 5, key: base64urlEncode(key5) });
      expect(kept).toEqual([{ gen: 5, key: base64urlEncode(key5) }]);
      // A wrong key is refused, and ends nothing.
      const wrong = { ...ahead, mine: () => ({ ...ahead.mine(), key: base64urlEncode(new Uint8Array(32).fill(9)) }) };
      const [, again] = await run(a, b, pairOf({ kind: 'bluetooth' }), { generations: wrong }, { generations: behind });
      expect(again.handedKeyRefused).toBe(1);
      expect(again.ended.how).toBe('done');
    });

    it('hands on only a key the server gave, above the session\'s, from a phone that has seen what made it', () => {
      expect(mayHandOn({ gen: 5, direct: true, certOrgSeq: 3 }, 4, 3)).toBe(true);
      expect(mayHandOn({ gen: 5, direct: false, certOrgSeq: 3 }, 4, 3)).toBe(false);
      expect(mayHandOn({ gen: 4, direct: true, certOrgSeq: 3 }, 4, 3)).toBe(false);
      expect(mayHandOn({ gen: 5, direct: true, certOrgSeq: 3 }, 4, 2)).toBe(false);
    });
  });
});

describe('the opening', () => {
  const crypto = fakeSigner('vectors');
  const fromHex = (h: string) => new Uint8Array(Buffer.from(h, 'hex'));
  const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

  it('golden vectors for both sides', () => {
    const { kOpen, salt, nonceI, ek, ephI, nonceR, cipherText, ephR } = v.OPENING;
    const unused = new Uint8Array(32);
    // A crypto that draws the vector's values, so the bytes are the layout's alone. ML-KEM itself is proved in nearbyMlkem.test.ts.
    const drawing = (draws: Uint8Array[]): NearbyCrypto => ({
      ...crypto,
      randomBytes: () => draws.shift()!,
      x25519Pair: () => ({ secret: unused, public: fromHex(ephI) }),
      mlkem768: { ...crypto.mlkem768, pair: () => ({ secret: unused, public: fromHex(ek) }), encapsulate: () => ({ cipherText: fromHex(cipherText), sharedSecret: unused }) }
    });
    const made = makeOpeningI(drawing([fromHex(nonceI)]), fromHex(kOpen), fromHex(salt));
    expect([hex(fakeSha256(made.bytes)), hex(made.bytes.slice(-48))]).toEqual([v.OPENING.iSha256, v.OPENING.iTail]);
    expect(checkOpeningI(crypto, fromHex(kOpen), fromHex(salt), made.bytes)).toEqual({ nonce: fromHex(nonceI), eph: fromHex(ephI), ek: fromHex(ek), share: concatBytes(fromHex(ek), fromHex(ephI)) });
    // `r` with the key and nonce a QR code drew: only the coins are drawn.
    const reply = makeOpeningR(drawing([unused]), fromHex(kOpen), fromHex(salt), made.bytes, fromHex(ek), { nonce: fromHex(nonceR), eph: { secret: unused, public: fromHex(ephR) } });
    expect([hex(fakeSha256(reply.bytes)), hex(reply.bytes.slice(-48))]).toEqual([v.OPENING.rSha256, v.OPENING.rTail]);
    expect(checkOpeningR(crypto, fromHex(kOpen), fromHex(salt), made.bytes, reply.bytes)).toEqual({ nonce: fromHex(nonceR), eph: fromHex(ephR), cipherText: fromHex(cipherText), share: concatBytes(fromHex(cipherText), fromHex(ephR)) });
    // Bound to the salt, and to `i`'s whole opening.
    expect(checkOpeningI(crypto, fromHex(kOpen), new Uint8Array(6), made.bytes)).toBeNull();
    expect(checkOpeningR(crypto, fromHex(kOpen), fromHex(salt), reply.bytes, reply.bytes)).toBeNull();
    // `kOpen` from `kSess`, by Node's own HKDF and by the vector.
    const kSess = new Uint8Array(32).fill(3);
    expect(hex(openingKeyOf(crypto, kSess))).toBe(Buffer.from(hkdfSync('sha256', kSess, new Uint8Array(0), 'lq-nearby-open-x25519mlkem768-v1', 32)).toString('hex'));
    expect(hex(openingKeyOf(crypto, kSess))).toBe(v.OPENING.kOpenOf03);
    // The mask is what the contract says, worked out by Node.
    const mask = new Uint8Array(hkdfSync('sha256', fromHex(kOpen), new Uint8Array(0), openingMaskInfo('i', fromHex(salt), fromHex(nonceI)), 1216));
    expect(hex(made.bytes.slice(32, 32 + 1216))).toBe(hex(concatBytes(fromHex(ek), fromHex(ephI)).map((x, k) => x ^ mask[k]!)));
  });

  it('both sides derive the same keys, from Node\'s own X25519 and HKDF', () => {
    const iSide = fakeSigner('i-side');
    const rSide = fakeSigner('r-side');
    const kSess = new Uint8Array(32).fill(4);
    const kOpen = openingKeyOf(iSide, kSess);
    const oi = makeOpeningI(iSide, kOpen, SALT);
    const seenI = checkOpeningI(rSide, kOpen, SALT, oi.bytes)!;
    const or = makeOpeningR(rSide, kOpen, SALT, oi.bytes, seenI.ek);
    const seenR = checkOpeningR(iSide, kOpen, SALT, oi.bytes, or.bytes)!;
    const ki = sessionKeysOfI(iSide, kSess, oi, seenR)!;
    const kr = sessionKeysOfR(rSide, kSess, or, seenI)!;
    expect(ki).toEqual(kr);
    const ss = concatBytes(or.kemShared, iSide.x25519(oi.secret, or.eph));
    const th = iSide.sha256(concatBytes(utf8Encode('lq-nearby-th-x25519mlkem768-v1\n'), oi.share, or.share, oi.nonce, or.nonce));
    const okm = new Uint8Array(hkdfSync('sha256', concatBytes(ss, kSess), th, 'lq-nearby-keys-x25519mlkem768-v1', 128));
    expect(ki.th).toBe(hex(th));
    expect(ki.first.iToR).toEqual(okm.slice(0, 32));
    expect(ki.wifi.rToI).toEqual(okm.slice(96, 128));
    // A responder whose ML-KEM-768 refuses the key makes no reply at all.
    const bad = seenI.ek.slice();
    bad.fill(0xff, 0, 2);
    expect(() => makeOpeningR(rSide, kOpen, SALT, oi.bytes, bad)).toThrow();
  });

  it('each Wi-Fi attempt has keys of its own, the golden vector\'s', () => {
    // Why: an abandoned attempt's sealed goodbye would otherwise reuse nonces with the winning
    // attempt under the same key, and AES-GCM with a repeated nonce gives the key stream away.
    const { wifi, attempts } = v.ATTEMPT_KEYS;
    const base = { iToR: fromHex(wifi.iToR), rToI: fromHex(wifi.rToI) };
    for (const a of attempts) {
      const k = attemptKeysOf(crypto, base, a.attempt);
      expect([hex(k.iToR), hex(k.rToI)]).toEqual([a.iToR, a.rToI]);
      const node = new Uint8Array(hkdfSync('sha256', concatBytes(base.iToR, base.rToI), new Uint8Array(0), `lq-nearby-attempt-v1\n${a.attempt}`, 64));
      expect(concatBytes(k.iToR, k.rToI)).toEqual(node);
    }
    const seen = new Set<string>();
    for (let n = 0; n < 8; n++) {
      const k = attemptKeysOf(crypto, base, n);
      for (const key of [k.iToR, k.rToI, base.iToR, base.rToI]) seen.add(hex(key));
    }
    expect(seen.size).toBe(8 * 2 + 2);
  });

  it('refuses an all-zero X25519 shared secret, whatever ML-KEM gave', () => {
    const iSide = fakeSigner('z-i');
    const rSide = fakeSigner('z-r');
    const kOpen = openingKeyOf(iSide, keys.kSess);
    const oi = makeOpeningI(iSide, kOpen, SALT);
    const seenI = checkOpeningI(rSide, kOpen, SALT, oi.bytes)!;
    const or = makeOpeningR(rSide, kOpen, SALT, oi.bytes, seenI.ek);
    expect(sessionKeysOfR(rSide, keys.kSess, or, seenI)).not.toBeNull();
    expect(sessionKeysOfR(rSide, keys.kSess, or, { ...seenI, eph: new Uint8Array(32) })).toBeNull();
    expect(sessionKeysOfR({ ...rSide, x25519: () => new Uint8Array(32) }, keys.kSess, or, seenI)).toBeNull();
  });
});

describe('the memory link holds a phone\'s order rules', () => {
  const time = newTime();
  it('no frame before secure, no opening after it, secure once, and a wrong key closes the link', async () => {
    const pair = memoryNearbyPair({ time });
    await expect(pair.a.send(new Uint8Array(1))).rejects.toThrow(/secure first/);
    await pair.a.secure({ send: new Uint8Array(32).fill(1), receive: new Uint8Array(32).fill(2) });
    await expect(pair.a.secure({ send: new Uint8Array(32), receive: new Uint8Array(32) })).rejects.toThrow(/once/);
    await expect(pair.a.sendOpening(new Uint8Array(1))).rejects.toThrow(/before secure/);
    await pair.b.secure({ send: new Uint8Array(32).fill(2), receive: new Uint8Array(32).fill(9) });
    await pair.a.send(new Uint8Array([1]));
    await expect(pair.b.receive()).rejects.toThrow(/failed tag/);
    await expect(pair.a.send(new Uint8Array([1]))).rejects.toThrow(/dropped/);
  });
});

async function signedList(list: RevocationList) {
  const text = revocationText(list);
  return { text, kid: list.kid, sig: await fakeSigner('worker:k1').sign(nearbyBytes('revoked', text)) };
}

function raw(text: string): Uint8Array {
  return utf8Encode(text);
}

/** Changes what one end sends, message by message, as a hostile phone would. */
function rewrite(link: NearbyLink, change: (m: Message) => Message | Uint8Array | null): void {
  const send = link.send.bind(link);
  link.send = async (bytes) => {
    const parsed = parseMessage(bytes);
    if (parsed.kind !== 'message') return send(bytes);
    const out = change(parsed.message);
    if (out === null) return;
    return send(out instanceof Uint8Array ? out : encodeMessage(out));
  };
}
