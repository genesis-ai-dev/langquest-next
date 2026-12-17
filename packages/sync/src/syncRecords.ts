import type { DIAG_SCHEMA, Diagnostics } from './diagnostics';
import type { CallClock } from './requestLimit';
import type { SyncResult } from './syncClientOptions';
import type { EventStore, WriteBatch } from './types';

/** Why a first download took the whole snapshot when it could have filled: the `fill` record's `reason`. */
export type FillFallback = Exclude<(typeof DIAG_SCHEMA.fill.t.reason)[number], 'cut_gone'>;
/** Why the local log is folded again: the `load` record's `reason`. Only `open` is a person waiting on a screen. */
export type LoadReason = (typeof DIAG_SCHEMA.load.t.reason)[number];
/** Where a sync that ended in `error` failed. */
export type SyncPhase = (typeof DIAG_SCHEMA.sync.t.phase)[number];
/** Why a server snapshot was asked for. */
export type SnapshotWhy = (typeof DIAG_SCHEMA.snapshot.t.why)[number];
/** How taking a server snapshot ended: the `snapshot` record's `outcome`. */
export type SnapshotOutcome = (typeof DIAG_SCHEMA.snapshot.t.outcome)[number];

/**
 * An error's own fixed code (a SQLSTATE, a PostgREST code) or HTTP status, never its message.
 * The phone's database says its cause only in its text: expo-sqlite's every native failure is
 * `ERR_INTERNAL_SQLITE_ERROR` with "Error code 13: database or disk is full" in the message, and
 * node's carries `errcode`. Those give `sqlite<n>`, the number alone (13 a full disk, 5 busy).
 */
export function diagCodeOf(err: unknown): string | undefined {
  const e = (err ?? {}) as { code?: unknown; status?: unknown; errcode?: unknown; message?: unknown };
  if (typeof e.code === 'string' && /SQLITE/i.test(e.code)) {
    if (typeof e.errcode === 'number' && Number.isInteger(e.errcode) && e.errcode >= 0) return `sqlite${e.errcode}`;
    const n = typeof e.message === 'string' ? /\bError code (\d{1,6})\b/i.exec(e.message)?.[1] : undefined;
    if (n !== undefined) return `sqlite${Number(n)}`;
  }
  if (typeof e.code === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(e.code)) return e.code;
  if (typeof e.status === 'number' && e.status >= 100 && e.status < 600) return `http${e.status}`;
  return undefined;
}

/** An error's class name for a record, never its message. */
export const errorName = (err: unknown): string => (err instanceof Error ? err.name : 'non-error');

/** A sync outcome as the `sync` record names it. */
export type SyncOutcome = (typeof DIAG_SCHEMA.sync.t.outcome)[number];

/** A sync that moved nothing is recorded only when it took at least this long. */
const SLOW_SYNC_MS = 2_000;
/** A repeated non-ok outcome (offline, refused, the same error) is recorded at most this often; so is a snapshot download cut short. */
const REPEAT_OUTCOME_MS = 60 * 60 * 1000;

/** What `SyncRecords` reads of its client: the stream, the store, and the current sync run's counts. */
export interface SyncRecordsHost {
  diag: Diagnostics | undefined;
  store: EventStore;
  orgId: string;
  streamId: string;
  stream(): { orgId: string; streamId: string };
  elapsed(): number;
  /** A write past the client's writer (`SyncClient.storeWrite`). */
  write(batch: WriteBatch): Promise<void>;
  /** How long calls to the server were out in the current run. */
  calls: CallClock;
  /** Pull pages in the current run. */
  pages(): number;
  /** Refusals in the current run by reason. */
  refusals(): Record<string, number>;
  /** Of the current run's refusals, events queued again as not listed and refused so again. */
  refusedAgain(): number;
  /** This session's own unsent events (`SyncClient.pendingCount`). */
  pending(): Promise<number>;
}

/**
 * The diagnostics records a sync client writes (docs/diagnostics.md): `sync`, `open` and `snapshot`, and what they
 * remember between syncs so a phone polling a dead radio writes one record an hour, not thousands. Never throws
 * where a record could fail a sync.
 */
