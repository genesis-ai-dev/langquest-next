import type { OrgState } from '@langquest-next/core';
import { summaryOf, summaryText, type ChainLink, type DiscoveryKey, type Holdings, type RevocationList } from '@langquest-next/core/nearby';
import { ensureDeviceId, type SyncInspection } from '@langquest-next/sync';
import {
  libraryLinkKey, nearbyFirstDayWithin, nearbyGreetDue, nearbyKeepOf, nearbyLibraryKeyOf, NEARBY_DIAG_SCHEMA, NEARBY_OPEN_FILE_BYTES, NearbyRoom, NearbySession, type FindTunables, type NearbyDiagInput, type NearbyCrypto, type NearbyGate, type NearbyGenerations, type NearbyRoomEvent,
  type NearbyLibraryHeld, type NearbyRoomFacts, type NearbySessionReport, type NearbySigner, type NearbyCopySource, type NearbyLibrary, type StartingCopyTarget
} from '@langquest-next/sync/nearby';
import * as Crypto from 'expo-crypto';
import { diagnostics } from '../diagnostics/diagnostics';
import { keepFindKeys } from '../server/lock';
import { readFindKeys } from '../server/nearbySecrets';
import { getStore } from '../storage/store';
import type { NearbyLanguage } from '../sync/useLanguage';
import type { PhoneRadio } from './nearbyLink.native';
import { parseFindKeys, type FindKey } from './nearbyModel';
import { holdsCertificate, nearbyGateFor, phoneCrypto, phoneSignerFor, readChains, readRevoked, ROOT_KEYS } from './nearbyPhone.native';
import { certOrgSeqOf, listedKey, namesOf, NEARBY_RADIO_TUNABLES, nearbyOffered, openFileBytesOf, orgSeqHereOf, libraryWantedOf, radiosFor, recordUnless, roomLimitsFor, swapOf, unitsWantedOf, type RoomMode } from './nearbyRunModel';
import { nearbyBatteryNow, nearbyPluggedNow } from './nearbyBattery.native';
import { noteAwdlLink } from './nearbyAwdl.native';
import { noteExpected } from '../diagnostics/report';

/**
 * Share nearby's room for the open language, from the phone's identity pieces
 * (docs/nearby-sync-plan.md 5.5, 5.8, 5.11, 5.12): its crypto, the signer and certificate for
 * this organization, the door's lookup with `orgSeqHere` as the organization's cursor or
 * checkpoint, the Worker's keys, the revocation list, this language's discovery key with its
 * generations, the language session's client as its port and its file moves. A plain module:
 * `useNearby` decides when the room runs (`radiosMayRun`) and turns what it reports into the
 * screen's data, and `useNearbyWhileOpen` runs it quietly while LangQuest is open (`openMayRun`,
 * 15.6). Nothing here logs a key.
 */

/** Find's times and retries, from JavaScript so the real-phone test can move them (5.12, Find; starting guesses). */
export const NEARBY_FIND: FindTunables = {
  rotateMinMs: 240_000, rotateMaxMs: 360_000, scanStartGapMs: 6_000, scanRestartMs: 1_500_000, connectRetries: 2, connectable: 'always'
};

const where = (orgId: string, languageId: string) => `${orgId}/${languageId}`;

/** This language's discovery key on this phone, or null (5.12, Generations). */
export async function findKeyFor(actorId: string, orgId: string, languageId: string): Promise<FindKey | null> {
  return parseFindKeys(await readFindKeys(actorId))[where(orgId, languageId)] ?? null;
}

/** Share nearby is offered: a certificate for this organization and a discovery key for this language. */
export async function nearbyOfferedFor(actorId: string, orgId: string, languageId: string): Promise<boolean> {
  if (!actorId || !orgId || !languageId) return false;
  await readChains(actorId);
  return nearbyOffered(holdsCertificate(actorId, orgId), await findKeyFor(actorId, orgId, languageId));
}

/** A key handed on after Hello (5.12, the hand-on): its `gen` and key, `direct: false`, and the `floor` left as it was. */
async function keepHandedKey(actorId: string, orgId: string, languageId: string, handed: DiscoveryKey): Promise<FindKey | null> {
  const held = parseFindKeys(await readFindKeys(actorId));
  const before = held[where(orgId, languageId)];
  if (!before || handed.gen <= before.gen) return before ?? null;
  const next: FindKey = { gen: handed.gen, key: handed.key, floor: before.floor, direct: false };
  return await keepFindKeys(actorId, JSON.stringify({ ...held, [where(orgId, languageId)]: next })) ? next : before;
}

