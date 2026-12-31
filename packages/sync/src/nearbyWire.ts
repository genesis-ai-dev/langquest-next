import { isHash, objectMemberNameIn, type AnyEvent } from '@langquest-next/core';
import { isBase64url, NEARBY_BATCH_MAX_EVENTS, nearbyPayloadError, parseVector, utf8Encode, type ChainLink, type NearbyVector } from '@langquest-next/core/nearby';
import { NEARBY_MESSAGE_MAX, type HostDetails } from './nearbyLink';
import { isPacked, unpackMessage } from './nearbyPack';

/**
 * The messages between two phones (docs/nearby-sync-plan.md 5.12). UTF-8 JSON on a
 * sealed link. After the first store build this can only grow, through the protocol
 * range and the abilities in `hello`, because phones in the field keep speaking what
 * they shipped with: `hello` never loses a field.
 *
 * Everything off the wire is hostile. `parseMessage` builds each message from the
 * fields it knows, checks every list's size, and reads the maps into Maps. A `have`
 * is the one shape that differs on the wire, where its maps are JSON objects.
 * Events pass through as objects: the door judges them, one at a time, so that one
 * bad event costs itself and not the session. Chains pass through with only their
 * size and depth checked, for `checkChain`, which takes unknowns.
 */

/** The organization's nearby features a join grant may carry (`join-grant` `features`), as `org_features` names them. */
export const NEARBY_GRANT_FEATURES = ['nearby', 'nearby_join', 'nearby_open'] as const;

/**
 * The most passages a join grant names for the newcomer to work on (`join-grant` `kept`, 2026-11-25): a long book's
 * passages with room to spare, and at 256 characters an id well inside a message. Never lowered: a grant over it is
 * malformed on a phone that reads it.
 */
export const NEARBY_GRANT_KEPT_MAX = 1000;

/**
 * The passages one `units-held` message names at most (2026-11-30): at 256 characters an id, well inside a message.
 * Never lowered: a part over it is malformed on a phone that reads it.
 */
export const NEARBY_UNITS_HELD_MESSAGE = 2000;
/** The passages a phone says it holds whole, all parts together, at most: far above a whole Bible's. Past it the session ends. */
export const NEARBY_UNITS_HELD_MAX = 20_000;
/**
 * The addresses one `lib-held` message says their source refused, at most (2026-12-01): far above what one language's
 * guides name (Matthew's English FIA guides name 51 of 1,020), and with a full part's hashes still well inside
 * `NEARBY_MESSAGE_MAX` (about 700 KB of 1 MB). Never lowered: a part over it is malformed on a phone that reads it. A
 * phone with more says its newest.
 */
export const NEARBY_LINKS_REFUSED_MAX = 2000;

