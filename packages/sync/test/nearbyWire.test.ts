import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { type AnyEvent } from '@langquest-next/core';
import { NEARBY_BATCH_MAX_EVENTS, utf8Encode, type ChainLink } from '@langquest-next/core/nearby';
import { NEARBY_MESSAGE_MAX } from '../src/nearbyLink';
import { NEARBY_COPY_PART_MAX_CHARS, NEARBY_GRANT_KEPT_MAX, NEARBY_HOLDINGS_MESSAGE_FILES, NEARBY_LIBRARY_LIST_MESSAGE, NEARBY_LINKS_REFUSED_MAX, NEARBY_UNITS_HELD_MESSAGE, encodeMessage, parseMessage, utf8Decode, type Message } from '../src/nearby';

const KEY = 'iojj3XQJ8ZX9UtstPLpdcspnCb8dlBIb83SIAbQPb1w';
const SIG = `${'A'.repeat(85)}A`;
const HASH = 'a'.repeat(64);
const CHAIN = [{ kind: 'worker@1', kid: 'k1', body: {}, sig: SIG }] as unknown as ChainLink[];
const EVENT = { id: 'e1', type: 'v1.Whatever', payload: {} } as unknown as AnyEvent;

const parseJson = (json: string) => parseMessage(utf8Encode(json));
const parse = (o: unknown) => parseJson(JSON.stringify(o));
const malformed = (o: unknown) => expect(parse(o).kind).toBe('malformed');

