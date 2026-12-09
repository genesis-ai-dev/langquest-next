import type { DiagSpec } from './diagnostics';
import type { NearbyCapabilities } from './nearbyLink';
import type { NearbyJoinExchangeSkip, NearbySessionReport } from './nearbySession';

/**
 * What Share nearby records for field diagnostics (docs/diagnostics.md, docs/nearby-sync-plan.md
 * sections 9 and 11): one `nearby` record when a room stops, one when a session of this phone's
 * ends, one when Find fails natively, and one when the screen cannot run. Counts, durations and
 * fixed codes only, so "Share nearby never finds anyone" or "it stops" can be read with `npm run
 * diag`: never a tag, salt, key, install key, profile or device id, name, summary or file, so
 * nothing says who was met or what moved. Whether a phone wears a disguise, and its "Hold
 * teammates' recordings" row, are not recorded either, since either would mark the person.
 * It lives in the nearby entry, so the web carries none of it; the server's allowlist
 * (`diag.schema()`) holds it beside the rest.
 */

/**
 * The nearby module's codes (apps/mobile/modules/nearby-link/src/codes.ts, in its order): the
 * allowlist holds them, so a code is one of these or nothing. apps/mobile/test/nearbyDiagModel.test.ts
 * holds the two lists equal, since sync may not import the app.
 */
export const NEARBY_DIAG_CODES = [
  'NOT_AVAILABLE', 'NO_PERMISSION', 'BLUETOOTH_OFF', 'WIFI_OFF', 'BAD_ARGUMENT', 'ADVERTISE_UNSUPPORTED', 'ADVERTISE_FAILED', 'SCAN_FAILED',
  'FIND_NOT_RUNNING', 'PEER_GONE', 'PIPE_FAILED', 'PIPE_TIMEOUT', 'P2P_UNSUPPORTED', 'GROUP_BUSY', 'GROUP_FAILED', 'HOTSPOT_NO_CHANNEL',
  'HOTSPOT_INCOMPATIBLE', 'HOTSPOT_TETHERING_DISALLOWED', 'HOTSPOT_FAILED', 'JOIN_FAILED', 'JOIN_TIMEOUT', 'HOST_TAKEN_DOWN', 'LINK_UNKNOWN',
  'LINK_CLOSED', 'LINK_DROPPED', 'TAG_FAILED', 'FRAME_TOO_LARGE', 'MESSAGE_TOO_LARGE', 'NOT_SECURED', 'ALREADY_SECURED', 'OPENING_AFTER_SECURE',
  'TRANSFER_BUSY', 'FILE_TOO_BIG', 'FILE_NO_SPACE', 'FILE_REFUSED', 'FILE_CANCELLED', 'FILE_UNREADABLE', 'FILE_WRITE_FAILED', 'FILE_SIZE_MISMATCH',
  'STAGING_REFUSED', 'STOPPED', 'INTERNAL'
] as const;

export type NearbyDiagCode = (typeof NEARBY_DIAG_CODES)[number];

/**
 * Why Share nearby could not run when the screen was open: the app's reasons, a radio off, or permissions refused.
 * `limited` (2026-12-04): no certificate, and the Worker answered the last ask for one 429, so it is asked again later.
 */
export const NEARBY_DIAG_BLOCKED = [
  'not-in-build', 'android-too-old', 'no-bluetooth-le', 'no-wifi-direct', 'no-key', 'no-certificate', 'read-only',
  'bluetooth-off', 'wifi-off', 'location-off', 'permission-approximate', 'permission-blocked', 'limited'
] as const;

export type NearbyDiagBlocked = (typeof NEARBY_DIAG_BLOCKED)[number];

const YES_NO = ['yes', 'no'] as const;

/**
 * Why this phone's Hello turned a phone away as `identity` (docs/nearby-sync-plan.md 15.8): its
 * certificate and the day met are older than the quiet mode's window, its key was revoked, it is
 * of another organization, its certificate expired, a newcomer's join pass or 90 days from their
 * link ran out (`pass-expired`, from 2026-11-24, which was filed as `other`), or anything else (a
 * bad proof or signature, a key this build does not know, another device). Never who it was.
 *
 * From 2026-12-04, a join this phone ended with `bye` `stopped` says why too, which `stopped` alone hid: the inviter's
 * pass had let in all it may (`used-up`), the inviter tapped No (`said-no`), or no tap came in time (`no-tap`).
 * `stopped` with none of them is a person who left.
 */
