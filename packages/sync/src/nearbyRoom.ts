import { base64urlDecode, base64urlEncode, discoveryKeyAt, type DiscoveryKey } from '@langquest-next/core/nearby';
import type { NearbyPeerRecord } from './nearbyKeep';
import {
  addSynced, emptyRoomTally, emptySyncedTally, nearbyCodeOf, roomDiagOf, sessionDiagOf, withBatteryOf, type NearbyBattery, type NearbyDiagCode, type NearbyDiagInput, type NearbyRoomTally, type NearbySyncedTally, type RoomDiagMode
} from './nearbyDiag';
import type { FindTunables, HeardAdvert, NearbyCapabilities, NearbyCrypto, NearbyLink, NearbyRadio, SeenPhone } from './nearbyLink';
import { channelKeysOf, findEchoOf, findPayload, findTagOf } from './nearbyOpening';
import { choosePartner, worthBesidesGreeting, type PartnerInRange } from './nearbyPartners';
import type { NearbyRole, NearbySessionReport, Radios } from './nearbySession';

/**
 * The room's loop over a `NearbyRadio` (docs/nearby-sync-plan.md 5.8, 5.11, 5.12): Find,
 * the echo, choosing a partner, one session at a time, and stopping by itself. It reads no
 * clock: its caller ticks it with the time, and the fleet ticks it on simulated time, so
 * phones run this code and the fleet supplies only time and the link. `radiosMayRun` is the
 * app's: the caller starts and stops the room. It holds nothing a screen must know besides
 * what it reports.
 */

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
  /**
   * `x25519mlkem768`: an initiator offers that opening, a responder takes it beside the X25519 one. Absent, the
   * X25519 opening alone (docs/decisions/2026-12-09-nearby-session-keys-add-mlkem768.md). Set only where the room's
   * crypto has ML-KEM-768; the caller passes it to the session's `opening.form`.
   */
  form?: 'x25519mlkem768';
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
   * The same for a phone heard by its advert alone on a phone whose own advert goes alone: an
   * iPhone hearing an iPhone, from which no echo can ever come, so only the tap would connect them
   * (Carl, 2026-11-19, after the first real-phone test). Long enough to be sure it is there.
   */
  tapAfterAloneMs: number;
  /** The higher tag waits this long for the lower to connect, then may connect itself. */
  waitToConnectMs: number;
  /** A failed connect backs off from this, doubling, so a replay cannot hold off "Up to date". */
  retryMs: number;
  retryMaxMs: number;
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
   * After an X25519MLKEM768 offer that got no answer, the room opens with X25519 alone to that teammate for this long,
   * then offers X25519MLKEM768 again (2026-12-09). A Hello from that teammate decides sooner: it says what it can take.
   */
  mlkemAgainMs: number;
}

export const NEARBY_ROOM_DEFAULTS: NearbyRoomTunables = {
  scanKeysMax: 16, formSaltsMax: 8, heardForMs: 30_000, seenAgainMs: 30_000, tapAfterMs: 60_000, tapAfterAloneMs: 10_000, waitToConnectMs: 20_000, retryMs: 15_000, retryMaxMs: 300_000, dueAfterMs: 30 * 60_000, scanOnlyConnects: true, docsAgainMax: 3,
  partnerGapMs: 150_000, cutAgainMax: 3, mlkemAgainMs: 10 * 60_000
};

/**
 * A session cut partway with a teammate whose Hello checked (2026-11-30): the link dropped or went silent, the store failed,
 * or the teammate stopped. Its work is not finished, and no summary says so, since files move under none.
 */
export function cutPartway(report: Pick<NearbySessionReport, 'peer' | 'ended'>): boolean {
  if (!report.peer) return false;
  const { ended } = report;
  return ended.how === 'dropped' || ended.how === 'stalled' || ended.how === 'failed' || (ended.how === 'heard' && ended.reason === 'stopped');
}

/** A short fingerprint of a want's passages and library files, the same for the same list: how many, the first and the last. */
const wantPrint = (units: readonly string[]): string => `${units.length}:${units[0] ?? ''}:${units.at(-1) ?? ''}`;
const NO_WANTS = (): readonly string[] => [];

/** Whether a session moved anything either way: events committed, or a file got or served. */
function movedAnything(report: NearbySessionReport): boolean {
  const lib = report.libraryFiles;
  return report.changed || report.files.got + report.files.served > 0 || (lib ? lib.got + lib.served : 0) > 0;
}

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
  crypto: Pick<NearbyCrypto, 'publicKey' | 'sha256' | 'hmacSha256' | 'hkdfSha256' | 'randomBytes' | 'mlkem768'>;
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
}

/**
 * Share nearby's screen on a phone that wears a cover, quietly under the switch while LangQuest is open
 * (docs/nearby-sync-plan.md 15.6), or a share a person tapped for, at full speed (`run`,
 * docs/decisions/2026-12-08-share-nearby-is-one-switch.md). Only the records read it; the limits are the caller's.
 */
export type NearbyRoomMode = 'screen' | 'open' | 'run';

/**
 * How the room times its radios when sharing nearby is one switch (docs/nearby-sync-plan.md
 * 15.6 and 15.8, docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md): it scans all the
 * time for a while after it starts and after it hears someone new, as Share nearby does, so
 * teammates who gather meet at once; otherwise at "Up to date" it scans in bursts and pauses as
 * before; and when nobody has been heard for long, it scans more rarely, to save the battery.
 */
export interface NearbyCadence {
  /**
   * Scan all the time and never pause this long from the start, and from hearing a teammate not
   * heard within `sleepAfterMs`. The app starts a room when the switch is turned on, when the app
   * comes back to the front and when the phone goes offline, so each of those begins with this.
   * A phone heard by its advert alone never begins one: its tag turns with its salt.
   */
  meetupMs: number;
  /** No teammate heard this long, by its scan response, its advert alone or a session, counted from the start: the sleep timing. */
  sleepAfterMs: number;
  /** Otherwise: `levelScan` and `levelPause` as the room's own options say them, at "Up to date" only. */
  steady: { levelScan: { onMs: number; everyMs: number }; levelPause?: { onMs: number; everyMs: number } };
  /** The same, once nobody has been heard for `sleepAfterMs`. Anyone heard ends it at once. */
  sleep: { levelScan: { onMs: number; everyMs: number }; levelPause?: { onMs: number; everyMs: number } };
}

/** Which of a `NearbyCadence`'s timings a room is on. */
export type NearbyCadenceStep = 'meetup' | 'steady' | 'sleep';

/**
 * Where a room's timing stood when it stopped (`NearbyRoom.cadenceState`), for the next room to carry on from
 * (`start`'s `from`, 2026-11-30): when its meetup ends, when anyone was last heard, and each tag heard lately, by the
 * clock, so time between the two rooms counts as time with nobody heard.
 */
export interface NearbyCadenceState {
  meetupUntil: number;
  lastHeardAt: number;
  recent: readonly (readonly [string, number])[];
}

interface Generation {
  gen: number;
  kFind: Uint8Array;
  kSess: Uint8Array;
}

/** A phone heard by its advert alone (an iPhone's) is in the room under this and its salt, since it sends no tag (phase 5). */
export const ALONE_TAG = '@';

interface Heard {
  seen: SeenPhone;
  /** Heard by its advert alone: no tag, summary or echo until Hello (`onAdvert`). */
  alone: boolean;
  firstAt: number;
  lastAt: number;
  echoed: boolean;
  tapped: boolean;
  offered: boolean;
  /** Summaries heard from it before its last session ended. A summary only moves on, so one of these is a response made before that session's work. */
  heardBefore: string[];
  stale: ReadonlySet<string>;
}

