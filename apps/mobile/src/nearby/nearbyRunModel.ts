import type { NearbyCard } from './nearbyCardsModel';
import type { FindKey } from './nearbyModel';
import type { NearbyUnavailable, PermissionsState, PermissionStep, RadioOff } from './nearbyPermissionsModel';
import type { LastSession } from './lastSessionModel';
import type { LocalNetAnswer } from './localNetModel';
import type { ReadyToCarry } from './readyToCarryModel';

/**
 * Share nearby's run as plain data (docs/nearby-sync-plan.md 5.8, 5.11, section 8): what
 * `useNearby` keeps between the room's reports, when a stop latches, what a press and a lock
 * do, and what the screen is handed. Pure, so every rule is tested without radios: the hook
 * (useNearby.native.ts) turns the room's events into actions here and draws nothing.
 *
 * The room's events and a session's report are mirrored here by shape (`RoomReport`,
 * `SessionReportLike`), because only a phone's files (`.native`, `.android`, `.ios`) import the
 * nearby entries; sync's types fit them as they are. No word is chosen here: the screen maps each
 * key to its catalog, and words a worn phone alone shows stay in src/disguise/i18n.
 */

// ---- what the room is told to do ----------------------------------------------------------

/**
 * "Up to date" this long with nobody new stops the radios (5.8; a starting guess), on a phone that wears a cover. A
 * phone with no cover keeps the switch's timing on Share nearby instead (`roomLimitsFor`, 2026-12-04).
 */
const NEARBY_IDLE_LIMIT_MS = 5 * 60_000;
/** Waiting on a busy teammate with something to swap: a longer backstop (a starting guess). */
export const NEARBY_WAIT_LIMIT_MS = 30 * 60_000;
/** On a phone that wears a cover, ten minutes from the press, even during a session (Carl's answer 15). */
export const NEARBY_RUN_LIMIT_MS = 10 * 60_000;
/** The room's tick: a new scan response, and so a new mask, whether or not anyone was heard (5.12, Find). */
export const NEARBY_TICK_MS = 2_000;
/** A session's progress redraws the screen at most this often. */
export const NEARBY_PROGRESS_MS = 250;
/**
 * How long a room may take to start: reading this phone's summary waits on the language's turn,
 * and a turn held by work that never settles would otherwise leave "Starting…" up for good.
 */
export const NEARBY_START_MS = 20_000;

/** A room's start did not finish in time; `at` is what it waited on (`NearbyRoom.startingAt`), for diagnostics. */
export class NearbyStartHeld extends Error {
  override name = 'NearbyStartHeld';
  constructor(readonly at: string) {
    // i18n-ignore: a diagnostic, never shown
    super(`a room's start waited on ${at}`);
  }
}

/** `start`, failed with `NearbyStartHeld` if `deadline` comes first. The caller stops the room, so a late start turns nothing on. */
export async function startWithin(start: Promise<void>, deadline: Promise<void>, at: () => string | null): Promise<void> {
  const late = deadline.then(() => { throw new NearbyStartHeld(at() ?? 'unknown'); });
  late.catch(() => undefined);
  await Promise.race([start, late]);
}
/** Lines of what came across, newest last. */
export const NEARBY_SESSIONS_KEPT = 20;

/** While LangQuest is open, at "Up to date": scan this much of every minute, advertising all along (15.6; a starting guess). */
export const NEARBY_OPEN_SCAN = { onMs: 6_000, everyMs: 60_000 } as const;
/**
 * The meetup timing (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md; a starting guess):
 * this long after the room starts, which it does when the switch is turned on, LangQuest comes
 * back to the front or the phone goes offline, and after a teammate not heard for a while is
 * heard, the room scans all the time and never pauses, so phones at a meetup find each other in
 * seconds.
 */
const NEARBY_MEETUP_MS = 10 * 60_000;
/** No teammate heard this long: the sleep timing, which scans less still (a starting guess). */
const NEARBY_SLEEP_AFTER_MS = 30 * 60_000;
/** Asleep, at "Up to date": scan this much of every three minutes, advertising all along (a starting guess). */
const NEARBY_SLEEP_SCAN = { onMs: 6_000, everyMs: 3 * 60_000 } as const;
/**
 * While LangQuest is open, after this phone turned away a phone whose chain did not check
 * (`turnedAwayUnwelcome`), after the room stopped by itself (waiting too long, no key) or after a
 * radio error, the radios rest this long before the mode starts again (15.8; a starting guess,
 * cut from ten minutes on 2026-11-24 so a teammate who arrives is not kept waiting). A phone
 * turned away gets nothing more from the air for that long, and Android's limit on how often a
 * scan may start has passed.
 */
export const NEARBY_OPEN_REST_MS = 60_000;
/**
 * While LangQuest is open, at "Up to date" the radios run three minutes of every four and are off
 * the fourth, neither advertising nor scanning, so a phone whose screen never sleeps is not on the
 * air all day (15.8; a starting guess). Carl, 2026-11-24: in place of a run that stopped at 30
 * minutes and rested ten, which is the same share of time on the air, but cut sessions short and
 * kept a teammate who arrived waiting up to ten minutes. Never while there is anything to swap.
 */
export const NEARBY_OPEN_PAUSE = { onMs: 3 * 60_000, everyMs: 4 * 60_000 } as const;
/**
 * While LangQuest is open, Hello takes only a teammate whose certificate was signed within this
 * long, by the clock Hello reads (the security review of 2026-11-23; a starting guess). Phones renew
 * daily while online, so this bounds what a lost or taken phone can collect quietly to this long
 * after it last reached the server. A teammate this phone met in a share its person tapped for
 * within it passes too (`nearbyMet`), so a team offline longer goes on sharing while each pair taps
 * Keep sharing that often (docs/decisions/2026-12-08-share-nearby-is-one-switch.md); those days are
 * kept this long and no longer.
 */
export const NEARBY_OPEN_FRESH_MS = 14 * 86_400_000;

/**
 * `record`, except while `silent` says so, read as each record is written: while LangQuest is open,
 * a room stopped because a cover went on must not leave a record that dates it (decision 235).
 */