export interface NearbyPieces {
  crypto: NearbyCrypto;
  signer: NearbySigner;
  chain: ChainLink[];
  gate: NearbyGate;
  revoked: RevocationList | null;
  deviceId: string;
  findKey: FindKey;
  orgSeqHere: number;
}

export type NearbyPiecesAnswer = { ok: true; pieces: NearbyPieces } | { ok: false; why: 'no-key' | 'no-certificate' };

/** Everything the room needs that is the phone's own, read once at each start. */
export async function nearbyPiecesFor(o: { actorId: string; orgId: string; languageId: string; org: OrgState; inspectOrg: () => Promise<SyncInspection | null> }): Promise<NearbyPiecesAnswer> {
  const crypto = await phoneCrypto();
  if (!crypto) return { ok: false, why: 'no-key' };
  const chain = (await readChains(o.actorId))[o.orgId] as ChainLink[] | undefined;
  const findKey = await findKeyFor(o.actorId, o.orgId, o.languageId);
  // Only someone signed in opens Share nearby, and their chain is the one Hello sends; the signer also holds the chain of
  // everyone else on this phone with a certificate here, so their unsent work is signed too (Carl's answer 5).
  const signer = await phoneSignerFor(o.orgId, o.actorId);
  if (!chain || !findKey || !signer) return { ok: false, why: 'no-certificate' };
  const orgSeqHere = orgSeqHereOf(await o.inspectOrg());
  const [gate, revoked, deviceId] = await Promise.all([
    nearbyGateFor(o.orgId, o.org, orgSeqHere),
    readRevoked(o.orgId).then((r) => r?.list ?? null),
    getStore().then((store) => ensureDeviceId(store, () => Crypto.randomUUID()))
  ]);
  return { ok: true, pieces: { crypto, signer, chain, gate, revoked, deviceId, findKey, orgSeqHere } };
}

export interface NearbyRoomArgs {
  radio: PhoneRadio;
  pieces: NearbyPieces;
  language: NearbyLanguage;
  actorId: string;
  orgId: string;
  languageId: string;
  /** Wears a cover: stops sooner, and never joins a hotspot (Carl's answer 15). */
  worn: boolean;
  /**
   * Share nearby's screen, or quietly while LangQuest is open (15.6): no tap, no hotspot, no iPhone joining an
   * Android's Wi-Fi, and about 100 MB of files a session on battery.
   */
  mode?: RoomMode;
  /** While LangQuest is open: Apple's direct Wi-Fi has come up on this iPhone before (`awdlAnswered`), so two iPhones may use it (2026-12-04). */
  awdlAnswered?: boolean;
  /**
   * While LangQuest is open: Hello refuses a teammate whose certificate was issued longer ago than
   * this, by the clock Hello reads (15.8, the security review of 2026-11-23).
   */
  freshWithinMs?: number;
  /** Diagnostics record nothing while this says so: a room stopped because a cover went on must not date it (decision 235). */
  silent?: () => boolean;
  /**
   * Share nearby on a phone that may share while LangQuest is open (`notesMetOf`, 15.8): Hello
   * notes the day each teammate is met, kept this long, and the room greets a teammate not met
   * for half of it, with nothing to swap, so the quiet mode goes on taking them. Never while open.
   */
  notesMetForMs?: number;
  report(event: NearbyRoomEvent): void;
  progress(report: Readonly<NearbySessionReport>): void;
  /** Phase 6: what this phone sends a newcomer as a starting copy after an ordinary Hello, to whoever passed its read gate (14.1, 4). */
  copy?: NearbyCopySource;
  /** Phase 6: this phone's own starting copy is not whole yet, and a teammate on the same versions finishes it (14.1, 3). */
  takeCopy?: Omit<StartingCopyTarget, 'sha256'>;
  /** Any member: the library documents its language uses, served to a teammate and asked of one (14.1, 2026-11-24). */
  library?: NearbyLibrary;
}

/** The switch's limit of file bytes for a session opening now: none on power (`openFileBytesOf`), none on Share nearby. */
function fileBytesOf(mode: RoomMode): { fileBytes?: number } {
  const limit = mode === 'open' ? openFileBytesOf(NEARBY_OPEN_FILE_BYTES, nearbyPluggedNow()) : undefined;
  return limit === undefined ? {} : { fileBytes: limit };
}

/**
 * Share nearby's field diagnostics for one language (packages/sync/src/nearbyDiag.ts): counts and
 * codes, filed under the organization and language as other records are. The recorder takes the
 * `nearby` kind only here, so no other build carries its schema.
 */
export function nearbyDiagFor(orgId: string, languageId: string): (input: NearbyDiagInput) => void {
  diagnostics.allow(NEARBY_DIAG_SCHEMA);
  return (input) => diagnostics.record('nearby', { orgId, streamId: languageId, ...input });
}