const NONE = new Uint8Array(0);

/** The same link, with `close` also running `closed` first. */
function closingWith(link: NearbyLink, closed: () => void): NearbyLink {
  return {
    get kind() { return link.kind; },
    get canMoveFiles() { return link.canMoveFiles; },
    send: (m) => link.send(m),
    receive: () => link.receive(),
    sendOpening: (b) => link.sendOpening(b),
    receiveOpening: (size, deadlineMs) => link.receiveOpening(size, deadlineMs),
    secure: (keys) => link.secure(keys),
    sendFile: (f) => link.sendFile(f),
    receiveFile: (f) => link.receiveFile(f),
    cancelFile: (id) => link.cancelFile(id),
    close: async () => {
      closed();
      await link.close();
    }
  };
}

export class NearbyRoom {
  private readonly opt: NearbyRoomOptions;
  private readonly tune: NearbyRoomTunables;
  private running = false;
  private now = 0;
  private startedAt = 0;
  private caps: NearbyCapabilities | null = null;
  private gens: Generation[] = [];
  private myTag = '';
  private salts: { current: string | null; previous: string | null } = { current: null, previous: null };
  private readonly usedR = new Set<string>();
  private readonly nonces = new Map<string, Set<string>>();
  private readonly heard = new Map<string, Heard>();
  private formSalts: { salt: string; rssi: number; at: number }[] = [];
  private session: NearbyRoomSession | null = null;
  /**
   * The session `hold` cut for a recording (2026-12-07, LAN-388). This phone stopped it, so its report says `said`
   * `stopped`, which `cutPartway` does not count; the teammate heard the stop and does. Both must count it, since the tags
   * say which of the two connects again (`choosePartner`): with only the teammate counting it, a pair whose recording
   * phone had the lower tag met again only after `waitToConnectMs`.
   */
  private cutForRecording: NearbyRoomSession | null = null;
  private connecting = false;
  private readonly strangers = new Set<NearbyRoomSession>();
  private readonly backoff = new Map<string, { fails: number; until: number }>();
  /**
   * Teammates this room opens with X25519 alone, by tag, until when (2026-12-09): an older phone's Hello said it cannot
   * take X25519MLKEM768 (for the run), or an offer of it got no answer (`mlkemAgainMs`). A Hello that says it can ends it.
   */
  private readonly x25519Only = new Map<string, number>();
  /** A refused pair, in memory only, under the advert's tag: Hello's chain never passed, so nothing goes in `nearbyPeers`. */
  private readonly refused = new Map<string, { mine: string; theirs: string }>();
  private readonly waitingOn = new Map<string, number>();
  private readonly lastExchange = new Map<string, number>();
  private readonly dueSpent = new Set<string>();
  /**
   * Teammates whose last session here ended `docsAgain` (review item 15): worth another session whatever the summaries say,
   * and the summary heard before it is not stale for this. `docsAgainTries` counts this run's, up to `docsAgainMax`.
   */
  private readonly docsWanted = new Set<string>();
  private readonly docsAgainTries = new Map<string, number>();
  /**
   * Teammates whose last session here was cut partway (`cutPartway`, 2026-11-30): worth another session after the back-off,
   * whatever the summaries say, and the summary heard before it is not stale for this. `cutTries` counts the cut sessions in
   * a row that moved nothing, up to `cutAgainMax`.
   */
  private readonly cutWanted = new Set<string>();
  private readonly cutTries = new Map<string, number>();
  /**
   * Teammates whose last session here did not end settled: short of done, refused, or done with no partner line recorded
   * (backups cut, the session's file bytes used, documents again). Heard under an advert from before that session, only
   * the room's own bounded ways meet them again (`docsAgain`, `cutAgain`, an ask), never this phone's own reasons
   * (2026-11-30), so the limits those ways keep hold.
   */
  private readonly unsettled = new Set<string>();
  /**
   * Passages kept here that a teammate holds whole (`unitsWanted`) and library files they need that it holds
   * (`libraryWanted`, 2026-12-01), as they stood when a session with it brought no file, by a short fingerprint: the same
   * want is not met again in the run, a new one is (2026-11-30).
   */
  private readonly fruitless = new Map<string, string>();
  private idleMs = 0;
  private waitMs = 0;
  private lastTick: number | null = null;
  /**
   * Someone met this run, as the screen counts it: a phone that echoed this phone's salt, one the
   * person tapped, or a session that began. Not a phone merely heard: a played-back advert is
   * heard, and a disguised phone must not stop at level having found nobody (5.8, `stopWhenLevel`).
   */
  private everMet = false;
  /** On a phone whose advert goes out alone, one tap covers every teammate it cannot get an echo from, until the screen closes (Carl's answer 26). */
  private tappedAll = false;
  private level = false;
  /** When this run was last level, so scan bursts keep their own time. */
  private levelSince = 0;
  /** Phones that never echoed, passed over when no tap is offered: tried again only under a tag of their next salt. */
  private readonly passedOver = new Set<string>();
  /** Scanning this run, outside sessions, for diagnostics. */
  private scanMs = 0;
  private chosen: string | null = null;
  private echoTurn = 0;
  private summary = '';
  private peers: readonly NearbyPeerRecord[] = [];
  private keyOfTag = new Map<string, string>();
  private shown = '[]';
  private shownAt = -Infinity;
  private ticking = false;
  private unsubscribe: (() => void)[] = [];
  /** Releases the salt a responder's open pipe holds. */
  private saltRelease: (() => void) | null = null;
  private scanHeld = false;
  /** The radios are finding (`radios` events): from Find's start until a pause, an audio hold or a stop. */
  private finding = false;
  /** Off at "Up to date" with `levelPause`: Find stopped, the run going on. */
  private paused = false;
  private pauseMs = 0;
  /** Held for audio (`hold`): no finding and no new session until `release`. */
  private heldForAudio = false;
  /** With `cadence`: the meetup goes on until this, anyone was last heard at `lastHeardAt`, and each tag heard within `sleepAfterMs` when. */
  private meetupUntil = 0;
  private lastHeardAt = 0;
  private readonly recentTags = new Map<string, number>();
  /** While LangQuest is open, what finished sessions moved, for the room's record. */
  private synced: NearbySyncedTally = emptySyncedTally();
  /** The teammate whose phone the person asked to save passages from (`ask`, 2026-11-30), by install key, until a session with it moved them. */
  private askedKey: string | null = null;
  /** The install key of the teammate this phone's session under way is with, where the room knew it as it connected. */
  private sessionKey: string | null = null;
  /** Tags this phone began a session with this run, so only the first counts toward `maxMeetMs`. */
  private readonly connectedTags = new Set<string>();
  /** Tags the last choice found worth a session only to greet (15.8), for `greets`. */
  private greetOnly = new Set<string>();
  /** What diagnostics count over one run: numbers, and the tags only to count them once. */
  private tally: NearbyRoomTally = emptyRoomTally();
  private readonly heardTags = new Set<string>();
  /** Bare adverts heard this run, one per salt, for diagnostics (`alone`). */
  private readonly aloneTags = new Set<string>();
  private readonly echoedTags = new Set<string>();
  private readonly began = new Map<NearbyRoomSession, number>();
  private startWait: 'summary' | 'peers' | 'find' | null = null;
  /** The battery as this run started (`battery`), read while the room starts, for the record its stop writes. */
  private batteryAtStart: Promise<NearbyBattery | null> | null = null;
  /** Moves at every start and every stop, so a start whose stop came before it set `running` turns nothing on. */
  private starts = 0;

