/**
 * Field diagnostics (docs/diagnostics.md, decisions.md 39): small,
 * content-free records of how the app behaved on this phone, kept on disk
 * and delivered later to our own database, so support can answer "why is
 * this translator's download slow" without asking them to describe it.
 *
 * What a record may hold is an allowlist, `DIAG_SCHEMA`, not a denylist.
 * Numbers are measurements (ms, bytes, counts). Tags are either one of a
 * fixed set of values or a short code-like token that code, never a person,
 * wrote. The only free-form field is an error's stack frames, with the
 * message line and file paths removed. Nothing here can carry audio, text
 * people typed, names, emails, invite codes or locations, and the server
 * applies the same allowlist again (`diag.clean` in the migration; a test
 * holds the two equal).
 *
 * Recording never throws and never waits: diagnostics must not be the thing
 * that breaks or slows the app they are describing.
 */

import { UNRENEWED_TEXT } from './types';

/** A tag whose value is a code-like token (release ids, error class names), not an enum. */
const TOKEN = 'token';

/**
 * Short code-like text: letters, digits, spaces and a few separators, no @,
 * quotes or commas. Tags are written by code, never from what someone typed;
 * this keeps an accidental email or sentence out, it does not prove intent.
 */
export const DIAG_TOKEN = /^[A-Za-z0-9 _.:()/#-]{1,80}$/;

export const DIAG_SCHEMA = {
  /**
   * One sync run (push then pull); recorded when it moved something, was
   * slow, or changed outcome. `rejected` is split by reason (`rej*`, from
   * `rejectCodeOf`); `requeued` counts refused work queued again after a
   * membership change. `unrenewed`: the sign-in could not be renewed (a
   * rate limit, a 5xx or a captive portal), which once read as offline.
   * On `error`, `code` is the server's SQLSTATE or PostgREST code,
   * `http<status>`, or `sqlite<n>` for the phone's own database, and `phase`
   * says where it failed (`fill`: filling a passage's rows, decisions.md 147;
   * `deliver`: teammates' signed work). A `refused` outcome says its phase
   * too. Network ms are the time a call to the server was out, overlapping
   * calls counted once (`CallClock`); the phone's own work meanwhile is not.
   * A repeated non-ok outcome with the same phase and code is recorded at
   * most once an hour; `repeats` counts the syncs of that kind left
   * unrecorded since its last record. `awayMs`: how long the app was off
   * the screen during the sync (a hidden browser tab, an app in the
   * background), when the system may slow or stop the app; that time is
   * left out of `ms` and its parts, so a sync nobody watched does not read
   * as slow.
   */
  sync: {
    n: ['ms', 'pushNetMs', 'pullNetMs', 'applyMs', 'pushed', 'rejected', 'pulled', 'pages', 'pending', 'offlineMs',
      'rejNotMember', 'rejNotAllowed', 'rejNotListed', 'rejInvalid', 'rejClockAhead', 'rejOther', 'requeued', 'more', 'repeats', 'awayMs'],
    t: {
      outcome: ['ok', 'offline', 'unrenewed', 'refused', 'too_old', 'error'], error: TOKEN, code: TOKEN,
      phase: ['push', 'pull', 'snapshot', 'checkpoint', 'load', 'store', 'fill', 'deliver']
    }
  },
  /**
   * Folding the local log. `staleCheckpointSeq`: an update changed the
   * reducer, so the checkpoint up to this seq was dropped and the stream is
   * fetched again (syncClient.ts `dropStaleCheckpoint`). `reason` says why
   * the fold ran (only `open` is the person waiting on a screen);
   * `checkpoint` whether one was there to start from. `readMs` and
   * `foldMs` split `ms` into reading the store and folding.
   */
  load: {
    n: ['ms', 'events', 'fromSnapshot', 'staleCheckpointSeq', 'readMs', 'foldMs'],
    t: {
      reason: ['open', 'rejected', 'requeue', 'redaction', 'snapshot', 'membership', 'other'],
      checkpoint: ['none', 'ok', 'old_reducer']
    }
  },
  /** A phone rolling its confirmed prefix into a local checkpoint and pruning the log behind it. */
  checkpoint: { n: ['ms', 'kb', 'seq', 'pruned'], t: { path: ['fast', 'slow'] } },
  /**
   * A stream opened on this phone until its first full pull: what the person
   * waits through on a first open. Its start is kept on the phone, so `ms`
   * and `cold` span app sessions; `sessions` counts the sessions it took.
   */
  open: { n: ['ms', 'syncs', 'pulled', 'snapshotMs', 'loadMs', 'sessions'], t: { cold: ['yes', 'no'] } },
  /**
   * Adopting a server snapshot: on a cold start, after a redaction inside
   * the checkpoint, or after a reducer update. `stale`: the newest is older
   * than this phone needs (a redaction past it). `moved`: the server's
   * snapshot changed while the phone downloaded one, so what it had was
   * dropped (`chunks` and `seq` are the dropped one's). `cut_short`: the
   * download failed part-way (`savedChunks` on the phone of `chunks`), at
   * most once an hour with `repeats` since. `writeMs`: writing the
   * downloaded language on the phone after `ms` of download.
   */
  snapshot: {
    n: ['ms', 'chunks', 'resumedChunks', 'bytes', 'seq', 'savedChunks', 'writeMs', 'repeats'],
    t: { outcome: ['ok', 'none', 'stale', 'cut_short', 'moved'], why: ['cold', 'redaction', 'reducer'] }
  },
  /**
   * A big language's first download by fill (decisions.md 147). `start`:
   * the head is taken and the Map opens (`msToMap` from asking, `headKb`,
   * and the `passages` and `rows` still to fill). `done`: every passage's
   * rows are on the phone (`ms` since the start, across sessions).
   * `fallback`: the phone downloads the whole snapshot instead, with the
   * `reason` (`no_rpc` an older server, `no_cut` none for the newest
   * snapshot, `no_lines` or `old_lines` none of this build's lines at or
   * past it, `error` the head could not be read). `restart`: the cut it
   * filled from went away and the language starts over (`cut_gone`).
   */
  fill: {
    n: ['ms', 'msToMap', 'headKb', 'passages', 'rows'],
    t: {
      event: ['start', 'done', 'fallback', 'restart'], why: ['cold', 'redaction', 'reducer'],
      reason: ['no_rpc', 'no_cut', 'no_lines', 'old_lines', 'error', 'cut_gone']
    }
  },
  /**
   * Blob transfers in one direction from one source, tallied over a window
   * rather than one record per file. Failures by cause; HTTP refusals the
   * Worker gives a meaning to have their own field (401/403 auth, 404,
   * 413 too large, 422 bad digest), the rest stay `failHttp4xx`. `failGone`:
   * the file to upload was no longer on the device. `failUnrenewed`: the
   * sign-in could not be renewed, so the request never went out. `ms` and
   * `maxMs` leave out the time the app was off the screen (`awayMs`), when
   * the system may stop the app and nobody waits for the file.
   */
  transfer: {
    n: ['count', 'bytes', 'ms', 'maxMs', 'signMs', 'fetchMs', 'verifyMs', 'failOffline', 'failHttp4xx', 'failHttp5xx', 'failHash', 'failDisk', 'failOther',
      'failAuth', 'failNotFound', 'failTooLarge', 'failBadDigest', 'failGone', 'failUnrenewed'],
    t: { dir: ['up', 'down'], src: ['lang', 'guide', 'handover', 'stream', 'source', 'help', 'study'] }
  },
  /**
   * The phone's own state, sampled when records are delivered. Counts and
   * ages only: files lost behind the app's back (decision 92), recordings
   * waiting to be saved or sent, the oldest unsent recording and oldest
   * wanted download in minutes, how many streams and events the phone
   * holds, and the diagnostics queue itself (`diagDropped` since the last
   * delivery, past its 3000-record bound).
   */
  device: {
    n: ['freeDiskMb', 'totalDiskMb', 'blobCacheMb', 'blobsWanted',
      'lostFiles', 'lostRecordings', 'journalPending', 'journalFailed', 'uploadsWaiting', 'oldestUnsentMin', 'wantedStuckMin',
      'streams', 'localEvents', 'dbMb', 'diagQueued', 'diagDropped'],
    t: {}
  },
  /**
   * A fault that reached a boundary (apps/mobile/src/diagnostics/report.ts).
   * `code` is a fixed code the app gives the cause (a recorder's `nospace`,
   * a SQLSTATE), never a message.
   */
  error: { n: [], t: { name: TOKEN, where: TOKEN, errorId: TOKEN, fatal: ['yes', 'no'], code: TOKEN } },
  /**
   * Failures that are expected and already shown to the person
   * (`noteExpected`), tallied per hour by where, class and code, and by
   * language when the sync client counts it: a refused microphone, an
   * invite that cannot be checked, a link that would not sign. Counts, so a
   * pattern shows without one record per tap.
   */
  expected: { n: ['count'], t: { where: TOKEN, name: TOKEN, code: TOKEN } },
  /**
   * Recording and playback on this phone, tallied per hour per language.
   * `waits` are plays that reached sound, `waitMs` and `maxWaitMs` how long
   * from the tap to the first sound (decision 182, amended 2026-11-04).
   * `streamWaits` and `streamWaitMs` are the plays that streamed their file
   * from the server. The longest wait is split in parts (LAN-323): getting
   * the server's link (`maxWaitLinkMs`), waiting for the even-loudness copy
   * (`maxWaitCopyMs`), from play to the first sound, which is the player
   * loading the file (`maxWaitLoadMs`), the longest time the app's own work
   * held the page or JS thread meanwhile (`maxWaitBusyMs`), and 1 when it
   * streamed (`maxWaitStreamed`).
   */
  audio: {
    n: ['takes', 'takeMs', 'tooShort', 'micRefused', 'startFail', 'stopFail', 'saveFail', 'encodeFail', 'wavKept', 'interrupted',
      'plays', 'playFail', 'playNotHere', 'streamFail', 'waits', 'waitMs', 'maxWaitMs',
      'streamWaits', 'streamWaitMs', 'maxWaitLinkMs', 'maxWaitCopyMs', 'maxWaitLoadMs', 'maxWaitBusyMs', 'maxWaitStreamed'],
    t: {}
  },
  /**
   * Signing in, staying signed in and getting into an organization, one
   * record per attempt or change. `op` is what was tried, `outcome` how it
   * ended, `code` an Auth error code, SQLSTATE or our own code (never a
   * message). Hand-over (`courier`) counts what another person's sign-in
   * left to send, never who they are: `eventsLeft` still queued and
   * `eventsRefused` the server refused this attempt. From 2026-11-25, `first_contact`: a
   * person let in offline reaching the server, `ok` with `action` `session`
   * when the join route's session was saved and `certificate` when the
   * certificate route answered, or a refusal (`expired`, `used`,
   * `not_found`, `retired`, else `refused`) with the route's word as `code`,
   * `needs_code` for an account whose key sign-in is over; `ms` the call and
   * `attempt` the turn since the app started.
   */
  auth: {
    n: ['ms', 'status', 'attempt', 'ageH', 'pending', 'eventsLeft', 'uploadsLeft', 'accountLeft', 'sinceOkMs', 'eventsRefused'],
    t: {
      op: ['sign_in', 'sign_up', 'code', 'v2', 'redeem', 'join', 'renew', 'ended', 'courier', 'outbox', 'route', 'delete', 'org_list', 'first_contact'],
      outcome: ['ok', 'offline', 'http', 'refused', 'rate_limited', 'server', 'expired', 'used', 'not_found', 'retired', 'needs_name',
        'done', 'keep', 'gone', 'unreachable', 'retry', 'failed', 'home', 'no_org', 'org_unknown'],
      code: TOKEN,
      action: TOKEN
    }
  }
} as const;

/**
 * Describes the phone and build; sent once per delivery, not per record. It
 * is the build that sends: each record names the update it was made on
 * (`DiagRecord.updateId`), which the server prefers.
 */
export const DIAG_CONTEXT = [
  'installId', 'os', 'osVersion', 'model', 'appVersion', 'runtimeVersion', 'updateId', 'channel',
  'embedded', 'reducerVersion', 'protocolVersion'
] as const;

/** One kind's fields: numbers by name, tags by name with their values or `token`. */
export interface DiagSpec {
  readonly n: readonly string[];
  readonly t: Readonly<Record<string, readonly string[] | typeof TOKEN>>;
}

/**
 * `nearby` and `backup` are a phone's kinds: their fields live in the nearby and backup entries
 * (`NEARBY_DIAG_SCHEMA`, nearbyDiag.ts; `BACKUP_DIAG_SCHEMA`, backupDiag.ts), so the web carries
 * none of them, and a recorder takes each with `Diagnostics.allow`.
 */
export type DiagKind = keyof typeof DIAG_SCHEMA | 'nearby' | 'backup';
type DiagContextKey = (typeof DIAG_CONTEXT)[number];
export type DiagContext = Partial<Record<DiagContextKey, string>>;

export interface DiagRecord {
  id: string;
  kind: DiagKind;
  /**
   * Device wall time at capture, ms. Arrival can be weeks later; the gap is itself a clue.
   * A tally (`transfer`, `audio`, `expected`) is stamped when its window opened, its first sample.
   */
  at: number;
  orgId?: string;
  streamId?: string;
  /**
   * The OTA update the app ran when it made the record (LAN-425). A record
   * can wait on the phone past a restart into another update: a fatal error
   * goes out on the next launch. The delivery's context names the update
   * that sends it, so the server prefers this one.
   */
  updateId?: string;
  n: Record<string, number>;
  t: Record<string, string>;
  /** Error records only: stack frames, no message line, file names without paths. */
  stack?: string;
}

interface DiagInput {
  /** When it happened, if not now: a tally's window start. */
  at?: number;
  orgId?: string;
  streamId?: string;
  n?: Record<string, number>;
  t?: Record<string, string>;
  stack?: string;
}

const MAX_NUMBER = 1e12;
const MAX_FRAMES = 40;

/**
 * Keep only frames from a JS stack. The first line of `Error.stack` is
 * `Name: message`, and messages can carry what someone typed, so it goes;
 * so does anything else that is not a frame. Paths shrink to file names
 * (an iOS container path is noise, and a dev build's path names a person's
 * home folder).
 */
export function stackFrames(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  const frames = stack
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^at \S/.test(l) || /^[\w$.<>]*@\S+:\d+:\d+$/.test(l))
    .slice(0, MAX_FRAMES)
    .map((l) => l.replace(/(?:[A-Za-z]+:\/\/)?(?:\/[^/\s():]+)+\/([^/\s():]+)/g, '$1'));
  return frames.length > 0 ? frames.join('\n') : undefined;
}

