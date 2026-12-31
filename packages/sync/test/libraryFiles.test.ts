import { canonicalJson, type LanguageState, type LibraryDoc, type OrgState } from '@langquest-next/core';
import { bytesToHex, nearbyDocHeadOf, utf8Encode, type WantedFile } from '@langquest-next/core/nearby';
import type { NearbyDocs, NearbyLibrary } from '../src/nearbyCopy';
import { nearbyLibraryKeyOf } from '../src/nearbyKeep';
import { FILES_AFTER_DOCS_ABILITY, LIB_HELD_SIZES_ABILITY, LIBRARY_FILES_ABILITY, LIBRARY_LIST_ABILITY, type NearbySessionReport } from '../src/nearbySessionTypes';
import { encodeMessage, parseMessage } from '../src/nearbyWire';
import { FakeServer } from '../src/testing/fakeServer';
import { fakeSha256, memoryNearbyAir, memoryNearbyPair, type MemoryFiles } from '../src/testing/memoryNearbyLink';
import { STORES, teammate, type Teammate } from './nearbyFixtures';
import { LONG, newTime, record, sessionFor, settled, testPhone, type TestPhone } from './nearbyKit';

/**
 * A team's library files between teammates' phones in step 7 (docs/nearby-sync-plan.md 5.12,
 * 2026-11-24). Why: a phone that joined offline, or one that never opened a guide online, should
 * show the guide's pictures and play its audio as its teammate's does. Each phone says which it
 * holds, so nothing is asked in vain; they come after needed and review recordings and before
 * backups; they land unmarked; and a document that names a recording never makes a phone pass that
 * recording on.
 */

const h = (doc: unknown) => bytesToHex(fakeSha256(utf8Encode(canonicalJson(doc))));
const reg = <V>(value: V) => ({ value, hlc: '001800000000000:000000:dA', eventId: 'e' });
const bytesOf = (name: string) => new TextEncoder().encode(`picture ${name}`);
const fileHash = (name: string) => bytesToHex(fakeSha256(bytesOf(name)));

/** A team's guide with a picture and step audio, linked to a passage. */
function guideNaming(...hashes: string[]) {
  return {
    format: 'study@2', title: 'Clean water', links: [], deps: [], resources: [],
    steps: hashes.map((x, i) => ({ id: `s${i}`, title: 'Listen', text: 'Water.', audio: { hash: x, format: 'm4a' } })), terms: []
  };
}
const item = (docHash: string) => ({
  kind: reg('material'), name: reg('Guide'), description: reg(''), copiedFrom: reg(null), versions: { [docHash]: { docHash, hlc: 'x', eventId: 'e', actorId: 'a' } },
  sharing: reg({ shared: false, subscribable: false }), archived: reg(false), subscription: reg(null), pinned: reg(null)
});

/** The language's documents, the same on both phones: each linked to a passage. */
function libraryOf(...linked: unknown[]): NearbyLibrary {
  const byHash = new Map(linked.map((d) => [h(d), d]));
  const org = { library: Object.fromEntries(linked.map((d, i) => [`item${i}`, item(h(d))])), recommendations: {}, members: {}, roles: {}, languages: {} } as unknown as OrgState;
  const language = {
    template: null, templateHistory: {}, flow: null, passageLinks: { u1: Object.fromEntries(linked.map((_d, i) => [`item${i}`, reg(true)])) }, languageReferences: {}, checkHelps: {}
  } as unknown as LanguageState;
  const docs: NearbyDocs = {
    head: async (x) => (byHash.has(x) ? nearbyDocHeadOf(byHash.get(x) as LibraryDoc) : null),
    text: async (x) => (byHash.has(x) ? canonicalJson(byHash.get(x)) : null),
    keep: async () => true
  };
  return { org: () => org, language: () => language, docs };
}

/**
 * The organization's library of these guides, linked to no passage, so they come after the files as a book's guides do,
 * on a phone that holds only some of them and keeps what a teammate gives.
 */
function libraryHolding(held: readonly unknown[], ...offered: unknown[]): NearbyLibrary {
  const linked = libraryOf(...offered);
  const whole: NearbyLibrary = { ...linked, language: () => ({ ...linked.language(), passageLinks: {} }) as unknown as LanguageState };
  const here = new Set(held.map(h));
  return {
    ...whole,
    docs: {
      head: async (x) => (here.has(x) ? whole.docs.head(x) : null),
      text: async (x) => (here.has(x) ? whole.docs.text(x) : null),
      keep: async (x) => { here.add(x); return true; }
    }
  };
}

/** FIA's guide: its step audio and picture named only by address. */
function fiaGuide(...urls: string[]) {
  return {
    format: 'study@1', title: 'FIA', pattern: 'FIA', about: '', source: 'fia.bible', language: 'eng', ref: 'MRK 1:1-8', versification: 'ab'.repeat(32), deps: ['ab'.repeat(32)],
    steps: urls.map((url, i) => ({ id: `s${i}`, title: 'Listen', text: 'Water.', audio: { url } })), resources: [], terms: []
  };
}