  constructor(options: NearbyRoomOptions) {
    this.opt = options;
    this.tune = { ...NEARBY_ROOM_DEFAULTS, ...options.tunables };
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** What a start waits on, while it does: this phone's summary (the language's turn), its peers, or the radios. */
  get startingAt(): 'summary' | 'peers' | 'find' | null {
    return this.startWait;
  }

  /** With `cadence`, which of its timings the room is on as of its last tick; null without one. */
  get cadenceStep(): NearbyCadenceStep | null {
    const { cadence } = this.opt;
    return cadence ? this.stepOf(cadence) : null;
  }

  /** With `cadence`, where its timing stands as of its last tick, also once stopped, for a next room to carry on from; null without one. */
  get cadenceState(): NearbyCadenceState | null {
    if (!this.opt.cadence) return null;
    return { meetupUntil: this.meetupUntil, lastHeardAt: this.lastHeardAt, recent: [...this.recentTags] };
  }

  /**
   * Starts the radios and the run. With `cadence`, a start begins a meetup, unless `from` says where an earlier room's
   * timing stood (2026-11-30): then it carries on from there by the clock, so LangQuest brought back to the front, or
   * the screen unlocked, does not scan all the time again. A teammate not heard lately still begins a meetup.
   */
  async start(now: number, from?: NearbyCadenceState): Promise<void> {
    if (this.running) return;
    const mine = ++this.starts;
    this.now = now;
    this.startedAt = now;
    this.batteryAtStart = this.batteryNow();
    this.lastTick = null;
    this.idleMs = 0;
    this.waitMs = 0;
    this.level = false;
    this.paused = false;
    this.pauseMs = 0;
    this.synced = emptySyncedTally();
    this.connectedTags.clear();
    this.greetOnly = new Set();
    this.scanMs = 0;
    this.passedOver.clear();
    this.tally = emptyRoomTally();
    this.heardTags.clear();
    this.aloneTags.clear();
    this.echoedTags.clear();
    this.tappedAll = false;
    this.docsAgainTries.clear();
    this.cutTries.clear();
    this.fruitless.clear();
    // Each start begins with a meetup, and sleep counts from it while nobody is heard; or it carries on from `from`.
    this.recentTags.clear();
    const { cadence } = this.opt;
    if (cadence && from) {
      this.meetupUntil = from.meetupUntil;
      this.lastHeardAt = Math.min(from.lastHeardAt, now);
      for (const [tag, at] of from.recent) if (now - at < cadence.sleepAfterMs) this.recentTags.set(tag, at);
    } else {
      this.meetupUntil = now + (cadence?.meetupMs ?? 0);
      this.lastHeardAt = now;
    }
    this.caps = await this.opt.radio.capabilities();
    // Stopped while it waited, before `running`: `halt` found nothing to stop, so nothing starts (security review, 2026-11-10).
    if (mine !== this.starts) return;
    const keyed = await this.gensFromKeys();
    if (mine !== this.starts) return;
    if (!keyed) {
      this.note(roomDiagOf(this.tally, 'no-key', 0, this.caps, this.diagMode()));
      this.opt.report({ t: 'stopped', why: 'no-key' });
      return;
    }
    const { radio } = this.opt;
    this.unsubscribe = [
      radio.onSalt((salt) => this.heardSalt(salt)),
      radio.onFound((seen) => this.found(seen)),
      radio.onFormSalt((salt, rssi) => this.formSalt(salt, rssi)),
      radio.onPipe((pipe, salt) => this.piped(pipe, salt)),
      ...(radio.onAdvert ? [radio.onAdvert((heard) => this.advert(heard))] : [])
    ];
    this.running = true;
    try {
      await this.startFind();
    } catch (err) {
      // A start that failed (Find would not start, a store fault) says so in the room's record with the module's code,
      // rather than as the stop by asking the caller's own stop then made, with none (2026-12-04). The caller hears the error.
      this.tally.code = nearbyCodeOf(err) ?? this.tally.code;
      await this.halt('failed').catch(() => undefined);
      throw err;
    }
  }

  /**
   * Find failed natively after it started (the app hears it from the radio, and stops this room): the room's record says
   * the module's code, as for a connection that would not open (2026-12-04).
   */
  findFailed(code: NearbyDiagCode): void {
    this.tally.code = code;
  }

  /** Look again, after a stop: only this, reopening the screen, or on a disguised phone a press, starts the radios again. */
  async lookAgain(now: number): Promise<void> {
    this.heard.clear();
    this.unsettled.clear();
    this.formSalts = [];
    this.backoff.clear();
    this.x25519Only.clear();
    this.everMet = false;
    await this.start(now);
  }

  /** `rest` when the caller stops it to rest, for the record; else `asked`. */
  stop(why: 'asked' | 'rest' = 'asked'): Promise<void> {
    this.starts += 1;
    return this.halt(why);
  }

  /**
   * The screen answered "A teammate may be nearby". A phone whose advert goes out alone (an iPhone) cannot
   * get an echo from another iPhone, or from an Android on older code, so there one tap covers every such
   * teammate, now and later, until the screen closes (Carl's answer 26).
   */
  tap(tag: string): void {
    const h = this.heard.get(tag);
    if (h) {
      h.tapped = true;
      this.everMet = true;
    }
    if (this.advertAlone()) {
      this.tappedAll = true;
      for (const other of this.heard.values()) if (!other.echoed) other.tapped = true;
      this.everMet = true;
      this.showTeammates();
    }
    this.tally.taps += 1;
  }

  /**
   * The person asked to save passages from this teammate's phone, on the Map (2026-11-30): it is worth a session at once,
   * whatever the two last finished with, and this phone connects as soon as it is heard and has echoed. With `cadence`,
   * a meetup begins, so a room asleep or paused at "Up to date" scans all the time again. The ask stands until a session
   * with that teammate ends done or moves a file; null withdraws it. No back-off holds it: after a session cut partway,
   * "Try again" on the Map asks, and must not wait out the back-off of the cut it tries again (2026-11-30).
   */
  ask(key: string | null): void {
    this.askedKey = key;
    if (key !== null) {
      for (const [scanTag, k] of this.keyOfTag) if (k === key) this.backoff.delete(scanTag.slice(scanTag.indexOf(':') + 1));
    }
    if (key === null || !this.opt.cadence) return;
    this.meetupUntil = Math.max(this.meetupUntil, this.now + this.opt.cadence.meetupMs);
    this.lastHeardAt = this.now;
  }

  /** The person stopped a save (2026-11-30): the ask goes, and so does a session under way with that teammate, where the room knows it is with them. */
  letGo(key: string): void {
    if (this.askedKey === key) this.askedKey = null;
    if (this.session && this.sessionKey === key) this.session.stop();
  }

  /** One turn of the loop, with the time. Refreshes the scan response whether or not anyone was heard, so no mask is reused. */
  async tick(now: number): Promise<void> {
    if (!this.running || this.ticking) return;
    this.ticking = true;
    try {
      const passed = this.lastTick === null ? 0 : Math.max(0, now - this.lastTick);
      this.lastTick = now;
      this.now = now;
      if (!this.scanHeld && !this.paused) this.scanMs += passed;
      if (this.paused) this.pauseMs += passed;
      if (this.opt.runLimitMs !== undefined && now - this.startedAt >= this.opt.runLimitMs) return await this.halt('run');
      // Held for audio: a session under way goes on by itself; nothing new starts, and the radios stay quiet.
      if (this.heldForAudio) return;
      if (!this.paused) await this.refreshFind();
      if (!this.running) return;
      this.forget();
      // A session is a teammate heard, though scanning stops for it, so a long one does not end in the sleep timing.
      if (this.session) this.lastHeardAt = now;
      // A running session is exempt from both clocks, and has its own stall deadline.
      if (this.session || this.connecting) return;
      const choice = await this.choose();
      if (!this.running) return;
      if (choice === null) {
        if (!this.level) {
          this.opt.report({ t: 'level' });
          this.levelSince = now;
        }
        this.tally.levelMs ??= now - this.startedAt;
        this.level = true;
        if (this.opt.stopWhenLevel && this.everMet) return await this.halt('level');
        this.idleMs += passed;
        if (this.idleMs >= this.opt.idleLimitMs) return await this.halt('idle');
        if (await this.pauseAtLevel()) return;
        await this.scanInBursts();
        return;
      }
      this.level = false;
      if (this.paused) await this.resume();
      if (!this.running) return;
      await this.scanInBursts();
      if (!this.running) return;
      if (choice.connect) {
        await this.connect(choice.partner);
        return;
      }
      this.waitMs += passed;
      if (this.waitMs >= this.opt.waitLimitMs) await this.halt('wait');
    } finally {
      this.ticking = false;
    }
  }