export type Message =
  | { t: 'hello'; protocol: { min: number; max: number }; can: string[]; reducerVersion: number; linesVersion: number; deviceId: string; wallMs: number; chain: ChainLink[]; proof: string }
  /** The initiator, in place of its hello, under an older generation. */
  | { t: 'you-first' }
  /** The hand-on, one hop: a newer generation of the session's language. */
  | { t: 'discovery-key'; gen: number; key: string }
  /**
   * `joinHotspot` is false on a disguised phone. `awdl` and `joinDirect` came with iPhones (phase 5): a phone
   * that names neither leaves them out, and an older phone drops them, so a plan offers them only when both name them.
   */
  /**
   * `soon`, from 2026-11-24 and only between phones whose Hellos name `files-when-wanted` (review P3): this phone wants
   * the link that moves files now (it takes a starting copy). Without it from either, the link waits for `wants`.
   */
  /**
   * From 2026-12-08, one switch (docs/decisions/2026-12-08-share-nearby-is-one-switch.md): `run`, this phone's person
   * tapped to share now; `hostsForRun`, under the switch this phone makes a hotspot for a partner whose `run` says so,
   * though it makes none otherwise; `joinsInRun`, under the switch this phone would join a partner's Wi-Fi once its person
   * taps. An older phone drops them, and a plan uses them only when both sides' say so.
   */
  | { t: 'arrange'; summary: string; radios: { directByName: boolean; band5: boolean; hotspot: boolean; joinHotspot: boolean; awdl?: boolean; joinDirect?: boolean; run?: boolean; hostsForRun?: boolean; joinsInRun?: boolean }; soon?: boolean }
  /**
   * After the events, between phones whose Hellos name `files-when-wanted` (review P3): whether this phone wants files; the
   * link that moves them comes up only if either does. `count`, from 2026-12-08: about how many recordings this phone
   * would take from the other and give it, for the card that asks a person to tap when no Wi-Fi link could carry them.
   */
  | { t: 'wants'; files: boolean; count?: number }
  /**
   * From 2026-12-29, only between phones whose Hellos both name `short-files`, still on the Bluetooth pipe after `wants`:
   * every recording this phone would take now, by hash and format, at most `NEARBY_SHORT_FILES_MAX`; `more`, that it wants
   * more than these (a guide's files, documents, a longer list), which only Wi-Fi carries. When neither says `more`, each
   * answers with `short-held`: for each file the other named, in order, its size here, 0 where it is not here.
   */
  | { t: 'short-ask'; files: [hash: string, format: string][]; more: boolean }
  | { t: 'short-held'; sizes: number[] }
  | ({ t: 'host'; attempt?: number /* the place in the arranged plan; the session refuses a host without it */ } & HostDetails)
  | { t: 'ready' }
  /**
   * From 2026-12-23: this phone's side of the attempt at a faster link is over with no link, so the two go on to the next
   * at once. Before, only the one that failed knew, and the other waited out the attempt's time: a minute for each network
   * an iPhone could not join. A phone from before ignores it, and waits as it did.
   */
  | { t: 'no-link'; attempt: number }
  /** `vector` and `holdings` (counters) are by install key. */
  | { t: 'have'; orgId: string; languageId: string; cursor: number; claimedSeq: number; revokedSeq: number; vector: NearbyVector; holdings: ReadonlyMap<string, number> }
  /** The Worker's list, sent only when the other's seq is lower. */
  | { t: 'revoked'; text: string; kid: string; sig: string }
  /** At most `NEARBY_HOLDINGS_MESSAGE_FILES` hashes a message; `sig` and `chain` on the last part. */
  /** `hold`, `sig` and `chain` on the last part: `hold` says whether the owner's "Hold teammates' recordings" row is on, and is signed. */
  | { t: 'holdings'; key: string; counter: number; files: string[]; more: boolean; hold?: boolean; sig?: string; chain?: ChainLink[] }
  | { t: 'holdings-end' }
  | { t: 'batch'; manifest: string; sig: string; chain: ChainLink[]; events: AnyEvent[] }
  /** The Worker's attestation; `events` may be a subset of its rows. */
  | { t: 'claims'; text: string; kid: string; sig: string; events: AnyEvent[] }
  | { t: 'events-done'; older: boolean }
  /**
   * From 2026-11-24, only between phones whose Hellos both name `library-files`, at the start of step 7: the library
   * files this phone holds that its language's documents name (`libraryFilesOf`), at most
   * `NEARBY_HOLDINGS_MESSAGE_FILES` a message, the last with `more` false. The other asks only for those, with `file-ask`.
   * `refused`, from 2026-12-01, on the first part only and only between phones whose Hellos both name `links-refused`:
   * the addresses its documents name whose source refused them (403 or 404), by key, with when by this phone's clock, so
   * a phone that never asked the source, a newcomer let in offline, stops waiting for files no teammate can bring.
   * An older phone ignores it.
   */
  | { t: 'lib-held'; files: string[]; more: boolean; refused?: [key: string, at: number][]; sizes?: number[] }
  /**
   * From 2026-12-29, only between phones whose Hellos both name `lib-list`, after the events and before `wants`, on any
   * link: `mine`, a fingerprint of all the library files this phone holds that its documents name, empty when they are more
   * than `NEARBY_LIBRARY_LIST_MAX`; `yours`, the fingerprint of the list this phone keeps of the other's, empty with none.
   */
  | { t: 'lib-print'; mine: string; yours: string }
  /**
   * After both `lib-print`, from a phone whose `mine` is not the other's `yours`: that list, by the start of each file's
   * key (`nearbyLibraryKeyOf`), with its size, 0 where not known; at most `NEARBY_LIBRARY_LIST_MESSAGE` a message, the last
   * with `more` false.
   */
  | { t: 'lib-list'; files: string[]; sizes: number[]; more: boolean }
  /**
   * From 2026-11-30, only between phones whose Hellos both name `units-held`, after `done` and before `final`: the
   * passages whose every recording this phone holds, at most `NEARBY_UNITS_HELD_MESSAGE` a message, the last with
   * `more` false. The other keeps the list under this phone's install key, so its Map can offer to save those passages
   * from this phone while the two are in range (docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md).
   */
  | { t: 'units-held'; units: string[]; more: boolean }
  | { t: 'file-ask'; transferId: string; hash: string; format: string }
  | { t: 'file-no'; transferId: string; reason: 'not-here' | 'not-referenced' | 'redacted' }
  | { t: 'files-done' }
  | { t: 'done' }
  /** `waiting`, from 2026-12-23: a phone was turned away `busy` here meanwhile, so the two leave each other a moment for it. */
  /**
   * Someone else waits for the phone that says it: it turned them away `busy` in this session. In step 7, once, so both phones
   * stop asking for files when their turn is over (`turnMs`), whichever of them asks. An older phone skips it.
   */
  | { t: 'waits' }
  | { t: 'final'; summary: string; waiting?: true }
  /** `why`, from 2026-12-23, beside `stopped`: a newcomer's phone could not keep the starting copy, so its inviter's screen does not say another teammate can finish it. */
  | { t: 'bye'; reason: 'done' | 'nothing' | 'busy' | 'protocol' | 'identity' | 'not-member' | 'stopped'; why?: 'not-kept' }
  // Phase 6, with the abilities let-in and starting-copy (section 14.1).
  /** The newcomer, first. */
  | { t: 'join-ask'; installKey: string; idSalt: string; profileId: string; deviceId: string; name: string; proof: string }
  /**
   * The inviter, after one tap; the pass is inside the chain. `features`, from 2026-11-24: the
   * organization's nearby features as the inviter's phone last heard them from the server, so a
   * phone that joined offline shares while LangQuest is open as the inviter's does (14.1). Absent
   * from an older inviter, and only names `NEARBY_GRANT_FEATURES` knows; an older newcomer ignores it.
   * `revoked`, also from 2026-11-24: the Worker's revocation list as the inviter's phone holds it,
   * exactly as a `revoked` message carries it, so the newcomer refuses a stolen phone before it meets
   * an honest teammate (review of 2026-11-24, item 11). The newcomer checks it against the Worker's
   * keys before it keeps it; absent from an older inviter, or when the inviter holds none.
   * `kept`, from 2026-11-25: the passages the inviter chose for the newcomer to work on, which the newcomer's phone keeps
   * offline before the steps after the copy, so their recordings come on the join's link
   * (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md). Each once, at most `NEARBY_GRANT_KEPT_MAX`;
   * absent from an older inviter or when none were chosen, and an older newcomer ignores it.
   */
  | { t: 'join-grant'; chain: ChainLink[]; proof: string; discoveryKey: string; gen: number; floor: number; features?: string[]; revoked?: { text: string; kid: string; sig: string }; kept?: string[] }
  /**
   * `held`, from 2026-11-24 and only to a phone whose Hello names `copy-library`: the sorted hashes of the documents
   * the language uses that the sender holds, as a JSON list, so the asker asks only for those. An older phone ends
   * the session on a part it does not know, so it is never asked.
   * `labels`, also from 2026-11-24 and only to a phone whose Hello names `copy-labels` (review item 13): what the
   * sender's phone keeps of the names its language's library items go by in the language `lang` (the app's language,
   * `library-labels:<lang>`), as a JSON list of `[key, { name, description? }]`. `lang` goes on no other part.
   * `shared`, also from 2026-11-24 and only to a phone whose Hello names `copy-shared` (review item 9): the rows of
   * what other organizations share that the sender keeps for the Bibles this language reads (`library-shared:material`,
   * other organizations' shared sources in the team's languages), as a JSON list.
   *
   * `sizes`, from 2026-12-11 and only to a phone whose Hello names `doc-sizes` (docs/offline-content-plan.md section 6):
   * for the item whose head is `hash`, each document below it that the sender holds, with its size by type and what the
   * sender holds of its files, as a JSON list (`docSizesText`). What a download's list from a teammate's phone says.
   */
  | { t: 'copy-ask'; part: 'state' | 'rows' | 'names' | 'doc' | 'held' | 'labels' | 'shared' | 'sizes'; stream?: string; after?: string; hash?: string; lang?: string }
  /**
   * `seq`, from 2026-11-24 and only on a `rows` part: the seq of the sender's checkpoint those rows belong to, so a
   * newcomer resumes a fill only from a teammate whose checkpoint its copy came from (review item 4). An older phone
   * ignores it, and an older sender leaves it out.
   */
  | { t: 'copy-part'; part: string; stream?: string; next: string | null; body: string; seq?: number }
  | { t: 'copy-no'; reason: 'versions' | 'not-filled' | 'not-allowed' | 'not-here' };

