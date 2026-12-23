import { canonicalJson, docHeadOf, type ContentFile, type LanguageState, type LibraryDoc, type OrgState } from '@langquest-next/core';
import { bytesToHex, utf8Encode } from '@langquest-next/core/nearby';
import {
  docsLackingOf, docsLackingSince, LibraryDocsSender, libraryFilesNamed, parseDocSizes, takeDocSizes, takeLibraryDocs,
  type ContentIncludes, type CopyAsker, type DocOffer, type NearbyDocs, type NearbyLibrary, type NearbySizes
} from '../src/nearbyCopy';
import { DOC_SIZES_ABILITY, type NearbySessionReport } from '../src/nearbySessionTypes';
import { encodeMessage, parseMessage, type Message } from '../src/nearbyWire';
import { FakeServer } from '../src/testing/fakeServer';
import { fakeSha256, memoryNearbyAir, memoryNearbyPair, type MemoryFiles } from '../src/testing/memoryNearbyLink';
import { STORES, teammate, type Teammate } from './nearbyFixtures';
import { newTime, roomFacts, roomFor, sessionFor, settled, testPhone, turn, unit } from './nearbyKit';

/**
 * A person's choice of what downloads, between two phones (docs/offline-content-plan.md section 6). Why: a person
 * who left a publisher's guides out of their downloads should not be sent their text by every teammate they meet,
 * and "Download from Sam's phone" must still be able to list those guides with what Sam's phone has of them. So a
 * phone does not ask for what its choice leaves out, and asks instead, of a phone that says `doc-sizes`, how large
 * each document is and what of its files that phone holds. An older phone is never asked.
 */

const h = (doc: unknown) => bytesToHex(fakeSha256(utf8Encode(canonicalJson(doc))));
const H = (c: string) => c.repeat(64);
const reg = <V>(value: V) => ({ value, hlc: '001800000000000:000000:dA', eventId: 'e' });
const numbering = { format: 'versification@1', code: 'eng', name: 'English', maxVerses: { MRK: [45] }, mappedVerses: {} };
const stepAudio = { hash: H('a'), format: 'mp3', bytes: 500_000 };
const wordAudio = { hash: H('b'), format: 'mp3', bytes: 200_000 };
const guideOne = {
  format: 'study@2', title: 'One', links: [], steps: [{ id: 's1', title: 'Hear', text: 'Listen.', audio: stepAudio }], resources: [],
  terms: [{ id: 't1', term: 'grace', body: 'Kindness not earned.', audio: wordAudio }], deps: []
};
const guideTwo = { format: 'study@2', title: 'Two', links: [], steps: [{ id: 's1', title: 'Hear', text: 'Listen again.' }], resources: [], terms: [], deps: [] };
const collection = {
  format: 'collection@1', title: 'Guides', description: '', versification: h(numbering),
  entries: [{ ref: 'MRK 1:1-8', title: 'One', doc: h(guideOne) }, { ref: 'MRK 1:9-15', title: 'Two', doc: h(guideTwo) }],
  deps: [h(numbering), h(guideOne), h(guideTwo)].sort()
};
const words = { format: 'material@1', kind: 'key_terms', title: 'Words', source: 'example.org', deps: [] };
const ALL = [numbering, guideOne, guideTwo, collection, words];

const item = (docHash: string) => ({
  kind: reg('material'), name: reg('Item'), description: reg(''), copiedFrom: reg(null), versions: { [docHash]: { docHash, hlc: 'x', eventId: 'e', actorId: 'a' } },
  sharing: reg({ shared: false, subscribable: false }), archived: reg(false), subscription: reg(null), pinned: reg(null)
});
const orgState = {
  library: { guides: item(h(collection)), words: item(h(words)) }, recommendations: { guides: reg(true), words: reg(true) }, members: {}, roles: {}, languages: {}
} as unknown as OrgState;
const language = () => ({ template: null, templateHistory: {}, flow: null, passageLinks: {}, languageReferences: {}, checkHelps: {} }) as unknown as LanguageState;

/** A phone's documents in memory. */
function shelfOf(held: readonly unknown[], more: Partial<NearbyLibrary> = {}) {
  const docs = new Map<string, LibraryDoc>(held.map((d) => [h(d), d as LibraryDoc]));
  const kept: string[] = [];
  const port: NearbyDocs = {
    head: async (x) => { const d = docs.get(x); return d ? docHeadOf(d) : null; },
    text: async (x) => (docs.has(x) ? canonicalJson(docs.get(x)) : null),
    keep: async (x, text) => { docs.set(x, JSON.parse(text) as LibraryDoc); kept.push(x); return true; }
  };
  const library: NearbyLibrary = { org: () => orgState, language, docs: port, ...more };
  return { docs, kept, port, library };
}