  // ---- keys and Find ------------------------------------------------------------

  private async gensFromKeys(): Promise<boolean> {
    const keys = this.opt.keys();
    if (!keys) return false;
    const { crypto } = this.opt;
    const out: Generation[] = [];
    // Newest first, down to `floor` and no further than the cap; older keys are worked out here and never stored.
    for (let gen = keys.gen; gen >= Math.max(1, keys.floor) && out.length < this.tune.scanKeysMax; gen--) {
      const key = await discoveryKeyAt(keys, gen, crypto.sha256);
      if (!key) break;
      out.push({ gen, ...channelKeysOf(crypto, key) });
    }
    if (out.length === 0) return false;
    this.gens = out;
    this.myTag = findTagOf(crypto, out[0]!.kFind, crypto.publicKey);
    return true;
  }

  /**
   * Each wait can outlast a stop (the summary waits on the language's turn), so after each the
   * room goes on only if still running, and radios a stop could not yet stop are stopped here.
   */
  private async startFind(): Promise<void> {
    try {
      this.startWait = 'summary';
      this.summary = await this.opt.facts.summary();
      if (!this.running) return;
      this.startWait = 'peers';
      this.peers = await this.opt.facts.peers();
      if (!this.running) return;
      this.startWait = 'find';
      const r = this.freshR();
      await this.opt.radio.startFind({
        kFind: this.gens[0]!.kFind, scanKeys: this.gens.map((g) => g.kFind), payload: findPayload(this.myTag, this.summary, this.echoFor(r)), r: base64urlDecode(r)!, tunables: this.opt.find
      });
      if (!this.running) await this.opt.radio.stopAll();
      else this.findingIs(true);
    } finally {
      this.startWait = null;
    }
  }

  private async refreshFind(): Promise<void> {
    this.summary = await this.opt.facts.summary();
    const r = this.freshR();
    await this.opt.radio.updateFind({ payload: findPayload(this.myTag, this.summary, this.echoFor(r)), r: base64urlDecode(r)! });
  }

  /** Never repeated under one salt, or the XOR of two responses would show the layout. */
  private freshR(): string {
    for (;;) {
      const r = base64urlEncode(this.opt.crypto.randomBytes(2));
      if (this.usedR.has(r)) continue;
      this.usedR.add(r);
      return r;
    }
  }

  /** The next heard salt in turn, the chosen partner's first, then salts no key matched, or random bytes when nobody was heard. */
  private echoFor(r: string): string {
    const order: string[] = [];
    const chosen = this.chosen ? this.heard.get(this.chosen) : undefined;
    if (chosen) order.push(chosen.seen.salt);
    for (const h of [...this.heard.values()].sort((a, b) => (a.seen.tag < b.seen.tag ? -1 : 1))) if (!order.includes(h.seen.salt)) order.push(h.seen.salt);
    for (const f of [...this.formSalts].sort((a, b) => b.rssi - a.rssi).slice(0, this.tune.formSaltsMax)) if (!order.includes(f.salt)) order.push(f.salt);
    if (order.length === 0) return base64urlEncode(this.opt.crypto.randomBytes(4));
    const salt = order[this.echoTurn % order.length]!;
    this.echoTurn += 1;
    return findEchoOf(this.opt.crypto, this.gens[0]!.kFind, salt, r);
  }

  private heardSalt(salt: string): void {
    this.salts = { current: salt, previous: this.salts.current };
    // An echo stands only while it names one of these two, so a recording made while a teammate was live stops drawing a connection.
    // A live teammate's next advert echoes again, since it still names the previous salt until it hears the new one.
    for (const h of this.heard.values()) h.echoed = false;
    this.usedR.clear();
    for (const s of [...this.nonces.keys()]) if (s !== this.salts.current && s !== this.salts.previous) this.nonces.delete(s);
  }

  private found(seen: SeenPhone): void {
    if (!this.running || !this.gens[seen.scan] || seen.tag === this.myTag) return;
    // Its scan response came after all: the whole form says more than the advert did.
    this.heard.delete(`${ALONE_TAG}${seen.salt}`);
    const held = this.heard.get(seen.tag);
    const h: Heard = held ?? { seen, alone: false, firstAt: this.now, lastAt: this.now, echoed: false, tapped: this.tappedAll, offered: false, heardBefore: [], stale: new Set() };
    h.seen = seen;
    if (!h.heardBefore.includes(seen.summary)) h.heardBefore = [...h.heardBefore, seen.summary].slice(-8);
    h.lastAt = this.now;
    // Under the generation it was heard on, against this phone's current or previous salt: a recording cannot answer a salt made after it.
    const kFind = this.gens[seen.scan]!.kFind;
    const echoes = [this.salts.current, this.salts.previous].some((salt) => salt !== null && findEchoOf(this.opt.crypto, kFind, salt, seen.r) === seen.echo);
    if (echoes || this.scanOnly()) h.echoed = true;
    this.heard.set(seen.tag, h);
    this.heardTags.add(seen.tag);
    this.heardNow(seen.tag);
    if (h.echoed) {
      this.echoedTags.add(seen.tag);
      this.everMet = true;
    }
    this.showTeammates();
  }

  /**
   * A teammate's advert with no scan response: an iPhone's (phase 5). It is echoed like any other,
   * so an iPhone can check this phone's echo and connect, and it shows only once tapped or met. With
   * no summary to compare, it is tried once per salt: `heardBefore` holds the empty summary, so a
   * session with it leaves it stale until its next salt.
   */
  private advert(heard: HeardAdvert): void {
    if (!this.running || !this.gens[heard.scan] || heard.salt === this.salts.current) return;
    // A teammate in range, though with no tag that stays, so it keeps the room from sleep and begins no meetup.
    this.heardNow(null);
    if ([...this.heard.values()].some((h) => !h.alone && h.seen.salt === heard.salt)) return;
    const tag = `${ALONE_TAG}${heard.salt}`;
    const seen: SeenPhone = {
      peer: heard.peer, salt: heard.salt, r: '', tag, summary: '', echo: '', connectable: heard.connectable, ...(heard.rssi !== undefined ? { rssi: heard.rssi } : {}), scan: heard.scan
    };
    const h: Heard = this.heard.get(tag) ?? { seen, alone: true, firstAt: this.now, lastAt: this.now, echoed: false, tapped: this.tappedAll, offered: false, heardBefore: [''], stale: new Set() };
    h.seen = seen;
    h.lastAt = this.now;
    if (this.scanOnly()) h.echoed = true;
    this.heard.set(tag, h);
    this.aloneTags.add(tag);
    this.showTeammates();
  }

  /** This phone sends no scan response (an iPhone): its response goes out as its name, or not at all on older code. */
  private advertAlone(): boolean {
    return this.caps?.scanResponse === false;
  }