/** A phone's study folder: files kept by address, on its shelf at `<phone>/study:<address>`. */
function withStudyFolder(p: TestPhone, shelf: MemoryFiles, study: Set<string>) {
  const at = (url: string) => `${p.who.deviceId}/study:${url}`;
  const landed = p.files.landed.bind(p.files);
  p.files.landed = async (file, stagingUri, size) => {
    if (file.group !== 'link') return landed(file, stagingUri, size);
    shelf.set(at(file.url!), shelf.get(stagingUri)!);
    shelf.delete(stagingUri);
    study.add(file.url!);
  };
  p.files.reference!.links = {
    held: async (urls) => urls.filter((u) => study.has(u)),
    lacking: async (urls) => urls.filter((u) => !study.has(u)),
    serve: async (url) => (study.has(url) ? { uri: at(url), size: shelf.get(at(url))!.length } : null)
  };
}

/** A phone's library files beside its test files: here when on its shelf, never one of its recordings. */
function withLibraryFiles(p: TestPhone, shelf: MemoryFiles, recordings: Set<string>) {
  const at = (hash: string) => `${p.who.deviceId}/${hash}`;
  // As the language's file moves do: a file no recording of this language names is not served as one.
  const serveFile = p.files.serveFile.bind(p.files);
  const named = (hash: string) => Object.values((p.client.getState() as LanguageState).recordings).some((r) => r.cards.some((c) => c.hash === hash));
  p.files.serveFile = async (f) => (named(f.hash) ? serveFile(f) : { no: 'not-referenced' });
  p.files.reference = {
    held: async (hashes) => hashes.filter((x) => p.files.here.has(x) && shelf.has(at(x)) && !recordings.has(x)),
    lacking: (files) => files.filter((f) => !p.files.here.has(f.hash)),
    serve: async (f) => (p.files.here.has(f.hash) && shelf.has(at(f.hash)) && !recordings.has(f.hash) ? { uri: at(f.hash), size: shelf.get(at(f.hash))!.length } : null)
  };
}