export function recordUnless<T>(record: (input: T) => void, silent: (() => boolean) | undefined): (input: T) => void {
  return silent ? (input) => { if (!silent()) record(input); } : record;
}

/**
 * Share nearby's own room on a phone that wears a cover, the switch's quiet room while LangQuest is open, or a share a
 * person tapped for (docs/decisions/2026-12-08-share-nearby-is-one-switch.md): sync's `NearbyRoomMode`.
 */
export type RoomMode = 'screen' | 'open' | 'run';

interface RoomLimits {
  idleLimitMs: number;
  waitLimitMs: number;
  runLimitMs?: number;
  /** Stop at "Up to date", with no listening bursts. */
  stopWhenLevel: boolean;
  /** False: never offer a tap, and pass over a phone that never echoed. */
  taps?: boolean;
  /** At "Up to date", scan in bursts. */
  levelScan?: { onMs: number; everyMs: number };
  /** At "Up to date", the radios off part of the time. */
  levelPause?: { onMs: number; everyMs: number };
  /** Meetup, steady and sleep: sync's `NearbyCadence`, which then decides the two above. */
  cadence?: CadenceLike;
}

/** sync's `NearbyCadence`, by shape. */
interface CadenceLike {
  meetupMs: number;
  sleepAfterMs: number;
  steady: { levelScan: { onMs: number; everyMs: number }; levelPause?: { onMs: number; everyMs: number } };
  sleep: { levelScan: { onMs: number; everyMs: number }; levelPause?: { onMs: number; everyMs: number } };
}

/**
 * The switch's room, while LangQuest is open (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md):
 * meetup for ten minutes from each start and from hearing a teammate again, steady after (today's
 * timing at "Up to date": a six-second scan each minute, the radios off one minute in four), and
 * asleep after half an hour with nobody heard (a six-second scan every three minutes).
 */
export const NEARBY_OPEN_CADENCE: CadenceLike = {
  meetupMs: NEARBY_MEETUP_MS,
  sleepAfterMs: NEARBY_SLEEP_AFTER_MS,
  steady: { levelScan: NEARBY_OPEN_SCAN, levelPause: NEARBY_OPEN_PAUSE },
  sleep: { levelScan: NEARBY_SLEEP_SCAN, levelPause: NEARBY_OPEN_PAUSE }
};

/**
 * A worn phone stops sooner: at ten minutes, and as soon as it is level (Carl's answer 15). The switch's room (`open`)
 * has no idle stop and no run limit, since the screen going off is the limit, and the radios keep the meetup, steady and
 * sleep timing (`NEARBY_OPEN_CADENCE`, 15.6, 15.8); a worn phone never runs that way. It offers a tap for a phone that
 * never echoed, which Share nearby shows as a card ("A teammate may be nearby", 2026-12-08) and which holds off nothing.
 * A share a person tapped for (`run`, docs/decisions/2026-12-08-share-nearby-is-one-switch.md) looks all the time with
 * no timing, and never stops by itself, since the run ends itself (`shareRunModel`).
 */
export function roomLimitsFor(worn: boolean, mode: RoomMode = 'screen'): RoomLimits {
  if (mode === 'open') {
    return { idleLimitMs: Number.POSITIVE_INFINITY, waitLimitMs: NEARBY_WAIT_LIMIT_MS, stopWhenLevel: false, cadence: NEARBY_OPEN_CADENCE };
  }
  return worn && mode === 'screen'
    ? { idleLimitMs: NEARBY_IDLE_LIMIT_MS, waitLimitMs: NEARBY_WAIT_LIMIT_MS, runLimitMs: NEARBY_RUN_LIMIT_MS, stopWhenLevel: true }
    : { idleLimitMs: Number.POSITIVE_INFINITY, waitLimitMs: NEARBY_WAIT_LIMIT_MS, stopWhenLevel: false };
}

/**
 * While LangQuest is open, the screen stays on while the switch's room shares with a teammate, up to this long from the
 * session's start (2026-12-04; a starting guess), so a screen timing out does not cut it; and from 2026-12-08 for as
 * long from the moment a teammate in range had something that waits on this person (a card), so they see it. Past it,
 * the phone's own timeout may end the session, which the next run picks up again.
 */
export const NEARBY_OPEN_AWAKE_MS = 10 * 60_000;
/** Below this much battery, and off the charger, the switch keeps the screen on for nothing (2026-12-08; a starting guess). */
const NEARBY_AWAKE_MIN_BATTERY = 0.2;

/** The phone's battery as the app reads it (sync's `NearbyBattery`), or null where it cannot say. */
interface BatteryLike {
  level: number;
  plugged: boolean;
}

/** What the switch's room weighs to keep the screen on. */
export interface AwakeFacts {
  /** The session under way began then; null with none. */
  sharingSince: number | null;
  /** A card that waits on this person has been up since then; null with none (`needsYouOf`). */
  workSince: number | null;
  /** As last read; null where the phone cannot say, which counts as enough. */
  battery: BatteryLike | null;
  now: number;
}

/** Whether the battery is too low for the switch to keep the screen on: below `NEARBY_AWAKE_MIN_BATTERY` and off the charger. */
function batteryLow(battery: BatteryLike | null): boolean {
  return battery !== null && !battery.plugged && battery.level < NEARBY_AWAKE_MIN_BATTERY;
}

/**
 * Whether the switch's room keeps the screen awake now (2026-12-08): while a session that began at `sharingSince` is
 * under way, or a card has waited on this person since `workSince`, each up to `NEARBY_OPEN_AWAKE_MS`, and never on a low
 * battery (`batteryLow`).
 */
export function openKeptAwake(f: AwakeFacts): boolean {
  if (batteryLow(f.battery)) return false;
  const within = (since: number | null) => since !== null && f.now - since < NEARBY_OPEN_AWAKE_MS;
  return within(f.sharingSince) || within(f.workSince);
}

/**
 * Which way the one sharing room runs (useNearbyWhileOpen): the switch's (`open`), or a share a person tapped for, at full
 * speed (`run`, docs/decisions/2026-12-08-share-nearby-is-one-switch.md).
 */