  private formSalt(salt: string, rssi?: number): void {
    this.formSalts = [...this.formSalts.filter((f) => f.salt !== salt), { salt, rssi: rssi ?? -100, at: this.now }];
    this.tally.maxUnmatched = Math.max(this.tally.maxUnmatched, this.formSalts.length);
  }

  private scanOnly(): boolean {
    return this.caps?.advertise === false && this.tune.scanOnlyConnects;
  }

  private forget(): void {
    for (const [tag, h] of this.heard) if (this.now - h.lastAt >= this.tune.heardForMs) this.heard.delete(tag);
    this.formSalts = this.formSalts.filter((f) => this.now - f.at < this.tune.heardForMs);
    const { cadence } = this.opt;
    if (cadence) for (const [tag, at] of this.recentTags) if (this.now - at >= cadence.sleepAfterMs) this.recentTags.delete(tag);
    this.showTeammates();
  }

  /**
   * With `cadence`, a teammate heard now: the room is kept from sleep, and a tag not heard within `sleepAfterMs` begins a
   * meetup. Null for a phone heard by its advert alone, whose tag turns with its salt, so it would begin one at every turn.
   */
  private heardNow(tag: string | null): void {
    const { cadence } = this.opt;
    if (!cadence) return;
    this.lastHeardAt = this.now;
    if (tag === null) return;
    const last = this.recentTags.get(tag);
    if (last === undefined || this.now - last >= cadence.sleepAfterMs) this.meetupUntil = Math.max(this.meetupUntil, this.now + cadence.meetupMs);
    this.recentTags.set(tag, this.now);
  }

  private stepOf(cadence: NearbyCadence): NearbyCadenceStep {
    if (this.now < this.meetupUntil) return 'meetup';
    return this.now - this.lastHeardAt >= cadence.sleepAfterMs ? 'sleep' : 'steady';
  }

  /** What times the radios at "Up to date" now: the cadence's step, where a meetup neither bursts nor pauses, else the room's own options. */
  private levelTiming(): Pick<NearbyRoomOptions, 'levelScan' | 'levelPause'> {
    const { cadence } = this.opt;
    if (!cadence) return this.opt;
    const step = this.stepOf(cadence);
    return step === 'meetup' ? {} : cadence[step];
  }

  private showTeammates(): void {
    const seen = [...this.heard.values()].filter((h) => h.echoed || h.tapped).map((h) => ({ tag: h.seen.tag, key: this.keyOfTag.get(`${h.seen.scan}:${h.seen.tag}`) ?? null, older: h.seen.scan > 0 }));
    const text = JSON.stringify(seen);
    if (text === this.shown && (seen.length === 0 || this.now - this.shownAt < this.tune.seenAgainMs)) return;
    this.shown = text;
    this.shownAt = this.now;
    this.opt.report({ t: 'teammates', seen });
  }

  // ---- choosing ---------------------------------------------------------------

  private async learnKeys(): Promise<void> {
    const keys = await this.opt.facts.knownKeys();
    const map = new Map<string, string>();
    this.gens.forEach((g, scan) => {
      // Each key's tag under a generation once, not every tick (2026-11-24 review, P1): a generation's key changes only as it turns.
      let tags = this.tagsOf.get(g.kFind);
      if (!tags) this.tagsOf.set(g.kFind, (tags = new Map()));
      for (const key of keys) {
        let tag = tags.get(key);
        if (tag === undefined) tags.set(key, (tag = findTagOf(this.opt.crypto, g.kFind, key)));
        map.set(`${scan}:${tag}`, key);
      }
    });
    this.keyOfTag = map;
  }

  /** Find tags by generation key and install key, worked out once each (`learnKeys`). */
  private readonly tagsOf = new WeakMap<object, Map<string, string>>();

  private async choose(): Promise<{ partner: string; connect: boolean } | null> {
    await this.learnKeys();
    const greetDue = await this.opt.facts.greetDue?.() ?? null;
    const unitsKnown = await this.opt.facts.unitsKnown?.() ?? null;
    const wantedOf = await this.wants();
    const filesNow = this.opt.facts.filesFingerprint?.() ?? null;
    const inRange: PartnerInRange[] = [];
    for (const h of this.heard.values()) {
      const { tag, scan, summary } = h.seen;
      if (this.passedOver.has(tag) && !h.echoed && !h.tapped) continue;
      const off = this.backoff.get(tag);
      // A teammate that still has documents for this phone is met again though its summary is one heard before that session,
      // and so is one the person asked to save from (2026-11-30).
      const docsAgain = this.docsWanted.has(tag);
      const askedKey = this.askedKey;
      const asked = askedKey !== null && this.keyOfTag.get(`${scan}:${tag}`) === askedKey;
      // So is one whose last session here was cut partway, once its back-off is over (2026-11-30).
      const cutAgain = this.cutWanted.has(tag);
      // Under an advert from before the last session with it, only this phone's own reasons count: files gained here, a
      // teammate's list never said, passages kept here that it holds whole. They say nothing of that advert, so they
      // stand, once that session ended settled; one that did not is met again only the bounded ways above (2026-11-30).
      const stale = h.stale.has(summary) && !docsAgain && !asked && !cutAgain;
      if ((off && off.until > this.now) || (stale && this.unsettled.has(tag))) continue;
      // Heard alone on this phone's own generation, it can check this phone's echo and connects itself; only an iPhone, which it cannot echo, connects to it.
      if (h.alone && scan === 0 && !this.advertAlone()) continue;
      const echoed = h.echoed || h.tapped;
      // An iPhone hearing an iPhone: neither can see the other's echo, so waiting for one only delays the tap.
      const tapAfter = h.alone && this.advertAlone() ? this.tune.tapAfterAloneMs : this.tune.tapAfterMs;
      if (!echoed && this.now - h.firstAt >= tapAfter) {
        // While LangQuest is open nobody is looking to tap: passed over, and the room stays level.
        if (this.opt.taps === false) {
          this.passedOver.add(tag);
          continue;
        }
        // A recording waits here for a tap and holds off nothing.
        if (!h.offered) {
          this.opt.report({ t: 'maybe', tag });
          this.tally.maybe += 1;
        }
        h.offered = true;
        continue;
      }
      const gen = this.gens[scan]!.gen;
      const key = this.keyOfTag.get(`${scan}:${tag}`) ?? null;
      const position = this.peers.findIndex((p) => p.tag === tag && p.gen === gen);
      const record = position >= 0 ? this.peers[position]! : null;
      const since = this.lastExchange.get(tag) ?? h.firstAt;
      const dueAnyway = !this.dueSpent.has(tag) && this.now - since >= this.tune.dueAfterMs;
      // Files gained or lost here since the two finished, which no summary says (2026-11-25).
      const filesChanged = record?.files !== undefined && filesNow !== null && record.files !== filesNow;
      const last = this.lastExchange.get(tag);
      const recent = last !== undefined && this.now - last < this.tune.partnerGapMs;
      // A known teammate whose passages held whole were never said here: once a run, as a due meeting is (2026-11-30).
      const unitsUnknown = unitsKnown !== null && key !== null && !this.dueSpent.has(tag) && !unitsKnown(key);
      // Passages kept here that it holds whole, and library files they need that it holds: wanted, unless the same want
      // brought no file from it this run (2026-11-30, 2026-12-01).
      const wanted = key !== null ? wantedOf(key) : [];
      const wantedHeld = wanted.length > 0 && this.fruitless.get(tag) !== wantPrint(wanted);
      inRange.push({
        tag, key, summary, position: position >= 0 ? position : null,
        finished: this.refused.get(tag) ?? (record ? { mine: record.mine, theirs: record.theirs } : null),
        ...this.opt.facts.swap(key), echoed, older: scan > 0, listed: this.opt.facts.listed(key), dueAnyway, ...(docsAgain ? { docsAgain } : {}), ...(filesChanged ? { filesChanged } : {}), ...(recent ? { recent } : {}),
        ...(asked ? { asked } : {}), ...(unitsUnknown ? { unitsUnknown } : {}), ...(cutAgain ? { cutAgain } : {}), ...(wantedHeld ? { wantedHeld } : {}),
        ...(stale ? { stale } : {}),
        // Once a run, and never again to a phone the door refused; not on an advert from before the last session.
        greet: !stale && greetDue !== null && !this.dueSpent.has(tag) && !this.refused.has(tag) && greetDue(key),
        ...this.connectsFirstTo(h)
      });
    }
    const me = { tag: this.myTag, summary: this.summary };
    this.greetOnly = new Set(inRange.filter((p) => p.greet && !p.listed && !worthBesidesGreeting(me, p)).map((p) => p.tag));
    let choice = choosePartner(me, inRange);
    if (choice && !choice.connect) {
      const partner = inRange.find((p) => p.tag === choice!.partner)!;
      if (!partner.echoed) {
        // Someone not yet echoed comes first in order, so a phone that has echoed goes ahead rather than wait on it.
        choice = choosePartner(me, inRange.filter((p) => p.echoed)) ?? choice;
      } else {
        const since = this.waitingOn.get(partner.tag) ?? this.now;
        this.waitingOn.set(partner.tag, since);
        if (this.now - since >= this.tune.waitToConnectMs) choice = choosePartner(me, inRange, { waited: true });
      }
    }
    if (choice?.partner !== this.chosen) this.echoTurn = 0;
    this.chosen = choice?.partner ?? null;
    return choice;
  }