/** Apply the allowlist, and `more`'s kinds beside it. Returns null when the record is not one we know how to keep. */
export function sanitizeDiag(input: unknown, more: Readonly<Record<string, DiagSpec>> = {}): DiagRecord | null {
  if (!input || typeof input !== 'object') return null;
  const r = input as Record<string, unknown>;
  const kind = r.kind as DiagKind;
  const own = (o: object) => Object.prototype.hasOwnProperty.call(o, kind);
  const spec: DiagSpec | undefined = own(DIAG_SCHEMA) ? DIAG_SCHEMA[kind as keyof typeof DIAG_SCHEMA] : own(more) ? more[kind] : undefined;
  if (!spec || typeof r.id !== 'string' || !DIAG_TOKEN.test(r.id)) return null;
  if (typeof r.at !== 'number' || !Number.isFinite(r.at)) return null;
  const n: Record<string, number> = {};
  const inN = (r.n ?? {}) as Record<string, unknown>;
  for (const key of spec.n as readonly string[]) {
    const v = inN[key];
    if (typeof v === 'number' && Number.isFinite(v)) n[key] = Math.round(Math.min(MAX_NUMBER, Math.max(-MAX_NUMBER, v)));
  }
  const t: Record<string, string> = {};
  const inT = (r.t ?? {}) as Record<string, unknown>;
  for (const [key, allowed] of Object.entries(spec.t)) {
    const v = inT[key];
    if (typeof v !== 'string') continue;
    if (allowed === TOKEN ? DIAG_TOKEN.test(v) : allowed.includes(v)) t[key] = v;
  }
  const out: DiagRecord = { id: r.id, kind, at: Math.round(r.at), n, t };
  if (typeof r.orgId === 'string' && DIAG_TOKEN.test(r.orgId)) out.orgId = r.orgId;
  if (out.orgId && typeof r.streamId === 'string' && DIAG_TOKEN.test(r.streamId)) out.streamId = r.streamId;
  if (typeof r.updateId === 'string' && DIAG_TOKEN.test(r.updateId)) out.updateId = r.updateId;
  if (kind === 'error' && typeof r.stack === 'string') {
    const frames = stackFrames(r.stack);
    if (frames) out.stack = frames;
  }
  return out;
}