const time = { now: () => Date.now(), sleep: (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }) };

/** How long the teammates whose passages held whole this phone keeps are read once for, by the room's turns. */
const UNITS_KNOWN_FRESH_MS = 30_000;

/** How long a summary worked out with no write since stands, at most: a write some path makes without the client's knowing is caught by then. */
const SUMMARY_FRESH_MS = 60_000;

/** The room's facts from the language's store, as a session works them out: the summary after signing, and holdings for what each side lacks. */
function factsOf(a: NearbyRoomArgs, keep: ReturnType<typeof nearbyKeepOf>, names: () => Promise<ReadonlyMap<string, string>>, notesMetForMs: number | undefined): NearbyRoomFacts {
  const { client } = a.language;
  const { crypto, signer, revoked } = a.pieces;
  let holdings: Holdings = new Map();
  // The summary as last worked out, and the writes it was worked out after (2026-11-24 review, P1): every 2-second tick
  // signed under the language's lock and read every holdings entry, though nothing had changed between ticks.
  let last: { stamp: string; at: number; summary: string } | null = null;
  let lists: { at: number; held: readonly { key: string; units: readonly string[] }[]; keys: ReadonlySet<string> } | null = null;
  // The passages kept here and not held whole, worked out again once the files here change, or a half minute on (2026-11-30).
  let lacking: { at: number; files: string | null; units: readonly string[] } | null = null;
  // The library files each teammate said its phone holds (`nearbyLibHeld`, 2026-12-01), read at most every half minute.
  let libraryLists: { at: number; held: readonly NearbyLibraryHeld[] } | null = null;
  const listsNow = async () => {
    const now = Date.now();
    if (!lists || now - lists.at >= UNITS_KNOWN_FRESH_MS) {
      const held = await keep.unitsHeld!();
      lists = { at: now, held, keys: new Set(held.map((u) => u.key)) };
    }
    return lists;
  };
  return {
    ...(notesMetForMs !== undefined ? {
      async greetDue() {
        const now = client.nearbyHelloNow;
        return nearbyGreetDue(await keep.met(nearbyFirstDayWithin(now, notesMetForMs)), now, notesMetForMs);
      }
    } : {}),
    async summary() {
      const now = Date.now();
      if (last && last.stamp === client.writeStamp && now - last.at < SUMMARY_FRESH_MS) return last.summary;
      await client.signUnsigned(signer);
      holdings = await keep.holdings();
      const { cursor, claimedSeq, vector } = await client.nearbyHave();
      const summary = await summaryOf(summaryText(Math.max(cursor, claimedSeq), vector, holdings, (await keep.revoked())?.list.seq ?? 0), crypto.sha256);
      // After the signing, which writes: the stamp the next tick finds when nothing more was written.
      last = { stamp: client.writeStamp, at: now, summary };
      return summary;
    },
    peers: () => keep.peers(),
    async knownKeys() {
      const { vector } = await client.nearbyHave();
      return [...new Set([...vector.keys(), ...holdings.keys(), ...(await names()).keys()])];
    },
    swap: (key) => swapOf(holdings, crypto.publicKey, key),
    listed: (key) => listedKey(revoked, key),
    // Teammates whose passages held whole this phone keeps (`units-held`): one with none is met once a run to learn them (2026-11-30).
    // Read at most every half minute, not every tick: a pair that just finished is spent for the run already.
    ...(a.language.moves?.unitsHeld && keep.unitsHeld ? {
      async unitsKnown() {
        const { keys } = await listsNow();
        return (key: string) => keys.has(key);
      }
    } : {}),
    // Passages kept here that a teammate said its phone holds whole: worth a session with it, as no summary says (2026-11-30).
    ...(a.language.moves?.unitsHeld && a.language.moves.keptLacking && keep.unitsHeld ? {
      async unitsWanted() {
        const moves = a.language.moves!;
        const now = Date.now();
        const files = moves.fingerprint?.() ?? null;
        if (!lacking || lacking.files !== files || now - lacking.at >= UNITS_KNOWN_FRESH_MS) lacking = { at: now, files, units: await moves.keptLacking!() };
        return unitsWantedOf((await listsNow()).held, lacking.units);
      }
    } : {}),
    // Library files kept passages here need that a teammate said its phone holds: worth a session with it, as no summary
    // says (2026-12-01). What is lacking is worked out each turn, so a file just come does not draw another session.
    ...(a.language.moves?.libraryLacking && keep.libraryHeld ? {
      async libraryWanted() {
        const now = Date.now();
        if (!libraryLists || now - libraryLists.at >= UNITS_KNOWN_FRESH_MS) libraryLists = { at: now, held: await keep.libraryHeld!() };
        const { held } = libraryLists;
        if (held.length === 0) return () => [];
        const { files, links } = await a.language.moves!.libraryLacking!();
        const keys = [...files, ...await Promise.all(links.map((url) => libraryLinkKey(crypto.sha256, url)))];
        return libraryWantedOf(held, keys, nearbyLibraryKeyOf);
      }
    } : {})
  };
}