  /**
   * Who opens the link (docs/decisions/2026-11-30-iphones-send-their-scan-response-as-their-name.md). An iPhone sends its
   * scan response as its name, so phones know it by tag, summary and echo as they know an Android (`viaName`). An
   * Android connects to an iPhone it hears so: an iPhone connecting to an Android 16 KB1004S is made to pair, and the
   * link dies. An iPhone leaves an Android to connect, and connects itself only after `waitToConnectMs` (an Android
   * that could not read its name). Two iPhones heard by name, and two Androids, go by tag (`choosePartner`). An iPhone
   * heard by its advert alone, its name not come whole, as before: an Android leaves it to connect, and of two iPhones
   * the lower salt.
   */
  private connectsFirstTo(h: Heard): { connectsFirst?: boolean } {
    if (this.advertAlone()) {
      if (h.alone) return { connectsFirst: (this.salts.current ?? '') < h.seen.salt };
      return h.seen.viaName ? {} : { connectsFirst: false };
    }
    return h.seen.viaName ? { connectsFirst: true } : {};
  }

  /** Before this session began, someone else in range had something to swap: backups may be cut. */
  private othersWaiting(partner: string): boolean {
    return [...this.heard.values()].some((h) => h.seen.tag !== partner && (h.echoed || h.tapped) && (h.seen.summary !== this.summary || this.opt.facts.swap(this.keyOfTag.get(`${h.seen.scan}:${h.seen.tag}`) ?? null).hasWhatIWant));
  }

  // ---- sessions -----------------------------------------------------------------

  private async connect(tag: string): Promise<void> {
    const h = this.heard.get(tag);
    if (!h || !this.caps) return;
    const { seen } = h;
    const gen = this.gens[seen.scan]!;
    const waiting = this.othersWaiting(tag);
    const mine = this.summary;
    this.connecting = true;
    this.waitingOn.delete(tag);
    // A session notices nobody who arrives after it began: scanning stops, advertising carries on (5.12, Find).
    await this.holdScan(true);
    let link: NearbyLink;
    try {
      link = await this.opt.radio.openPipe(seen.peer, seen.salt, seen.scan);
    } catch (err) {
      this.tally.pipeFails += 1;
      this.tally.code = nearbyCodeOf(err) ?? this.tally.code;
      this.connecting = false;
      await this.holdScan(false);
      this.backOff(tag);
      return;
    }
    if (!this.running) {
      this.connecting = false;
      await link.close().catch(() => undefined);
      return;
    }
    const form = this.mlkemFor(tag);
    const session = this.opt.openSession({
      role: 'i', link, salt: base64urlDecode(seen.salt) ?? NONE, kSess: gen.kSess, kFind: gen.kFind, gen: gen.gen, older: seen.scan > 0, ...(h.alone ? {} : { heardTag: tag }),
      radios: this.opt.radios(this.caps), otherWaiting: () => waiting, ...(form ? { form } : {})
    });
    this.session = session;
    this.sessionKey = this.keyOfTag.get(`${seen.scan}:${tag}`) ?? null;
    this.began.set(session, this.now);
    this.everMet = true;
    if (!this.connectedTags.has(tag)) {
      this.connectedTags.add(tag);
      this.tally.maxMeetMs = Math.max(this.tally.maxMeetMs ?? 0, this.now - h.firstAt);
    }
    if (this.greetOnly.has(tag)) this.tally.greets += 1;
    this.opt.report({ t: 'session', tag, role: 'i' });
    void this.finish(session, tag, mine, seen.summary, form !== undefined);
  }

  /** Someone connected. Nothing is trusted, and nothing is held, until the opening checks. */
  private piped(pipe: NearbyLink, salt: string): void {
    if (!this.running || !this.caps || this.heldForAudio) {
      void pipe.close().catch(() => undefined);
      return;
    }
    const gen = this.gens[0]!;
    let seen = this.nonces.get(salt);
    if (!seen) this.nonces.set(salt, (seen = new Set()));
    const mine = this.summary;
    // The salt stays while a pipe that passed its opening is open, since a rotation swaps the GATT service under it.
    // The pipe closes when the Wi-Fi link takes over, and rotation runs again then (5.12, Rotation).
    let holding = false;
    const release = () => {
      if (!holding) return;
      holding = false;
      this.saltRelease = null;
      void this.opt.radio.holdSalt(false).catch(() => undefined);
    };
    const session: NearbyRoomSession = this.opt.openSession({
      role: 'r', link: closingWith(pipe, release), salt: base64urlDecode(salt) ?? NONE, kSess: gen.kSess, kFind: gen.kFind, gen: gen.gen, older: false, seen, radios: this.opt.radios(this.caps),
      otherWaiting: () => false, ...(this.opt.crypto.mlkem768 ? { form: 'x25519mlkem768' as const } : {}),
      onOpened: () => {
        this.strangers.delete(session);
        if (!this.running || this.session || this.connecting) return false;
        this.session = session;
        holding = true;
        this.saltRelease = release;
        void this.opt.radio.holdSalt(true).catch(() => undefined);
        void this.holdScan(true);
        this.everMet = true;
        this.opt.report({ t: 'session', tag: null, role: 'r' });
        return true;
      }
    });
    this.strangers.add(session);
    this.began.set(session, this.now);
    void session.run().then((report) => {
      this.strangers.delete(session);
      // A refusal has no session to settle, but a refused teammate is still not picked again.
      if (this.session === session || report.refusedTag) return this.settle(session, report.peer?.tag ?? report.refusedTag, mine, null, report);
      this.began.delete(session);
      // Silent to its peer, but not to diagnostics (5.12): an opening that never checked, or a teammate turned away while busy.
      const { how } = report.ended;
      if (how === 'silent') this.tally.strangers += 1;
      else if (how === 'said' && report.ended.reason === 'busy') this.tally.busy += 1;
      // A connection to this phone that went before its opening checked, as one this phone made that would not open (2026-12-04).
      // Never this room's own stop, which ends a stranger's with `stopped`.
      else if (how === 'dropped' || how === 'failed' || how === 'stalled') {
        this.tally.pipeFails += 1;
        this.tally.code = report.code ?? this.tally.code;
      }
    });
  }