/** A message a phone does not know is ignored. A malformed one ends the session with `bye`. */
export type ParsedMessage = { kind: 'message'; message: Message } | { kind: 'unknown' } | { kind: 'malformed'; reason: string };

export const NEARBY_HOLDINGS_MESSAGE_FILES = 8000;
/** The library files one `lib-list` names at most (2026-12-29): about 26 KB packed, under two seconds of a slow Bluetooth pipe. */
export const NEARBY_LIBRARY_LIST_MESSAGE = 2000;
/** The most a phone says over `lib-list` (2026-12-29): about 130 KB packed. One that holds more says so only over Wi-Fi (`lib-held`). */
export const NEARBY_LIBRARY_LIST_MAX = 10_000;
/** The files one `short-ask` names at most (2026-12-29): with more wanted, Wi-Fi carries them. */
export const NEARBY_SHORT_FILES_MAX = 100;
export const NEARBY_COPY_PART_MAX_CHARS = 900 * 1024;
/** `checkChain` stops at 2; a little room, so a longer form can be refused by name. */
const MAX_LINKS = 4;
const MAX_ABILITIES = 64;
/** What an event's own fields may hold (`EVENT_FIELD_MAX_CHARS`), for ids and labels here. */
const MAX_FIELD_CHARS = 256;
/**
 * A phone stores at most 32 ranges an entry today, as an argument. A `have` is
 * only a claim and that number can grow in a later build, so the wire allows more.
 */