function askerTo(sender: LibraryDocsSender) {
  const asks: Omit<Extract<Message, { t: 'copy-ask' }>, 't'>[] = [];
  const asker: CopyAsker = async (ask) => {
    asks.push(ask);
    const got = await sender.answer({ t: 'copy-ask', ...ask });
    return typeof got === 'string' ? { t: 'copy-no', reason: got } : { t: 'copy-part', ...got };
  };
  return { asker, asks };
}

const noGuides: ContentIncludes = (type) => type !== 'guides' && type !== 'videos';
/** A phone that holds only the first guide's step recording. */
const holdsStep = (file: ContentFile) => file.hash === H('a');

/** What a phone keeps of teammates' answers. */
function sizesOf(o: { holds?: (file: ContentFile) => boolean; wanted?: (key: string, heads: readonly string[]) => readonly string[] } = {}) {
  const noted: { key: string; head: string; docs: readonly DocOffer[] }[] = [];
  const askedFor: { key: string; heads: readonly string[] }[] = [];
  const sizes: NearbySizes = {
    holds: o.holds ?? (() => false),
    wanted: async (key, heads) => { askedFor.push({ key, heads }); return o.wanted ? o.wanted(key, heads) : heads; },
    note: async (key, head, docs) => { noted.push({ key, head, docs }); }
  };
  return { sizes, noted, askedFor };
}

describe('a phone does not ask a teammate for what its choice leaves out', () => {
  it('takes an excluded item\'s head and its numbering, and none of the guides below it', async () => {
    const here = shelfOf([], { includes: async () => noGuides });
    const { asker, asks } = askerTo(LibraryDocsSender.of(shelfOf(ALL).library));
    const got = await takeLibraryDocs(asker, here.library, { sha256: fakeSha256 }, { held: true });
    expect(here.kept.sort()).toEqual([h(collection), h(numbering), h(words)].sort());
    expect(got).toMatchObject({ kept: 3, refused: 0, missing: 0 });
    expect(asks.some((a) => a.hash === h(guideOne) || a.hash === h(guideTwo))).toBe(false);
  });

  it('takes everything when the choice includes it, when it has no say, and when it cannot be read', async () => {
    for (const includes of [async () => (() => true) as ContentIncludes, async () => null, async () => { throw new Error('storage'); }, undefined]) {
      const here = shelfOf([], includes ? { includes } : {});
      const { asker } = askerTo(LibraryDocsSender.of(shelfOf(ALL).library));
      await takeLibraryDocs(asker, here.library, { sha256: fakeSha256 }, { held: true });
      expect(here.kept).toHaveLength(ALL.length);
    }
  });

  it('does not count them as lacking, so a session that left them out is finished', async () => {
    const held = [collection, numbering, words];
    expect(await docsLackingOf(shelfOf(held).library)).toEqual([h(guideOne), h(guideTwo)].sort());
    expect(await docsLackingOf(shelfOf(held, { includes: async () => noGuides }).library)).toEqual([]);
  });
});