  private async finish(session: NearbyRoomSession, tag: string, mine: string, theirs: string, offeredMlkem: boolean): Promise<void> {
    const report = await session.run();
    await this.settle(session, tag, mine, theirs, report, offeredMlkem);
  }

  /**
   * The opening this room offers a teammate it connects to (docs/decisions/2026-12-09-nearby-session-keys-add-mlkem768.md):
   * X25519MLKEM768 where this phone has ML-KEM-768, unless that teammate is one to open with X25519 alone for now.
   */
  private mlkemFor(tag: string): 'x25519mlkem768' | undefined {
    if (!this.opt.crypto.mlkem768) return undefined;
    const until = this.x25519Only.get(tag);
    if (until === undefined) return 'x25519mlkem768';
    if (until > this.now) return undefined;
    this.x25519Only.delete(tag);
    return 'x25519mlkem768';
  }

  /**
   * What a session says of the teammate's openings. A Hello decides: it can take X25519MLKEM768, or it is an older phone
   * that cannot, for the run. Before any Hello, an offer that got no answer opens with X25519 alone for `mlkemAgainMs`.
   */
  private learnOpening(tag: string, report: NearbySessionReport, unanswered: boolean): void {
    if (!this.opt.crypto.mlkem768) return;
    if (report.peerMlkem === true) this.x25519Only.delete(tag);
    else if (report.peerMlkem === false) this.x25519Only.set(tag, Number.POSITIVE_INFINITY);
    else if (unanswered) this.x25519Only.set(tag, this.now + this.tune.mlkemAgainMs);
  }

  private async settle(session: NearbyRoomSession, tag: string | null, mine: string, theirs: string | null, report: NearbySessionReport, offeredMlkem = false): Promise<void> {
    const mineToSettle = this.session === session || this.connecting;
    const cutHere = this.cutForRecording === session;
    if (cutHere) this.cutForRecording = null;
    if (this.session === session) {
      this.session = null;
      this.sessionKey = null;
    }
    // A save the person asked for is answered once a session with that teammate ended done or moved a file (2026-11-30); a
    // busy teammate or a pipe that failed leaves it standing, and the room tries again.
    if (this.askedKey !== null && report.peer?.installKey === this.askedKey && (report.ended.how === 'done' || report.files.got > 0)) this.askedKey = null;
    if (mineToSettle) {
      this.connecting = false;
      this.saltRelease?.();
      if (this.running) await this.holdScan(false);
    }
    const { ended } = report;
    // An X25519MLKEM768 offer nobody answered: an older phone reads it as a stranger's opening and says nothing. The same
    // teammate is tried again at once with X25519 alone, with no back-off and nothing marked stale (2026-12-09).
    const againNow = offeredMlkem && tag !== null && ended.how === 'no-answer';
    if (tag !== null) this.learnOpening(tag, report, againNow);
    this.tally.sessions += 1;
    if (tag !== null && !againNow) await this.noteSettled(tag, report);
    if (ended.how === 'done') this.tally.done += 1;
    if (againNow) this.tally.mlkemRetried = (this.tally.mlkemRetried ?? 0) + 1;
    else if (ended.how === 'no-answer') this.tally.noAnswer += 1;
    if (report.mlkem) this.tally.mlkem = (this.tally.mlkem ?? 0) + 1;
    const ms = Math.max(0, this.now - (this.began.get(session) ?? this.now));
    // While LangQuest is open a finished session is summed in the room's record, so weeks offline do not fill the queue;
    // one that moved a starting copy, which is rare, writes its own, so what came of the copy is not lost in the sums.
    const movedCopy = report.copy !== null || report.copyServed.parts > 0;
    if (this.opt.mode === 'open' && ended.how === 'done' && !movedCopy) {
      addSynced(this.synced, report, ms);
      // Why a faster link did not come up, the last summed session's that says, as its own record would (2026-12-04).
      if (report.upCode) this.tally.upCode = report.upCode;
    } else this.note(sessionDiagOf(report, ms, this.opt.mode));
    this.began.delete(session);
    // Only a verified session that committed something restarts the clocks, never a connection.
    if (report.changed) {
      this.idleMs = 0;
      this.waitMs = 0;
    }
    if (tag !== null) {
      if (ended.how === 'done') {
        this.backoff.delete(tag);
        this.lastExchange.set(tag, this.now);
        this.dueSpent.add(tag);
        this.refused.delete(tag);
        // Its events named documents no ask covered, or they stopped at a bound, or its files stopped at the session's limit while
        // LangQuest is open (2026-11-25): the pair goes again this run, a set number of times.
        const tries = this.docsAgainTries.get(tag) ?? 0;
        if ((report.docsAgain || report.files.capped) && tries < this.tune.docsAgainMax) {
          this.docsAgainTries.set(tag, tries + 1);
          this.docsWanted.add(tag);
        } else {
          this.docsWanted.delete(tag);
        }
        this.cutWanted.delete(tag);
        this.cutTries.delete(tag);
      } else if ((ended.how === 'said' || ended.how === 'heard') && (ended.reason === 'not-member' || ended.reason === 'identity')) {
        // So a refused newcomer does not keep picking the same teammate.
        this.refused.set(tag, { mine, theirs: theirs ?? this.heard.get(tag)?.seen.summary ?? '' });
        this.cutWanted.delete(tag);
      } else if (!againNow) {
        // `busy`, no answer to an opening, a drop, a recording here: tried again later.
        this.endedShort(tag, report, cutHere);
      }
    }
    const heard = tag === null || againNow ? undefined : this.heard.get(tag);
    if (heard) heard.stale = new Set(heard.heardBefore);
    // Heard until the session ended, though nothing scanned meanwhile, so hearing it again after a long one begins no meetup.
    if (tag !== null && this.opt.cadence && !againNow) this.recentTags.set(tag, this.now);
    this.opt.report({ t: 'ended', tag, report });
    if (!this.running) return;
    this.peers = await this.opt.facts.peers();
    const keys = this.opt.keys();
    if (report.handedKey || (keys && keys.gen !== this.gens[0]?.gen)) await this.restartFind();
  }

  /**
   * With `levelScan` (or the cadence's step's), between sessions: at "Up to date" a burst of `onMs`
   * every `everyMs`, else all the time. Without it, nothing here holds the scan, as before; in a
   * meetup, a burst's hold left from the step before is let go.
   */
  private async scanInBursts(): Promise<void> {
    if (this.session || this.connecting) return;
    const burst = this.levelTiming().levelScan;
    if (!burst) {
      if (this.opt.cadence) await this.holdScan(false);
      return;
    }
    const scanning = !this.level || (this.now - this.levelSince) % burst.everyMs < burst.onMs;
    await this.holdScan(!scanning);
  }

  /**
   * With `levelPause` (or the cadence's step's), at "Up to date": Find stops for the rest of each
   * cycle, and starts again after. True while off. A step that never pauses, a meetup say, starts
   * radios that a step before it left off.
   */
  private async pauseAtLevel(): Promise<boolean> {
    const pause = this.levelTiming().levelPause;
    if (!pause) {
      if (this.paused) await this.resume();
      return this.paused;
    }
    const off = (this.now - this.levelSince) % pause.everyMs >= pause.onMs;
    if (off && !this.paused) {
      this.paused = true;
      this.scanHeld = false;
      this.findingIs(false);
      await this.opt.radio.stopFind();
    } else if (!off && this.paused) {
      await this.resume();
    }
    return this.paused;
  }