export type SharingMode = 'open' | 'run';

/** Whether the sharing room keeps the screen awake now: through a whole tapped share, which ends itself, else as `openKeptAwake` says. */
export function sharingKeptAwake(mode: SharingMode, f: AwakeFacts): boolean {
  return mode === 'run' || openKeptAwake(f);
}

/** At or above this much battery, or on the charger, a session under the switch asks for files with no limit (2026-12-08; a starting guess). */
const NEARBY_FILES_FULL_BATTERY = 0.5;
/** Below this much battery a session under the switch asks only for recordings, up to `NEARBY_LOW_FILE_BYTES` (2026-12-08; a starting guess). */
const NEARBY_FILES_LOW_BATTERY = 0.2;
/** The most file bytes a session under the switch asks for below `NEARBY_FILES_LOW_BATTERY`: about 25 minutes of recordings. */
export const NEARBY_LOW_FILE_BYTES = 25 * 1024 * 1024;

/** What one of the switch's sessions asks for: its limit of file bytes and its tier, for the record, and whether recordings alone. */
interface OpenFiles {
  fileBytes?: number;
  limit?: 'mid' | 'low';
  /** Guide pictures and audio wait: the session moves recordings alone. */
  recordingsOnly: boolean;
}

/**
 * The battery tiers of the switch's limit on files (docs/decisions/2026-12-08-share-nearby-is-one-switch.md, starting
 * guesses to tune from the field records' `limit` and `filesCapped`): no limit on the charger or at
 * `NEARBY_FILES_FULL_BATTERY` and above, as on a tapped share, since the limit is there for the battery
 * (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md); sync's `NEARBY_OPEN_FILE_BYTES` (`limit`)
 * down to `NEARBY_FILES_LOW_BATTERY`; below it, `NEARBY_LOW_FILE_BYTES` of recordings alone. Read as each session opens.
 * A phone that cannot say its level counts as the middle tier, unless it is on the charger.
 */
export function openFilesOf(limit: number, battery: { level: number | null; plugged: boolean }): OpenFiles {
  if (battery.plugged || (battery.level !== null && battery.level >= NEARBY_FILES_FULL_BATTERY)) return { recordingsOnly: false };
  if (battery.level !== null && battery.level < NEARBY_FILES_LOW_BATTERY) return { fileBytes: NEARBY_LOW_FILE_BYTES, limit: 'low', recordingsOnly: true };
  return { fileBytes: limit, limit: 'mid', recordingsOnly: false };
}

interface RadiosLike {
  directByName: boolean;
  band5: boolean;
  hotspot: boolean;
  joinHotspot: boolean;
  /** Apple's own direct Wi-Fi between two iPhones (section 7's phase 5); left out where the phone has none. */
  awdl?: boolean;
  /** Joins an Android's Wi-Fi Direct group as a plain client (an iPhone); left out where the phone cannot. */
  joinDirect?: boolean;
  /** This phone's person tapped to share now (2026-12-08). */
  run?: boolean;
  /** Under the switch: makes a hotspot for a partner whose person tapped, though none otherwise. */
  hostsForRun?: boolean;
  /** Under the switch: would join a partner's Wi-Fi once its person taps. */
  joinsInRun?: boolean;
}

/** What `arrange` may offer beyond what the phone can do, set from JavaScript so the real-phone test can turn it off. */
interface RadioTunables {
  /**
   * An iPhone says `joinDirect`, so it tries an Android's Wi-Fi Direct group, which is faster than
   * the hotspot, first. The real-phone test says whether it holds (section 7's phase 5); false
   * leaves an iPhone to the hotspot alone.
   */
  joinDirect: boolean;
}

export const NEARBY_RADIO_TUNABLES: RadioTunables = { joinDirect: true };

/** While LangQuest is open (`radiosFor`'s `quiet`): whether this iPhone may use Apple's direct Wi-Fi. */
interface QuietRadios {
  /** Local Network was asked when the switch was turned on, and not refused (`directWifiMayRun`, 2026-12-22). */
  directWifi: boolean;
}

/**
 * What `arrange` says: what the phone can do, except that a worn phone never joins a hotspot, whose
 * system dialog names the application (it may still host), and `joinDirect` only while the tunable
 * allows it. `awdl` and `joinDirect` go only when the phone says them, so an Android's `arrange`
 * is as it was. Under the switch (`quiet`, 15.6) it neither hosts nor joins a hotspot of its own
 * accord, whose server listens on every network and whose join shows a dialog, and an iPhone joins
 * no Android's Wi-Fi, which asks each time: Wi-Fi Direct between two Androids, else events over
 * Bluetooth while recordings wait. Two iPhones use Apple's direct Wi-Fi there too once Local Network
 * was asked, unless it was refused (`directWifi`): iOS asks once, when the switch is turned on (2026-12-08, 2026-12-22). From
 * 2026-12-08 (docs/decisions/2026-12-08-share-nearby-is-one-switch.md) it also says what a tap would
 * do: a phone that can host makes a hotspot for a partner whose person tapped (`hostsForRun`), and
 * one that can join would, once its own person taps (`joinsInRun`). A tapped share (`run`) says all
 * the phone can do, and `run`.
 */
export function radiosFor(caps: RadiosLike, worn: boolean, tunables: RadioTunables = NEARBY_RADIO_TUNABLES, quiet: QuietRadios | null = null, run = false): RadiosLike {
  const joinDirect = caps.joinDirect === true && tunables.joinDirect;
  if (quiet) {
    return {
      directByName: caps.directByName, band5: caps.band5, hotspot: false, joinHotspot: false, ...(caps.awdl === true && quiet.directWifi ? { awdl: true } : {}),
      ...(caps.hotspot ? { hostsForRun: true } : {}), ...(caps.joinHotspot || joinDirect ? { joinsInRun: true } : {})
    };
  }
  return {
    directByName: caps.directByName, band5: caps.band5, hotspot: caps.hotspot, joinHotspot: caps.joinHotspot && !worn,
    ...(caps.awdl === true ? { awdl: true } : {}),
    ...(joinDirect ? { joinDirect: true } : {}),
    ...(run ? { run: true } : {})
  };
}