/** One of every message, so that a new one with no case here fails below. */
const EVERY: Message[] = [
  { t: 'hello', protocol: { min: 1, max: 1 }, can: ['files', 'let-in'], reducerVersion: 3, linesVersion: 1, deviceId: 'd1', wallMs: 1700000000000, chain: CHAIN, proof: SIG },
  { t: 'you-first' },
  { t: 'discovery-key', gen: 3, key: KEY },
  { t: 'arrange', summary: '1f1d85db', radios: { directByName: true, band5: false, hotspot: true, joinHotspot: false } },
  { t: 'arrange', summary: '1f1d85db', radios: { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true } },
  { t: 'arrange', summary: '1f1d85db', radios: { directByName: false, band5: true, hotspot: false, joinHotspot: true }, soon: true },
  { t: 'wants', files: false },
  { t: 'wants', files: true, count: 12 },
  { t: 'arrange', summary: '1f1d85db', radios: { directByName: true, band5: false, hotspot: false, joinHotspot: false, hostsForRun: true, joinsInRun: true } },
  { t: 'arrange', summary: '1f1d85db', radios: { directByName: false, band5: true, hotspot: false, joinHotspot: true, joinDirect: true, run: true } },
  { t: 'host', attempt: 1, kind: 'wifi-direct', ssid: 'DIRECT-ab-Android_12', passphrase: 'secret', port: 9000, band: '5', security: 'wpa2' },
  { t: 'host', attempt: 3, kind: 'bluetooth' },
  { t: 'host', kind: 'bluetooth' },
  { t: 'host', attempt: 0, kind: 'awdl', ssid: 'k2v9q0x7m1ab' },
  { t: 'ready' },
  { t: 'have', orgId: 'org1', languageId: 'lang1', cursor: 1, claimedSeq: 2, revokedSeq: 3, vector: new Map([[KEY, { mark: 2, ahead: [[4, 5], [7, 7]] }]]), holdings: new Map([[KEY, 9]]) },
  { t: 'revoked', text: '{}', kid: 'k1', sig: SIG },
  { t: 'holdings', key: KEY, counter: 2, files: [HASH], more: true },
  // 2026-11-24: the library files a phone holds, only between phones that both say library-files.
  { t: 'lib-held', files: [HASH], more: false },
  // 2026-12-01: and, on the first part, the addresses its source refused, by key, with when.
  { t: 'lib-held', files: [], more: true, refused: [[HASH, 1764600000000]] },
  // 2026-12-16: and beside each file its size, 0 where not known, only between phones that both say lib-held-sizes.
  { t: 'lib-held', files: [HASH, HASH], more: false, sizes: [2_000_000, 0] },
  // 2026-12-29: the library files a phone holds, on any link, only between phones that both say lib-list.
  { t: 'lib-print', mine: '0123456789abcdef', yours: '' },
  { t: 'lib-list', files: ['0123456789abcdef', 'fedcba9876543210'], sizes: [300_000, 0], more: true },
  { t: 'lib-list', files: [], sizes: [], more: false },
  // 2026-11-30: the passages a phone holds whole, only between phones that both say units-held.
  { t: 'units-held', units: ['GEN.1', 'MAT.5'], more: true },
  { t: 'units-held', units: [], more: false },
  { t: 'holdings', key: KEY, counter: 2, files: [], more: false, sig: SIG, chain: CHAIN },
  { t: 'holdings-end' },
  { t: 'batch', manifest: '{}', sig: SIG, chain: CHAIN, events: [EVENT] },
  { t: 'claims', text: '{}', kid: 'k1', sig: SIG, events: [EVENT] },
  { t: 'events-done', older: true },
  // 2026-12-29: a few short recordings over the pipe, only between phones that both say short-files.
  { t: 'short-ask', files: [[HASH, 'm4a']], more: false },
  { t: 'short-ask', files: [], more: true },
  { t: 'short-held', sizes: [132_000, 0] },
  { t: 'file-ask', transferId: 'tr_1-a', hash: HASH, format: 'm4a' },
  { t: 'file-no', transferId: 'tr_1-a', reason: 'not-here' },
  { t: 'files-done' },
  { t: 'waits' },
  { t: 'done' },
  { t: 'final', summary: '00000000' },
  // 2026-12-23: a phone was turned away meanwhile; an attempt over with no link; a copy the phone could not keep.
  { t: 'final', summary: '00000000', waiting: true },
  { t: 'no-link', attempt: 1 },
  { t: 'bye', reason: 'stopped', why: 'not-kept' },
  { t: 'bye', reason: 'not-member' },
  { t: 'join-ask', installKey: KEY, idSalt: 'AAECAwQFBgcICQoLDA0ODw', profileId: 'p1', deviceId: 'd1', name: 'Sam', proof: SIG },
  { t: 'join-grant', chain: CHAIN, proof: SIG, discoveryKey: KEY, gen: 2, floor: 1 },
  { t: 'join-grant', chain: CHAIN, proof: SIG, discoveryKey: KEY, gen: 2, floor: 1, features: ['nearby', 'nearby_open'] },
  // 2026-11-24: the Worker's revocation list the inviter holds, as a `revoked` message carries it.
  { t: 'join-grant', chain: CHAIN, proof: SIG, discoveryKey: KEY, gen: 2, floor: 1, revoked: { text: '{"v":1}', kid: 'k1', sig: SIG } },
  // 2026-11-25: the passages the inviter chose for the newcomer to work on, which their phone keeps offline.
  { t: 'join-grant', chain: CHAIN, proof: SIG, discoveryKey: KEY, gen: 2, floor: 1, kept: ['GEN.1', 'GEN.2'] },
  { t: 'copy-ask', part: 'doc', stream: 'lang1', after: '10', hash: HASH },
  { t: 'copy-ask', part: 'state' },
  // 2026-11-24: which documents the sender holds, asked only of a phone whose Hello names copy-library.
  { t: 'copy-ask', part: 'held', after: '0' },
  // 2026-11-24, review item 13: the names library items go by in a language, asked only of a phone whose Hello names copy-labels.
  { t: 'copy-ask', part: 'labels', lang: 'zh-Hans', after: '0' },
  { t: 'copy-ask', part: 'shared', after: '0' },
  { t: 'copy-part', part: 'state', stream: 'lang1', next: null, body: 'text' },
  { t: 'copy-part', part: 'doc', next: '900', body: '' },
  // The checkpoint a passage's rows belong to (2026-11-24, review item 4).
  { t: 'copy-part', part: 'rows', stream: 'lang1', next: null, body: '[]', seq: 42 },
  { t: 'copy-no', reason: 'not-here' }
];