describe('a teammate says how large an item\'s documents are, and what it holds of their files', () => {
  it('answers each document below the head with its size by type and the files here, and not the numbering', async () => {
    const there = shelfOf(ALL, { sizes: sizesOf({ holds: holdsStep }).sizes });
    const got = await LibraryDocsSender.of(there.library).answer({ t: 'copy-ask', part: 'sizes', hash: h(collection) });
    if (typeof got === 'string') throw new Error(got);
    expect(got).toMatchObject({ part: 'sizes', next: null });
    const offers = parseDocSizes(got.body)!;
    expect(offers.map((o) => o.hash)).toEqual([h(guideOne), h(guideTwo)].sort());
    const one = offers.find((o) => o.hash === h(guideOne))!;
    expect(one.size).toEqual({
      v: 1, type: 'guides', text: utf8Encode(canonicalJson(guideOne)).length, files: [{ type: 'guides', bytes: 700_000, files: 2, unsized: 0 }]
    });
    // Of the two recordings it names, this phone holds the step's.
    expect(one.here).toEqual([{ type: 'guides', bytes: 500_000, files: 1, unsized: 0 }]);
    expect(offers.find((o) => o.hash === h(guideTwo))!).toMatchObject({ size: { files: [] }, here: [] });
  });

  it('leaves out a document it does not hold, and answers nothing for a head off its list or with no sizes of its own', async () => {
    const short = shelfOf([collection, numbering, guideTwo, words], { sizes: sizesOf().sizes });
    const got = await LibraryDocsSender.of(short.library).answer({ t: 'copy-ask', part: 'sizes', hash: h(collection) });
    if (typeof got === 'string') throw new Error(got);
    expect(parseDocSizes(got.body)!.map((o) => o.hash)).toEqual([h(guideTwo)]);
    expect(await LibraryDocsSender.of(short.library).answer({ t: 'copy-ask', part: 'sizes', hash: H('9') })).toBe('not-allowed');
    expect(await LibraryDocsSender.of(short.library).answer({ t: 'copy-ask', part: 'sizes' })).toBe('not-allowed');
    expect(await LibraryDocsSender.of(shelfOf(ALL).library).answer({ t: 'copy-ask', part: 'sizes', hash: h(collection) })).toBe('not-allowed');
  });

  it('reads an answer only as a list of documents with sizes this build knows, each once', () => {
    const size = { v: 1, type: 'guides', text: 10, files: [] };
    expect(parseDocSizes(JSON.stringify([[H('1'), size, []]]))).toEqual([{ hash: H('1'), size, here: [] }]);
    for (const bad of ['{', '{}', JSON.stringify([[H('1'), size]]), JSON.stringify([['short', size, []]]), JSON.stringify([[H('1'), { ...size, v: 2 }, []]]),
      JSON.stringify([[H('1'), size, [{ type: 'guides', bytes: -1, files: 1, unsized: 0 }]]]), JSON.stringify([[H('1'), size, []], [H('1'), size, []]])]) {
      expect(parseDocSizes(bad)).toBeNull();
    }
  });
});

describe('a phone asks for the sizes of what it lacks', () => {
  it('asks once for each head with a document below it that is not here, and keeps the answer', async () => {
    const mine = sizesOf();
    const here = shelfOf([collection, numbering, words], { includes: async () => noGuides, sizes: mine.sizes });
    const { asker, asks } = askerTo(LibraryDocsSender.of(shelfOf(ALL, { sizes: sizesOf({ holds: holdsStep }).sizes }).library));
    expect(await takeDocSizes(asker, here.library, 'sam-key')).toBe(1);
    expect(asks).toEqual([{ part: 'sizes', hash: h(collection) }]);
    expect(mine.askedFor).toEqual([{ key: 'sam-key', heads: [h(collection)] }]);
    expect(mine.noted).toHaveLength(1);
    expect(mine.noted[0]).toMatchObject({ key: 'sam-key', head: h(collection) });
    expect(mine.noted[0]!.docs.map((d) => d.hash)).toEqual([h(guideOne), h(guideTwo)].sort());
  });

  it('asks nothing when every document is here, when the phone wants none now, or when it keeps no answers', async () => {
    const sender = () => askerTo(LibraryDocsSender.of(shelfOf(ALL, { sizes: sizesOf().sizes }).library));
    const whole = sender();
    expect(await takeDocSizes(whole.asker, shelfOf(ALL, { sizes: sizesOf().sizes }).library, 'k')).toBe(0);
    const notNow = sender();
    expect(await takeDocSizes(notNow.asker, shelfOf([collection, numbering], { sizes: sizesOf({ wanted: () => [] }).sizes }).library, 'k')).toBe(0);
    const none = sender();
    expect(await takeDocSizes(none.asker, shelfOf([collection, numbering]).library, 'k')).toBe(0);
    expect([...whole.asks, ...notNow.asks, ...none.asks]).toEqual([]);
  });

  it('a teammate that will not answer costs that item, and one whose answer does not read is asked nothing more', async () => {
    const mine = sizesOf();
    const here = shelfOf([collection, numbering], { sizes: mine.sizes });
    const refuses: CopyAsker = async () => ({ t: 'copy-no', reason: 'not-here' });
    expect(await takeDocSizes(refuses, here.library, 'k')).toBe(0);
    const garbled: CopyAsker = async () => ({ t: 'copy-part', part: 'sizes', body: '[["nope"]]', next: null });
    expect(await takeDocSizes(garbled, here.library, 'k')).toBe(0);
    expect(mine.noted).toEqual([]);
  });
});