const MAX_WIRE_RANGES = 256;
/** A transfer id and a format go into a file's staging name and a native call, so they hold no path. */
const TRANSFER_ID = /^[A-Za-z0-9_-]{1,64}$/;
const FORMAT = /^[a-z0-9]{1,8}$/;
/** The start of a library file's key (`nearbyLibraryKeyOf`), and as long a list's fingerprint. */
const SHORT_KEY = /^[0-9a-f]{16}$/;
const isShortKey = (v: unknown): v is string => typeof v === 'string' && SHORT_KEY.test(v);
const SUMMARY = /^[0-9a-f]{8}$/;
/** A language code as the app names one (`eng`, `fr`, `zh-Hans`): it goes into a saved key's name, so it holds nothing else. */
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8}){0,3}$/;
const isLang = (v: unknown): v is string => typeof v === 'string' && LANG.test(v);

type Raw = Record<string, unknown>;

const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isText = (v: unknown, max = MAX_FIELD_CHARS): v is string => typeof v === 'string' && v.length <= max;
const isId = (v: unknown): v is string => isText(v) && v !== '';
const isSig = (v: unknown): v is string => isBase64url(v, 64);
const isKey = (v: unknown): v is string => isBase64url(v, 32);
/** `canonicalJson` recurses over a link when it is checked, so depth is bounded here as it is for an event. */
const isChain = (v: unknown): v is ChainLink[] => Array.isArray(v) && v.length <= MAX_LINKS && v.every(isRaw) && nearbyPayloadError(v) === null;
const isEvents = (v: unknown): v is AnyEvent[] => Array.isArray(v) && v.length <= NEARBY_BATCH_MAX_EVENTS && v.every(isRaw);
const isOneOf = <T extends string>(v: unknown, values: readonly T[]): v is T => (values as readonly unknown[]).includes(v);
const optional = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } => (value === undefined ? {} : ({ [key]: value } as { [P in K]?: V }));
const optionalIs = (v: unknown, is: (x: unknown) => boolean) => v === undefined || is(v);