describe.each(STORES)('library files between two members, on the %s store', (_name, make) => {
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

  const helloOf = (frames: readonly Uint8Array[]) => frames.map((f) => parseMessage(f)).find((p) => p.kind === 'message' && p.message.t === 'hello');

  it('a phone that lacks a guide\'s files takes them from one that holds them, before backups, and not as recordings', async () => {
    const a = await testPhone(server, make(), ana, shelf);
    const b = await testPhone(server, make(), sam, shelf);
    const backup = await record(a, shelf, 'r1');
    const pictures = ['one', 'two'].map((n) => { const x = fileHash(n); shelf.set(`${ana.deviceId}/${x}`, bytesOf(n)); a.files.here.add(x); return x; });
    const guide = guideNaming(...pictures);
    withLibraryFiles(a, shelf, new Set());
    withLibraryFiles(b, shelf, new Set());
    const pair = memoryNearbyPair({ time, files: shelf, kind: 'wifi-direct' });
    const [ra, rb] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(a, 'i', pair.a, time, { library: libraryOf(guide) }).run(),
      sessionFor(b, 'r', pair.b, time, { library: libraryOf(guide) }).run());
    expect(ra.ended).toEqual({ how: 'done' });
    expect(rb.ended).toEqual({ how: 'done' });
    for (const x of pictures) expect(shelf.get(`${sam.deviceId}/${x}`)).toBeDefined();
    // Small files first (Carl, 2026-11-24): the guide's, then the teammate's backup.
    const asked = pair.sent.b.frames.map((f) => parseMessage(f)).flatMap((p) => (p.kind === 'message' && p.message.t === 'file-ask' ? [p.message.hash] : []));
    expect(asked).toEqual([...[...pictures].sort(), backup]);
    expect(rb.libraryFiles).toEqual({ held: 0, theirs: 2, got: 2, served: 0, short: 0 });
    expect(ra.libraryFiles).toEqual({ held: 2, theirs: 0, got: 0, served: 2, short: 0 });
    // The guide's are not counted as recordings: only the backup is one. Nothing was asked in vain.
    expect(rb.files.got).toBe(1);
    expect(ra.files.toldNo).toBe(0);
    for (const hello of [helloOf(pair.sent.a.frames), helloOf(pair.sent.b.frames)]) {
      expect(hello?.kind === 'message' && hello.message.t === 'hello' && hello.message.can.includes(LIBRARY_FILES_ABILITY)).toBe(true);
    }
  });

  // The 2026-11-24 review (item 22): a library file never makes room, and the person is told how many waited for it.
  it('a library file that finds no room waits, the rest go on, and the report says how many waited', async () => {
    const a = await testPhone(server, make(), ana, shelf);
    const b = await testPhone(server, make(), sam, shelf);
    const pictures = ['one', 'two'].map((n) => { const x = fileHash(n); shelf.set(`${ana.deviceId}/${x}`, bytesOf(n)); a.files.here.add(x); return x; });
    const guide = guideNaming(...pictures);
    withLibraryFiles(a, shelf, new Set());
    withLibraryFiles(b, shelf, new Set());
    const fetchFile = b.files.fetchFile.bind(b.files);
    b.files.fetchFile = async (f) => (f.group === 'reference' ? null : fetchFile(f));
    const pair = memoryNearbyPair({ time, files: shelf, kind: 'wifi-direct' });
    const [, rb] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(a, 'i', pair.a, time, { library: libraryOf(guide) }).run(),
      sessionFor(b, 'r', pair.b, time, { library: libraryOf(guide) }).run());
    expect(rb.ended).toEqual({ how: 'done' });
    expect(rb.libraryFiles).toMatchObject({ theirs: 2, got: 0, short: 2 });
    expect(rb.files.noRoom).toBe(false);
  });

  // Carl, 2026-12-02: a phone let in offline failed 258 of its teammate's library files, and a later session 228 and then
  // ended in a protocol error, with 15 GB free. The room for library files no kept passage needs was nearly used, so each
  // was bigger than the room left: the radio refused each, and the teammate's no to the last came after the files step.
  describe('a library file bigger than the room left for it', () => {
    async function refusedEach(tooBig: (f: WantedFile) => Promise<boolean>) {
      const a = await testPhone(server, make(), ana, shelf);
      const b = await testPhone(server, make(), sam, shelf);
      const pictures = ['one', 'two'].map((n) => { const x = fileHash(n); shelf.set(`${ana.deviceId}/${x}`, bytesOf(n)); a.files.here.add(x); return x; });
      const guide = guideNaming(...pictures);
      withLibraryFiles(a, shelf, new Set());
      withLibraryFiles(b, shelf, new Set());
      // Less room left than either picture takes.
      const fetchFile = b.files.fetchFile.bind(b.files);
      b.files.fetchFile = async (f) => (f.group === 'reference' ? { ...(await fetchFile(f))!, maxBytes: 4 } : fetchFile(f));
      const told: string[] = [];
      b.files.tooBig = async (f) => { told.push(f.hash); return tooBig(f); };
      // As a phone's radio does, the teammate hears each refusal a moment later and answers the ask no.
      const pair = memoryNearbyPair({ time, files: shelf, kind: 'wifi-direct', refusalHeardAfterMs: 20 });
      const [ra, rb] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
        sessionFor(a, 'i', pair.a, time, { library: libraryOf(guide) }).run(),
        sessionFor(b, 'r', pair.b, time, { library: libraryOf(guide) }).run());
      return { ra, rb, told, pictures };
    }

    it('waits for room, as one that found none does, and the teammate\'s no that comes after the files step ends nothing', async () => {
      const { ra, rb, told, pictures } = await refusedEach(async () => true);
      expect(rb.ended).toEqual({ how: 'done' });
      expect(ra.ended).toEqual({ how: 'done' });
      expect(told).toEqual([...pictures].sort());
      expect(rb.libraryFiles).toMatchObject({ theirs: 2, got: 0, short: 2 });
      expect(rb.files.failed).toBe(0);
      // The teammate heard each refusal and answered each ask no.
      expect(ra.files.answeredNo).toBe(2);
    });

    it('is a failed file when it is over the most any file may be, and the session still ends done', async () => {
      const { ra, rb } = await refusedEach(async () => false);
      expect(rb.ended).toEqual({ how: 'done' });
      expect(ra.ended).toEqual({ how: 'done' });
      expect(rb.libraryFiles).toMatchObject({ got: 0, short: 0 });
      expect(rb.files.failed).toBe(2);
    });
  });

  it('a source\'s chapter audio comes last, after backups', async () => {
    const a = await testPhone(server, make(), ana, shelf);
    const b = await testPhone(server, make(), sam, shelf);
    const backup = await record(a, shelf, 'r1');
    const [picture, chapter] = ['picture', 'chapter'].map((n) => { const x = fileHash(n); shelf.set(`${ana.deviceId}/${x}`, bytesOf(n)); a.files.here.add(x); return x; });
    const guide = guideNaming(picture!);
    const book = { format: 'sourceBook@1', book: 'MRK', chapters: [{ chapter: 1, audio: { url: 'https://x/mrk1.mp3', hash: chapter } }], deps: [] };
    withLibraryFiles(a, shelf, new Set());
    withLibraryFiles(b, shelf, new Set());
    const pair = memoryNearbyPair({ time, files: shelf, kind: 'wifi-direct' });
    const [, rb] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(a, 'i', pair.a, time, { library: libraryOf(guide, book) }).run(),
      sessionFor(b, 'r', pair.b, time, { library: libraryOf(guide, book) }).run());
    expect(rb.ended).toEqual({ how: 'done' });
    const asked = pair.sent.b.frames.map((f) => parseMessage(f)).flatMap((p) => (p.kind === 'message' && p.message.t === 'file-ask' ? [p.message.hash] : []));
    expect(asked).toEqual([picture, backup, chapter]);
  });

  it('a guide that names a recording\'s hash never makes a phone pass that recording on', async () => {
    const a = await testPhone(server, make(), ana, shelf);
    const b = await testPhone(server, make(), sam, shelf);
    // Ana's own recording, which a guide names: it goes only as a recording, by the rules for recordings, never as a library file.
    const theirs = await record(a, shelf, 'private');
    const guide = guideNaming(theirs);
    withLibraryFiles(a, shelf, new Set([theirs]));
    withLibraryFiles(b, shelf, new Set());
    const pair = memoryNearbyPair({ time, files: shelf, kind: 'wifi-direct' });
    const [, rb] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(a, 'i', pair.a, time, { library: libraryOf(guide) }).run(),
      sessionFor(b, 'r', pair.b, time, { library: libraryOf(guide) }).run());
    expect(rb.ended).toEqual({ how: 'done' });
    expect(rb.libraryFiles).toMatchObject({ theirs: 0, got: 0 });
  });

  it('a phone that cannot hold library files is sent no lib-held and asked for none, and over the Bluetooth pipe there is no files step', async () => {
    const a = await testPhone(server, make(), ana, shelf);
    const b = await testPhone(server, make(), sam, shelf);
    const x = fileHash('one');
    shelf.set(`${ana.deviceId}/${x}`, bytesOf('one'));
    a.files.here.add(x);
    withLibraryFiles(a, shelf, new Set());
    const pair = memoryNearbyPair({ time, files: shelf, kind: 'wifi-direct' });
    const [ra] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(a, 'i', pair.a, time, { library: libraryOf(guideNaming(x)) }).run(),
      sessionFor(b, 'r', pair.b, time, { library: libraryOf(guideNaming(x)) }).run());
    expect(ra.ended).toEqual({ how: 'done' });
    expect(ra.libraryFiles).toBeNull();
    expect(pair.sent.a.frames.map((f) => parseMessage(f)).some((p) => p.kind === 'message' && p.message.t === 'lib-held')).toBe(false);
    withLibraryFiles(b, shelf, new Set());
    const pipe = memoryNearbyPair({ time, files: shelf, kind: 'bluetooth' });
    const [rp] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(a, 'i', pipe.a, time, { library: libraryOf(guideNaming(x)) }).run(),
      sessionFor(b, 'r', pipe.b, time, { library: libraryOf(guideNaming(x)) }).run());
    expect(rp.ended).toEqual({ how: 'done' });
    // Over the pipe each says what it holds (nearbyLibraryList.test.ts), and none of it moves.
    expect(rp.libraryFiles).toEqual({ held: 1, theirs: 0, got: 0, served: 0, short: 0 });
    expect(pipe.sent.a.frames.map((f) => parseMessage(f)).some((p) => p.kind === 'message' && p.message.t === 'lib-held')).toBe(false);
    expect(shelf.get(`${sam.deviceId}/${x}`)).toBeUndefined();
  });
});