/** `nearbyNames:<orgId>`: install key to person, filled from every checked chain. */
export async function nearbyNamesOf(language: NearbyLanguage, orgId: string): Promise<ReadonlyMap<string, string>> {
  return namesOf(await language.client.nearbyMeta(`nearbyNames:${orgId}`));
}

export function nearbyRoomOf(a: NearbyRoomArgs): NearbyRoom {
  const { radio, pieces, language, orgId, languageId, actorId, worn } = a;
  const mode = a.mode ?? 'screen';
  const { client, moves } = language;
  const keep = nearbyKeepOf(client, { orgId, streamId: languageId });
  let key = pieces.findKey;
  const certOrgSeq = certOrgSeqOf(pieces.chain);
  // Only Share nearby notes a day: a quiet meeting must not keep a taken phone in by itself.
  const notesMetForMs = mode === 'screen' ? a.notesMetForMs : undefined;
  return new NearbyRoom({
    radio, crypto: pieces.crypto, keys: () => ({ gen: key.gen, key: key.key, floor: key.floor }),
    // A file gained since two teammates finished makes them meet again, as no summary says it (2026-11-25).
    facts: { ...factsOf(a, keep, () => nearbyNamesOf(language, orgId), notesMetForMs), filesFingerprint: () => moves?.fingerprint?.() ?? null },
    ...roomLimitsFor(worn, mode),
    mode,
    // An iPhone's awdl and joinDirect go through as its module says them, joinDirect while the tunable allows it. While
    // open, no joinDirect, and awdl only once a link has come up on this phone, so it asks nothing (2026-12-04).
    radios: (caps) => radiosFor(caps, worn, NEARBY_RADIO_TUNABLES, mode === 'open' ? { awdlAnswered: a.awdlAnswered === true } : null),
    find: NEARBY_FIND,
    report: (e) => {
      // A link over Apple's direct Wi-Fi came up: iOS's Local Network question was answered yes (`nearbyAwdl`).
      if (e.t === 'ended') void noteAwdlLink(e.report.linkKind).catch((x: unknown) => noteExpected('nearby: awdl', x));
      a.report(e);
    },
    diag: recordUnless(nearbyDiagFor(orgId, languageId), a.silent),
    // What each run cost: the battery as the room starts and stops, in its record (2026-11-30).
    battery: nearbyBatteryNow,
    openSession: (args) => {
      const generations: NearbyGenerations = {
        sessionGen: args.gen,
        mine: () => ({ gen: key.gen, key: key.key, direct: key.direct, certOrgSeq }),
        orgSeqHere: () => pieces.orgSeqHere,
        keep: async (handed) => { key = await keepHandedKey(actorId, orgId, languageId, handed) ?? key; }
      };
      return new NearbySession({
        role: args.role, link: args.link, crypto: pieces.crypto, orgId, languageId, deviceId: pieces.deviceId, chain: pieces.chain,
        signer: pieces.signer, rootKeys: ROOT_KEYS, gate: pieces.gate, port: client, keep, ...(moves ? { files: moves } : {}),
        opening: { kSess: args.kSess, salt: args.salt, kFind: args.kFind, ...(args.seen ? { seen: args.seen } : {}) },
        generations, older: args.older, ...(args.heardTag !== undefined ? { heardTag: args.heardTag } : {}),
        ...(args.onOpened ? { onOpened: args.onOpened } : {}), otherWaiting: args.otherWaiting,
        arrange: { radio, radios: args.radios }, time, onProgress: a.progress,
        ...(a.copy ? { copy: a.copy } : {}), ...(a.takeCopy ? { takeCopy: a.takeCopy } : {}), ...(a.library ? { library: a.library } : {}),
        ...(a.freshWithinMs !== undefined ? { freshWithinMs: a.freshWithinMs } : {}),
        ...(notesMetForMs !== undefined ? { notesMetForMs } : {}),
        // While LangQuest is open a session moves about 100 MB of files with one teammate, most wanted first; Share nearby has no
        // limit (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md), nor has a phone on power (2026-12-04).
        ...fileBytesOf(mode)
      });
    }
  });
}
