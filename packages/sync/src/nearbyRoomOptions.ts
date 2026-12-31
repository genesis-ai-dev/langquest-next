import type { DiscoveryKey } from '@langquest-next/core/nearby';
import type { NearbyPeerRecord } from './nearbyKeep';
import type { NearbyBattery, NearbyDiagInput } from './nearbyDiag';
import type { FindTunables, NearbyCapabilities, NearbyCrypto, NearbyLink, NearbyRadio } from './nearbyLink';
import type { NearbyRole, NearbySessionReport, Radios } from './nearbySessionTypes';
import type { NearbyCadence } from './nearbyCadence';

/** What a `NearbyRoom` is given and what it reports (docs/nearby-sync-plan.md 5.8, 5.11, 5.12). */

/** This phone's key for the open language: its newest generation and how far down it scans. */
export interface NearbyRoomKeys extends DiscoveryKey {
  floor: number;
}

/** What the room asks the phone about itself and its teammates. */
export interface NearbyRoomFacts {
  /** This phone's summary now, after `signUnsigned`. */
  summary(): Promise<string>;
  /**
   * A fingerprint of every file this phone holds now (`NearbyFileMoves.fingerprint`, 2026-11-25): one that differs from a
   * pair's record makes that teammate worth another session. Absent or null, no pair is picked for its files.
   */
  filesFingerprint?(): string | null;
  peers(): Promise<readonly NearbyPeerRecord[]>;
  /** Install keys this phone knows from its vector, holdings and chains, to put a name to a tag. */
  knownKeys(): Promise<readonly string[]>;
  /** From holdings. An unknown key counts as true both ways. */
  swap(key: string | null): { hasWhatIWant: boolean; wantsWhatIHave: boolean };
  /** On the revocation list. */
  listed(key: string | null): boolean;
  /**
   * Share nearby on a phone that notes the day it meets each teammate (`nearbyMet`, 15.8): read
   * once a turn, whether a teammate is due a Hello with nothing to swap so their day is noted
   * again. A key not yet known counts as due. Left out, nobody is.
   */
  greetDue?(): Promise<(key: string | null) => boolean>;
  /**
   * Read once a turn (2026-11-30): whether this phone keeps a list of the passages a teammate holds whole (`units-held`).
   * A known teammate without one is worth a session once a run, so the Map can offer to save from its phone. Left out,
   * every teammate counts as known.
   */
  unitsKnown?(): Promise<(key: string) => boolean>;
  /**
   * Read once a turn (2026-11-30): the passages kept offline here, not held whole here, that a teammate said its phone holds
   * whole (`units-held`). Their files are wanted, and that phone can bring them, though no summary or holdings entry says
   * so: worth a session (`PartnerInRange.wantedHeld`). Left out, none.
   */
  unitsWanted?(): Promise<(key: string) => readonly string[]>;
  /**
   * Read once a turn (2026-12-01): the library files kept passages here need and lack (study files, team guides' files,
   * source chapters) that a teammate said its phone holds (`lib-held`), by key. Wanted as passages held whole are, with them
   * (`PartnerInRange.wantedHeld`): a phone that let a book go offline, and so lost its study files, kept it again and
   * never met the teammate that held them. Left out, none.
   */
  libraryWanted?(): Promise<(key: string) => readonly string[]>;
  /**
   * Read once a turn (2026-12-29): whether this phone keeps a list of the library files a teammate holds, while a passage
   * kept here lacks some; null while none does. A known teammate without one is worth a session once a run, as for
   * `unitsKnown`: nothing else brings two phones up to date with each other to say what they hold, so a book kept "when
   * possible" waited beside a phone that had it. Left out, every teammate counts as known.
   */
  libraryKnown?(): Promise<((key: string) => boolean) | null>;
  /**
   * Read once a turn (Carl, 2026-12-22): the library documents this phone's choice includes and it lacks that a teammate said
   * its phone holds (`doc-sizes`), by hash. Wanted as those files are, with them (`PartnerInRange.wantedHeld`): a type
   * switched on in a kept book's list left two phones up to date with each other, and its text, which names the files the
   * type needs, never came. Left out, none.
   */
  docsWanted?(): Promise<(key: string) => readonly string[]>;
}