describe.each(STORES)('FIA\'s files named by address, on the %s store', (_name, make) => {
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

  // Carl, 2026-11-24: a phone that joined offline showed FIA's steps with no audio. FIA names its media only by address,
  // so no hash can hold the bytes: they come on the teammate's word, and the phone fetches them again once online.
  it('a phone lacking an FIA step\'s audio takes it from one that holds it, on its word, after the team\'s own files', async () => {
    const a = await testPhone(server, make(), ana, shelf);
    const b = await testPhone(server, make(), sam, shelf);
    const url = 'https://fia.bible/audio/mrk1-step1.mp3';
    // What FIA's address gave the teammate: no hash names these bytes.
    shelf.set(`${ana.deviceId}/study:${url}`, new TextEncoder().encode('step audio'));
    const aStudy = new Set([url]);
    const bStudy = new Set<string>();
    const guide = fiaGuide(url);
    withLibraryFiles(a, shelf, new Set());
    withLibraryFiles(b, shelf, new Set());
    withStudyFolder(a, shelf, aStudy);
    withStudyFolder(b, shelf, bStudy);
    const pair = memoryNearbyPair({ time, files: shelf, kind: 'wifi-direct' });
    const [ra, rb] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(a, 'i', pair.a, time, { library: libraryOf(guide) }).run(),
      sessionFor(b, 'r', pair.b, time, { library: libraryOf(guide) }).run());
    expect(ra.ended).toEqual({ how: 'done' });
    expect(rb.ended).toEqual({ how: 'done' });
    expect(bStudy).toEqual(new Set([url]));
    expect(new TextDecoder().decode(shelf.get(`${sam.deviceId}/study:${url}`))).toBe('step audio');
    expect(rb.libraryFiles).toMatchObject({ theirs: 1, got: 1 });
    expect(ra.libraryFiles).toMatchObject({ held: 1, served: 1 });
    // The address goes by its SHA-256, never as text.
    const key = bytesToHex(fakeSha256(utf8Encode(url)));
    const said = pair.sent.a.frames.map((f) => parseMessage(f)).find((m) => m.kind === 'message' && m.message.t === 'lib-held');
    expect(said?.kind === 'message' && said.message.t === 'lib-held' && said.message.files).toEqual([key]);
    expect(pair.sent.a.frames.some((f) => new TextDecoder().decode(f).includes('fia.bible'))).toBe(false);
    // Each keeps what the other said it held, under its install key, by the start of each key (2026-12-01): B, which
    // lacked the file, kept A's word that A holds it, and A kept B's word that B held none.
    expect(await b.keep.libraryHeld!()).toEqual([{ key: ana.key, files: [nearbyLibraryKeyOf(key)], print: expect.any(String) as string, at: expect.any(Number) as number }]);
    expect((await a.keep.libraryHeld!())[0]).toMatchObject({ key: sam.key, files: [] });
  });

  // Carl, 2026-12-16: a newcomer let in offline could size none of a guide's or key words' files a teammate's phone held,
  // as FIA names them without a size and the newcomer never asked the server. Each phone says each file's size beside it.
  describe("each library file's size beside it (`lib-held-sizes`)", () => {
    const url = 'https://fia.bible/audio/mrk1-step1.mp3';
    async function meet(o: { older?: boolean } = {}) {
      const a = await testPhone(server, make(), ana, shelf);
      const b = await testPhone(server, make(), sam, shelf);
      shelf.set(`${ana.deviceId}/study:${url}`, new TextEncoder().encode('step audio'));
      const picture = fileHash('one');
      shelf.set(`${ana.deviceId}/${picture}`, bytesOf('one'));
      a.files.here.add(picture);
      withLibraryFiles(a, shelf, new Set());
      withLibraryFiles(b, shelf, new Set());
      withStudyFolder(a, shelf, new Set([url]));
      withStudyFolder(b, shelf, new Set());
      // As the phone's file index and study folder say them: what is here only.
      for (const p of [a, b]) {
        p.files.reference!.sizes = async (hashes) => new Map(hashes.filter((x) => p.files.here.has(x)).map((x) => [x, 2_000_000]));
        p.files.reference!.links!.sizes = async (urls) => new Map(urls.filter((u) => shelf.has(`${p.who.deviceId}/study:${u}`)).map((u) => [u, 300_000]));
      }
      const pair = memoryNearbyPair({ time, files: shelf, kind: 'wifi-direct' });
      if (o.older) {
        // Sam's phone is on a build from before `lib-held-sizes`: its Hello does not name it, nor does either name the
        // later `lib-list`, which both sides must work out alike.
        for (const [link, without] of [[pair.a, [LIBRARY_LIST_ABILITY]], [pair.b, [LIB_HELD_SIZES_ABILITY, LIBRARY_LIST_ABILITY]]] as const) {
          const send = link.send.bind(link);
          link.send = async (bytes) => {
            const m = parseMessage(bytes);
            return send(m.kind === 'message' && m.message.t === 'hello' ? encodeMessage({ ...m.message, can: m.message.can.filter((c) => !(without as readonly string[]).includes(c)) }) : bytes);
          };
        }
      }
      const library = () => libraryOf(fiaGuide(url), guideNaming(picture));
      const [ra, rb] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
        sessionFor(a, 'i', pair.a, time, { library: library() }).run(), sessionFor(b, 'r', pair.b, time, { library: library() }).run());
      expect([ra.ended, rb.ended]).toEqual([{ how: 'done' }, { how: 'done' }]);
      const libHeld = (frames: readonly Uint8Array[]) => frames.map((f) => parseMessage(f)).flatMap((m) => (m.kind === 'message' && m.message.t === 'lib-held' ? [m.message] : []));
      return { a, b, picture, key: bytesToHex(fakeSha256(utf8Encode(url))), sent: { a: libHeld(pair.sent.a.frames), b: libHeld(pair.sent.b.frames) } };
    }

    it('a phone says the size of each file it holds, and the other keeps them with its list', async () => {
      const { a, b, picture, key, sent } = await meet();
      const files = [picture, key].sort();
      expect(sent.a).toEqual([{ t: 'lib-held', files, more: false, sizes: files.map((f) => (f === key ? 300_000 : 2_000_000)) }]);
      const kept = await b.keep.libraryHeld!();
      expect(kept).toEqual([{ key: ana.key, files: files.map(nearbyLibraryKeyOf), sizes: files.map((f) => (f === key ? 300_000 : 2_000_000)), print: expect.any(String) as string, at: expect.any(Number) as number }]);
      // Sam's phone held none of them: it said no sizes, and Ana's phone keeps none.
      expect(sent.b).toEqual([{ t: 'lib-held', files: [], more: false }]);
      expect((await a.keep.libraryHeld!())[0]?.sizes).toBeUndefined();
    });

    it('a phone from before it is sent no sizes, and keeps the list as before', async () => {
      const { b, sent } = await meet({ older: true });
      expect(sent.a[0]?.sizes).toBeUndefined();
      expect((await b.keep.libraryHeld!())[0]?.sizes).toBeUndefined();
      expect((await b.keep.libraryHeld!())[0]?.files).toHaveLength(2);
    });
  });

  // 2026-12-01: a newcomer let in offline waited on every passage for FIA files its source refuses, which no teammate
  // can bring. A phone says which addresses its source refused, and the other stops waiting for them.
  it('a phone says which addresses its source refused, and the other takes its word for those its own documents name', async () => {
    const a = await testPhone(server, make(), ana, shelf);
    const b = await testPhone(server, make(), sam, shelf);
    const gone = 'https://fia.bible/audio/mrk1-step2.mp3';
    const other = 'https://fia.bible/audio/luk1-step1.mp3';
    withLibraryFiles(a, shelf, new Set());
    withLibraryFiles(b, shelf, new Set());
    withStudyFolder(a, shelf, new Set());
    withStudyFolder(b, shelf, new Set());
    const at = 1_764_600_000_000;
    a.files.reference!.links!.refused = async (urls) => [gone, other].filter((u) => urls.includes(u)).map((url) => ({ url, at }));
    const noted: { url: string; at: number }[] = [];
    b.files.reference!.links!.noteRefused = async (list) => { noted.push(...list); };
    const pair = memoryNearbyPair({ time, files: shelf, kind: 'wifi-direct' });
    const [ra, rb] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(a, 'i', pair.a, time, { library: libraryOf(fiaGuide('https://fia.bible/audio/mrk1-step1.mp3', gone)) }).run(),
      sessionFor(b, 'r', pair.b, time, { library: libraryOf(fiaGuide('https://fia.bible/audio/mrk1-step1.mp3', gone)) }).run());
    expect(ra.ended).toEqual({ how: 'done' });
    expect(rb.ended).toEqual({ how: 'done' });
    // Only what both phones' documents name, by key on the wire, never the address itself.
    expect(noted).toEqual([{ url: gone, at }]);
    const said = pair.sent.a.frames.map((f) => parseMessage(f)).find((m) => m.kind === 'message' && m.message.t === 'lib-held');
    expect(said?.kind === 'message' && said.message.t === 'lib-held' && said.message.refused).toEqual([[bytesToHex(fakeSha256(utf8Encode(gone))), at]]);
    expect(pair.sent.a.frames.some((f) => new TextDecoder().decode(f).includes('fia.bible'))).toBe(false);
    // A phone whose study folder kept no refusals sends none.
    const bSaid = pair.sent.b.frames.map((f) => parseMessage(f)).find((m) => m.kind === 'message' && m.message.t === 'lib-held');
    expect(bSaid?.kind === 'message' && bSaid.message.t === 'lib-held' && bSaid.message.refused).toBeUndefined();
  });

  it('a phone that keeps no study folder lists no address and is asked for none', async () => {
    const a = await testPhone(server, make(), ana, shelf);
    const b = await testPhone(server, make(), sam, shelf);
    const url = 'https://fia.bible/audio/mrk1-step1.mp3';
    shelf.set(`${ana.deviceId}/study:${url}`, new TextEncoder().encode('step audio'));
    withLibraryFiles(a, shelf, new Set());
    withLibraryFiles(b, shelf, new Set());
    withStudyFolder(a, shelf, new Set([url]));
    const pair = memoryNearbyPair({ time, files: shelf, kind: 'wifi-direct' });
    const [ra, rb] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(a, 'i', pair.a, time, { library: libraryOf(fiaGuide(url)) }).run(),
      sessionFor(b, 'r', pair.b, time, { library: libraryOf(fiaGuide(url)) }).run());
    expect(rb.ended).toEqual({ how: 'done' });
    expect(ra.libraryFiles).toMatchObject({ held: 1, served: 0 });
    expect(rb.libraryFiles).toMatchObject({ held: 0, theirs: 0, got: 0 });
  });
});