export const NEARBY_DIAG_REFUSALS = ['window', 'revoked', 'org', 'expired', 'pass-expired', 'other', 'used-up', 'said-no', 'no-tap'] as const;

export type NearbyDiagRefusal = (typeof NEARBY_DIAG_REFUSALS)[number];

const REFUSAL_OF: Record<string, NearbyDiagRefusal> = {
  'certificate not recent': 'window', 'key revoked': 'revoked', listed: 'revoked',
  'wrong organization': 'org', 'no certificate for this organization': 'org', 'certificate expired': 'expired', 'pass expired': 'pass-expired'
};

/** A refusal's reason as the record says it, from Hello's own words. */
export function refusalOf(detail: string | undefined): NearbyDiagRefusal {
  return (detail !== undefined ? REFUSAL_OF[detail] : undefined) ?? 'other';
}

/** Why a join's own phone stopped it before the grant (nearbySession.ts's words), as the record says it; nothing for a person who left. */
const JOIN_STOP_OF: Record<string, NearbyDiagRefusal> = { 'pass used up': 'used-up', 'not let in': 'said-no', 'no tap in time': 'no-tap' };

/**
 * The `nearby` kind. `event` says which record: `room` when a room stops (`stop` why, never
 * `run` or `level`, which read as `asked`; `ms` it ran and `levelMs` to its first "Up to date",
 * each at most `NEARBY_ROOM_MS_CAP`; the phones `heard` that matched a key and how many
 * `echoed`, the bare adverts heard `alone` (an iPhone's, one per salt, which `heard` leaves out,
 * so a report tells an iPhone that heard another from one that heard nothing; 2026-11-19), `maybe` offers of a tap and the `taps`, `maxUnmatched` salts of this form no key
 * matched at once, `pipeFails` with the last `code`, `strangers` whose opening never checked,
 * `busy` turned away while in a session, `noAnswer`, `sessions` and `done`, and what the radio
 * can do: `adv`, `direct`, `hotspot`); `session` when one of this phone's sessions ends (`role`,
 * how it `end`ed with its `bye` reason or its native `code` or the class of a store `error`,
 * the `link` that moved the work after `fallbacks` attempts, events and files each way, refusals,
 * and flags as 0 or 1); `find` when Find fails natively (`code`); `blocked` when the screen
 * cannot run (`why`); `deliver` when a sync delivered teammates' work to the server (docs/nearby-sync-plan.md
 * section 6): `ms`, events `sent`, `events` the server took as new, `refused` here, of them `farAhead` and
 * `keyRefused` (a revoked key's later work or its cap), `noAnswer` batches the relay did not try, `done`
 * batches answered, and `error` the class of what stopped it early (`later` for not yet). A room record
 * from a build with sharing while LangQuest is open (docs/nearby-sync-plan.md 15.6) also says its
 * `mode`, `screen` or `open`, and for `open` the minutes it ran, `openMin`, and of them the minutes
 * spent scanning, `scanMin`, which is what the mode costs and whether it meets anyone.
 *
 * From 2026-11-24 (docs/nearby-sync-plan.md 15.8, decision 235 as amended): a session record says
 * its `mode`, and when this phone turned a phone away as `identity`, the `refusal` reason. A room
 * says `greets`, the sessions Share nearby began only to note a teammate's day again, and
 * `maxMeetMs`, the longest from first hearing a teammate to the first session this phone began
 * with it; `stop` `rest` is the quiet mode stopping to rest. While LangQuest is open, a session
 * that finished writes no record of its own: its room sums them (`events`, `sent`, `files`,
 * `served`, `fileFails`, `fallbacks`, `viaDirect` for those over Wi-Fi Direct, `syncMin`), so a
 * phone offline for weeks does not fill its queue, and says `pauseMin`, the minutes its radios
 * were off at "Up to date". Any other end still writes its own record.
 *
 * Also from 2026-11-24 (library documents and files between teammates): a session in which this
 * phone asked a teammate for library documents its language uses says how many it kept, how many
 * it refused (a text that did not check), how many the teammate could not give, and whether it
 * stopped at its cap (`docsKept`, `docsRefused`, `docsMissing`, `docsCapped` as 0 or 1); with
 * `library-files` on both sides, how many library files it said it holds, how many of the
 * teammate's it could use, and how many it got and served (`libHeld`, `libTheirs`, `libGot`,
 * `libServed`; `files` and `served` count only the language's recordings). Neither is there when
 * the session asked for no documents or exchanged no library files. A quiet room sums the
 * documents and the files got and served of its finished sessions; what a phone holds is not a sum.
 *
 * Also from 2026-11-24 (review item 14): a join on Let someone in writes a `session` record on both
 * phones, `mode` `join` (the inviter's `role` is `r`, the newcomer's `i`), with `granted` (0 or 1)
 * and `exchanged`, 1 when the ordinary steps ran on the join's link after a whole copy; when they
 * did not, one of `exchangeOlder` (the other phone's Hello named no `join-exchange`),
 * `exchangeNoPieces` (the newcomer's own language did not open, or came short of what its Hello
 * said) and `exchangeLeft` (the newcomer's person left first) says why, as 1: counts, so the field
 * sums them. Each is said only after a whole copy: the last two by the newcomer alone, and
 * `exchangeOlder` by the inviter only once the newcomer ended a copy it gave whole. Any session
 * that moved a starting copy says what of it: the newcomer how it ended, `copyWhole` (0 or 1), the
 * passages it filled, `copyFilled`, its documents kept, missing and refused (`copyDocsKept`,
 * `copyDocsMissing`, `copyDocsRefused`) and, when a teammate gave no more, why (`copyNo`); the
 * sender the parts it sent, `copyParts`, the asks it answered no, `copyNos`, and why it gave no
 * language or organization (`copyNo`). A quiet room's finished session that took a copy writes its
 * own record rather than adding to the room's sums, so the copy is never lost in them. The newcomer's
 * record is queued with the rest, and goes once its person is set and the phone is online.
 *
 * Also from 2026-11-24 (review items 3, 4 and 28): documents that came whole, hashing to their
 * names, but in a format this build cannot read, skipped rather than refused, `docsUnreadable` (a
 * member's documents, summed by a quiet room) and `copyDocsUnreadable` (a starting copy's); a
 * starting copy whole once its passages were filled whose link went during the names or documents
 * after, `copyDocsCut` (0 or 1); and `copyNo` `moved`, a teammate whose checkpoint moved while this
 * phone took its copy, or whose rows and state came from two checkpoints, so another finishes it.
 *
 * From 2026-11-25 (why sharing while LangQuest is open waited): `wait`, `mode` `open`, when the
 * mode was wanted, the app in front and nothing else owning the radios, yet no room ran for a
 * minute or more (the app's `openWaitModel`). `waitMs` is how long, uncapped since the mode never
 * runs under a cover; `heldFeatureMs`, `heldSwitchMs`, `heldAllowMs`, `heldRadiosMs`,
 * `heldOfferedMs`, `heldAudioMs`, `heldRestMs` and `heldReadyMs` how long each gate input held it
 * (never the app lock, which is no wait: time behind it would say the person uses it), and `startingMs` how long the gate stood open with no room yet; `restPieces`,
 * `restStart`, `restRadio`, `restUnwelcome` and `restStopped` the rests that began for each cause;
 * and `why` (`no-key`, `no-certificate`) when the room's pieces were missing. A wait a cover ended
 * writes nothing.
 *
 * Also from 2026-11-25 (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md): a
 * session that stopped asking for files at its limit while LangQuest is open says `filesCapped` 1,
 * and a quiet room sums them, so the field shows how often the limit leaves files for the next meeting.
 *
 * From 2026-11-30 (docs/decisions/2026-11-30-share-nearby-records-the-battery.md): a room record from a
 * phone that can say its battery has `batteryStart` and `batteryEnd`, the percent at the run's start and
 * end, and `plugged` `yes` when it was on power at either; on battery at both, `batteryUsed`, the
 * percent it fell, and `batterySec`, the seconds it ran, so the sums of many runs say percent an hour
 * (`withBatteryOf`).
 *
 * From 2026-12-04 (an audit of what went unrecorded; decision 235 as amended): `blocked` `why` `limited`, the Worker
 * answered the certificate ask 429; `find` says its `mode`, and while LangQuest is open it is written at most once an hour
 * for each code, and the room it stopped carries the code; a room whose start failed says `stop` `failed` with the code,
 * not `asked`; a responder's connection that ended before its opening checked, other than silent or busy, counts in
 * `pipeFails` with its code; a session says `upCode`, the module's code of the last attempt at Wi-Fi Direct, a hotspot
 * or awdl that would not come up, so a fall back to Bluetooth says why, and a quiet room keeps the last one; a session's
 * `farAhead` counts only the authors this session took work from stamped far ahead (it was the phone's running list,
 * which every later session repeated); a quiet room sums its finished sessions' `refused`, `overBudget`, `keyRefused`,
 * `farAhead`, `noRoom`, `clockOff`, `older` and `cutBackups` too; a join always says `granted`, 0 when it ended before
 * Hello, `copyNo` `versions` when the two apps' versions differ, and a `refusal` for a stop before the grant (`used-up`,
 * `said-no`, `no-tap`).
 */