/** Keep only known context keys with token values. */
export function sanitizeContext(input: Partial<Record<DiagContextKey, string | null | undefined>>): DiagContext {
  const out: DiagContext = {};
  for (const key of DIAG_CONTEXT) {
    const v = input[key];
    if (typeof v === 'string' && DIAG_TOKEN.test(v)) out[key] = v;
  }
  return out;
}

/**
 * Where records wait for delivery. Bounded: past `max` the oldest go first,
 * error records last, because a crash is never the record we sample away.
 * `addDiag` answers how many it dropped to stay in bounds, so the drop is
 * itself reported (`device.diagDropped`).
 */
export interface DiagStore {
  addDiag(record: DiagRecord, max: number): Promise<number>;
  /** Oldest first. */
  diagBatch(limit: number): Promise<DiagRecord[]>;
  removeDiag(ids: string[]): Promise<void>;
  diagCount(): Promise<number>;
}

export class MemoryDiagStore implements DiagStore {
  records: DiagRecord[] = [];
  async addDiag(record: DiagRecord, max: number): Promise<number> {
    if (!this.records.some((r) => r.id === record.id)) this.records.push(record);
    let dropped = 0;
    while (this.records.length > max) {
      const victim = this.records.findIndex((r) => r.kind !== 'error');
      this.records.splice(victim === -1 ? 0 : victim, 1);
      dropped += 1;
    }
    return dropped;
  }
  async diagBatch(limit: number): Promise<DiagRecord[]> {
    return [...this.records].sort((a, b) => a.at - b.at).slice(0, limit);
  }
  async removeDiag(ids: string[]): Promise<void> {
    const gone = new Set(ids);
    this.records = this.records.filter((r) => !gone.has(r.id));
  }
  async diagCount(): Promise<number> {
    return this.records.length;
  }
}