export class SyncRecords {
  /** Refused events queued again since the last `sync` record (`retryRejected`). */
  requeuedSinceRecord = 0;
  /**
   * From `trackOpen` until the first sync that reads the stream up to date; then the `open` record. Its start, `cold`
   * and the sessions it took are kept in the store (`openingKey`), so an open the app was closed during goes on.
   */
  opening: { started: number; priorMs: number; keptAt: number; cold: boolean; sessions: number; syncs: number; pulled: number; snapshotMs: number; loadMs: number } | null = null;
  private lastOutcome: { outcome: string; at: number } | null = null;
  /** Per outcome, phase and code: when a `sync` record of it was last written, and the syncs of it left unrecorded since. */
  private readonly outcomes = new Map<string, { at: number; repeats: number }>();
  /** When the phone last went away (offline or unrenewed); kept in the store (`offlineKey`), so a spell spans app sessions. Undefined until read. */
  private offlineSince: number | null | undefined = undefined;
  /** A download cut short: when last recorded, and the attempts since; at most one `cut_short` an hour. */
  private cutShort: { at: number; repeats: number } | null = null;
  /** The last `stale` snapshot record's snapshot and the seq it fell short of: the same pair is not recorded again. */
  private staleSaid = '';

  constructor(private readonly host: SyncRecordsHost) {}

  /** `SyncClient.trackOpen`: the open's start, and what an earlier session kept of it. */
  async trackOpen(): Promise<void> {
    const started = this.host.elapsed();
    const cursor = await this.host.store.cursor(this.host.orgId, this.host.streamId);
    let o = { since: started, priorMs: 0, cold: cursor === 0, sessions: 1 };
    if (this.host.diag) {
      // An open the app was closed during goes on: a first download cut short is still cold when the next session
      // finds part of the stream here, and its time is the sessions' own time on it, never the hours the app was
      // closed, so `ms` means what it meant to every reader (diag.open_wait_ms, the watch's slow first download).
      try {
        const kept = JSON.parse((await this.host.store.meta(this.openingKey())) || 'null') as { since?: unknown; activeMs?: unknown; cold?: unknown; sessions?: unknown } | null;
        if (kept && typeof kept.since === 'number' && Number.isFinite(kept.since) && kept.since <= started) {
          const prior = typeof kept.activeMs === 'number' && Number.isFinite(kept.activeMs) && kept.activeMs >= 0 ? kept.activeMs : 0;
          o = { since: kept.since, priorMs: prior, cold: kept.cold === true, sessions: (typeof kept.sessions === 'number' && kept.sessions > 0 ? kept.sessions : 1) + 1 };
        }
        await this.host.write({ meta: { [this.openingKey()]: JSON.stringify({ since: o.since, activeMs: o.priorMs, cold: o.cold, sessions: o.sessions }) } });
      } catch { /* diagnostics never stop an open: timed from this session */ }
    }
    this.opening = { started, priorMs: o.priorMs, keptAt: started, cold: o.cold, sessions: o.sessions, syncs: 0, pulled: 0, snapshotMs: 0, loadMs: 0 };
  }

  /** The time the app has spent on the open being timed: earlier sessions' and this one's so far. */
  private openingMs(o: { started: number; priorMs: number }): number {
    return o.priorMs + this.host.elapsed() - o.started;
  }

  /**
   * Keep the open's time so far, at most every 30 s, so a session the app is closed in hands it on
   * (`trackOpen`). What the app did after its last sync is lost with it, at most those seconds.
   */
  private async keepOpening(o: { started: number; priorMs: number; keptAt: number; cold: boolean; sessions: number }): Promise<void> {
    if (!this.host.diag || this.host.elapsed() - o.keptAt < 30_000) return;
    o.keptAt = this.host.elapsed();
    try {
      const kept = JSON.parse((await this.host.store.meta(this.openingKey())) || 'null') as { since?: unknown } | null;
      const since = typeof kept?.since === 'number' ? kept.since : o.started;
      await this.host.write({ meta: { [this.openingKey()]: JSON.stringify({ since, activeMs: this.openingMs(o), cold: o.cold, sessions: o.sessions }) } });
    } catch { /* diagnostics never fail a sync */ }
  }

  /** `opening:<org>/<stream>`: an open being timed (`trackOpen`) whose first full pull has not come yet, '' once it has. */
  private openingKey(): string {
    return `opening:${this.host.orgId}/${this.host.streamId}`;
  }