export const NEARBY_DIAG_COPY_NO = ['versions', 'not-filled', 'not-allowed', 'not-here', 'malformed', 'moved'] as const;

/**
 * From 2026-12-08, one switch (docs/decisions/2026-12-08-share-nearby-is-one-switch.md), what its thresholds are tuned
 * from. A session that wanted files no Wi-Fi link could carry says how many waited, `waitingMine` and `waitingTheirs`,
 * and `tap`, whose tap would bring a link up (`none`: none would); `limit`, the battery tier that set its limit of file
 * bytes (`mid`, `low`), and `hostedForRun` 1 when this phone made a hotspot under the switch for a tapped partner. A room
 * under the switch (`open`) counts the cards it showed by kind (`cardsRecordings`, `cardsKeep`, `cardsConnect`,
 * `cardsSettings`) and the minutes it kept the screen on for work in range (`awakeWorkMin`); a tapped share (`mode`
 * `run`) says which card started it (`card`: `recordings`, `keep` or `all`) and whether it was for one teammate or everyone
 * here (`aim`); Connect starts none, and its taps are the room's `taps`. An iPhone's
 * room says how its Local Network question was answered (`localNet`).
 *
 * From 2026-12-09 (docs/decisions/2026-12-09-nearby-session-keys-add-mlkem768.md): a session
 * whose keys came from X25519MLKEM768 says `mlkem` 1, and a room counts such sessions, `mlkem`,
 * and the X25519MLKEM768 offers that got no answer and were tried again at once with X25519
 * alone, `mlkemRetried` (an older phone's; such an offer is not in `noAnswer`).
 */