interface DiagnosticsOptions {
  store: DiagStore;
  newId: () => string;
  now?: () => number;
  /** The OTA update the app runs now, stamped on each record (`DiagRecord.updateId`); none on the web. */
  updateId?: () => string | null | undefined;
  /** Records kept on the phone before the oldest are dropped. Sized for weeks offline. */
  maxRecords?: number;
  /** A transfer tally closes after this long or this many files. */
  tallyWindowMs?: number;
  tallyMaxCount?: number;
  /** An `audio` or `expected` tally closes after this long. */
  hourlyWindowMs?: number;
}

export type FailureClass = 'offline' | 'http4xx' | 'http5xx' | 'hash' | 'disk' | 'other' | 'auth' | 'notFound' | 'tooLarge' | 'badDigest' | 'gone' | 'unrenewed';

const FAIL_FIELD: Record<FailureClass, string> = {
  offline: 'failOffline', http4xx: 'failHttp4xx', http5xx: 'failHttp5xx', hash: 'failHash', disk: 'failDisk', other: 'failOther',
  auth: 'failAuth', notFound: 'failNotFound', tooLarge: 'failTooLarge', badDigest: 'failBadDigest', gone: 'failGone', unrenewed: 'failUnrenewed'
};

/** Where a blob transfer came from: a language's work list, or one of the paths beside it. */
export type TransferSource = (typeof DIAG_SCHEMA.transfer.t.src)[number];