/** Share nearby is offered only to someone holding a certificate for the organization and a discovery key for the language. */
export function nearbyOffered(certificate: boolean, findKey: FindKey | null | undefined): boolean {
  return certificate && !!findKey;
}

/** `orgSeqHere`: the organization stream as far as this phone has it, its cursor or its checkpoint (5.12, Chains). */
export function orgSeqHereOf(inspection: { cursor: number; checkpointSeq: number | null } | null): number {
  if (!inspection) return 0;
  return Math.max(inspection.cursor, inspection.checkpointSeq ?? 0);
}

/**
 * The `orgSeq` of this phone's certificate, which the hand-on waits for. With no readable first
 * link it is infinite, so a phone that cannot say what its key was made after never hands one on.
 */
export function certOrgSeqOf(chain: readonly unknown[] | undefined): number {
  const seq = (chain?.[0] as { body?: { org?: { orgSeq?: unknown } } } | undefined)?.body?.org?.orgSeq;
  return typeof seq === 'number' && Number.isSafeInteger(seq) && seq >= 0 ? seq : Number.POSITIVE_INFINITY;
}

/**
 * Whether an install key is on the revocation list, for choosing partners only. Hello refuses
 * by pair; here any pair naming the key keeps the room from picking it, the cautious side,
 * at the cost of meetings with another person on that shared phone.
 */
export function listedKey(list: { keys: readonly (readonly [string, string, number])[] } | null | undefined, key: string | null): boolean {
  return key !== null && !!list?.keys.some(([k]) => k === key);
}

/** From holdings, as the room asks it: an unknown key counts as true both ways. */
export function swapOf(holdings: ReadonlyMap<string, { files: readonly string[] }>, myKey: string, key: string | null): { hasWhatIWant: boolean; wantsWhatIHave: boolean } {
  const theirs = key === null ? undefined : holdings.get(key);
  if (!theirs) return { hasWhatIWant: true, wantsWhatIHave: true };
  const mine = holdings.get(myKey)?.files ?? [];
  const held = new Set(mine);
  const theirsHeld = new Set(theirs.files);
  return { hasWhatIWant: theirs.files.some((f) => !held.has(f)), wantsWhatIHave: mine.some((f) => !theirsHeld.has(f)) };
}

/**
 * Of the passages kept here and not held whole (`NearbyFileMoves.keptLacking`), those each teammate said its phone holds
 * whole (`nearbyUnits`, 2026-11-30), in the teammate's order: the room's `unitsWanted`, which makes that teammate worth a
 * session though no summary or holdings entry says this phone wants anything of it. The library documents each said it holds,
 * of those this phone lacks, alike (`docsWanted`, 2026-12-22).
 */
export function unitsWantedOf(lists: readonly { key: string; units: readonly string[] }[], lacking: readonly string[]): (key: string) => readonly string[] {
  if (lacking.length === 0) return () => NO_UNITS;
  const want = new Set(lacking);
  const byKey = new Map(lists.map((l) => [l.key, l.units.filter((u) => want.has(u))]));
  return (key) => byKey.get(key) ?? NO_UNITS;
}
const NO_UNITS: readonly string[] = [];

/**
 * Of the library files kept passages here need and lack, by their `lib-held` key (`NearbyFileMoves.libraryLacking`), those
 * each teammate said its phone holds (`nearbyLibHeld`, kept by the start of each key, 2026-12-01): the room's
 * `libraryWanted`, which makes that teammate worth a session. A book let go offline lost its study files, was kept again,
 * and its teammate, up to date and holding them, was never met.
 */
export function libraryWantedOf(
  lists: readonly { key: string; files: readonly string[] }[], lacking: readonly string[], short: (key: string) => string
): (key: string) => readonly string[] {
  if (lacking.length === 0) return () => NO_UNITS;
  const byKey = new Map(lists.map((l) => {
    const held = new Set(l.files);
    return [l.key, lacking.filter((k) => held.has(short(k)))] as const;
  }));
  return (key) => byKey.get(key) ?? NO_UNITS;
}

/** `nearbyNames:<orgId>`, install key to person, as checked chains filled it; anything unreadable reads as nothing. */
export function namesOf(raw: string | null): Map<string, string> {
  if (!raw) return new Map();
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Map();
    return new Map(parsed.filter((p): p is [string, string] => Array.isArray(p) && typeof p[0] === 'string' && typeof p[1] === 'string'));
  } catch {
    return new Map();
  }
}

// ---- what the room reports, by shape ------------------------------------------------------

/** sync's `NearbySessionReport`, as far as the screen reads it. */
export interface SessionReportLike {
  role: 'i' | 'r';
  ended: { how: string; reason?: string; detail?: string };
  peer: { profileId: string; tag: string; installKey?: string } | null;
  newerAppNeeded: boolean;
  clockOff: boolean;
  linkKind: 'wifi-direct' | 'hotspot' | 'awdl' | 'bluetooth' | 'memory' | null;
  got: { events: number; refused: number };
  sent: { events: number };
  /**
   * `waiting`: recordings no Wi-Fi link could carry, and whose tap would bring one up (2026-12-08); `wifi`, no tap alone
   * would, and an iPhone among the two may have its Wi-Fi off (2026-12-21).
   */
  files: { got: number; served: number; failed: number; noRoom: boolean; cutBackups: boolean; turn?: true; waiting?: { mine: number; theirs: number; tap: 'here' | 'there' | 'either' | null; wifi?: true } };
  /**
   * Guide pictures and audio, and a library Bible's chapter audio, counted apart from recordings (5.12, Library files); null
   * when the two phones did not swap them.
   */
  libraryFiles: { got: number; short?: number } | null;
  /** The library's documents this phone took: guides, notes, Bible books and the like (5.12, Documents a language uses); null when it took none. */
  topUp?: { kept: number } | null;
  /** All the work went across before the session ended, whatever ended it (sync's `workDone`, 2026-12-08). */
  workDone?: boolean;
  older: boolean;
  farAhead: readonly { actorId: string; hlc: string }[];
}