export const NEARBY_DIAG_TAP = ['here', 'there', 'either', 'none'] as const;
export const NEARBY_DIAG_CARDS = ['recordings', 'keep', 'all'] as const;

export const NEARBY_DIAG_SCHEMA = {
  nearby: {
    n: ['ms', 'levelMs', 'heard', 'echoed', 'alone', 'maybe', 'taps', 'maxUnmatched', 'pipeFails', 'strangers', 'busy', 'noAnswer', 'sessions', 'done',
      'fallbacks', 'events', 'sent', 'refused', 'overBudget', 'files', 'served', 'fileFails', 'keyRefused', 'farAhead',
      'noRoom', 'cutBackups', 'older', 'clockOff', 'newerApp', 'openMin', 'scanMin', 'pauseMin', 'syncMin', 'viaDirect', 'greets', 'maxMeetMs',
      'docsKept', 'docsRefused', 'docsMissing', 'docsCapped', 'libHeld', 'libTheirs', 'libGot', 'libServed',
      'granted', 'exchanged', 'copyWhole', 'copyFilled', 'copyDocsKept', 'copyDocsMissing', 'copyDocsRefused', 'copyParts', 'copyNos',
      'exchangeOlder', 'exchangeNoPieces', 'exchangeLeft', 'docsUnreadable', 'copyDocsUnreadable', 'copyDocsCut',
      'waitMs', 'heldFeatureMs', 'heldSwitchMs', 'heldAllowMs', 'heldRadiosMs', 'heldOfferedMs', 'heldAudioMs', 'heldRestMs', 'heldReadyMs',
      'startingMs', 'restPieces', 'restStart', 'restRadio', 'restUnwelcome', 'restStopped', 'filesCapped',
      'batteryStart', 'batteryEnd', 'batteryUsed', 'batterySec',
      'waitingMine', 'waitingTheirs', 'hostedForRun', 'cardsRecordings', 'cardsKeep', 'cardsConnect', 'cardsSettings', 'awakeWorkMin',
      'mlkem', 'mlkemRetried'],
    t: {
      event: ['room', 'session', 'find', 'blocked', 'deliver', 'wait'],
      mode: ['screen', 'open', 'run', 'join'],
      stop: ['asked', 'idle', 'wait', 'run', 'level', 'no-key', 'rest', 'failed'],
      role: ['i', 'r'],
      end: ['done', 'silent', 'no-answer', 'said', 'heard', 'dropped', 'stalled', 'failed'],
      bye: ['done', 'nothing', 'busy', 'protocol', 'identity', 'not-member', 'stopped'],
      refusal: NEARBY_DIAG_REFUSALS,
      link: ['wifi-direct', 'hotspot', 'awdl', 'bluetooth'],
      code: NEARBY_DIAG_CODES,
      upCode: NEARBY_DIAG_CODES,
      error: 'token',
      why: NEARBY_DIAG_BLOCKED,
      adv: YES_NO,
      direct: YES_NO,
      hotspot: YES_NO,
      copyNo: NEARBY_DIAG_COPY_NO,
      plugged: YES_NO,
      tap: NEARBY_DIAG_TAP,
      limit: ['mid', 'low'],
      aim: ['one', 'all'],
      card: NEARBY_DIAG_CARDS,
      localNet: ['granted', 'denied', 'unknown']
    }
  }
} as const satisfies Record<string, DiagSpec>;

