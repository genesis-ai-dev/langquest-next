import { summaryOf, summaryText, type Holdings, type RevocationList } from '@langquest-next/core/nearby';
import type { LanguageSession, SyncClient } from '@langquest-next/sync';
import {
  libraryLinkKey, nearbyFirstDayWithin, nearbyGreetDue, nearbyLibraryKeyOf, type nearbyKeepOf, type NearbyCrypto, type NearbyLibraryHeld, type NearbyRoomFacts, type NearbySigner
} from '@langquest-next/sync/nearby';
import { libraryWantedOf, listedKey, swapOf, unitsWantedOf } from './nearbyRunModel';

/**
 * What Share nearby's room asks this phone about itself and its teammates (`NearbyRoomFacts`), worked out from the open
 * language's store. Apart from nearbyRun.native.ts, which hands it the phone's own pieces, so that the room simulator
 * (docs/fleet-simulation.md, Rooms) runs the same rules for who is worth a session: nothing here is a phone's alone.
 */

/** How long the teammates whose passages held whole this phone keeps are read once for, by the room's turns. */
const UNITS_KNOWN_FRESH_MS = 30_000;

/** How long a summary worked out with no write since stands, at most: a write some path makes without the client's knowing is caught by then. */
const SUMMARY_FRESH_MS = 60_000;

/** What the facts are worked out from: the open language's client and file moves, and this phone's identity. */
export interface RoomFactsFrom {
  client: SyncClient;
  moves: ReturnType<LanguageSession['nearbyMoves']>;
  keep: ReturnType<typeof nearbyKeepOf>;
  crypto: Pick<NearbyCrypto, 'publicKey' | 'sha256'>;
  signer: NearbySigner;
  revoked: RevocationList | null;
  /** Install keys this phone can put a name to. */
  names(): Promise<ReadonlyMap<string, string>>;
  /** Hello notes the day each teammate is met, kept this long; left out, none is noted. */
  notesMetForMs?: number | undefined;
  /** A tapped share: the teammates it was for, by install key. */
  tappedFor?: ((installKey: string) => boolean) | undefined;
  docsWanted: NonNullable<NearbyRoomFacts['docsWanted']> | null;
  /** The clock: the phone's, or the room simulator's (docs/fleet-simulation.md). */
  now?: () => number;
}

/** The room's facts from the language's store, as a session works them out: the summary after signing, and holdings for what each side lacks. */
export function roomFactsOf(o: RoomFactsFrom): NearbyRoomFacts {
  const { client, moves, keep, crypto, signer, revoked, names, notesMetForMs, docsWanted } = o;
  const clock = o.now ?? (() => Date.now());
  let holdings: Holdings = new Map();
  // The summary as last worked out, and the writes it was worked out after (2026-11-24 review, P1): every 2-second tick
  // signed under the language's lock and read every holdings entry, though nothing had changed between ticks.
  let last: { stamp: string; at: number; summary: string } | null = null;
  let lists: { at: number; held: readonly { key: string; units: readonly string[] }[]; keys: ReadonlySet<string> } | null = null;
  // The passages kept here and not held whole, worked out again once the files here change, or a half minute on (2026-11-30).
  let lacking: { at: number; files: string | null; units: readonly string[] } | null = null;
  // The library files each teammate said its phone holds (`nearbyLibHeld`, 2026-12-01), read at most every half minute.
  let libraryLists: { at: number; held: readonly NearbyLibraryHeld[] } | null = null;
  const libraryListsNow = async () => {
    const now = clock();
    if (!libraryLists || now - libraryLists.at >= UNITS_KNOWN_FRESH_MS) libraryLists = { at: now, held: await keep.libraryHeld!() };
    return libraryLists.held;
  };
  const listsNow = async () => {
    const now = clock();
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
        const due = nearbyGreetDue(await keep.met(nearbyFirstDayWithin(now, notesMetForMs)), now, notesMetForMs);
        // Only those a tapped share was for: no other's day is noted, so greeting them would move nothing (2026-12-08).
        const tapped = o.tappedFor;
        return tapped ? (key: string | null) => key !== null && tapped(key) && due(key) : due;
      }
    } : {}),
    async summary() {
      const now = clock();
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
    ...(moves?.unitsHeld && keep.unitsHeld ? {
      async unitsKnown() {
        const { keys } = await listsNow();
        return (key: string) => keys.has(key);
      }
    } : {}),
    // Passages kept here that a teammate said its phone holds whole: worth a session with it, as no summary says (2026-11-30).
    ...(moves?.unitsHeld && moves.keptLacking && keep.unitsHeld ? {
      async unitsWanted() {
        const now = clock();
        const files = moves.fingerprint?.() ?? null;
        if (!lacking || lacking.files !== files || now - lacking.at >= UNITS_KNOWN_FRESH_MS) lacking = { at: now, files, units: await moves.keptLacking!() };
        return unitsWantedOf((await listsNow()).held, lacking.units);
      }
    } : {}),
    // Library files kept passages here need that a teammate said its phone holds: worth a session with it, as no summary
    // says (2026-12-01). What is lacking is worked out each turn, so a file just come does not draw another session.
    ...(moves?.libraryLacking && keep.libraryHeld ? {
      async libraryWanted() {
        const held = await libraryListsNow();
        if (held.length === 0) return () => [];
        const { files, links } = await moves!.libraryLacking!();
        const keys = [...files, ...await Promise.all(links.map((url) => libraryLinkKey(crypto.sha256, url)))];
        return libraryWantedOf(held, keys, nearbyLibraryKeyOf);
      },
      // And while they lack any, a teammate that never said what its phone holds is met once a run to learn it (2026-12-29).
      async libraryKnown() {
        const { files, links } = await moves!.libraryLacking!();
        if (files.length + links.length === 0) return null;
        const keys = new Set((await libraryListsNow()).map((l) => l.key));
        return (key: string) => keys.has(key);
      }
    } : {}),
    // Text this phone lacks that a teammate said its phone holds: worth a session with it, as no summary says (2026-12-22).
    ...(docsWanted ? { docsWanted } : {})
  };
}