describe('the nearby entry', () => {
  it('is absent from the package\'s main entry, so the web bundle does not carry it', () => {
    expect(readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8')).not.toMatch(/['"]\.\/nearby/);
    expect(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).exports['./nearby']).toBe('./src/nearby.ts');
  });
});

describe('nearby messages', () => {
  it('every message comes back as it went', () => {
    for (const m of EVERY) expect(parseMessage(encodeMessage(m))).toEqual({ kind: 'message', message: m });
  });

  it('holds a message of every type the plan names', () => {
    expect(new Set(EVERY.map((m) => m.t)).size).toBe(33);
  });

  it('a have travels with its maps as JSON objects', () => {
    const have = EVERY.find((m) => m.t === 'have')!;
    const wire = JSON.parse(Buffer.from(encodeMessage(have)).toString('utf8'));
    expect(wire.vector).toEqual({ [KEY]: { mark: 2, ahead: [[4, 5], [7, 7]] } });
    expect(wire.holdings).toEqual({ [KEY]: 9 });
  });

  it('a message a phone does not know is ignored, and one it knows may carry more than it reads', () => {
    expect(parse({ t: 'from-the-future', anything: true })).toEqual({ kind: 'unknown' });
    expect(parse({ t: '__proto__' })).toEqual({ kind: 'unknown' });
    expect(parse({ t: 'done', later: { a: 1 } })).toEqual({ kind: 'message', message: { t: 'done' } });
  });

  // 2026-11-24: an older inviter sends no features, and a newer one may name a feature this build does not know.
  it('a join grant keeps only the nearby features this build knows, once each, and is a grant with none', () => {
    const grant = { t: 'join-grant', chain: CHAIN, proof: SIG, discoveryKey: KEY, gen: 2, floor: 1 };
    const read = (features: unknown) => parseMessage(utf8Encode(JSON.stringify({ ...grant, features })));
    expect(read(['nearby_open', 'nearby_open', 'flying', 'nearby'])).toEqual({ kind: 'message', message: { ...grant, features: ['nearby_open', 'nearby'] } });
    expect(read(['flying'])).toEqual({ kind: 'message', message: grant });
    expect(read([])).toEqual({ kind: 'message', message: grant });
    // Not a list of names: malformed, as a field of the wrong kind is in every message.
    for (const bad of ['nearby_open', ['nearby_open', 7], Array(17).fill('nearby')]) expect(read(bad).kind, JSON.stringify(bad)).toBe('malformed');
  });

  // The review of 2026-11-24, item 11: an older inviter sends no list, and an older newcomer reads past one.
  it('a join grant carries a revocation list as a `revoked` message does, or none, and one of another shape is malformed', () => {
    const grant = { t: 'join-grant', chain: CHAIN, proof: SIG, discoveryKey: KEY, gen: 2, floor: 1 };
    const read = (revoked: unknown) => parseMessage(utf8Encode(JSON.stringify({ ...grant, revoked })));
    const list = { text: '{"v":1}', kid: 'k1', sig: SIG };
    expect(read(list)).toEqual({ kind: 'message', message: { ...grant, revoked: list } });
    // Only what a list is: anything more on it stays behind.
    expect(read({ ...list, extra: 'x' })).toEqual({ kind: 'message', message: { ...grant, revoked: list } });
    expect(read(undefined)).toEqual({ kind: 'message', message: grant });
    for (const bad of ['list', [list], { ...list, text: 5 }, { ...list, kid: '' }, { ...list, sig: 'short' }, { text: list.text, kid: list.kid }]) {
      expect(read(bad).kind, JSON.stringify(bad)).toBe('malformed');
    }
  });

  // docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md: the inviter picks the newcomer's first work set. An older
  // inviter sends none and an older newcomer reads past it; a list too long, or of anything but ids, is malformed.
  it('a join grant carries the passages a newcomer will work on, each once, bounded, or none', () => {
    const grant = { t: 'join-grant', chain: CHAIN, proof: SIG, discoveryKey: KEY, gen: 2, floor: 1 };
    const read = (kept: unknown) => parseMessage(utf8Encode(JSON.stringify({ ...grant, kept })));
    expect(read(['GEN.1', 'GEN.2', 'GEN.1'])).toEqual({ kind: 'message', message: { ...grant, kept: ['GEN.1', 'GEN.2'] } });
    expect(read([])).toEqual({ kind: 'message', message: grant });
    expect(read(undefined)).toEqual({ kind: 'message', message: grant });
    expect(read(Array.from({ length: NEARBY_GRANT_KEPT_MAX }, (_, i) => `u${i}`)).kind).toBe('message');
    for (const bad of ['GEN.1', ['GEN.1', 7], [''], ['x'.repeat(257)], Array.from({ length: NEARBY_GRANT_KEPT_MAX + 1 }, (_, i) => `u${i}`)]) {
      expect(read(bad).kind, JSON.stringify(bad).slice(0, 40)).toBe('malformed');
    }
  });

  it('what is not a message at all is malformed', () => {
    for (const bad of ['', 'nope', '[]', 'null', '5', '{}', '{"t":5}', '{"t":null}']) expect(parseJson(bad).kind).toBe('malformed');
    expect(parseMessage(new Uint8Array([0xff, 0xfe])).kind).toBe('malformed');
    expect(parseMessage(new Uint8Array(NEARBY_MESSAGE_MAX + 1)).kind).toBe('malformed');
  });

  it('a field of the wrong kind is malformed, in every message', () => {
    for (const m of EVERY) {
      const wire = JSON.parse(Buffer.from(encodeMessage(m)).toString('utf8')) as Record<string, unknown>;
      for (const k of Object.keys(wire).filter((x) => x !== 't')) {
        const stayedOptional = (m.t === 'host' && k !== 'kind') || (m.t === 'holdings' && (k === 'sig' || k === 'chain')) || (m.t === 'copy-ask' && k !== 'part') || (m.t === 'copy-part' && (k === 'stream' || k === 'seq')) ||
          (m.t === 'join-grant' && (k === 'features' || k === 'revoked' || k === 'kept')) || (m.t === 'arrange' && k === 'soon') || (m.t === 'wants' && k === 'count') || (m.t === 'final' && k === 'waiting') || (m.t === 'bye' && k === 'why') || (m.t === 'lib-held' && (k === 'refused' || k === 'sizes'));
        // A discovery key's number is for `handedKeyHolds` to judge (below).
        for (const bad of [{ bad: 1 }, [{ bad: 1 }, 2], ...(m.t === 'discovery-key' ? [] : [-1])]) {
          const out = parse({ ...wire, [k]: bad });
          expect(out.kind, `${m.t}.${k} = ${JSON.stringify(bad)}`).toBe('malformed');
        }
        if (!stayedOptional) expect(parse({ ...wire, [k]: undefined }).kind, `${m.t} without ${k}`).toBe('malformed');
      }
    }
  });

  it('a hello on a QR link has an empty chain, proof and device', () => {
    const hello = EVERY[0]!;
    expect(parse({ ...hello, chain: [], proof: '', deviceId: '' }).kind).toBe('message');
    malformed({ ...hello, proof: 'short' });
  });

  it('a discovery key is for handedKeyHolds to judge, and a bad one ends nothing', () => {
    expect(parse({ t: 'discovery-key', gen: 1.5, key: 'short' }).kind).toBe('message');
    malformed({ t: 'discovery-key', gen: '1', key: KEY });
    malformed({ t: 'discovery-key', gen: 1, key: 'x'.repeat(257) });
  });

  it('a language asked for names holds nothing but a language code, since it goes in a saved key\'s name', () => {
    expect(parse({ t: 'copy-ask', part: 'labels', lang: 'fra' }).kind).toBe('message');
    for (const lang of ['../x', 'fr/x', '', 'f', 'x'.repeat(40), 'fr-', 'fr:x', 'fr x']) malformed({ t: 'copy-ask', part: 'labels', lang });
  });

  it('a transfer id and a format hold no path, since they go in a file\'s name', () => {
    malformed({ t: 'file-ask', transferId: '../x', hash: HASH, format: 'm4a' });
    malformed({ t: 'file-ask', transferId: 'a', hash: HASH, format: '../m4a' });
    malformed({ t: 'file-ask', transferId: 'a', hash: 'A'.repeat(64), format: 'm4a' });
    malformed({ t: 'file-no', transferId: 'a/b', reason: 'not-here' });
    malformed({ t: 'short-ask', files: [[HASH, '../m4a']], more: false });
  });

  it('short recordings are named with a hash and a format, a hundred at most, and each answered with a size', () => {
    const ask = (n: number) => ({ t: 'short-ask', files: Array.from({ length: n }, () => [HASH, 'm4a']), more: false });
    expect(parse(ask(100)).kind).toBe('message');
    for (const bad of [ask(101), { t: 'short-ask', files: [HASH], more: false }, { t: 'short-ask', files: [] }]) malformed(bad);
    expect(parse({ t: 'short-held', sizes: Array(100).fill(1) }).kind).toBe('message');
    for (const sizes of [Array(101).fill(1), [-1], [1.5], ['1'], 1]) malformed({ t: 'short-held', sizes });
  });

  it('a host says a real port', () => {
    malformed({ t: 'host', kind: 'hotspot', port: 65536 });
    malformed({ t: 'host', kind: 'radio' });
    // An iPhone's radios (phase 5) are booleans when present; a phone that does not name them leaves them out.
    malformed({ t: 'arrange', summary: '1f1d85db', radios: { directByName: false, band5: true, hotspot: false, joinHotspot: true, awdl: 'yes' } });
    malformed({ t: 'arrange', summary: '1f1d85db', radios: { directByName: false, band5: true, hotspot: false, joinHotspot: true, joinDirect: 1 } });
    malformed({ t: 'arrange', summary: '1f1d85db', radios: { directByName: false, band5: true, hotspot: false, joinHotspot: true }, soon: 'yes' });
    malformed({ t: 'wants' });
    malformed({ t: 'wants', files: 1 });
    malformed({ t: 'wants', files: true, count: 1.5 });
    malformed({ t: 'arrange', summary: '1f1d85db', radios: { directByName: false, band5: true, hotspot: false, joinHotspot: true, run: 'yes' } });
    malformed({ t: 'arrange', summary: '1f1d85db', radios: { directByName: true, band5: true, hotspot: false, joinHotspot: false, hostsForRun: 1 } });
    malformed({ t: 'host', kind: 'hotspot', attempt: 64 });
    malformed({ t: 'host', kind: 'hotspot', attempt: -1 });
  });
});