/** What the room needs to build a session; the caller adds the store, the files and the crypto. */
export interface NearbyRoomSessionArgs {
  role: NearbyRole;
  link: NearbyLink;
  salt: Uint8Array;
  kSess: Uint8Array;
  kFind: Uint8Array;
  gen: number;
  older: boolean;
  heardTag?: string;
  seen?: Set<string>;
  radios: Radios;
  onOpened?: () => boolean;
  otherWaiting: () => boolean;
  /** Another phone waits for this one, which was turned away `busy` or is heard (2026-12-23). `partner`: the session's own teammate's tag. */
  someoneWaits: (partner: string | null) => boolean;
}

export interface NearbyRoomSession {
  run(): Promise<NearbySessionReport>;
  stop(): void;
}

export interface NearbyRoomTunables {
  /** Generations scanned for, newest first. */
  scanKeysMax: number;
  /** Salts no key matched that may fill the echo slot, strongest first. */
  formSaltsMax: number;
  /** A phone not heard for this long has left. */
  heardForMs: number;
  /**
   * The teammates heard are said again after this though the list is the same, while anyone is on it (2026-12-02): who
   * reads it learns they are still heard, and a save waiting on one does not read "went out of range" with them in range.
   */
  seenAgainMs: number;
  /** After this with no echo, the screen offers a tap. */
  tapAfterMs: number;
  /**
   * The same for a phone that echoed this one earlier in the run and has not since (2026-12-10), counted from its last
   * echo. This phone's salt turns every few minutes and at each start of Find, and a teammate listening in bursts at "Up
   * to date", or in a session with another phone, echoes the new salt only when it next listens: it was met, so it gets
   * time to answer before the person is asked to tap, and still shows meanwhile.
   */
  tapAfterLapseMs: number;
  /**
   * The same for a phone heard by its advert alone on a phone whose own advert goes alone: an
   * iPhone hearing an iPhone, from which no echo can ever come, so only the tap would connect them
   * (Carl, 2026-11-19, after the first real-phone test). Long enough to be sure it is there.
   */
  tapAfterAloneMs: number;
  /** The higher tag waits this long for the lower to connect, then may connect itself. */
  waitToConnectMs: number;
  /**
   * The same for a teammate that answered `busy`, or whose turn with this phone ended with files still to come (2026-12-23):
   * it may not know that this phone waits for it, since files wanted here show in no summary. Short, so that with the
   * back-off (`busyRetryMaxMs`) it comes within `yieldMs`, and not none, so that two that called each other at once do not again.
   */
  waitAgainMs: number;
  /**
   * An iPhone waits this long for an Android to connect to it, then connects itself (2026-12-11). An Android connects
   * to an iPhone, since the other way round made some Androids pair and the link died; the iPhone connecting is for an
   * Android that could not read its name. An iPhone cannot tell that Android from one in a session with someone else,
   * or listening in bursts with LangQuest open (six seconds each minute), so it waits longer than one such minute
   * before it takes the Android for one that will not come.
   */
  waitForAndroidMs: number;
  /** A failed connect backs off from this, doubling, so a replay cannot hold off "Up to date". */
  retryMs: number;
  retryMaxMs: number;
  /**
   * The same after a teammate answered `busy` (2026-12-23): it is there and its link works, so the wait stays short, however
   * often it was busy. Before, it doubled as after a failure, and a new person's phone, turned away while two teammates
   * shared, waited longer the longer they took. At most `busyRetryMaxMs`, which is under `yieldMs`.
   */
  busyRetryMs: number;
  busyRetryMaxMs: number;
  /**
   * After a session in which another phone was turned away `busy`, by either of the two (`someoneWaits`), they leave each
   * other alone for this long, so that phone goes next (2026-12-23). A teammate the person asked to save from is not held.
   */
  yieldMs: number;
  /**
   * How long after a teammate last answered `busy` it is waited for while it is still heard: meanwhile the room is not "Up to date",
   * which said a phone that lacked a whole book had everything, and it goes on looking. Its advert's echo of this phone goes
   * when this phone's salt turns, since a phone in a session hears nobody; once it is free it echoes again.
   */
  busyWaitMs: number;
  /**
   * A phone in a session looks up: once the pair is on Wi-Fi and Bluetooth is free, it scans for `onMs` of every `everyMs`,
   * so its advert echoes who came since, and they can say that they wait (`busy`, then `turnMs`). `everyMs` 0, never.
   */
  lookUp: { onMs: number; everyMs: number };
  /** Two phones with nothing to swap connect anyway, once, after this long without an exchange. */
  dueAfterMs: number;
  /** A phone that cannot advertise has no salt to echo, so it connects as phones do today. False makes it a tap. */
  scanOnlyConnects: boolean;
  /**
   * Sessions with one teammate that ended `docsAgain` a run picks the pair again after (review item 15), so a pair whose
   * documents never settle, a teammate's broken or hostile store say, does not meet for ever.
   */
  docsAgainMax: number;
  /**
   * After a finished session with a teammate, no other with it for this long unless files wait (review P3): one review
   * mark made a session worth having, and nothing spaced out sessions with the same partner.
   */
  partnerGapMs: number;
  /**
   * Sessions in a row cut partway with one teammate (`cutPartway`) that moved nothing, after which a run no longer picks the
   * pair again for that alone (2026-11-30): one that moves something starts the count again, so a long transfer on a link
   * that keeps going goes on while it moves, and a pair whose link never holds does not try for ever.
   */
  cutAgainMax: number;
  /**
   * In a tapped share, recordings left waiting because no Wi-Fi link came up are tried again after this long, doubling to
   * `waitingRetryMaxMs` (2026-12-21; starting guesses). The longest is under `NEARBY_RUN_LEVEL_MS` and `partnerGapMs`: a
   * person watching sees another try about once a minute.
   */
  waitingRetryMs: number;
  waitingRetryMaxMs: number;
  /**
   * Connections to this phone whose opening has not checked yet, held at once. Anyone in range may connect and say
   * nothing, and each such holds a session waiting out its reply time: past this many, a new one is closed unanswered.
   * A teammate turned away so finds the pipe gone and tries again after its back-off, as after any pipe that failed.
   */
  strangersMax: number;
}