describe('the documents a phone lacks, and those a change of choice asked for', () => {
  const held = [numbering, collection, words];

  it('names what the choice before left out and this one includes, apart from what was lacking already', async () => {
    const all = shelfOf([numbering, collection], { includes: async () => () => true }).library;
    expect(await docsLackingSince(all, noGuides)).toEqual({ lacking: [h(guideOne), h(guideTwo), h(words)].sort(), added: [h(guideOne), h(guideTwo)].sort() });
  });

  it('adds nothing where the choice did not grow, where a phone has no say, and what a phone holds already', async () => {
    expect((await docsLackingSince(shelfOf(held, { includes: async () => () => true }).library, () => true)).added).toEqual([]);
    expect((await docsLackingSince(shelfOf(held).library, null)).added).toEqual([]);
    expect(await docsLackingSince(shelfOf(ALL, { includes: async () => () => true }).library, noGuides)).toEqual({ lacking: [], added: [] });
    expect(await docsLackingSince(shelfOf(held, { includes: async () => noGuides }).library, () => true)).toEqual({ lacking: [], added: [] });
  });
});

describe.each(STORES)('two phones in a session, on the %s store', (_name, make) => {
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

  const typesOf = (frames: readonly Uint8Array[]) => frames.map((f) => { const p = parseMessage(f); return p.kind === 'message' ? p.message : null; });

  async function meet(o: { kind?: 'wifi-direct' | 'bluetooth'; older?: boolean } = {}) {
    const a = await testPhone(server, make(), ana, shelf);
    const b = await testPhone(server, make(), sam, shelf);
    const mine = sizesOf();
    const da = shelfOf([], { includes: async () => noGuides, sizes: mine.sizes });
    const db = shelfOf(ALL, { sizes: sizesOf({ holds: holdsStep }).sizes });
    const pair = memoryNearbyPair({ time, files: shelf, kind: o.kind ?? 'wifi-direct' });
    if (o.older) {
      // Sam's phone is on a build from before `doc-sizes`: its Hello does not name it.
      const send = pair.b.send.bind(pair.b);
      pair.b.send = async (bytes) => {
        const p = parseMessage(bytes);
        return send(p.kind === 'message' && p.message.t === 'hello' ? encodeMessage({ ...p.message, can: p.message.can.filter((c) => c !== DOC_SIZES_ABILITY) }) : bytes);
      };
    }
    const [ra, rb] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(a, 'i', pair.a, time, { library: da.library }).run(), sessionFor(b, 'r', pair.b, time, { library: db.library }).run());
    return { ra, rb, da, mine, pair };
  }

  it('over a link that moves files, the phone that left guides out takes none of them and learns their sizes', async () => {
    const { ra, rb, da, mine, pair } = await meet();
    expect([ra.ended, rb.ended]).toEqual([{ how: 'done' }, { how: 'done' }]);
    expect(da.kept.sort()).toEqual([h(collection), h(numbering), h(words)].sort());
    expect(ra.sizesAsked).toBe(1);
    expect(mine.noted).toHaveLength(1);
    expect(mine.noted[0]!.docs.find((d) => d.hash === h(guideOne))!.here).toEqual([{ type: 'guides', bytes: 500_000, files: 1, unsized: 0 }]);
    const hello = typesOf(pair.sent.a.frames).find((m) => m?.t === 'hello');
    expect(hello?.t === 'hello' && hello.can.includes(DOC_SIZES_ABILITY)).toBe(true);
    // The pair is finished: what was left out is not lacking.
    expect(ra.docsAgain).toBeFalsy();
  });

  it('an older phone is never asked a part it does not know', async () => {
    const { ra, rb, mine, pair } = await meet({ older: true });
    expect([ra.ended, rb.ended]).toEqual([{ how: 'done' }, { how: 'done' }]);
    expect(typesOf(pair.sent.a.frames).some((m) => m?.t === 'copy-ask' && m.part === 'sizes')).toBe(false);
    expect(ra.sizesAsked).toBeUndefined();
    expect(mine.noted).toEqual([]);
  });

  it('over the Bluetooth pipe no sizes are asked for: they wait for a link that moves files', async () => {
    const { ra, mine, pair } = await meet({ kind: 'bluetooth' });
    expect(ra.ended).toEqual({ how: 'done' });
    expect(typesOf(pair.sent.a.frames).some((m) => m?.t === 'copy-ask' && m.part === 'sizes')).toBe(false);
    expect(mine.noted).toEqual([]);
  });
});