function parseCounters(raw: unknown): ReadonlyMap<string, number> | null {
  if (!isRaw(raw)) return null;
  const out = new Map<string, number>();
  for (const [key, counter] of Object.entries(raw)) {
    if (!isKey(key) || !isCount(counter)) return null;
    out.set(key, counter);
  }
  return out;
}

/** The fields of one message: null when one of them is not what it should be, undefined when no phone here knows `t`. */
function read(t: string, o: Raw): Message | null | undefined {
  switch (t) {
    case 'hello': {
      const p = o['protocol'];
      if (!isRaw(p) || !isCount(p['min']) || !isCount(p['max'])) return null;
      const can = o['can'];
      if (!Array.isArray(can) || can.length > MAX_ABILITIES || !can.every((a) => isId(a))) return null;
      // On a QR link, and only there, `deviceId`, `chain` and `proof` are empty until the grant.
      const { reducerVersion, linesVersion, deviceId, wallMs, chain, proof } = o;
      if (!isCount(reducerVersion) || !isCount(linesVersion) || !isText(deviceId) || !isCount(wallMs) || !isChain(chain) || !(proof === '' || isSig(proof))) return null;
      return { t, protocol: { min: p['min'], max: p['max'] }, can: can as string[], reducerVersion, linesVersion, deviceId, wallMs, chain, proof };
    }
    case 'you-first': case 'ready': case 'holdings-end': case 'files-done': case 'waits': case 'done':
      return { t };
    case 'wants': {
      const count = o['count'];
      if (typeof o['files'] !== 'boolean' || !optionalIs(count, (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0)) return null;
      return { t, files: o['files'], ...optional('count', count as number | undefined) };
    }
    case 'short-ask': {
      const { files, more } = o;
      const isAsk = (f: unknown) => Array.isArray(f) && f.length === 2 && isHash(f[0]) && isText(f[1]) && FORMAT.test(f[1]);
      if (typeof more !== 'boolean' || !Array.isArray(files) || files.length > NEARBY_SHORT_FILES_MAX || !files.every(isAsk)) return null;
      return { t, files: files as [string, string][], more };
    }
    case 'short-held': {
      const { sizes } = o;
      return Array.isArray(sizes) && sizes.length <= NEARBY_SHORT_FILES_MAX && sizes.every(isCount) ? { t, sizes: sizes as number[] } : null;
    }
    case 'discovery-key': {
      // `handedKeyHolds` judges the number and the key, and a failure there ends nothing.
      const { gen, key } = o;
      return typeof gen === 'number' && isText(key) ? { t, gen, key } : null;
    }
    case 'arrange': {
      const r = o['radios'];
      if (!isRaw(r) || !isSummary(o['summary'])) return null;
      const { directByName, band5, hotspot, joinHotspot, awdl, joinDirect, run, hostsForRun, joinsInRun } = r;
      if (typeof directByName !== 'boolean' || typeof band5 !== 'boolean' || typeof hotspot !== 'boolean' || typeof joinHotspot !== 'boolean') return null;
      const flag = (v: unknown) => optionalIs(v, (x) => typeof x === 'boolean');
      if (!flag(awdl) || !flag(joinDirect) || !flag(run) || !flag(hostsForRun) || !flag(joinsInRun)) return null;
      const soon = o['soon'];
      if (!optionalIs(soon, (v) => typeof v === 'boolean')) return null;
      return {
        t, summary: o['summary'], radios: {
          directByName, band5, hotspot, joinHotspot, ...optional('awdl', awdl as boolean | undefined), ...optional('joinDirect', joinDirect as boolean | undefined),
          ...optional('run', run as boolean | undefined), ...optional('hostsForRun', hostsForRun as boolean | undefined), ...optional('joinsInRun', joinsInRun as boolean | undefined)
        },
        ...optional('soon', soon as boolean | undefined)
      };
    }
    case 'host': {
      const { kind, attempt, ssid, passphrase, port, band, security } = o;
      if (!isOneOf(kind, ['wifi-direct', 'hotspot', 'awdl', 'bluetooth'] as const)) return null;
      const isPort = (v: unknown) => isCount(v) && v <= 65535;
      const isAttempt = (v: unknown) => isCount(v) && v < 64;
      if (![ssid, passphrase, band, security].every((v) => optionalIs(v, isText)) || !optionalIs(port, isPort) || !optionalIs(attempt, isAttempt)) return null;
      return {
        t, kind, ...optional('attempt', attempt as number | undefined), ...optional('ssid', ssid as string | undefined), ...optional('passphrase', passphrase as string | undefined), ...optional('port', port as number | undefined),
        ...optional('band', band as string | undefined), ...optional('security', security as string | undefined)
      };
    }
    case 'have': {
      const { orgId, languageId, cursor, claimedSeq, revokedSeq } = o;
      if (!isId(orgId) || !isId(languageId) || !isCount(cursor) || !isCount(claimedSeq) || !isCount(revokedSeq)) return null;
      const vector = parseVector(o['vector'], { maxRanges: MAX_WIRE_RANGES });
      const holdings = parseCounters(o['holdings']);
      return vector && holdings ? { t, orgId, languageId, cursor, claimedSeq, revokedSeq, vector, holdings } : null;
    }
    case 'revoked': {
      const { text, kid, sig } = o;
      return typeof text === 'string' && isId(kid) && isSig(sig) ? { t, text, kid, sig } : null;
    }
    case 'lib-held': {
      const { files, more, refused, sizes } = o;
      if (typeof more !== 'boolean' || !Array.isArray(files) || files.length > NEARBY_HOLDINGS_MESSAGE_FILES || !files.every((f) => isHash(f))) return null;
      const isRefusal = (r: unknown) => Array.isArray(r) && r.length === 2 && isHash(r[0]) && isCount(r[1]);
      if (!optionalIs(refused, (r) => Array.isArray(r) && r.length <= NEARBY_LINKS_REFUSED_MAX && r.every(isRefusal))) return null;
      // One size a file, 0 where the sender does not know it (`lib-held-sizes`, 2026-12-16).
      if (!optionalIs(sizes, (s) => Array.isArray(s) && s.length === files.length && s.every(isCount))) return null;
      return { t, files: files as string[], more, ...optional('refused', refused as [string, number][] | undefined), ...optional('sizes', sizes as number[] | undefined) };
    }
    case 'lib-print': {
      const { mine, yours } = o;
      const isPrint = (v: unknown): v is string => v === '' || isShortKey(v);
      return isPrint(mine) && isPrint(yours) ? { t, mine, yours } : null;
    }
    case 'lib-list': {
      const { files, sizes, more } = o;
      if (typeof more !== 'boolean' || !Array.isArray(files) || files.length > NEARBY_LIBRARY_LIST_MESSAGE || !files.every(isShortKey)) return null;
      return Array.isArray(sizes) && sizes.length === files.length && sizes.every(isCount) ? { t, files: files as string[], sizes: sizes as number[], more } : null;
    }
    case 'units-held': {
      const { units, more } = o;
      if (typeof more !== 'boolean' || !Array.isArray(units) || units.length > NEARBY_UNITS_HELD_MESSAGE || !units.every(isId)) return null;
      return { t, units: units as string[], more };
    }
    case 'holdings': {
      const { key, counter, files, more, hold, sig, chain } = o;
      if (!isKey(key) || !isCount(counter) || typeof more !== 'boolean') return null;
      if (!Array.isArray(files) || files.length > NEARBY_HOLDINGS_MESSAGE_FILES || !files.every((f) => isHash(f))) return null;
      if (!optionalIs(hold, (h): h is boolean => typeof h === 'boolean') || !optionalIs(sig, isSig) || !optionalIs(chain, isChain)) return null;
      return {
        t, key, counter, files: files as string[], more, ...optional('hold', hold as boolean | undefined), ...optional('sig', sig as string | undefined), ...optional('chain', chain as ChainLink[] | undefined)
      };
    }
    case 'batch': {
      const { manifest, sig, chain, events } = o;
      return typeof manifest === 'string' && isSig(sig) && isChain(chain) && isEvents(events) ? { t, manifest, sig, chain, events } : null;
    }
    case 'claims': {
      const { text, kid, sig, events } = o;
      return typeof text === 'string' && isId(kid) && isSig(sig) && isEvents(events) ? { t, text, kid, sig, events } : null;
    }
    case 'events-done':
      return typeof o['older'] === 'boolean' ? { t, older: o['older'] } : null;
    case 'file-ask': {
      const { transferId, hash, format } = o;
      return isTransferId(transferId) && isHash(hash) && isText(format) && FORMAT.test(format) ? { t, transferId, hash, format } : null;
    }
    case 'file-no': {
      const { transferId, reason } = o;
      return isTransferId(transferId) && isOneOf(reason, ['not-here', 'not-referenced', 'redacted'] as const) ? { t, transferId, reason } : null;
    }
    case 'final':
      return isSummary(o['summary']) && optionalIs(o['waiting'], (v) => typeof v === 'boolean') ? { t, summary: o['summary'], ...(o['waiting'] === true ? { waiting: true as const } : {}) } : null;
    case 'bye':
      // A reason why this build does not know is left out, so a later one may say more.
      if (!optionalIs(o['why'], isText)) return null;
      return isOneOf(o['reason'], ['done', 'nothing', 'busy', 'protocol', 'identity', 'not-member', 'stopped'] as const) ? { t, reason: o['reason'], ...(o['why'] === 'not-kept' ? { why: o['why'] } : {}) } : null;
    case 'no-link':
      return isCount(o['attempt']) && o['attempt'] < 64 ? { t, attempt: o['attempt'] } : null;
    case 'join-ask': {
      const { installKey, idSalt, profileId, deviceId, name, proof } = o;
      return isKey(installKey) && isBase64url(idSalt, 16) && isId(profileId) && isId(deviceId) && isText(name) && isSig(proof)
        ? { t, installKey, idSalt, profileId, deviceId, name, proof } : null;
    }
    case 'join-grant': {
      const { chain, proof, discoveryKey, gen, floor, features, revoked, kept } = o;
      if (!(isChain(chain) && isSig(proof) && isKey(discoveryKey) && isCount(gen) && isCount(floor))) return null;
      // A list of names, or none: a field of another kind is malformed, as in every message. Of the names, only those
      // this build knows, each once, so a later build's feature leaves the grant standing.
      if (features !== undefined && !(Array.isArray(features) && features.length <= 16 && features.every((f) => typeof f === 'string'))) return null;
      const known = [...new Set(((features ?? []) as string[]).filter((f) => (NEARBY_GRANT_FEATURES as readonly string[]).includes(f)))];
      // The revocation list as a `revoked` message carries it, or none; its signature is checked by the session.
      if (revoked !== undefined && !(isRaw(revoked) && typeof revoked['text'] === 'string' && isId(revoked['kid']) && isSig(revoked['sig']))) return null;
      const r = revoked as Raw | undefined;
      const list = r === undefined ? undefined : { text: r['text'] as string, kid: r['kid'] as string, sig: r['sig'] as string };
      // The passages chosen for the newcomer, or none: ids, each once, at most NEARBY_GRANT_KEPT_MAX (2026-11-25).
      if (kept !== undefined && !(Array.isArray(kept) && kept.length <= NEARBY_GRANT_KEPT_MAX && kept.every(isId))) return null;
      const units = [...new Set((kept ?? []) as string[])];
      return { t, chain, proof, discoveryKey, gen, floor, ...(known.length ? { features: known } : {}), ...optional('revoked', list), ...(units.length ? { kept: units } : {}) };
    }
    case 'copy-ask': {
      const { part, stream, after, hash, lang } = o;
      if (!isOneOf(part, ['state', 'rows', 'names', 'doc', 'held', 'labels', 'shared', 'sizes'] as const) || !optionalIs(stream, isText) || !optionalIs(after, isText) || !optionalIs(hash, isHash)) return null;
      if (!optionalIs(lang, isLang)) return null;
      return {
        t, part, ...optional('stream', stream as string | undefined), ...optional('after', after as string | undefined), ...optional('hash', hash as string | undefined),
        ...optional('lang', lang as string | undefined)
      };
    }
    case 'copy-part': {
      const { part, stream, next, body, seq } = o;
      if (!isId(part) || !optionalIs(stream, isText) || !(next === null || isText(next)) || !isText(body, NEARBY_COPY_PART_MAX_CHARS) || !optionalIs(seq, isCount)) return null;
      return { t, part, ...optional('stream', stream as string | undefined), next, body, ...optional('seq', seq as number | undefined) };
    }
    case 'copy-no':
      return isOneOf(o['reason'], ['versions', 'not-filled', 'not-allowed', 'not-here'] as const) ? { t, reason: o['reason'] } : null;
    default:
      return undefined;
  }
}

function isSummary(v: unknown): v is string {
  return typeof v === 'string' && SUMMARY.test(v);
}

function isTransferId(v: unknown): v is string {
  return typeof v === 'string' && TRANSFER_ID.test(v);
}

/**
 * UTF-8 bytes as a string, or null when they are not valid UTF-8. Sync assumes no
 * `TextDecoder` on the runtimes it runs on, and a decoder that patched bad bytes
 * would hand on text its sender never wrote.
 */
export function utf8Decode(bytes: Uint8Array): string | null {
  const parts: string[] = [];
  let units: number[] = [];
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i]!;
    const extra = b < 0x80 ? 0 : b >= 0xc2 && b <= 0xdf ? 1 : b >= 0xe0 && b <= 0xef ? 2 : b >= 0xf0 && b <= 0xf4 ? 3 : -1;
    if (extra < 0 || i + extra >= bytes.length) return null;
    let c = extra === 0 ? b : b & (0x3f >> extra);
    for (let k = 1; k <= extra; k++) {
      const next = bytes[i + k]!;
      if ((next & 0xc0) !== 0x80) return null;
      c = (c << 6) | (next & 0x3f);
    }
    // Overlong forms, surrogates and past the last code point.
    if ((extra === 2 && c < 0x800) || (extra === 3 && (c < 0x10000 || c > 0x10ffff)) || (c >= 0xd800 && c <= 0xdfff)) return null;
    if (c < 0x10000) units.push(c);
    else units.push(0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 0x3ff));
    i += extra + 1;
    if (units.length >= 8192) {
      parts.push(String.fromCharCode(...units));
      units = [];
    }
  }
  parts.push(String.fromCharCode(...units));
  return parts.join('');
}