  /** Off at "Up to date", Find again. Never while held for audio, whatever the timing now says: only `release` ends that. */
  private async resume(): Promise<void> {
    if (this.heldForAudio) return;
    this.paused = false;
    if (this.running) await this.startFind();
  }

  /**
   * Playing or recording (2026-11-24 review, P2): the room stops finding and starts no session,
   * where before it was stopped and built again from scratch for every clip a reviewer played,
   * cutting any session and writing a diagnostic each time. A session already past Hello
   * finishes, unless `cut` (recording), which stops it. `release` finds again.
   */
  async hold(cut: boolean): Promise<void> {
    if (!this.running) return;
    this.heldForAudio = true;
    if (cut && this.session) {
      this.cutForRecording = this.session;
      this.session.stop();
    }
    if (!this.paused) {
      this.paused = true;
      this.scanHeld = false;
      this.findingIs(false);
      await this.opt.radio.stopFind().catch(() => undefined);
    }
  }

  /** The audio is over: the room finds again, as after a pause at "Up to date". */
  async release(): Promise<void> {
    if (!this.heldForAudio) return;
    this.heldForAudio = false;
    if (this.running && this.paused) await this.resume();
  }

  get held(): boolean {
    return this.heldForAudio;
  }

  /** Whether the radios are finding now (`radios` events say each change). */
  get radiosOn(): boolean {
    return this.finding;
  }

  private findingIs(on: boolean): void {
    if (this.finding === on) return;
    this.finding = on;
    this.opt.report({ t: 'radios', on });
  }

  private async holdScan(held: boolean): Promise<void> {
    if (this.scanHeld === held) return;
    this.scanHeld = held;
    await this.opt.radio.holdScan(held).catch(() => undefined);
  }

  /**
   * Whether the pair's session ended settled, as the session records a partner line (`doneStep`), and whether a want of
   * passages the teammate holds whole brought nothing from it (`fruitless`).
   */
  private async noteSettled(tag: string, report: NearbySessionReport): Promise<void> {
    const settled = report.ended.how === 'done' && !report.files.cutBackups && !report.files.capped && !report.docsAgain && report.peer?.tag !== '';
    if (settled) this.unsettled.delete(tag);
    else this.unsettled.add(tag);
    const got = report.files.got + (report.libraryFiles?.got ?? 0);
    if (got > 0) {
      this.fruitless.delete(tag);
      return;
    }
    const key = report.peer?.installKey;
    if (!key || report.ended.how !== 'done') return;
    const wanted = (await this.wants().catch(() => null))?.(key) ?? [];
    if (wanted.length > 0) this.fruitless.set(tag, wantPrint(wanted));
  }

  /** What this phone wants of each teammate that no summary says: passages it holds whole, then library files it holds. */
  private async wants(): Promise<(key: string) => readonly string[]> {
    const [units, library] = await Promise.all([this.opt.facts.unitsWanted?.() ?? null, this.opt.facts.libraryWanted?.() ?? null]);
    if (!library) return units ?? NO_WANTS;
    if (!units) return library;
    return (key) => {
      const a = units(key);
      const b = library(key);
      return b.length === 0 ? a : a.length === 0 ? b : [...a, ...b];
    };
  }

  /**
   * A session that ended short of done, and not refused: backed off, and, cut partway with a teammate or turned away
   * `busy` (2026-11-30), worth another session once the back-off is over. Every summary heard from it before is stale by then, and files move under
   * none, so without this a transfer cut partway was never picked up again in the run: the Map said "Waiting for a
   * teammate's phone" with the teammate right there. One that moved something waits only the first back-off, and starts
   * the count of tries again; `cutAgainMax` cut sessions in a row that moved nothing, and the pair waits for its summaries.
   */
  private endedShort(tag: string, report: NearbySessionReport, cutHere = false): void {
    // A teammate already in a session answers `busy` at the opening, before Hello: backed off, and met once it is free,
    // as the plan always said (5.11), whatever its summary. It counts no try: it is there, and its link works.
    if (report.ended.how === 'heard' && report.ended.reason === 'busy') {
      this.backOff(tag);
      if ((this.cutTries.get(tag) ?? 0) < this.tune.cutAgainMax) this.cutWanted.add(tag);
      return;
    }
    // Cut here for a recording (`cutForRecording`) counts as the teammate counts it.
    if (!cutPartway(report) && !(cutHere && report.peer)) {
      this.backOff(tag);
      return;
    }
    const moved = movedAnything(report);
    if (moved) this.backoff.delete(tag);
    this.backOff(tag);
    const tries = moved ? 0 : (this.cutTries.get(tag) ?? 0) + 1;
    this.cutTries.set(tag, tries);
    if (tries < this.tune.cutAgainMax) this.cutWanted.add(tag);
    else this.cutWanted.delete(tag);
  }

  private backOff(tag: string): void {
    const held = this.backoff.get(tag);
    const fails = (held?.fails ?? 0) + 1;
    this.backoff.set(tag, { fails, until: this.now + Math.min(this.tune.retryMaxMs, this.tune.retryMs * 2 ** (fails - 1)) });
  }

  /** A newer generation: Find again under it, as when a certificate answer moves the key. */
  private async restartFind(): Promise<void> {
    this.findingIs(false);
    await this.opt.radio.stopFind();
    this.scanHeld = false;
    if (!this.running) return;
    if (!await this.gensFromKeys()) return this.halt('no-key');
    if (!this.running) return;
    this.heard.clear();
    this.unsettled.clear();
    await this.startFind();
  }

  /** `failed`: its start threw, which the caller hears as the error, so only the record says it. */
  private async halt(why: NearbyRoomStop | 'failed'): Promise<void> {
    if (!this.running) return;
    this.running = false;
    this.session?.stop();
    for (const s of this.strangers) s.stop();
    for (const off of this.unsubscribe.splice(0)) off();
    this.saltRelease = null;
    this.scanHeld = false;
    this.paused = false;
    this.heldForAudio = false;
    this.findingIs(false);
    await this.opt.radio.stopAll();
    const ms = Math.max(0, this.now - this.startedAt);
    const record = roomDiagOf({ ...this.tally, heard: this.heardTags.size, echoed: this.echoedTags.size, alone: this.aloneTags.size }, why, ms, this.caps, this.diagMode());
    // With the battery as the run started and as it stops, once both are read: the stop is not held up for it.
    const atStart = this.batteryAtStart;
    const atEnd = this.batteryNow();
    this.batteryAtStart = null;
    if (atStart && atEnd) void Promise.all([atStart, atEnd]).then(([start, end]) => this.note(withBatteryOf(record, start, end, ms)));
    else this.note(record);
    if (why !== 'failed') this.opt.report({ t: 'stopped', why });
  }

  /** The battery now, never rejecting; null without `battery`. */
  private batteryNow(): Promise<NearbyBattery | null> | null {
    const read = this.opt.battery;
    return read ? Promise.resolve().then(read).catch(() => null) : null;
  }

  /** The mode for a room record, with the minutes spent scanning while LangQuest was open. */
  private diagMode(): RoomDiagMode | undefined {
    const { mode } = this.opt;
    if (!mode) return undefined;
    return mode === 'open' ? { mode, scanMs: this.scanMs, pauseMs: this.pauseMs, synced: this.synced } : { mode };
  }

  /** Diagnostics never stop the room. */
  private note(input: NearbyDiagInput): void {
    try {
      this.opt.diag?.(input);
    } catch {
      // Recording is best effort.
    }
  }
}