interface TransferSample {
  orgId: string;
  streamId: string;
  bytes: number;
  ms: number;
  failure?: FailureClass;
  /** Download phases: signing the URL, the network fetch, reading and hashing on the phone. */
  signMs?: number;
  fetchMs?: number;
  verifyMs?: number;
  /** Defaults to `lang`, a language's own upload and download lists. */
  src?: TransferSource;
}

/** A counter on the hourly `audio` tally. */
export type AudioCounter = (typeof DIAG_SCHEMA.audio.n)[number];

/** Where the time of one play's wait for sound went (`Diagnostics.audioWait`), in ms. */
export interface AudioWaitParts {
  /** Getting the server's link to a file this device does not have. */
  linkMs: number;
  /** Waiting for the even-loudness copy (at most READY_MS). */
  copyMs: number;
  /** From asking the player to play to the first sound: the player loading the file. */
  loadMs: number;
  /** The longest the app's own work held the page or JS thread during the wait. */
  busyMs: number;
  /** The file came from the server, not this device. */
  streamed: boolean;
}

/** The status in our own error texts and expo's: "(413)", "status 503", or a bare 4xx/5xx. */
function httpStatusIn(message: string): number | null {
  const m = /\((\d{3})\)|status (?:code )?(\d{3})|\b([45]\d\d)\b/i.exec(message);
  const s = m ? Number(m[1] ?? m[2] ?? m[3]) : NaN;
  return s >= 400 && s < 600 ? s : null;
}

/**
 * Why a transfer failed, from our own error texts
 * (apps/mobile/src/server/blobTransport.ts), the Worker's statuses
 * (apps/web/worker/blobs.ts) and the platform's network errors. Never from
 * user content.
 *
 * A sign-in that could not be renewed stopped the request before it went
 * out (`UNRENEWED_TEXT`): it is `offline` for every caller that decides what
 * to do next, and `unrenewed` only when `o.unrenewed` asks, for the
 * `transfer` tally (`failUnrenewed`), so support does not chase the radio.
 * A link the platform dropped or cancelled mid-request (OkHttp's "unexpected
 * end of stream", "stream was reset", "Socket closed", "Canceled"; iOS's
 * "cancelled") is offline.
 */
export function classifyTransferFailure(error: unknown, o: { unrenewed?: boolean } = {}): FailureClass {
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message : '';
  if (name === 'UnrenewedError' || UNRENEWED_TEXT.test(message)) return o.unrenewed ? 'unrenewed' : 'offline';
  // Safari's "Load failed" is Chrome's "Failed to fetch"; `\b` keeps our "Download failed (404)" out. Android's
  // OkHttp says "unexpected end of stream" and "stream was reset" for a connection that dropped mid-answer (LAN-220).
  if (name === 'OfflineError' || /network|fetch failed|failed to fetch|\bload failed\b|timed out|timeout|unable to resolve|offline|hostname could not be found|could not connect|failed to connect|connection (?:was lost|reset|refused|abort)|internet connection|unexpected end of stream|stream was reset|socket (?:is )?closed|\bcancell?ed\b/i.test(message)) return 'offline';
  if (/is gone from this device|no bytes for .* in this browser/i.test(message)) return 'gone';
  if (/hash mismatch/i.test(message)) return 'hash';
  if (/no space|not enough space|isn.t enough space|disk|ENOSPC|storage full|quota/i.test(message)) return 'disk';
  const status = httpStatusIn(message);
  if (status === 401 || status === 403) return 'auth';
  if (status === 404) return 'notFound';
  if (status === 413) return 'tooLarge';
  if (status === 422) return 'badDigest';
  if (status !== null && status >= 500) return 'http5xx';
  if (status !== null) return 'http4xx';
  if (/not signed in/i.test(message)) return 'auth';
  return 'other';
}