/** A message as bytes for `NearbyLink.send`. Senders close pages well under the ceiling, so going over it is a bug here and not something a teammate did. */
export function encodeMessage(m: Message): Uint8Array {
  const wire = m.t === 'have' ? { ...m, vector: Object.fromEntries(m.vector), holdings: Object.fromEntries(m.holdings) } : m;
  const bytes = utf8Encode(JSON.stringify(wire));
  if (bytes.length > NEARBY_MESSAGE_MAX) throw new RangeError(`${m.t} message of ${bytes.length} bytes is over the ${NEARBY_MESSAGE_MAX} a link carries`);
  return bytes;
}

/** Never throws. Member names are refused everywhere but inside events, which the door refuses one at a time. */
export function parseMessage(sent: Uint8Array): ParsedMessage {
  if (sent.length > NEARBY_MESSAGE_MAX) return { kind: 'malformed', reason: 'too large' };
  // One a teammate packed for the Bluetooth pipe (nearbyPack.ts), which is no larger unpacked than a plain one may be.
  const bytes = isPacked(sent) ? unpackMessage(sent) : sent;
  if (bytes === null) return { kind: 'malformed', reason: 'badly packed' };
  const text = utf8Decode(bytes);
  if (text === null) return { kind: 'malformed', reason: 'not UTF-8' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: 'malformed', reason: 'not JSON' };
  }
  if (!isRaw(raw) || typeof raw['t'] !== 'string') return { kind: 'malformed', reason: 'no type' };
  const t = raw['t'];
  const message = read(t, raw);
  if (message === undefined) return { kind: 'unknown' };
  if (message === null) return { kind: 'malformed', reason: `bad ${t}` };
  const named = t === 'batch' || t === 'claims' ? objectMemberNameIn([raw['chain'], raw['kid']]) : objectMemberNameIn(raw);
  return named === null ? { kind: 'message', message } : { kind: 'malformed', reason: `${t} uses a member name` };
}