/**
 * While LangQuest is open, the radios rest after this phone turned away a phone whose chain did
 * not check: one the team does not know, or a revoked or removed one (15.8). Not after turning
 * away a teammate only because their certificate and the day met are older than the window, nor
 * one with no role in the language, nor after being turned away: the room passes such a phone
 * over for the rest of its run, and a rest would stop this phone sharing with everyone else in
 * range (Carl, 2026-11-24).
 */
export function turnedAwayUnwelcome(report: Pick<SessionReportLike, 'ended'>): boolean {
  const { how, reason, detail } = report.ended;
  return how === 'said' && reason === 'identity' && detail !== 'certificate not recent';
}

/** Why the room stopped: sync's `NearbyRoomStop`. `asked` is this phone's own stop (a blur, the background); `rest`, the quiet mode's. */
type RoomStop = 'asked' | 'idle' | 'wait' | 'run' | 'level' | 'no-key' | 'rest';

/** sync's `NearbyRoomEvent`. */
type RoomReport =
  | { t: 'teammates'; seen: readonly { tag: string; key: string | null; older: boolean }[] }
  | { t: 'maybe'; tag: string }
  | { t: 'session'; tag: string | null; role: 'i' | 'r' }
  | { t: 'ended'; tag: string | null; report: SessionReportLike }
  | { t: 'level' }
  /** The radios started or stopped finding (`NearbyRoom`'s `radios`), kept in radiosNow.ts. */
  | { t: 'radios'; on: boolean }
  | { t: 'stopped'; why: RoomStop };

// ---- the run ------------------------------------------------------------------------------

/**
 * A stop that latches until Look again, reopening the screen, or on a worn phone a new press:
 * the room's own (`idle`, `wait`, `run`, `level`, `no-key`), `left` when a worn phone went to
 * the background (its lock clears the press), and `failed` when the radios would not start.
 */
export type NearbyStop = Exclude<RoomStop, 'asked' | 'rest'> | 'left' | 'failed';

/**
 * A teammate as the screen shows it: `here` once echoed (or tapped), `maybe` when no echo came
 * and connecting takes a tap ("A teammate may be nearby"), `exchanging` during a session with
 * them, `done` after one that ended well, `shared` after one cut once all the work had gone across (only the rest of the
 * documents or the closing steps were left, 2026-12-08), `waiting` after one that ended well and left recordings behind for want
 * of a Wi-Fi link (2026-12-21: "Up to date" said they had gone), `busy` when it answered that it is in a session with
 * another phone (2026-12-23: it read "Did not finish"), `missed` after any other that did not.
 */
export type TeammateState = 'here' | 'maybe' | 'exchanging' | 'done' | 'waiting' | 'shared' | 'busy' | 'missed';

export interface NearbyTeammate {
  tag: string;
  /** Their install key, when this phone could put one to the tag. */
  key: string | null;
  /** The person, when known: from a session's checked chain, or `nearbyNames`; else "A teammate". */
  profileId: string | null;
  /** Heard under an older generation (5.12, Generations). */
  older: boolean;
  state: TeammateState;
}

/** What came across in one session, or in every session with one teammate (`sessionsWith`), which ended as the last did. */
export interface NearbySessionLine {
  tag: string | null;
  profileId: string | null;
  role: 'i' | 'r';
  /** How it ended: `done`, `silent`, `no-answer`, `said`, `heard`, `dropped`, `stalled`, `failed`. */
  how: string;
  linkKind: SessionReportLike['linkKind'];
  eventsIn: number;
  eventsOut: number;
  refused: number;
  filesIn: number;
  filesOut: number;
  filesFailed: number;
  /**
   * Guide pictures and audio, and a library Bible's chapter audio, this phone got: files its language's library names,
   * which a starting copy never carries (5.12, Library files).
   */
  guideFilesIn: number;
  /**
   * The library's documents this phone took: guides, notes and Bible books. Since 2026-12-07 most come at a session's
   * end, after the recordings (In the order of what matters), and a line says so, else the end of a session moved nothing
   * the screen showed.
   */
  docsIn: number;
  /** Guide pictures and audio the teammate held that waited for want of room on this phone (they never make room). */
  guideFilesShort: number;
  /** This phone stopped asking for files: too little room. */
  noRoom: boolean;
  /** Backups were cut for a teammate waiting (5.11). */
  cutBackups: boolean;
  /** The teammate could not send all it knows of: older work will come from the server. */
  olderFromServer: boolean;
  /**
   * Every change and recording either phone wanted came across, though the session may have ended short after it, while
   * the rest of the documents moved (2026-12-08): its line says the work was shared, not how it ended.
   */
  workDone: boolean;
  /** Recordings were left for want of a Wi-Fi link that no tap alone brings: a tapped share tries again (sync's `filesTryAgain`, 2026-12-21). */
  triesAgain: boolean;
}

/** The session under way, as its progress reports come. */
interface NearbyProgress {
  tag: string | null;
  role: 'i' | 'r';
  eventsIn: number;
  eventsOut: number;
  filesIn: number;
  filesOut: number;
  guideFilesIn: number;
  docsIn: number;
}

export interface NearbyRunState {
  /** A press since the last lock, on a worn phone. */
  pressed: boolean;
  /** The warning was shown for this press. */
  warned: boolean;
  /** Some press this run was warned: the first press always is. */
  warnedOnce: boolean;
  stopped: NearbyStop | null;
  running: boolean;
  /** The room says nobody in range has anything new. "Up to date" only once `met` too. */
  level: boolean;
  /**
   * This run met someone, as the room counts it (`everMet`): a teammate who echoed, one the person
   * tapped (one waiting on a tap may be a played-back advert), or a session. With nobody
   * heard the room is level at once, and "Up to date" would tell the person they are done (5.11).
   */
  met: boolean;
  teammates: NearbyTeammate[];
  /** One line for each teammate, the last met last (`sessionsWith`, 2026-12-21). */
  sessions: NearbySessionLine[];
  current: NearbyProgress | null;
  /** Authors of batches stamped far ahead, one line each (5.4). */
  farAhead: { actorId: string; hlc: string }[];
  /** A teammate's clock and this phone's differ by over five minutes (Hello). */
  clockOff: boolean;
  /** A teammate speaks a protocol range this build shares nothing with. */
  newerAppNeeded: boolean;
  /** Find failed natively: the module's code. */
  findError: string | null;
}