/**
 * The platform's own name for a failure `classifyTransferFailure` cannot place (`other`): the short class name of
 * the native exception a native module's rejection names, as Android's file download names
 * `java.net.SocketTimeoutException`. Null when the message names none. Only the class name is taken, never the
 * message's own words: the name must start the message or follow a space, as Expo writes "→ Caused by: java.…", so
 * nothing inside a link or a path counts. It fits a diagnostics tag. LAN-220: Android phones lost chapters of
 * reference audio to an `other` that the records could not name.
 */
export function nativeFailureName(error: unknown): string | null {
  const message = error instanceof Error ? error.message : '';
  const m = /(?:^|\s)(?:[a-z][a-z0-9_]*\.)+([A-Z][A-Za-z0-9_]{0,60}(?:Exception|Error))(?![\w$])/.exec(message);
  return m?.[1] ?? null;
}

/**
 * A fixed code for an error, never its message: Supabase Auth's and
 * PostgREST's `code` (`invalid_credentials`, `42501`, `PGRST301`), Expo's
 * (`ERR_UNEXPECTED`), an HTTP `status` as `http<status>`, or `offline` for
 * our transport's OfflineError.
 */
export function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const e = error as { code?: unknown; status?: unknown; name?: unknown };
  if (typeof e.code === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(e.code)) return e.code;
  if (typeof e.status === 'number' && e.status >= 100 && e.status < 600) return `http${e.status}`;
  if (e.name === 'OfflineError') return 'offline';
  return undefined;
}

/**
 * The code a failed transfer is counted under on an `expected` tally: its class (`classifyTransferFailure`), or for
 * one no class places the platform's own name for it (`nativeFailureName`), else the error's own code, else `other`
 * (LAN-220).
 */
export function transferFailureCode(error: unknown): string {
  const why = classifyTransferFailure(error);
  return why === 'other' ? (nativeFailureName(error) ?? errorCode(error) ?? why) : why;
}

interface Tally {
  opened: number;
  /** How long it stays open, from `opened`. */
  window: number;
  kind: 'transfer' | 'audio' | 'expected';
  orgId?: string;
  streamId?: string;
  t: Record<string, string>;
  n: Record<string, number>;
  /** Closes it at the window's end, so a quiet tally is not held in memory until the next delivery. */
  timer?: ReturnType<typeof setTimeout>;
}

/** Where a tally counts: a language, or none. */
interface TallyWhere {
  orgId?: string | undefined;
  streamId?: string | undefined;
}

/** The org and stream of `where` that are set: optional fields carry no `undefined`. */
function placed(where: TallyWhere): { orgId?: string; streamId?: string } {
  return { ...(where.orgId ? { orgId: where.orgId } : {}), ...(where.streamId ? { streamId: where.streamId } : {}) };
}

/** Spells off the screen kept for `awayMs`: more than a sync's longest run can hold. */
const MAX_AWAY_SPELLS = 64;

/**
 * The recorder. One per app; the sync client, the transfer workers and the
 * error reporter all write through it.
 */
export class Diagnostics {
  private enabled = true;
  private readonly now: () => number;
  private readonly max: number;
  private readonly tallies = new Map<string, Tally>();
  private readonly o: Required<Pick<DiagnosticsOptions, 'tallyWindowMs' | 'tallyMaxCount' | 'hourlyWindowMs'>>;
  private writes: Promise<void> = Promise.resolve();
  private droppedSinceTaken = 0;
  private readonly more: Record<string, DiagSpec> = {};
  /** The latest spells the app was off the screen, oldest first; `to` is null while it still is. */
  private readonly aways: { from: number; to: number | null }[] = [];

  constructor(private readonly opts: DiagnosticsOptions) {
    this.now = opts.now ?? (() => Date.now());
    this.max = opts.maxRecords ?? 3000;
    this.o = {
      tallyWindowMs: opts.tallyWindowMs ?? 60_000,
      tallyMaxCount: opts.tallyMaxCount ?? 50,
      hourlyWindowMs: opts.hourlyWindowMs ?? 3_600_000
    };
  }