/** A `nearby` record's fields; the caller adds the organization and language. */
export interface NearbyDiagInput {
  n?: Record<string, number>;
  t: Record<string, string>;
}

/**
 * The native code an error carries: the app's adapter rejects a drop with an `OfflineError` whose
 * message is the code, and anything else with an error whose `code` is. Only a listed code counts.
 */
export function nearbyCodeOf(error: unknown): NearbyDiagCode | undefined {
  if (!(error instanceof Error)) return undefined;
  const code = (error as { code?: unknown }).code;
  const text = typeof code === 'string' ? code : error.message;
  return (NEARBY_DIAG_CODES as readonly string[]).includes(text) ? (text as NearbyDiagCode) : undefined;
}

const flag = (b: boolean) => (b ? 1 : 0);

/** A session's `mode`: its room's, or `join` for Let someone in's link a QR code started (2026-11-24). */
export type NearbySessionModeDiag = NearbyRoomModeDiag | 'join';

/** Why a teammate gave no more of a starting copy, as the record says it, or nothing for a reason it does not list. */
function copyNoOf(reason: string | null): string | undefined {
  return reason !== null && (NEARBY_DIAG_COPY_NO as readonly string[]).includes(reason) ? reason : undefined;
}

/** Why the steps after a join's copy did not run, as the one count of the three that is 1; nothing when they ran or it is not known. */
function exchangeSkipOf(skip: NearbyJoinExchangeSkip | null): Record<string, number> {
  if (skip === 'older') return { exchangeOlder: 1 };
  if (skip === 'no-pieces') return { exchangeNoPieces: 1 };
  if (skip === 'left') return { exchangeLeft: 1 };
  return {};
}

/** What a session moved of a starting copy (2026-11-24, review item 14): what this phone took, or what it sent. Empty when it moved none. */
function copyDiagOf(report: NearbySessionReport): { n: Record<string, number>; copyNo?: string } {
  const { copy, copyServed } = report;
  const n: Record<string, number> = {};
  if (copy) {
    Object.assign(n, {
      copyWhole: flag(copy.whole), copyFilled: copy.filled, copyDocsKept: copy.docs.kept, copyDocsMissing: copy.docs.missing, copyDocsRefused: copy.docs.refused,
      copyDocsUnreadable: copy.docs.unreadable ?? 0, copyDocsCut: flag(!!copy.docs.cut)
    });
  }
  if (copyServed.parts > 0 || copyServed.no > 0) Object.assign(n, { copyParts: copyServed.parts, copyNos: copyServed.no });
  const copyNo = copyNoOf(report.copyRefused) ?? copyNoOf(copyServed.stateRefused);
  return copyNo ? { n, copyNo } : { n };
}