  /**
   * A `snapshot` record; its time (the download's, and writing it on the phone after) also counts toward the
   * `open` being timed, whether or not the record is written (`say`).
   */
  recordSnapshot(n: Record<string, number>, outcome: SnapshotOutcome, why: SnapshotWhy, say = true): void {
    if (this.opening) this.opening.snapshotMs += (n.ms ?? 0) + (n.writeMs ?? 0);
    if (say) this.host.diag?.record('snapshot', { ...this.host.stream(), n, t: { outcome, why } });
  }

  /**
   * The newest snapshot is older than the redaction this phone waits past: said once for each snapshot and seq it
   * falls short of, since a phone waiting out a redaction asks on every pull for half an hour.
   */
  recordStale(n: Record<string, number>, why: SnapshotWhy, seq: number, minSeq: number): void {
    const said = `${seq}:${minSeq}`;
    this.recordSnapshot(n, 'stale', why, this.staleSaid !== said);
    this.staleSaid = said;
  }

  /** A download that failed part-way, at most once an hour, with the attempts since. */
  recordCutShort(n: Record<string, number>, why: SnapshotWhy): void {
    const now = this.host.elapsed();
    const last = this.cutShort;
    if (last && now - last.at < REPEAT_OUTCOME_MS) {
      last.repeats += 1;
      this.recordSnapshot(n, 'cut_short', why, false);
      return;
    }
    this.cutShort = { at: now, repeats: 0 };
    this.recordSnapshot({ ...n, ...(last?.repeats ? { repeats: last.repeats } : {}) }, 'cut_short', why);
  }

  /** `fillFallback:<org>/<stream>`: the snapshot seq whose whole download a `fill` `fallback` record already named. */
  private fallbackKey(): string {
    return `fillFallback:${this.host.orgId}/${this.host.streamId}`;
  }

  /** Why the whole snapshot was taken rather than the cut, once per snapshot: a dropped link retries the download many times. */
  async recordFallback(reason: FillFallback, why: SnapshotWhy, seq: number): Promise<void> {
    if (!this.host.diag?.isEnabled) return;
    try {
      if ((await this.host.store.meta(this.fallbackKey())) === String(seq)) return;
      this.host.diag.record('fill', { ...this.host.stream(), t: { event: 'fallback', why, reason } });
      await this.host.write({ meta: { [this.fallbackKey()]: String(seq) } });
    } catch { /* diagnostics never fail a download */ }
  }

  /** The first sync since `trackOpen` that read the stream up to date: what opening it cost, once, and its start forgotten. */
  async recordOpen(r: SyncResult): Promise<void> {
    const o = this.opening;
    if (!o) return;
    o.pulled += r.pulled;
    if (r.offline || r.tooOld || r.refused !== null || r.more) { await this.keepOpening(o); return; }
    this.opening = null;
    this.host.diag?.record('open', {
      ...this.host.stream(),
      n: { ms: this.openingMs(o), syncs: o.syncs, pulled: o.pulled, snapshotMs: o.snapshotMs, loadMs: o.loadMs, sessions: o.sessions },
      t: { cold: o.cold ? 'yes' : 'no' }
    });
    if (this.host.diag) await this.host.write({ meta: { [this.openingKey()]: '' } }).catch(() => { /* diagnostics never fail a sync */ });
  }

  /** `offlineSince:<org>/<stream>`: when the phone last went away from the server (wall ms), '' when it is back. */
  private offlineKey(): string {
    return `offlineSince:${this.host.orgId}/${this.host.streamId}`;
  }

  /** When the phone went away from the server, kept across app sessions, or null while it is not away. */
  private async awaySince(): Promise<number | null> {
    if (this.offlineSince === undefined) {
      const kept = Number((await this.host.store.meta(this.offlineKey())) || NaN);
      this.offlineSince = Number.isFinite(kept) ? kept : null;
    }
    return this.offlineSince;
  }

  private async setAwaySince(at: number | null): Promise<void> {
    this.offlineSince = at;
    await this.host.write({ meta: { [this.offlineKey()]: at === null ? '' : String(at) } });
  }