// Carl's test of three phones, 2026-12-23: guides came last in a session, so their pictures and audio waited for the next
// one, and on an iPhone each session is another "wants to join Wi-Fi network". Why: one connection should finish a book.
describe.each(STORES)('the files of guides that came in the session (`files-after-docs`), on the %s store', (_name, make) => {
  let server: FakeServer;
  let shelf: MemoryFiles;
  let time: ReturnType<typeof newTime>;
  let a: TestPhone;
  let b: TestPhone;

  beforeEach(async () => {
    server = new FakeServer();
    shelf = new Map();
    time = newTime();
    [a, b] = await Promise.all([teammate('ana').then((t) => testPhone(server, make(), t, shelf)), teammate('sam').then((t) => testPhone(server, make(), t, shelf))]);
    withLibraryFiles(a, shelf, new Set());
    withLibraryFiles(b, shelf, new Set());
  });

  const holds = (p: TestPhone, ...names: string[]) => names.map((n) => { const x = fileHash(n); shelf.set(`${p.who.deviceId}/${x}`, bytesOf(n)); p.files.here.add(x); return x; });
  const has = (p: TestPhone, x: string) => shelf.has(`${p.who.deviceId}/${x}`);
  const said = (frames: readonly Uint8Array[]) => frames.map((f) => parseMessage(f)).flatMap((p) => (p.kind === 'message' ? [p.message] : []));
  const of = (frames: readonly Uint8Array[], t: string) => said(frames).filter((m) => m.t === t);
  const asked = (frames: readonly Uint8Array[]) => said(frames).flatMap((m) => (m.t === 'file-ask' ? [m.hash] : []));
  const older = (link: { send(bytes: Uint8Array): Promise<void> }) => {
    const send = link.send.bind(link);
    link.send = async (bytes) => {
      const p = parseMessage(bytes);
      return send(p.kind === 'message' && p.message.t === 'hello' ? encodeMessage({ ...p.message, can: p.message.can.filter((c) => c !== FILES_AFTER_DOCS_ABILITY) }) : bytes);
    };
  };
  const meet = async (la: NearbyLibrary, lb: NearbyLibrary, o: { older?: boolean; b?: Parameters<typeof sessionFor>[4] } = {}) => {
    const pair = memoryNearbyPair({ time, files: shelf, kind: 'wifi-direct' });
    if (o.older) { older(pair.a); older(pair.b); }
    const [ra, rb] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(a, 'i', pair.a, time, { library: la }).run(), sessionFor(b, 'r', pair.b, time, { library: lb, ...o.b }).run());
    return { ra, rb, pair };
  };

  it('come in that session, on its link, and the teammate\'s list kept names them', async () => {
    const guide = guideNaming(...holds(a, 'one', 'two'));
    const noted: string[][] = [];
    b.keep.noteLibraryHeld = async (l) => { noted.push([...l.files].sort()); };
    const { ra, rb, pair } = await meet(libraryHolding([guide], guide), libraryHolding([], guide));
    expect([ra.ended, rb.ended]).toEqual([{ how: 'done' }, { how: 'done' }]);
    const pictures = [fileHash('one'), fileHash('two')].sort();
    expect(pictures.every((x) => has(b, x))).toBe(true);
    expect(rb.libraryFiles).toMatchObject({ theirs: 2, got: 2, short: 0 });
    expect(ra.libraryFiles).toMatchObject({ served: 2 });
    // All of the list, though none of this phone's documents named those files yet.
    expect(noted).toEqual([pictures.map(nearbyLibraryKeyOf)]);
    // The phone no document came to wants none, and serves.
    expect(of(pair.sent.a.frames, 'wants')).toEqual([{ t: 'wants', files: false, count: 0 }]);
    expect(of(pair.sent.b.frames, 'wants')).toEqual([{ t: 'wants', files: true, count: 2 }]);
  });

  // Carl's test of 2026-12-29: a save's sheet takes its total from this list (the app's `keepTellingSave`), so it must come first.
  it('the teammate\'s list is kept before the first file comes', async () => {
    const guide = guideNaming(...holds(a, 'one', 'two'));
    const order: string[] = [];
    b.keep.noteLibraryHeld = async (l) => { order.push(`list of ${l.files.length}`); };
    const fetchFile = b.files.fetchFile.bind(b.files);
    b.files.fetchFile = async (f) => { order.push('file'); return fetchFile(f); };
    const { rb } = await meet(libraryHolding([guide], guide), libraryHolding([guide], guide));
    expect(rb.ended).toEqual({ how: 'done' });
    expect(order).toEqual(['list of 2', 'file', 'file']);
  });

  it('come both ways where each brought the other a guide', async () => {
    const mine = guideNaming(...holds(a, 'one'));
    const yours = guideNaming(...holds(b, 'two'));
    const { ra, rb } = await meet(libraryHolding([mine], mine, yours), libraryHolding([yours], mine, yours));
    expect([ra.ended, rb.ended]).toEqual([{ how: 'done' }, { how: 'done' }]);
    expect([has(a, fileHash('two')), has(b, fileHash('one'))]).toEqual([true, true]);
  });

  it('wait until the app has worked out what its kept passages need of the guide', async () => {
    const guide = guideNaming(...holds(a, 'one'));
    const waits: number[] = [];
    b.files.reference!.settled = (waitedMs) => { waits.push(waitedMs); return waitedMs >= 12_000; };
    b.files.reference!.lacking = (files) => (waits.at(-1)! >= 12_000 ? files.filter((f) => !b.files.here.has(f.hash)) : []);
    const { rb } = await meet(libraryHolding([guide], guide), libraryHolding([], guide));
    expect(rb.ended).toEqual({ how: 'done' });
    expect([has(b, fileHash('one')), waits[0]]).toEqual([true, 0]);
  });

  it('with no guide to bring, nothing waits and no file is asked for again', async () => {
    const guide = guideNaming(...holds(a, 'one', 'two'));
    let asks = 0;
    b.files.reference!.settled = () => { asks += 1; return true; };
    // One finds no room: it waits for another day, not for the second round.
    const fetchFile = b.files.fetchFile.bind(b.files);
    b.files.fetchFile = async (f) => (f.hash === fileHash('two') ? null : fetchFile(f));
    const { rb, pair } = await meet(libraryHolding([guide], guide), libraryHolding([guide], guide));
    expect(rb.ended).toEqual({ how: 'done' });
    expect([asks, asked(pair.sent.b.frames), rb.libraryFiles!.short]).toEqual([0, [fileHash('one')], 1]);
    expect(of(pair.sent.b.frames, 'files-done')).toHaveLength(1);
  });

  it('a file that failed before the guides is not asked for a second time after them', async () => {
    const first = guideNaming(...holds(a, 'one'));
    const second = guideNaming(...holds(a, 'two'));
    const fetchFile = b.files.fetchFile.bind(b.files);
    b.files.fetchFile = async (f) => (f.hash === fileHash('one') ? null : fetchFile(f));
    const { rb, pair } = await meet(libraryHolding([first, second], first, second), libraryHolding([first], first, second));
    expect(rb.libraryFiles).toMatchObject({ got: 1, short: 1 });
    expect(asked(pair.sent.b.frames)).toEqual([fileHash('two')]);
  });

  it('past the session\'s limit of file bytes they wait, but not what the person asked to save', async () => {
    const guides = [guideNaming(...holds(a, 'one')), guideNaming(...holds(a, 'two'))];
    const [first, second] = guides;
    const { ra, rb } = await meet(libraryHolding([first, second], first, second), libraryHolding([first], first, second), { b: { fileBytes: 1 } });
    expect([ra.ended, rb.ended, rb.files.capped]).toEqual([{ how: 'done' }, { how: 'done' }, true]);
    expect([has(b, fileHash('one')), has(b, fileHash('two'))]).toEqual([true, false]);
    b.files.asked = async () => new Set([fileHash('two')]);
    const again = await meet(libraryHolding([first, second], first, second), libraryHolding([first], first, second), { b: { fileBytes: 1 } });
    expect([again.rb.ended, has(b, fileHash('two'))]).toEqual([{ how: 'done' }, true]);
  });

  it('with a teammate from before it they wait for the next session, as before', async () => {
    const guide = guideNaming(...holds(a, 'one'));
    const lb = libraryHolding([], guide);
    const { ra, rb, pair } = await meet(libraryHolding([guide], guide), lb, { older: true });
    expect([ra.ended, rb.ended, has(b, fileHash('one'))]).toEqual([{ how: 'done' }, { how: 'done' }, false]);
    expect(of(pair.sent.a.frames, 'wants')).toEqual([]);
    await meet(libraryHolding([guide], guide), lb, { older: true });
    expect(has(b, fileHash('one'))).toBe(true);
  });

  // A short recording goes over Bluetooth (2026-12-29), but not when its phone wants what only Wi-Fi carries beside it.
  it.each([['long', LONG, false], ['short', 0, true]] as const)('an iPhone that lacks a guide is asked to join one network for a %s recording, the guide and its pictures', async (_, size, wantsText) => {
    const guide = guideNaming(...holds(a, 'one', 'two'));
    await record(a, shelf, 'r1', 'u1', size);
    const air = memoryNearbyAir({ time, files: shelf });
    const [ar, br] = [air.radio('a'), air.radio('b')];
    let joins = 0;
    const join = br.join.bind(br);
    br.join = async (...args) => { joins += 1; return join(...args); };
    const android = { directByName: true, band5: true, hotspot: true, joinHotspot: true };
    const iphone = { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };
    const pair = memoryNearbyPair({ time, files: shelf, kind: 'bluetooth' });
    const [ra, rb] = await settled<[NearbySessionReport, NearbySessionReport]>(time,
      sessionFor(a, 'i', pair.a, time, { library: libraryHolding([guide], guide), arrange: { radio: ar, radios: android } }).run(),
      sessionFor(b, 'r', pair.b, time, { library: { ...libraryHolding([], guide), wantsText: async () => wantsText }, arrange: { radio: br, radios: iphone } }).run());
    expect([ra.ended, rb.ended, joins, rb.linkKind]).toEqual([{ how: 'done' }, { how: 'done' }, 1, 'wifi-direct']);
    expect([rb.files.got, rb.libraryFiles!.got]).toEqual([1, 2]);
  });
});