describe('every list is capped', () => {
  it('events on a page', () => {
    const page = (n: number) => ({ t: 'batch', manifest: '{}', sig: SIG, chain: [], events: Array.from({ length: n }, () => EVENT) });
    expect(parse(page(NEARBY_BATCH_MAX_EVENTS)).kind).toBe('message');
    malformed(page(NEARBY_BATCH_MAX_EVENTS + 1));
    malformed({ ...page(1), events: [5] });
  });

  it('links in a chain', () => {
    const page = (n: number) => ({ t: 'batch', manifest: '{}', sig: SIG, chain: Array.from({ length: n }, () => ({})), events: [] });
    expect(parse(page(4)).kind).toBe('message');
    malformed(page(5));
    malformed({ ...page(0), chain: [5] });
  });

  it('the depth of a link, since checking one recurses', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 40; i++) deep = { deep };
    malformed({ t: 'batch', manifest: '{}', sig: SIG, chain: [{ deep }], events: [] });
    malformed({ t: 'holdings', key: KEY, counter: 1, files: [], more: false, sig: SIG, chain: [{ deep }] });
  });

  it('hashes in a lib-held message', () => {
    const part = (n: number) => ({ t: 'lib-held', more: true, files: Array.from({ length: n }, () => HASH) });
    expect(parse(part(NEARBY_HOLDINGS_MESSAGE_FILES)).kind).toBe('message');
    malformed(part(NEARBY_HOLDINGS_MESSAGE_FILES + 1));
    malformed({ ...part(0), files: ['../x.apk'] });
    malformed({ t: 'lib-held', files: [] });
  });

  // 2026-12-16: a size for each file and no more, each a whole number of bytes; anything else ends the session.
  it('sizes in a lib-held message', () => {
    const part = { t: 'lib-held', more: false, files: [HASH, HASH] };
    expect(parse({ ...part, sizes: [1, 0] }).kind).toBe('message');
    malformed({ ...part, sizes: [1] });
    malformed({ ...part, sizes: [1, 2, 3] });
    malformed({ ...part, sizes: [1, 1.5] });
    malformed({ ...part, sizes: [1, -1] });
    malformed({ ...part, sizes: [1, '2'] });
  });

  // 2026-12-01: the addresses a phone's source refused are keys with a time, at most a part's worth; anything else ends the session.
  it('refused addresses in a lib-held message', () => {
    const part = (n: number) => ({ t: 'lib-held', more: false, files: [], refused: Array.from({ length: n }, (_, i) => [HASH, i]) });
    expect(parse(part(NEARBY_LINKS_REFUSED_MAX)).kind).toBe('message');
    malformed(part(NEARBY_LINKS_REFUSED_MAX + 1));
    malformed({ ...part(0), refused: [['https://fia.bible/x.mp3', 1]] });
    malformed({ ...part(0), refused: [[HASH, -1]] });
    malformed({ ...part(0), refused: [[HASH]] });
    malformed({ ...part(0), refused: HASH });
    // A part full of hashes with the most refusals, and a size of a gigabyte beside each file, still fits in one frame.
    const full: Message = { t: 'lib-held', more: true, files: Array.from({ length: NEARBY_HOLDINGS_MESSAGE_FILES }, () => HASH),
      refused: Array.from({ length: NEARBY_LINKS_REFUSED_MAX }, () => [HASH, Date.UTC(2099, 0, 1)] as [string, number]),
      sizes: Array.from({ length: NEARBY_HOLDINGS_MESSAGE_FILES }, () => 1_073_741_824) };
    expect(encodeMessage(full).byteLength).toBeLessThan(NEARBY_MESSAGE_MAX * 0.8);
  });

  // 2026-11-30: a teammate's list is only ids, at most a part's worth, and a phone that sends a list of another kind ends the session.
  it('keys, sizes and fingerprints in the messages that say what a phone holds of the library', () => {
    const part = (n: number) => ({ t: 'lib-list', more: true, files: Array.from({ length: n }, () => '0123456789abcdef'), sizes: Array.from({ length: n }, () => 1) });
    expect(parse(part(NEARBY_LIBRARY_LIST_MESSAGE)).kind).toBe('message');
    malformed(part(NEARBY_LIBRARY_LIST_MESSAGE + 1));
    // A whole key, a size too few, and a size that is none.
    malformed({ ...part(1), files: [HASH] });
    malformed({ ...part(2), sizes: [1] });
    malformed({ ...part(1), sizes: [-1] });
    malformed({ ...part(1), more: undefined });
    malformed({ t: 'lib-print', mine: '0123456789abcdef' });
    malformed({ t: 'lib-print', mine: 'x', yours: '' });
  });

  it('passage ids in a units-held message', () => {
    const part = (n: number) => ({ t: 'units-held', more: true, units: Array.from({ length: n }, (_, i) => `MAT.${i}`) });
    expect(parse(part(NEARBY_UNITS_HELD_MESSAGE)).kind).toBe('message');
    malformed(part(NEARBY_UNITS_HELD_MESSAGE + 1));
    malformed({ ...part(0), units: [''] });
    malformed({ ...part(0), units: ['x'.repeat(257)] });
    malformed({ ...part(0), units: [7] });
    malformed({ t: 'units-held', units: [] });
    malformed({ t: 'units-held', units: 'MAT.1', more: false });
  });

  it('hashes in a holdings message', () => {
    const part = (n: number) => ({ t: 'holdings', key: KEY, counter: 1, more: true, files: Array.from({ length: n }, () => HASH) });
    expect(parse(part(NEARBY_HOLDINGS_MESSAGE_FILES)).kind).toBe('message');
    malformed(part(NEARBY_HOLDINGS_MESSAGE_FILES + 1));
    malformed({ ...part(0), files: ['not a hash'] });
  });

  it('abilities in a hello and a copy part', () => {
    const hello = EVERY[0]!;
    expect(parse({ ...hello, can: Array.from({ length: 64 }, (_, i) => `a${i}`) }).kind).toBe('message');
    malformed({ ...hello, can: Array.from({ length: 65 }, (_, i) => `a${i}`) });
    malformed({ ...hello, can: [''] });
    malformed({ t: 'copy-part', part: 'state', next: null, body: 'x'.repeat(NEARBY_COPY_PART_MAX_CHARS + 1) });
    // A rows part's seq is a whole number or absent, as an older sender sends it.
    expect(parse({ t: 'copy-part', part: 'rows', next: null, body: '[]' })).toEqual({ kind: 'message', message: { t: 'copy-part', part: 'rows', next: null, body: '[]' } });
    for (const seq of [1.5, '7', Number.MAX_SAFE_INTEGER + 1]) malformed({ t: 'copy-part', part: 'rows', next: null, body: '[]', seq });
  });

  it('ranges in a have: more than a phone stores, since a have is only a claim, and not without end', () => {
    const have = (n: number) => ({
      t: 'have', orgId: 'o', languageId: 'l', cursor: 0, claimedSeq: 0, revokedSeq: 0, holdings: {},
      vector: { [KEY]: { mark: 0, ahead: Array.from({ length: n }, (_, i) => [2 * i + 1, 2 * i + 1]) } }
    });
    expect(parse(have(256)).kind).toBe('message');
    malformed(have(257));
  });

  it('a page encodes only if a link can carry it', () => {
    const big = 'x'.repeat(NEARBY_MESSAGE_MAX);
    expect(() => encodeMessage({ t: 'revoked', text: big, kid: 'k', sig: SIG })).toThrow(/over the/);
  });
});