/** One of this phone's sessions, as it ended, and in which room's `mode`, or `join`. Nothing in it says who the other phone was. */
export function sessionDiagOf(report: NearbySessionReport, ms: number, mode?: NearbySessionModeDiag): NearbyDiagInput {
  const { ended, got, sent, files, topUp, libraryFiles: lib, join } = report;
  const t: Record<string, string> = { event: 'session', role: report.role, end: ended.how, ...(mode ? { mode } : {}) };
  if (ended.how === 'said' || ended.how === 'heard') t.bye = ended.reason;
  if (ended.how === 'said' && ended.reason === 'identity') t.refusal = refusalOf(ended.detail);
  // A join this phone stopped before the grant says why, which `stopped` alone hid (2026-12-04).
  const joinStop = ended.how === 'said' && ended.reason === 'stopped' && ended.detail !== undefined ? JOIN_STOP_OF[ended.detail] : undefined;
  if (joinStop) t.refusal = joinStop;
  if (ended.how === 'failed') t.error = ended.error;
  if (report.code) t.code = report.code;
  // Why Wi-Fi Direct, a hotspot or awdl did not come up, when one would not (2026-12-04).
  if (report.upCode) t.upCode = report.upCode;
  if (report.linkKind && report.linkKind !== 'memory') t.link = report.linkKind;
  // Recordings no Wi-Fi link could carry, whose tap would bring one, and the battery tier of the limit on files (2026-12-08).
  if (files.waiting) t.tap = files.waiting.tap ?? 'none';
  if (files.limit) t.limit = files.limit;
  const copied = copyDiagOf(report);
  // Two apps on other versions: no copy moves, and a join says so, as a member's copy ask does (2026-12-04).
  const copyNo = copied.copyNo ?? (report.versionsDiffer ? 'versions' : undefined);
  if (copyNo) t.copyNo = copyNo;
  // A join that ended before Hello has no `join` yet: still not let in (2026-12-04).
  const granted = join ? flag(join.granted) : mode === 'join' ? 0 : undefined;
  return {
    t,
    n: {
      ms, fallbacks: report.fallbacks, events: got.events, sent: sent.events, refused: got.refused, overBudget: got.overBudget,
      files: files.got, served: files.served, fileFails: files.failed, keyRefused: report.handedKeyRefused, farAhead: report.farAheadTaken,
      noRoom: flag(files.noRoom), cutBackups: flag(files.cutBackups), older: flag(report.older), clockOff: flag(report.clockOff), ...(files.capped ? { filesCapped: 1 } : {}),
      ...(files.waiting ? { waitingMine: files.waiting.mine, waitingTheirs: files.waiting.theirs } : {}), ...(report.hostedForRun ? { hostedForRun: 1 } : {}),
      newerApp: flag(report.newerAppNeeded), ...(report.mlkem ? { mlkem: 1 } : {}),
      ...(topUp ? { docsKept: topUp.kept, docsRefused: topUp.refused, docsMissing: topUp.missing, docsCapped: flag(topUp.capped), docsUnreadable: topUp.unreadable ?? 0 } : {}),
      ...(lib ? { libHeld: lib.held, libTheirs: lib.theirs, libGot: lib.got, libServed: lib.served } : {}),
      ...(granted !== undefined ? { granted } : {}),
      ...(join ? { exchanged: flag(join.exchange), ...exchangeSkipOf(join.exchangeSkip) } : {}),
      ...copied.n
    }
  };
}

/** What a room counted while it ran: numbers only. */
export interface NearbyRoomTally {
  heard: number;
  echoed: number;
  /** Bare adverts heard (an iPhone's), one per salt: `heard` counts only phones that matched with a scan response. */
  alone: number;
  maybe: number;
  taps: number;
  maxUnmatched: number;
  pipeFails: number;
  strangers: number;
  busy: number;
  noAnswer: number;
  sessions: number;
  done: number;
  /** Sessions begun only to note a teammate's day again (15.8). */
  greets: number;
  /** From the room's start to its first "Up to date"; null when it never was. */
  levelMs: number | null;
  /** The longest from first hearing a teammate to the first session this phone began with it; null when none began. */
  maxMeetMs: number | null;
  code: NearbyDiagCode | null;
  /** While LangQuest is open, the last finished session's `upCode`: why a faster link did not come up (2026-12-04). */
  upCode?: NearbyDiagCode | null;
  /** Sessions whose keys came from X25519MLKEM768 (2026-12-09); absent while none did. */
  mlkem?: number;
  /** X25519MLKEM768 offers that got no answer, each tried again at once with X25519 alone (2026-12-09); absent while none. */
  mlkemRetried?: number;
}