// docs/offline-content-plan.md section 8: the organization's shared key words' recordings pass between phones as
// library files. No document names them, so each phone lists those its own copy of the organization names.
describe('the organization\'s shared key words\' recordings are among the files phones pass', () => {
  const said = (blobHash: string, format: string) => ({ language: reg('eng'), term: reg('vow'), gloss: reg(''), archived: reg(false), recording: reg({ blobHash, format, durationMs: 900 }) });
  it('names each recording a shared word has now as a key word\'s audio, never one taken off or of another format', async () => {
    const withWords = { ...orgState, sharedKeyTerms: { terms: { a: said(H('c'), 'm4a'), b: said('', 'm4a'), c: said(H('d'), 'apk'), d: said(H('e'), 'wav') }, links: {}, notes: {} } } as unknown as OrgState;
    const { library } = shelfOf(ALL, { org: () => withWords });
    const { files } = await libraryFilesNamed(library);
    expect(files.get(H('c'))).toEqual({ hash: H('c'), format: 'm4a', kind: 'words' });
    expect(files.get(H('e'))).toEqual({ hash: H('e'), format: 'wav', kind: 'words' });
    expect(files.has(H('d'))).toBe(false);
    expect(files.has('')).toBe(false);
    // An organization with no shared words names none.
    expect([...(await libraryFilesNamed(shelfOf(ALL).library)).files.values()].some((f) => f.kind === 'words' && f.format === 'wav')).toBe(false);
  });
});

// Carl, 2026-12-22, two iPhones offline with Share nearby on: he switched a type on in a kept book's "What it includes",
// and nothing came, though the other phone had it. The two were up to date, and text a phone lacks was no reason to meet.
describe.each(STORES)('a type switched on after two phones finished, on the %s store', (_name, make) => {
  const server = new FakeServer();
  let shelf: MemoryFiles;
  let time: ReturnType<typeof newTime>;
  let ana: Teammate;
  let sam: Teammate;

  beforeEach(async () => {
    shelf = new Map();
    time = newTime();
    ana = await teammate('ana');
    sam = await teammate('sam');
  });

  const WIFI = { radios: () => ({ directByName: true, band5: false, hotspot: false, joinHotspot: false }), idleLimitMs: 1e9, waitLimitMs: 1e9 };

  async function finished(theirs: readonly unknown[]) {
    const air = memoryNearbyAir({ time, files: shelf });
    const pa = await testPhone(server, make(), ana, shelf);
    const pb = await testPhone(server, make(), sam, shelf);
    const choice = { now: noGuides };
    const da = shelfOf([], { includes: async () => choice.now });
    const db = shelfOf(theirs);
    // What Sam's phone said it holds of what Ana's left out (`doc-sizes`), as the app keeps it.
    const said = new Set([h(guideOne), h(guideTwo)]);
    const docsWanted = async () => {
      const lacking = (await docsLackingOf(da.library)).filter((x) => said.has(x));
      return (key: string) => (key === sam.key ? lacking : []);
    };
    const a = roomFor(pa, air, time, { arrange: true, room: { ...WIFI, facts: { ...roomFacts(pa), docsWanted } }, session: { library: { ...da.library, wantsText: async (key) => (await docsWanted())(key).length > 0 } } });
    const b = roomFor(pb, air, time, { arrange: true, room: WIFI, session: { library: db.library } });
    for (const r of [a, b]) await r.room.start(time.now());
    const links = () => a.events.flatMap((e) => (e.t === 'ended' ? [e.report.linkKind] : []));
    // Both have work, so each knows the other's install key from it.
    await unit(pa, 'a1');
    await unit(pb, 's1');
    const go = async (n: number) => { for (let i = 0; i < n; i++) await turn(air, time, [a, b]); };
    await go(60);
    expect(air.pipes.length).toBe(1);
    expect(da.docs.has(h(guideOne))).toBe(false);
    return { air, da, go, links, stop: async () => { for (const r of [a, b]) await r.room.stop(); }, turnOn: () => { choice.now = () => true; } };
  }

  it('its text, which the teammate said its phone holds, makes them meet, and comes', async () => {
    const { air, da, go, links, stop, turnOn } = await finished(ALL);
    const before = links().length;
    turnOn();
    await go(30);
    expect(air.pipes.length).toBe(2);
    expect([h(guideOne), h(guideTwo)].every((x) => da.docs.has(x))).toBe(true);
    // A publisher's guides are tens of MB, which Bluetooth would take a day over: the text alone brings Wi-Fi up.
    expect(links().slice(before)).toEqual(['wifi-direct']);
    // Nothing more is lacking: up to date again.
    await go(30);
    expect(air.pipes.length).toBe(2);
    await stop();
  });

  it('text the teammate no longer holds meets them once, not again and again', async () => {
    const { air, da, go, stop, turnOn } = await finished([numbering, collection, words]);
    turnOn();
    await go(120);
    expect(air.pipes.length).toBe(2);
    expect(da.docs.has(h(guideOne))).toBe(false);
    await stop();
  });
});