export const NEARBY_RUN_START: NearbyRunState = {
  pressed: false, warned: false, warnedOnce: false, stopped: null, running: false, level: false, met: false, teammates: [], sessions: [], current: null,
  farAhead: [], clockOff: false, newerAppNeeded: false, findError: null
};

export type NearbyRunAction =
  /** "Start sharing" on a worn phone. */
  | { t: 'press'; worn: boolean }
  /** The warning before any prompt was shown and read. */
  | { t: 'warned' }
  /** The cover came down over the app: a lock. */
  | { t: 'covered'; worn: boolean }
  /** The screen was opened again (a focus after a blur), which restarts a latched stop on a phone with no cover. */
  | { t: 'reopened'; worn: boolean }
  /** Look again: on a worn phone, a press. */
  | { t: 'look-again'; worn: boolean }
  | { t: 'started' }
  | { t: 'failed' }
  | { t: 'room'; report: RoomReport; worn: boolean; names?: ReadonlyMap<string, string> }
  | { t: 'progress'; report: SessionReportLike }
  /** "A teammate may be nearby" tapped; `all` where one tap covers every teammate without an echo (an iPhone, Carl's answer 26). */
  | { t: 'tapped'; tag: string; all?: boolean }
  | { t: 'find-error'; code: string };

const sameFarAhead = (a: { actorId: string; hlc: string }, b: { actorId: string; hlc: string }) => a.actorId === b.actorId;

/** One line per author, the furthest stamp. */
export function mergeFarAhead(held: readonly { actorId: string; hlc: string }[], more: readonly { actorId: string; hlc: string }[]): { actorId: string; hlc: string }[] {
  const out = [...held];
  for (const f of more) {
    const at = out.findIndex((h) => sameFarAhead(h, f));
    if (at < 0) out.push({ actorId: f.actorId, hlc: f.hlc });
    else if (f.hlc > out[at]!.hlc) out[at] = { actorId: f.actorId, hlc: f.hlc };
  }
  return out;
}

export function sessionLineOf(tag: string | null, r: SessionReportLike): NearbySessionLine {
  return {
    tag: tag ?? r.peer?.tag ?? null, profileId: r.peer?.profileId ?? null, role: r.role, how: r.ended.how, linkKind: r.linkKind,
    eventsIn: r.got.events, eventsOut: r.sent.events, refused: r.got.refused, filesIn: r.files.got, filesOut: r.files.served, filesFailed: r.files.failed,
    guideFilesIn: r.libraryFiles?.got ?? 0, guideFilesShort: r.libraryFiles?.short ?? 0, docsIn: r.topUp?.kept ?? 0, noRoom: r.files.noRoom, cutBackups: r.files.cutBackups, olderFromServer: r.older,
    workDone: r.workDone === true, triesAgain: r.ended.how === 'done' && r.files.waiting?.tap === null
  };
}

/**
 * The lines after one more session (2026-12-21): one for each teammate, its counts summed and the rest as the last session
 * left it, moved to the end; the newest `NEARBY_SESSIONS_KEPT` teammates. A line for each session showed one teammate many
 * times over, and tries that moved nothing pushed out the one that did.
 */
export function sessionsWith(held: readonly NearbySessionLine[], line: NearbySessionLine): NearbySessionLine[] {
  const whose = (l: NearbySessionLine) => l.profileId ?? `@${l.tag ?? ''}`;
  const before = held.find((l) => whose(l) === whose(line));
  const all = before ? {
    ...line, eventsIn: before.eventsIn + line.eventsIn, eventsOut: before.eventsOut + line.eventsOut, refused: before.refused + line.refused,
    filesIn: before.filesIn + line.filesIn, filesOut: before.filesOut + line.filesOut, guideFilesIn: before.guideFilesIn + line.guideFilesIn, docsIn: before.docsIn + line.docsIn
  } : line;
  return [...held.filter((l) => l !== before), all].slice(-NEARBY_SESSIONS_KEPT);
}

/** A teammate's phone in a session with another: it said so before Hello, so nothing was tried and nothing went across. */
export const answeredBusy = (r: Pick<SessionReportLike, 'ended'>): boolean => r.ended.how === 'heard' && r.ended.reason === 'busy';

/** A session that ended well and left recordings behind: no Wi-Fi link came up to carry them. */
const leftWaiting = (r: Pick<SessionReportLike, 'files'>): boolean => (r.files.waiting ? r.files.waiting.mine + r.files.waiting.theirs > 0 : false);

function withTeammate(list: NearbyTeammate[], tag: string, change: (t: NearbyTeammate) => NearbyTeammate, made: () => NearbyTeammate): NearbyTeammate[] {
  const at = list.findIndex((t) => t.tag === tag);
  if (at < 0) return [...list, change(made())];
  return list.map((t, i) => (i === at ? change(t) : t));
}

const stranger = (tag: string): NearbyTeammate => ({ tag, key: null, profileId: null, older: false, state: 'here' });

/** A stop clears the room's picture of who is here; what came across stays. */
function halted(s: NearbyRunState, stopped: NearbyStop | null, worn: boolean): NearbyRunState {
  const pressCleared = worn && stopped !== null;
  return {
    ...s, running: false, current: null, teammates: [], level: false, met: false, stopped: stopped ?? s.stopped,
    ...(pressCleared ? { pressed: false, warned: false } : {})
  };
}