describe('hostile input', () => {
  const prototypeNow = () => Object.getOwnPropertyNames(Object.prototype).sort().join(',');
  const before = prototypeNow();
  afterEach(() => {
    expect(prototypeNow()).toBe(before);
    for (const k in {}) throw new Error(`Object.prototype gained ${k}`);
  });

  it('a member name in a have is malformed, and the parse changes no prototype', () => {
    const have = (vector: string, holdings = '{}') => `{"t":"have","orgId":"o","languageId":"l","cursor":0,"claimedSeq":0,"revokedSeq":0,"vector":${vector},"holdings":${holdings}}`;
    expect(parseJson(have('{}')).kind).toBe('message');
    const entry = '{"mark":1,"ahead":[]}';
    for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(parseJson(have(`{"${name}":${entry}}`)).kind).toBe('malformed');
      expect(parseJson(have('{}', `{"${name}":1}`)).kind).toBe('malformed');
    }
    expect(({} as Record<string, unknown>)['mark']).toBeUndefined();
  });

  it('a member name in a chain is malformed, and one in an event is for the door to refuse', () => {
    const batch = (chain: string, events: string) => `{"t":"batch","manifest":"{}","sig":"${SIG}","chain":${chain},"events":${events}}`;
    expect(parseJson(batch('[{"__proto__":{"a":1}}]', '[]')).kind).toBe('malformed');
    const hostile = parseJson(batch('[]', '[{"id":"constructor","__proto__":{"a":1}}]'));
    expect(hostile.kind).toBe('message');
    expect(parseJson(`{"t":"claims","text":"{}","kid":"constructor","sig":"${SIG}","events":[]}`).kind).toBe('malformed');
  });

  it('a known message built from what it read holds no extra field, even a __proto__ one', () => {
    const out = parseJson('{"t":"bye","reason":"done","__extra":1}');
    expect(out).toEqual({ kind: 'message', message: { t: 'bye', reason: 'done' } });
    expect(parseJson('{"t":"bye","reason":"done","__proto__":{"polluted":1}}').kind).toBe('malformed');
    // A later build may say another reason why: the bye still reads, without it.
    expect(parseJson('{"t":"bye","reason":"stopped","why":"later"}')).toEqual({ kind: 'message', message: { t: 'bye', reason: 'stopped' } });
    expect(parseJson('{"t":"final","summary":"00000000","waiting":false}')).toEqual({ kind: 'message', message: { t: 'final', summary: '00000000' } });
    for (const attempt of ['-1', '64', '1.5', '"0"']) expect(parseJson(`{"t":"no-link","attempt":${attempt}}`).kind).toBe('malformed');
  });

  it('any bytes give an answer and no throw', () => {
    fc.assert(fc.property(fc.uint8Array({ maxLength: 300 }), (bytes) => {
      expect(['message', 'unknown', 'malformed']).toContain(parseMessage(bytes).kind);
    }));
  });

  it('any JSON gives an answer and no throw, also under a real type', () => {
    const types = [...new Set(EVERY.map((m) => m.t))];
    fc.assert(fc.property(fc.constantFrom(...types), fc.dictionary(fc.constantFrom('protocol', 'can', 'vector', 'holdings', 'radios', 'chain', 'events', 'files', 'reason', 'key', 'sig', '__proto__', 'constructor'), fc.jsonValue()), (t, fields) => {
      expect(['message', 'malformed']).toContain(parseJson(JSON.stringify({ ...fields, t })).kind);
    }));
  });

  it('a value nested beyond any stack stays an answer', () => {
    expect(parseJson(`{"t":"bye","reason":${'['.repeat(200_000)}${']'.repeat(200_000)}}`).kind).toBe('malformed');
  });
});