  /** Off means nothing is recorded or sent (the person's choice, docs/diagnostics.md). */
  setEnabled(on: boolean): void {
    this.enabled = on;
    if (on) return;
    for (const tally of this.tallies.values()) if (tally.timer !== undefined) clearTimeout(tally.timer);
    this.tallies.clear();
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * The app left the screen (`true`: a hidden browser tab, an app in the
   * background) or came back (`false`). A browser may slow or freeze a
   * hidden tab for minutes, and a phone stops a background app, so a sync
   * that spans the spell was not slow: nobody waited for it (LAN-322).
   */
  away(gone: boolean): void {
    const last = this.aways.at(-1);
    const isAway = !!last && last.to === null;
    if (gone === isAway) return;
    const now = this.now();
    if (!gone) { last!.to = now; return; }
    this.aways.push({ from: now, to: null });
    if (this.aways.length > MAX_AWAY_SPELLS) this.aways.shift();
  }

  /** Ms the app was off the screen from `since` to now, on this recorder's clock (the sync client's in the app: both `Date.now`). */
  awayMs(since: number): number {
    const now = this.now();
    let ms = 0;
    for (const spell of this.aways) ms += Math.max(0, Math.min(spell.to ?? now, now) - Math.max(spell.from, since));
    return ms;
  }

  /** Kinds a platform adds beside `DIAG_SCHEMA` (Android's `nearby`); the server's allowlist holds them too. */
  allow(kinds: Readonly<Record<string, DiagSpec>>): void {
    Object.assign(this.more, kinds);
  }

  /** Record something. Never throws, never blocks the caller. */
  record(kind: DiagKind, input: DiagInput = {}): void {
    if (!this.enabled) return;
    // A tally closes in the run that opened it, so the update now is the one it counted under.
    let updateId: string | null | undefined;
    try { updateId = this.opts.updateId?.(); } catch { updateId = undefined; }
    const clean = sanitizeDiag({ ...input, id: this.opts.newId(), kind, at: input.at ?? this.now(), updateId }, this.more);
    if (!clean) return;
    this.writes = this.writes
      .then(async () => { this.droppedSinceTaken += (await this.opts.store.addDiag(clean, this.max)) || 0; })
      // A record the store could not take (a full disk) is lost as surely as one past the bound: counted with them.
      .catch(() => { this.droppedSinceTaken += 1; });
  }

  /** Records dropped to keep the queue in bounds, or that the store could not take, since the last call; the count restarts. */
  takeDropped(): number {
    const n = this.droppedSinceTaken;
    this.droppedSinceTaken = 0;
    return n;
  }

  /** Tally one blob transfer; a record is written when the window closes. */
  transfer(dir: 'up' | 'down', s: TransferSample): void {
    if (!this.enabled) return;
    const src = s.src ?? 'lang';
    const key = `transfer|${dir}|${src}|${s.orgId}|${s.streamId}`;
    const tally = this.openTally(key, { kind: 'transfer', orgId: s.orgId, streamId: s.streamId, t: { dir, src } }, this.o.tallyWindowMs);
    const n = tally.n;
    const add = (field: string, v: number | undefined) => { if (v !== undefined) n[field] = (n[field] ?? 0) + v; };
    add('count', 1);
    add('ms', s.ms);
    add('signMs', s.signMs);
    add('fetchMs', s.fetchMs);
    add('verifyMs', s.verifyMs);
    n.maxMs = Math.max(n.maxMs ?? 0, s.ms);
    if (s.failure) add(FAIL_FIELD[s.failure], 1);
    else add('bytes', s.bytes);
    if ((n.count ?? 0) >= this.o.tallyMaxCount) this.closeTally(key);
  }

  /**
   * Count recording or playback on the hourly `audio` tally for a language.
   * `ms` adds to `takeMs` when the counter is `takes`.
   */
  audio(where: TallyWhere, counter: AudioCounter, by = 1): void {
    if (!this.enabled) return;
    const tally = this.openTally(`audio|${where.orgId ?? ''}|${where.streamId ?? ''}`, { kind: 'audio', ...placed(where), t: {} }, this.o.hourlyWindowMs);
    tally.n[counter] = (tally.n[counter] ?? 0) + by;
  }

  /**
   * A play reached sound `ms` after its tap, on the hourly `audio` tally for
   * a language. `parts` splits that wait; the tally keeps the parts of its
   * longest wait only.
   */
  audioWait(where: TallyWhere, ms: number, parts?: AudioWaitParts): void {
    if (!this.enabled || !Number.isFinite(ms) || ms < 0) return;
    const tally = this.openTally(`audio|${where.orgId ?? ''}|${where.streamId ?? ''}`, { kind: 'audio', ...placed(where), t: {} }, this.o.hourlyWindowMs);
    const n = tally.n;
    const wait = Math.round(ms);
    n.waits = (n.waits ?? 0) + 1;
    n.waitMs = (n.waitMs ?? 0) + wait;
    if (parts?.streamed) {
      n.streamWaits = (n.streamWaits ?? 0) + 1;
      n.streamWaitMs = (n.streamWaitMs ?? 0) + wait;
    }
    if (n.maxWaitMs === undefined || wait > n.maxWaitMs) {
      n.maxWaitMs = wait;
      if (parts) {
        const part = (v: number) => (Number.isFinite(v) && v > 0 ? Math.min(Math.round(v), wait) : 0);
        n.maxWaitLinkMs = part(parts.linkMs);
        n.maxWaitCopyMs = part(parts.copyMs);
        n.maxWaitLoadMs = part(parts.loadMs);
        n.maxWaitBusyMs = part(parts.busyMs);
        n.maxWaitStreamed = parts.streamed ? 1 : 0;
      } else {
        for (const f of ['maxWaitLinkMs', 'maxWaitCopyMs', 'maxWaitLoadMs', 'maxWaitBusyMs', 'maxWaitStreamed']) delete n[f];
      }
    }
  }

  /**
   * Count an expected failure (`noteExpected`) on the hourly `expected`
   * tally, by where it happened, the error's class and a fixed code, and by
   * language when `at` names one (the sync client's). The message is never
   * kept.
   */
  expected(where: string, name: string, code?: string, at: TallyWhere = {}): void {
    if (!this.enabled) return;
    const t: Record<string, string> = { where, name };
    if (code) t.code = code;
    const key = `expected|${where}|${name}|${code ?? ''}|${at.orgId ?? ''}|${at.streamId ?? ''}`;
    const tally = this.openTally(key, { kind: 'expected', ...placed(at), t }, this.o.hourlyWindowMs);
    tally.n.count = (tally.n.count ?? 0) + 1;
  }

  /**
   * The open tally under `key`, or a new one. One whose window has passed is
   * closed first, so a sample never joins a window it came after (a phone
   * asleep for hours wakes to a new tally), and a timer closes each at its
   * window's end.
   */
  private openTally(key: string, init: Omit<Tally, 'opened' | 'n' | 'window' | 'timer'>, window: number): Tally {
    let tally = this.tallies.get(key);
    if (tally && this.now() - tally.opened >= tally.window) {
      this.closeTally(key);
      tally = undefined;
    }
    if (!tally) {
      const made: Tally = { ...init, opened: this.now(), window, n: {} };
      made.timer = setTimeout(() => { if (this.tallies.get(key) === made) this.closeTally(key); }, window);
      // Node's timers keep a process (a test, a script) alive; a phone's have no `unref`.
      (made.timer as { unref?: () => void }).unref?.();
      this.tallies.set(key, made);
      tally = made;
    }
    return tally;
  }

  /** Close every open tally so the next delivery carries it. */
  closeTallies(): void {
    for (const key of [...this.tallies.keys()]) this.closeTally(key);
  }

  /** Write a tally's record, stamped with when its window opened. */
  private closeTally(key: string): void {
    const tally = this.tallies.get(key);
    if (!tally) return;
    this.tallies.delete(key);
    if (tally.timer !== undefined) clearTimeout(tally.timer);
    this.record(tally.kind, {
      at: tally.opened,
      ...(tally.orgId ? { orgId: tally.orgId } : {}),
      ...(tally.streamId ? { streamId: tally.streamId } : {}),
      n: tally.n,
      t: tally.t
    });
  }

  /** Wait for queued writes; tests and delivery use it. */
  settle(): Promise<void> {
    return this.writes;
  }

  pendingCount(): Promise<number> {
    return this.opts.store.diagCount();
  }

  /**
   * Deliver up to `batches` batches, oldest first. A batch is removed only
   * after `send` resolves, so a dropped link resends it; the server ignores
   * ids it already holds. Returns how many were delivered.
   */
  async flush(send: (records: DiagRecord[]) => Promise<void>, opts: { batchSize?: number; batches?: number } = {}): Promise<number> {
    if (!this.enabled) return 0;
    this.closeTallies();
    await this.settle();
    let sent = 0;
    for (let i = 0; i < (opts.batches ?? 3); i++) {
      const batch = await this.opts.store.diagBatch(opts.batchSize ?? 100);
      if (batch.length === 0) break;
      await send(batch);
      await this.opts.store.removeDiag(batch.map((r) => r.id));
      sent += batch.length;
    }
    return sent;
  }
}