export const emptyRoomTally = (): NearbyRoomTally => ({
  heard: 0, echoed: 0, alone: 0, maybe: 0, taps: 0, maxUnmatched: 0, pipeFails: 0, strangers: 0, busy: 0, noAnswer: 0, sessions: 0, done: 0, greets: 0,
  levelMs: null, maxMeetMs: null, code: null, upCode: null
});

/** While LangQuest is open, the sessions that finished, summed in the room's record (decision 235 as amended). */
export interface NearbySyncedTally {
  events: number;
  sent: number;
  files: number;
  served: number;
  fileFails: number;
  fallbacks: number;
  viaDirect: number;
  /** Library documents taken from teammates, and the sessions that stopped at the cap. */
  docsKept: number;
  docsRefused: number;
  docsMissing: number;
  docsCapped: number;
  /** Documents that came whole but in a format this build cannot read (review item 28). */
  docsUnreadable: number;
  /** Sessions that stopped asking for files at their limit (2026-11-25). */
  filesCapped: number;
  /** Library files got and served. */
  libGot: number;
  libServed: number;
  /**
   * What a session's own record says beside what moved (2026-12-04), so "the phone is full" or "a teammate's clock is
   * wrong" shows while LangQuest is open too: events refused and over budget, handed keys refused, authors stamped far
   * ahead, and the sessions with no room, a clock off, older work to come from the server, and backups cut.
   */
  refused: number;
  overBudget: number;
  keyRefused: number;
  farAhead: number;
  noRoom: number;
  clockOff: number;
  older: number;
  cutBackups: number;
  ms: number;
}

export const emptySyncedTally = (): NearbySyncedTally => ({
  events: 0, sent: 0, files: 0, served: 0, fileFails: 0, fallbacks: 0, viaDirect: 0, docsKept: 0, docsRefused: 0, docsMissing: 0, docsCapped: 0, docsUnreadable: 0, filesCapped: 0, libGot: 0, libServed: 0,
  refused: 0, overBudget: 0, keyRefused: 0, farAhead: 0, noRoom: 0, clockOff: 0, older: 0, cutBackups: 0,
  ms: 0
});

/** Adds a finished session to the room's sums. */
export function addSynced(sum: NearbySyncedTally, report: NearbySessionReport, ms: number): void {
  sum.events += report.got.events;
  sum.sent += report.sent.events;
  sum.files += report.files.got;
  sum.served += report.files.served;
  sum.fileFails += report.files.failed;
  sum.filesCapped += flag(report.files.capped);
  sum.fallbacks += report.fallbacks;
  sum.refused += report.got.refused;
  sum.overBudget += report.got.overBudget;
  sum.keyRefused += report.handedKeyRefused;
  sum.farAhead += report.farAheadTaken;
  sum.noRoom += flag(report.files.noRoom);
  sum.clockOff += flag(report.clockOff);
  sum.older += flag(report.older);
  sum.cutBackups += flag(report.files.cutBackups);
  if (report.linkKind === 'wifi-direct') sum.viaDirect += 1;
  if (report.topUp) {
    sum.docsKept += report.topUp.kept;
    sum.docsRefused += report.topUp.refused;
    sum.docsMissing += report.topUp.missing;
    sum.docsCapped += flag(report.topUp.capped);
    sum.docsUnreadable += report.topUp.unreadable ?? 0;
  }
  if (report.libraryFiles) {
    sum.libGot += report.libraryFiles.got;
    sum.libServed += report.libraryFiles.served;
  }
  sum.ms += ms;
}

/**
 * The longest a room record says it ran: a disguised phone's run limit (the app's
 * `NEARBY_RUN_LIMIT_MS`, held equal by apps/mobile/test/nearbyDiagModel.test.ts). A worn phone's
 * room always stops by then, so a plain phone's longer run reads as this too, and a run that
 * ended at exactly ten minutes is one any phone left on past ten records.
 */
export const NEARBY_ROOM_MS_CAP = 10 * 60_000;

/**
 * Stops only a disguised phone makes, at its run limit and at "Up to date" (decision 231), read
 * as a stop by asking, so a worn phone's record is one a plain phone also makes (decision 235).
 */
const STOP_RECORDED: Record<string, string> = { run: 'asked', level: 'asked' };

/** The longest `openMin` says: a day. */
export const NEARBY_OPEN_MIN_CAP = 24 * 60;

export type NearbyRoomModeDiag = 'screen' | 'open' | 'run';