function roomReported(s: NearbyRunState, e: RoomReport, worn: boolean, names: ReadonlyMap<string, string>): NearbyRunState {
  switch (e.t) {
    case 'teammates': {
      // Who echoed, in the room's order; a tag waiting on a tap, or in a session now, stays though the list leaves it out.
      const list: NearbyTeammate[] = e.seen.map((seen) => {
        const before = s.teammates.find((t) => t.tag === seen.tag);
        const key = seen.key ?? before?.key ?? null;
        const profileId = (key ? names.get(key) : undefined) ?? before?.profileId ?? null;
        return { tag: seen.tag, key, profileId, older: seen.older, state: before && before.state !== 'maybe' ? before.state : 'here' };
      });
      const waiting = s.teammates.filter((t) => (t.state === 'maybe' || t.state === 'exchanging') && !e.seen.some((x) => x.tag === t.tag));
      return { ...s, teammates: [...list, ...waiting], met: s.met || list.length > 0 };
    }
    case 'maybe':
      if (s.teammates.some((t) => t.tag === e.tag)) return s;
      return { ...s, teammates: [...s.teammates, { ...stranger(e.tag), state: 'maybe' }] };
    case 'session': {
      const current: NearbyProgress = { tag: e.tag, role: e.role, eventsIn: 0, eventsOut: 0, filesIn: 0, filesOut: 0, guideFilesIn: 0, docsIn: 0 };
      const teammates = e.tag === null ? s.teammates : withTeammate(s.teammates, e.tag, (t) => ({ ...t, state: 'exchanging' }), () => stranger(e.tag!));
      return { ...s, current, teammates, level: false, met: true };
    }
    case 'ended': {
      const r = e.report;
      const line = sessionLineOf(e.tag, r);
      const busy = answeredBusy(r);
      // A session that ended so another phone could go next (`files.turn`) is not done: they share with someone else, then again here.
      const state: TeammateState = r.files.turn ? 'busy' : r.ended.how === 'done' ? (leftWaiting(r) ? 'waiting' : 'done') : r.workDone ? 'shared' : busy ? 'busy' : 'missed';
      // A responder learns who it was only from the report; the session it showed had no tag.
      const teammates = line.tag === null
        ? s.teammates
        : withTeammate(s.teammates.filter((t) => t.state !== 'exchanging' || t.tag === line.tag), line.tag,
          (t) => ({ ...t, profileId: line.profileId ?? t.profileId, state }), () => stranger(line.tag!));
      return {
        ...s, current: null, teammates, sessions: busy ? s.sessions : sessionsWith(s.sessions, line),
        farAhead: mergeFarAhead(s.farAhead, r.farAhead), clockOff: s.clockOff || r.clockOff, newerAppNeeded: s.newerAppNeeded || r.newerAppNeeded
      };
    }
    case 'level':
      return { ...s, level: true };
    case 'radios':
      // Whichever room holds the radios says this; the header reads it from radiosNow.ts, not from one run.
      return s;
    case 'stopped':
      return halted(s, e.why === 'asked' || e.why === 'rest' ? null : e.why, worn);
  }
}

export function nearbyRunReducer(s: NearbyRunState, a: NearbyRunAction): NearbyRunState {
  switch (a.t) {
    case 'press':
      return a.worn ? { ...s, pressed: true, warned: false, stopped: null } : { ...s, stopped: null };
    case 'warned':
      return { ...s, warned: true, warnedOnce: true };
    case 'covered':
      // A lock clears the press; typing the code does not set it again, so only a new press restarts (Carl's answer 15).
      if (!a.worn || (!s.pressed && !s.running)) return s;
      return { ...halted(s, 'left', true), pressed: false, warned: false };
    case 'reopened': {
      // Opened again is a new run: the last one's "Up to date" said nothing of who is nearby now.
      const fresh = { ...s, level: false, met: false };
      return a.worn ? fresh : { ...fresh, stopped: null };
    }
    case 'look-again':
      return nearbyRunReducer(s, { t: 'press', worn: a.worn });
    case 'started':
      return { ...s, running: true, level: false, findError: null };
    case 'failed':
      return halted(s, 'failed', false);
    case 'room':
      return roomReported(s, a.report, a.worn, a.names ?? new Map());
    case 'progress': {
      if (!s.current) return s;
      // A phone that was connected to learns who it is at Hello, not only as the session ends: their row says "Sharing now" (2026-12-21).
      const tag = s.current.tag ?? a.report.peer?.tag ?? null;
      const profileId = a.report.peer?.profileId || null;
      const known = tag !== null && (s.current.tag === null || (profileId !== null && s.teammates.some((m) => m.tag === tag && m.profileId === null)));
      const teammates = known ? withTeammate(s.teammates, tag, (m) => ({ ...m, profileId: m.profileId ?? profileId, state: 'exchanging' }), () => stranger(tag)) : s.teammates;
      return { ...s, teammates, current: { ...s.current, tag, eventsIn: a.report.got.events, eventsOut: a.report.sent.events, filesIn: a.report.files.got, filesOut: a.report.files.served,
        guideFilesIn: a.report.libraryFiles?.got ?? 0, docsIn: a.report.topUp?.kept ?? 0 } };
    }
    case 'tapped':
      return {
        ...s, teammates: s.teammates.map((t) => ((t.tag === a.tag || a.all === true) && t.state === 'maybe' ? { ...t, state: 'here' } : t)),
        met: s.met || s.teammates.some((t) => t.tag === a.tag)
      };
    case 'find-error':
      return { ...s, findError: a.code };
  }
}

// ---- what the screen is handed ------------------------------------------------------------

/**
 * Why Share nearby cannot run here: the phone's own reasons (`NearbyUnavailable`), then
 * `no-key` (no install key yet), `no-certificate` (no certificate or discovery key for this
 * organization and language), `limited` (none, because the server signs no more new keys for this
 * person today), `read-only` (a Global Viewer), and `loading` while it is worked out.
 */
export type NearbyWhyNot = NearbyUnavailable | 'no-key' | 'no-certificate' | 'limited' | 'read-only' | 'loading';