export const NEARBY_ROOM_DEFAULTS: NearbyRoomTunables = {
  scanKeysMax: 16, formSaltsMax: 8, heardForMs: 30_000, seenAgainMs: 30_000, tapAfterMs: 60_000, tapAfterLapseMs: 300_000, tapAfterAloneMs: 10_000, waitToConnectMs: 20_000, waitAgainMs: 4_000, waitForAndroidMs: 90_000, retryMs: 15_000, retryMaxMs: 300_000, busyRetryMs: 8_000, busyRetryMaxMs: 16_000, yieldMs: 25_000, dueAfterMs: 30 * 60_000, scanOnlyConnects: true, docsAgainMax: 3,
  partnerGapMs: 150_000, cutAgainMax: 3, waitingRetryMs: 10_000, waitingRetryMaxMs: 60_000, strangersMax: 8, busyWaitMs: 10 * 60_000, lookUp: { onMs: 6_000, everyMs: 45_000 }
};

/** `rest`: stopped by its caller to rest (the quiet mode, docs/nearby-sync-plan.md 15.8); `asked`, any other stop it was asked for. */
export type NearbyRoomStop = 'asked' | 'idle' | 'wait' | 'run' | 'level' | 'no-key' | 'rest';

export type NearbyRoomEvent =
  /** Teammates who have echoed this phone's salt. Nobody shows before that. */
  | { t: 'teammates'; seen: readonly { tag: string; key: string | null; older: boolean }[] }
  /**
   * No echo came: "A teammate may be nearby", and connecting takes a tap (`NearbyRoom.tap`). A tag that
   * starts with `ALONE_TAG` is a phone heard by its advert alone, known by its salt until Hello.
   */
  | { t: 'maybe'; tag: string }
  | { t: 'session'; tag: string | null; role: NearbyRole }
  | { t: 'ended'; tag: string | null; report: NearbySessionReport }
  /** "Up to date". */
  | { t: 'level' }
  /**
   * The radios started or stopped finding: on from Find's start, off while paused at "Up to date", held for audio, and
   * at a stop (2026-11-30, so the header's Share nearby button can show whether they run now). Scan bursts between
   * pauses do not count: the phone advertises all along.
   */
  | { t: 'radios'; on: boolean }
  | { t: 'stopped'; why: NearbyRoomStop };