/** Which way a room ran, and while LangQuest was open how long it scanned and paused, and what its finished sessions moved. */
export type RoomDiagMode = { mode: 'screen' | 'run' } | { mode: 'open'; scanMs: number; pauseMs: number; synced: NearbySyncedTally };

/**
 * A room that stopped, why, how long it ran (to the cap), and what this phone's radio can do. With
 * `mode`, which way it ran; only a phone with no cover runs while LangQuest is open, so an `open`
 * room's minutes are not capped at a disguised phone's run limit.
 */
export function roomDiagOf(tally: NearbyRoomTally, stop: string, ms: number, caps: NearbyCapabilities | null, how?: RoomDiagMode): NearbyDiagInput {
  const { levelMs, maxMeetMs, code, upCode, ...counts } = tally;
  const t: Record<string, string> = { event: 'room', stop: STOP_RECORDED[stop] ?? stop, ...(how ? { mode: how.mode } : {}) };
  if (code) t.code = code;
  if (upCode) t.upCode = upCode;
  if (caps) {
    t.adv = caps.advertise ? 'yes' : 'no';
    t.direct = caps.directByName ? 'yes' : 'no';
    t.hotspot = caps.hotspot ? 'yes' : 'no';
  }
  const capped = (x: number) => Math.min(x, NEARBY_ROOM_MS_CAP);
  const minutes = (x: number) => Math.min(NEARBY_OPEN_MIN_CAP, Math.round(x / 60_000));
  let open: Record<string, number> = {};
  if (how?.mode === 'open') {
    const { ms: syncMs, ...synced } = how.synced;
    open = { openMin: minutes(ms), scanMin: minutes(Math.min(how.scanMs, ms)), pauseMin: minutes(Math.min(how.pauseMs, ms)), ...synced, syncMin: minutes(Math.min(syncMs, ms)) };
  }
  return {
    t,
    n: { ms: capped(ms), ...counts, ...(levelMs !== null ? { levelMs: capped(levelMs) } : {}), ...(maxMeetMs !== null ? { maxMeetMs: capped(maxMeetMs) } : {}), ...open }
  };
}

/** The phone's battery as the app reads it: `level` from 0 to 1, and whether it is on power (charging, full, or plugged in and held). */
export interface NearbyBattery {
  level: number;
  plugged: boolean;
}

/** The longest `batterySec` says: a day, as `openMin`. */
export const NEARBY_BATTERY_SEC_CAP = 24 * 60 * 60;

/**
 * A room record with the battery at the run's start and end (2026-11-30): `batteryStart` and `batteryEnd` in whole
 * percent, and `plugged` `yes` when the phone was on power at either. On battery at both, `batteryUsed`, the percent it
 * fell, never below 0, and `batterySec`, the seconds it ran: summed over many runs they say what sharing costs an hour,
 * which one run's whole percents cannot. Unknown at either end (the app cannot read it, a simulator), the record as it was.
 */
export function withBatteryOf(input: NearbyDiagInput, start: NearbyBattery | null, end: NearbyBattery | null, ms: number): NearbyDiagInput {
  const known = (b: NearbyBattery | null): b is NearbyBattery => b !== null && Number.isFinite(b.level) && b.level >= 0 && b.level <= 1;
  if (!known(start) || !known(end)) return input;
  const percent = (b: NearbyBattery) => Math.round(b.level * 100);
  const plugged = start.plugged || end.plugged;
  const used: Record<string, number> = plugged ? {} : { batteryUsed: Math.max(0, percent(start) - percent(end)), batterySec: Math.min(NEARBY_BATTERY_SEC_CAP, Math.round(Math.max(0, ms) / 1000)) };
  return { t: { ...input.t, plugged: plugged ? 'yes' : 'no' }, n: { ...input.n, batteryStart: percent(start), batteryEnd: percent(end), ...used } };
}

/** One sync's delivery of teammates' work: counts, and why it stopped early. Names no author, key or event. */
export function deliverDiagOf(d: { sent: number; taken: number; refused: number; farAhead: number; keyRefused: number; batchesRefused: number; batches: number; stopped?: string }, ms: number): NearbyDiagInput {
  return {
    t: { event: 'deliver', ...(d.stopped ? { error: d.stopped } : {}) },
    n: { ms, sent: d.sent, events: d.taken, refused: d.refused, farAhead: d.farAhead, keyRefused: d.keyRefused, noAnswer: d.batchesRefused, done: d.batches }
  };
}