export interface NearbyView {
  /** Show the Share nearby row at all: a certificate for the organization and a discovery key for the language. */
  offered: boolean;
  /** An iPhone: the words that name the system's questions and settings say iPhone, not Android. */
  iphone: boolean;
  /**
   * This phone's advert goes out alone (an iPhone), so one tap on "A teammate may be nearby" covers
   * every teammate it cannot get an echo from, until the screen closes (Carl's answer 26).
   */
  tapCoversAll: boolean;
  /** Null when it can run; else why not, for the disabled row's line. */
  whyNot: NearbyWhyNot | null;
  /** Radios the person must turn on. */
  radiosOff: RadioOff[];
  permissions: { state: PermissionsState; step: PermissionStep };
  /** This phone wears a cover: it waits for a press, and stops sooner. */
  worn: boolean;
  /** Show "Start sharing": worn, and no press since the last lock. */
  needsPress: boolean;
  running: boolean;
  stopped: NearbyStop | null;
  /** "Up to date": level, with someone heard this run. */
  level: boolean;
  teammates: readonly NearbyTeammate[];
  sessions: readonly NearbySessionLine[];
  current: NearbyProgress | null;
  /** "Holding N for teammates": their recordings here the server has not confirmed. */
  holding: number;
  farAhead: readonly { actorId: string; hlc: string }[];
  clockOff: boolean;
  newerAppNeeded: boolean;
  findError: string | null;
  /** Whether this phone holds teammates' recordings: unless it wears a cover (`holdsTeammates`), with no row to change it. */
  hold: boolean;
  /**
   * The Share nearby switch (docs/decisions/2026-12-08-share-nearby-is-one-switch.md). With it off nothing runs, and the
   * screen says how to turn it on. Null on a phone that wears a cover, which has none and shares only after a press each
   * time (decision 231), and until read.
   */
  switchOn: boolean | null;
  /**
   * The share a person tapped for, under way now: the install keys it was for, and when it ends itself unless a session
   * is under way then (`shareRunModel`); null with none, and always on a phone that wears a cover.
   */
  sharing: { keys: readonly string[]; until: number } | null;
  /** What waits on a person now (`nearbyCardsModel`): empty on a phone that wears a cover, and online, where the work goes through the internet. */
  cards: readonly NearbyCard[];
  /** This iPhone's answer to Local Network, which recordings need (localNetModel.ts); null on Android, never asked, or on a phone that wears a cover. */
  localNet: LocalNetAnswer | null;
  /** The language is offline: the switch shares only then, so online the screen runs nothing. */
  offline: boolean;
  /** Ready to carry (5.8). */
  carry: ReadyToCarry;
  /**
   * What this person's starting copy still needs of a teammate (2026-11-24, review items 6 and 26):
   * `lost`, an update with another reducer dropped it; `missing` or `filling`, it never came whole.
   * Null for everyone else. Share nearby says so, and takes one from the next teammate it meets.
   */
  copyNeed: 'filling' | 'lost' | 'missing' | null;
  /**
   * This phone holds a teammate's starting copy, which the server has not replaced yet: another
   * version of the app could not read it, so Share nearby warns before suggesting a newer one.
   */
  copyHeld: boolean;
  /**
   * When this phone last finished a session with each teammate, and a try after that which did not
   * finish, by person (`nearbyLast`, 2026-11-30): empty on a phone with a cover, which keeps none.
   */
  last: ReadonlyMap<string, LastSession>;
}

export interface NearbyActions {
  /** "Start sharing" on a worn phone. */
  press(): void;
  /** After a stop that latched. On a worn phone it is a press. */
  lookAgain(): void;
  /** "A teammate may be nearby": connect with this one, or on an iPhone with every one (`tapCoversAll`). */
  tap(tag: string): void;
  /** The warning was read: go on to the prompts, if any. */
  warned(): void;
  /** The line saying why was read: the system's prompts now. */
  askPermissions(): Promise<void>;
  /** The phone will not prompt again: the app's settings. */
  openSettings(): Promise<void>;
  /** The Share nearby switch, pressed. On asks the phone's questions, Local Network on an iPhone too. */
  setSwitch(on: boolean): Promise<void>;
  /** A card's button: a share at full speed with the teammates it names, or Connect (`nearbyCardsModel`). */
  share(card: NearbyCard): void;
  /** Stop on the share under way: the switch goes back to sharing as it does by itself. */
  stopShare(): void;
}

export interface NearbyHandle {
  view: NearbyView;
  actions: NearbyActions;
}

interface NearbyViewFacts {
  offered: boolean;
  iphone: boolean;
  tapCoversAll: boolean;
  whyNot: NearbyWhyNot | null;
  radiosOff: RadioOff[];
  permissions: { state: PermissionsState; step: PermissionStep };
  worn: boolean;
  run: NearbyRunState;
  holding: number;
  hold: boolean;
  /** The Share nearby switch; null until read. */
  switchOn?: boolean | null;
  /** The tapped share under way, or null. */
  sharing?: { keys: readonly string[]; until: number } | null;
  cards?: readonly NearbyCard[];
  localNet?: LocalNetAnswer | null;
  offline?: boolean;
  carry: ReadyToCarry;
  copyNeed?: 'filling' | 'lost' | 'missing' | null;
  copyHeld?: boolean;
  last?: ReadonlyMap<string, LastSession>;
}

const NO_LAST: ReadonlyMap<string, LastSession> = new Map();
const NO_CARDS: readonly NearbyCard[] = [];

export function nearbyViewOf(f: NearbyViewFacts): NearbyView {
  const { run } = f;
  return {
    offered: f.offered, iphone: f.iphone, tapCoversAll: f.tapCoversAll, whyNot: f.whyNot, radiosOff: f.radiosOff, permissions: f.permissions, worn: f.worn,
    needsPress: f.worn && !run.pressed, running: run.running, stopped: run.stopped, level: run.level && run.met, teammates: run.teammates,
    sessions: run.sessions, current: run.current, holding: f.holding, farAhead: run.farAhead, clockOff: run.clockOff,
    newerAppNeeded: run.newerAppNeeded, findError: run.findError, hold: f.hold, switchOn: f.worn ? null : f.switchOn ?? null,
    sharing: f.worn ? null : f.sharing ?? null, cards: f.worn || f.offline !== true ? NO_CARDS : f.cards ?? NO_CARDS,
    localNet: f.worn ? null : f.localNet ?? null, offline: f.offline === true, carry: f.carry,
    copyNeed: f.copyNeed ?? null, copyHeld: f.copyHeld === true, last: f.worn ? NO_LAST : f.last ?? NO_LAST
  };
}