export interface NearbyRoomOptions {
  radio: NearbyRadio;
  crypto: Pick<NearbyCrypto, 'publicKey' | 'sha256' | 'hmacSha256' | 'hkdfSha256' | 'randomBytes'>;
  keys(): NearbyRoomKeys | null;
  facts: NearbyRoomFacts;
  openSession(args: NearbyRoomSessionArgs): NearbyRoomSession;
  idleLimitMs: number;
  waitLimitMs: number;
  runLimitMs?: number;
  stopWhenLevel: boolean;
  radios(caps: NearbyCapabilities): Radios;
  find: FindTunables;
  tunables?: Partial<NearbyRoomTunables>;
  report(event: NearbyRoomEvent): void;
  /** Field diagnostics: a record when the room stops and when one of this phone's sessions ends (nearbyDiag.ts). */
  diag?: (input: NearbyDiagInput) => void;
  /**
   * The phone's battery now, or null when it cannot say (2026-11-30): read as the room starts and as it stops, so the
   * room's record says what the run cost (`withBatteryOf`). Never waited on before the radios start or the stop is
   * reported. Left out, the record has no battery.
   */
  battery?: () => Promise<NearbyBattery | null>;
  /**
   * Offers a tap ("A teammate may be nearby") for a phone that never echoed. False while LangQuest
   * is open (docs/nearby-sync-plan.md 15.6): nobody is looking, so such a phone is passed over
   * for this run, and two iPhones, which meet only by a tap, wait for Share nearby.
   */
  taps?: boolean;
  /**
   * At "Up to date", scan only `onMs` of every `everyMs`, from the moment it was level, and
   * advertise all along, since that is how a teammate who arrives finds this phone. Left out, it
   * scans all the time, as on Share nearby.
   */
  levelScan?: { onMs: number; everyMs: number };
  /**
   * At "Up to date", the radios run `onMs` of every `everyMs` from the moment the room was level,
   * and are off the rest, neither advertising nor scanning (docs/nearby-sync-plan.md 15.8): while
   * LangQuest is open, so a phone whose screen never sleeps is not on the air all day, without a
   * stop that would cut a session short. Never while there is anything to do. Left out, they
   * never pause.
   */
  levelPause?: { onMs: number; everyMs: number };
  /**
   * The one switch's timings (`NearbyCadence`): given, they decide the scan's bursts and the
   * pauses at "Up to date", and `levelScan` and `levelPause` are not read. Share nearby's page
   * passes them too on a phone with no cover (2026-12-04). Left out, those two decide, as on a
   * phone that wears a cover, which passes none of the three.
   */
  cadence?: NearbyCadence;
  /** Which way the room runs, for its record when it stops: on Share nearby, or quietly while LangQuest is open. */
  mode?: NearbyRoomMode;
  /**
   * The teammates, by install key, a share the person tapped is for (a `run`, 2026-12-16). Each is worth one session in it,
   * whatever the two last finished with (`PartnerInRange.shareDue`, 2026-12-21), and more while its recordings wait for a
   * Wi-Fi link that did not come up (`waitingRetryMs`). On an iPhone, an Android among
   * them is called with the iPhone's name and connects at once, as one the room is asked to meet is (`NearbyRoom.ask`).
   */
  callFor?: (installKey: string) => boolean;
  /**
   * This phone is here only to finish its own starting copy (Joining offline, 2026-12-23): an iPhone, which gives none, is
   * never picked, so the Android that can finish it is not kept waiting. One that connects by itself is still answered.
   */
  copyOnly?: boolean;
}

/**
 * Share nearby's screen on a phone that wears a cover, quietly under the switch while LangQuest is open
 * (docs/nearby-sync-plan.md 15.6), or a share a person tapped for, at full speed (`run`,
 * docs/decisions/2026-12-08-share-nearby-is-one-switch.md). Only the records read it; the limits are the caller's.
 */
export type NearbyRoomMode = 'screen' | 'open' | 'run';