describe('utf8Decode', () => {
  const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const standard = (bytes: Uint8Array): string | null => {
    try {
      return strict.decode(bytes);
    } catch {
      return null;
    }
  };

  it('reads what utf8Encode wrote', () => {
    fc.assert(fc.property(fc.string({ unit: 'grapheme' }), (s) => {
      expect(utf8Decode(utf8Encode(s))).toBe(s);
    }));
  });

  it('agrees with a strict decoder on any bytes, and refuses what it refuses', () => {
    const leading = fc.constantFrom(0x41, 0x7f, 0xc0, 0xc1, 0xc2, 0xdf, 0xe0, 0xed, 0xef, 0xf0, 0xf4, 0xf5, 0xff, 0x80, 0x9f, 0xa0, 0xbf);
    fc.assert(fc.property(fc.array(leading, { maxLength: 12 }), (list) => {
      const bytes = new Uint8Array(list);
      expect(utf8Decode(bytes)).toBe(standard(bytes));
    }), { numRuns: 2000 });
    fc.assert(fc.property(fc.uint8Array({ maxLength: 40 }), (bytes) => {
      expect(utf8Decode(bytes)).toBe(standard(bytes));
    }));
  });

  it('reads a long message whole', () => {
    const text = 'é👋x'.repeat(10_000);
    expect(utf8Decode(utf8Encode(text))).toBe(text);
  });
});