  /**
   * One record per sync worth knowing about: it moved something, it was
   * slow, it ended a quiet spell, or its outcome changed. A failure (offline,
   * refused, an error) is recorded at most once an hour for each outcome,
   * phase and code, with `repeats`, the syncs of it left unrecorded since: a
   * phone polling a dead radio every few minutes for a month writes one
   * record an hour, not thousands, and a second failure in the hour is not
   * hidden behind the first. Never throws: a diagnostics failure must not
   * fail a sync. `net`: the run's network ms and pages are its own (a step
   * outside a sync gives none unless it restarted the run).
   */
  async recordSync(
    started: number,
    r: SyncResult,
    outcome: SyncOutcome,
    failure: { error?: string; code?: string; phase?: SyncPhase } = {},
    o: { net?: boolean } = {}
  ): Promise<void> {
    const diag = this.host.diag;
    if (!diag?.isEnabled) return;
    try {
      const now = this.host.elapsed();
      // Time off the screen is nobody's wait (LAN-322): out of `ms`, and out of its parts below.
      const awayMs = Math.min(Math.max(0, now - started), diag.awayMs(started));
      const ms = now - started - awayMs;
      // A sign-in that cannot be renewed keeps the phone off the server as surely as no signal: one spell.
      const away = outcome === 'offline' || outcome === 'unrenewed';
      const since = await this.awaySince();
      const offlineMs = !away && since !== null ? Math.max(0, now - since) : undefined;
      if (away && since === null) await this.setAwaySince(started);
      else if (!away && since !== null) await this.setAwaySince(null);
      const key = `${outcome}|${failure.phase ?? ''}|${failure.code ?? ''}`;
      const seen = this.outcomes.get(key);
      // Events queued again as not listed and refused again moved nothing: a language never listed is not news every poll.
      const moved = r.pushed + r.pulled + Math.max(0, r.rejected - this.host.refusedAgain()) + this.requeuedSinceRecord > 0;
      const worth = outcome === 'ok'
        ? moved || ms >= SLOW_SYNC_MS || offlineMs !== undefined || this.lastOutcome?.outcome !== 'ok'
        : !seen || now - seen.at >= REPEAT_OUTCOME_MS;
      if (!worth) {
        if (seen) seen.repeats += 1;
        return;
      }
      this.lastOutcome = { outcome, at: now };
      if (outcome !== 'ok') this.outcomes.set(key, { at: now, repeats: 0 });
      const repeats = seen?.repeats ?? 0;
      const requeued = this.requeuedSinceRecord;
      this.requeuedSinceRecord = 0;
      const parts = shownParts(ms + awayMs, this.host.calls.ms('push'), this.host.calls.ms('pull'), awayMs);
      diag.record('sync', {
        ...this.host.stream(),
        n: {
          ms,
          ...(o.net !== false ? { ...parts, pages: this.host.pages() } : {}),
          ...(awayMs > 0 ? { awayMs } : {}),
          pushed: r.pushed,
          rejected: r.rejected,
          ...(o.net !== false ? this.host.refusals() : {}),
          requeued,
          pulled: r.pulled,
          more: r.more ? 1 : 0,
          pending: await this.host.pending(),
          ...(offlineMs !== undefined ? { offlineMs } : {}),
          ...(repeats > 0 ? { repeats } : {})
        },
        t: { outcome, ...failure }
      });
    } catch { /* diagnostics never fail a sync */ }
  }
}

/**
 * A sync's network and own-work ms with its time off the screen left out.
 * Nothing says which part the system stopped, so the spell comes out of the
 * app's own work first, then the pull, then the push: a hidden tab whose
 * answer waited 20 minutes to be read is neither a slow phone nor a slow
 * link. The parts still add up to the sync's `ms`.
 */
export function shownParts(ms: number, pushMs: number, pullMs: number, awayMs: number): { pushNetMs: number; pullNetMs: number; applyMs: number } {
  let left = awayMs;
  const shown = (part: number) => {
    const cut = Math.min(part, left);
    left -= cut;
    return part - cut;
  };
  const applyMs = shown(Math.max(0, ms - pushMs - pullMs));
  const pullNetMs = shown(pullMs);
  const pushNetMs = shown(pushMs);
  return { pushNetMs, pullNetMs, applyMs };
}
