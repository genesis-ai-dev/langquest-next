import {
  newCommandId, ORG_STREAM, PERSON_ORG, emptyLanguageState, eventPassage, eventSizeError, isHlc, LINES_VERSION, PART_OF_KIND, putEntry, sameEventBytes,
  type AnyEvent, type EventPayloads, type EventType, type LanguageState, type PassageLine, type PassageLines, type Snapshot, HlcClock, languageLines
} from '@langquest-next/core';
// Types only: the code behind them is the nearby entry's, which the web app does not carry.
import type { NearbyVector, RevocationList } from '@langquest-next/core/nearby';
import type { NearbyPart, NearbyPort } from './nearbyClient';
import type { NearbyBatchPage, NearbyClaimsPage, NearbyGate, NearbyIntake, NearbyPage, NearbyReceipt, NearbySigned, NearbySigner } from './nearbyIntake';
import type { CopyHere, CopyNeed, CopyOver, CopyReadiness, LocalEvent, NearbyClaimableBound, SnapshotMeta, StartingCopy, SyncInspection, Transport, WriteBatch } from './types';
import { nearbyKey } from './nearbyKey';
import { inTurn } from './streamTurns';
import { WriteQueue } from './writeQueue';
import { ClientTooOldError, CopyNotKept, EventTooLargeError, MissingRpcError, NotAuthorizedError, OfflineError, UnrenewedError, NOT_LISTED_TEXT, rejectCodeOf, type RejectCode } from './types';
import { downloadPieces, fetchSnapshot } from './snapshotFetch';
import { CallClock, REQUEST_LIMIT_MS, withCallClock, withRequestLimit } from './requestLimit';
import { FILE, holdsKept, KeptLanguage, LINE, PART_KINDS } from './keptLanguage';
import { KeptLines, lineRow } from './keptLines';
import { CutGoneError, KeptFill, type FillRows } from './keptFill';
import { sweepHiddenRows } from './keptSweep';
import { ServerHistory, wentBack } from './serverHistory';
import { MemoryStore } from './memoryStore';
import type { KeptRecord } from './types';
import { Checkpoints, CopyMark, KEPT_CHECKPOINT_FORMAT, SnapshotPieces } from './checkpoints';
import { LANGUAGE_MATERIALIZER, type Materializer, type PublishedState, type SyncClientOptions, type SyncResult } from './syncClientOptions';
import { diagCodeOf, errorName, SyncRecords, type FillFallback, type LoadReason, type SnapshotWhy, type SyncOutcome, type SyncPhase } from './syncRecords';

// What a client takes, its checkpoint's rows and its records have modules of their own; importers keep these names here.
export { KEPT_CHECKPOINT_FORMAT, keptCheckpointVersion, startingCopyHeldIn, startingCopyKey } from './checkpoints';
export { LANGUAGE_MATERIALIZER, type Materializer, type SyncClientOptions, type SyncResult } from './syncClientOptions';
export { diagCodeOf, type LoadReason } from './syncRecords';

/** Local events folded at once when the log is read a page at a time (`foldLog`). */
const LOG_PAGE = 500;
const REDACTED = 'v1.Redacted';

const byId = (rows: readonly LocalEvent[]) => new Map(rows.map((l) => [l.event.id, l]));

/** A refusal's reason as the `sync` record counts it. */
const REJECT_FIELD: Record<RejectCode, string> = {
  NOT_MEMBER: 'rejNotMember', NOT_ALLOWED: 'rejNotAllowed', NOT_LISTED: 'rejNotListed',
  INVALID: 'rejInvalid', CLOCK_AHEAD: 'rejClockAhead', UNKNOWN: 'rejOther'
};

/** Which network ms a call to the server counts toward: sending work (`append`, a teammate's `relay`) or the rest. */
const callKind = (call: string): 'push' | 'pull' => (call === 'append' || call === 'relay' ? 'push' : 'pull');

/** After the server says it has no snapshot for a stream, how long before asking again. */
const NO_SNAPSHOT_RECHECK_MS = 5 * 60 * 1000;
/**
 * Snapshot pieces requested at once on a cold start (decisions.md 18,
 * amended). Enough that a phone on a slow, far link is never idle between
 * pieces; few enough that a dropped link wastes little.
 */
const SNAPSHOT_PIECES_IN_FLIGHT = 3;
/**
 * A first download from the server's cut fills a language with at most this
 * many rows in at once, right after its Map opens (two requests): most
 * languages are this small, and are then whole on the device as soon as the
 * first sync ends, as before the cut (decisions.md 147).
 */
const FILL_AT_ONCE_ROWS = 2_000;
/**
 * The most one append call sends, as JSON, beyond a first event of any size. 200 events of feedback or key terms are
 * some hundreds of kilobytes, which a slow link cannot send before the call's time is up: it sent them again for ever.
 */
export const PUSH_BATCH_BYTES = 64 * 1024;
/** How long after a change the passages' lines are worked out: once for a burst of events (a pull's pages), not per page. */
const LINES_AFTER_MS = 150;
/** What a sync that moved nothing reports. */
const IDLE: SyncResult = { pushed: 0, rejected: 0, pulled: 0, tooOld: false, offline: false, refused: null, more: false, filling: false };

/**
 * One stream on one device.
 *
 * - `append` writes to the local log and folds immediately (PLAN.md section 3:
 *   clients materialize alone; no waiting for a projection).
 * - `push` sends pending events; rejected ones stay in the log marked
 *   rejected (invariant 1) and are removed from the fold.
 * - `pull` pages the stream's tail and folds it. Because events commute,
 *   applying remote events after local pending ones needs no rebase.
 * - `sync` is one bounded slice: a few push batches, then pulling for a
 *   time budget. It reports `more` when it stopped short, and the scheduler
 *   runs it again. A month offline drains in slices, never one long pass.
 */
export class SyncClient<S = LanguageState> {
  private readonly m: Materializer<S>;
  private state: S;
  private loaded = false;
  private clock: HlcClock;
  private readonly newId: () => string;
  private readonly pullPageSize: number;
  private readonly pushBatchSize: number;
  private readonly pushBatchesPerRun: number;
  private readonly pullBudgetMs: number;
  private readonly checkpointEvery: number;

  /** Added to the device's wall clock after the server said it runs ahead. */
  private clockOffsetMs = 0;
  private readonly wall: () => number;
  /** Per-client save tracking; the shared store owns database serialization. */
  private readonly writer = new WriteQueue();
  private revision = 0;
  /** Writes committed through `commit` (`writeStamp`). */
  private writes = 0;
  /** Elapsed-time clock for diagnostics; unlike `wall`, never shifted by a clock-ahead offset. */
  private readonly elapsed: () => number;
  /** Pull pages in the current `sync()`, for diagnostics. */
  private pages = 0;
  /** How long calls to the server were out in the current `sync()` or fill step (`CallClock`), push apart from the rest. */
  private readonly calls: CallClock;
  /**
   * Work the current `sync()` moved so far, so one that fails part-way still says what it did; `refusedAgain` of the
   * refusals, events queued again as not listed and refused so again, which moved nothing.
   */
  private progress = { pushed: 0, rejected: 0, pulled: 0, refusedAgain: 0 };
  /** The fold is the whole log's: false from the start of a fold until it ends, so one that failed part-way is not trusted. */
  private foldWhole = false;
  /** Refusals in the current `sync()` by reason (`REJECT_FIELD`). */
  private refusals: Record<string, number> = {};
  /** Where each error a sync step threw came from, innermost step first, so a failed sync says where. */
  private readonly failedIn = new WeakMap<object, SyncPhase>();
  /** The last load dropped a checkpoint from an older reducer: the next snapshot is asked for because of that. */
  private reducerDropped = false;
  /** The server had no snapshot for this stream; do not ask again before this (elapsed ms). */
  private noSnapshotUntil = 0;
  private readonly listeners = new Set<(s: PublishedState<S>) => void>();
  /** What this language keeps on disk instead of in memory; null when it keeps all of it in memory. */
  private readonly kept: KeptLanguage | null;
  /** Each passage's line for lists, for a language kept on disk. */
  private readonly lines: KeptLines | null;
  private linesAt: ReturnType<typeof setTimeout> | undefined;
  /** A sync asked for and not started yet: everyone who asks meanwhile shares it. */
  private nextSync: Promise<SyncResult> | null = null;
  /** Filling in passages' rows from the server's cut (decisions.md 147), for a language kept on disk. */
  private readonly fill: KeptFill | null;
  private readonly fillBudgetMs: number;
  /** Should a pull read its ids to compare (`sameEventBytes`)? Unknown until the first pull asks; once true it stays true. */
  private pullCompares: boolean | null = null;
  /** A fill's commit refused rows still in the fold: it folds again once the fill step is done. */
  private foldOwed = false;
  /** Nearby sharing's half, when this client was given one (`nearby`). */
  private readonly nearbyPart: NearbyPart | null;
  /** This stream's local checkpoint as the store keeps it, and which tags this client reads. */
  private readonly checkpoints: Checkpoints;
  /** A server snapshot's pieces kept while it downloads. */
  private readonly pieces: SnapshotPieces;
  /** A teammate's starting copy held as this client's checkpoint (`startingCopy:` row). */
  private readonly copyMark: CopyMark;
  /** The diagnostics records this client writes, and what they remember between syncs. */
  private readonly records: SyncRecords;
  /** Is the server's stream still the one this client read (LAN-755)? */
  private readonly history: ServerHistory;

  /** The organization and stream this client keeps (`SyncClientOptions`): a nearby session's phone glue reads them. */
  get orgId(): string { return this.opts.orgId; }
  get streamId(): string { return this.opts.streamId; }

  constructor(private readonly opts: SyncClientOptions<S>) {
    const base = opts.now ?? (() => Date.now());
    this.calls = new CallClock(base);
    // Every call this client and its parts make waits at most so long, so no call holds the stream's turn for ever (LAN-339).
    // Each is timed, for the network ms a `sync` record gives.
    const where = { orgId: opts.orgId, streamId: opts.streamId };
    this.opts = {
      ...opts,
      transport: withCallClock(
        withRequestLimit(opts.transport, opts.requestLimitMs ?? REQUEST_LIMIT_MS, (call) => opts.diag?.expected('sync request', call, 'no_answer', where), opts.heardAt),
        this.calls, callKind
      )
    };
    this.m = opts.materializer ?? (LANGUAGE_MATERIALIZER as unknown as Materializer<S>);
    this.state = this.m.empty();
    this.writer.onChange(() => this.publish());
    this.elapsed = base;
    this.wall = () => base() + this.clockOffsetMs;
    this.clock = opts.clock ?? new HlcClock(opts.deviceId, this.wall);
    this.newId = opts.newId ?? (() => crypto.randomUUID());
    this.pullPageSize = opts.pullPageSize ?? 500;
    this.pushBatchSize = opts.pushBatchSize ?? 200;
    this.pushBatchesPerRun = opts.pushBatchesPerRun ?? 5;
    this.pullBudgetMs = opts.pullBudgetMs ?? 2_000;
    this.checkpointEvery = opts.checkpointEvery ?? 2000;
    this.kept = opts.keepOnDisk ? new KeptLanguage(opts.store, opts.orgId, opts.streamId) : null;
    this.checkpoints = new Checkpoints({
      store: opts.store, orgId: opts.orgId, streamId: opts.streamId, reducerVersion: this.m.version, keptOnDisk: !!this.kept, keptFormat: opts.keptFormat,
      commit: (b) => this.commit(b)
    });
    this.lines = this.kept
      ? new KeptLines(opts.store, opts.orgId, opts.streamId, this.kept, (b) => this.commit(b), () => this.state as unknown as LanguageState, opts.build ?? '')
      : null;
    this.fill = this.kept && this.lines && (opts.keptFormat ?? KEPT_CHECKPOINT_FORMAT) >= 2
      ? new KeptFill(opts.store, this.opts.transport, opts.orgId, opts.streamId, this.m.version, this.kept, this.lines, (b) => this.commitFill(b), () => this.state as unknown as LanguageState, opts.fillPageRows)
      : null;
    this.fillBudgetMs = opts.fillBudgetMs ?? 2_000;
    this.pieces = new SnapshotPieces({ store: opts.store, orgId: opts.orgId, streamId: opts.streamId, write: (b) => this.storeWrite(b) });
    this.copyMark = new CopyMark({ store: opts.store, orgId: opts.orgId, streamId: opts.streamId, fill: this.fill, claimedKey: this.nearbyKey('nearbyClaimed') });
    this.records = new SyncRecords({
      diag: opts.diag, store: opts.store, orgId: opts.orgId, streamId: opts.streamId, stream: () => this.stream(), elapsed: () => this.elapsed(),
      write: (b) => this.storeWrite(b), calls: this.calls, pages: () => this.pages, refusals: () => this.refusals,
      refusedAgain: () => this.progress.refusedAgain, pending: () => this.pendingCount()
    });
    this.history = new ServerHistory({ store: opts.store, transport: this.opts.transport, orgId: opts.orgId, streamId: opts.streamId });
    this.nearbyPart = opts.nearby?.(this.nearbyPort()) ?? null;
  }

  /**
   * Rebuild the fold from the local log. Called once on open, and again
   * after a rejection, a redaction or a snapshot; `reason` says which, for
   * the `load` record. The first load defaults to `open`. It takes the
   * stream's turn (`exclusive`): a sync of the same language still running
   * on this phone (a session closed while its first download went on) would
   * otherwise find no checkpoint yet and drop the rows being written.
   */
  load(reason: LoadReason = this.loaded ? 'other' : 'open'): Promise<S> {
    return this.exclusive(() => this.refold(reason));
  }

  /** `load` for a caller that already holds the stream's turn: a push, pull or snapshot that must fold again. */
  private refold(reason: LoadReason = this.loaded ? 'other' : 'open'): Promise<S> {
    return this.inPhase('load', async () => {
      const started = this.elapsed();
      if (!this.opts.clock && !this.loaded) {
        const seed = await this.opts.store.meta(this.clockKey());
        this.clockOffsetMs = Number((await this.opts.store.meta(this.offsetKey())) ?? 0);
        this.clock = new HlcClock(this.opts.deviceId, this.wall, seed ?? null);
      }
      const copyHere = await this.copyMark.holdsStartingCopy();
      const checkpoint = await this.checkpoints.storedCheckpoint();
      const readMs = this.elapsed() - started;
      const staleSeq = checkpoint && !this.checkpoints.readable(checkpoint.reducerVersion) ? checkpoint.serverSeq : null;
      if (staleSeq !== null) {
        // A teammate's starting copy that another reducer cannot read is lost, and offline only a teammate can give it
        // again: marked, so the app takes one on Share nearby and while open (2026-11-24, review item 26).
        await this.dropStaleCheckpoint(copyHere);
        this.reducerDropped = true;
      }
      const snapshot = staleSeq === null ? checkpoint : null;
      if (this.kept && this.lines && !snapshot) {
        // Rows kept on disk belong to a checkpoint; with none here (a first download cut short, a
        // checkpoint dropped or from another reducer) they are not to be trusted.
        await this.commit({ kept: { ...this.stream(), clear: true }, meta: { [this.lines.owedKey()]: '', ...(this.fill?.clear() ?? {}) } });
        this.fill?.forget();
      }
      if (this.kept && this.lines && snapshot && this.checkpoints.whole(snapshot.reducerVersion) && holdsKept(snapshot.state)) {
        // A checkpoint from before the language kept records on disk: move them there once, with a checkpoint without them.
        // Only its tag says so. A kept checkpoint keeps the entries whose passage it could not find; one may be found now
        // (a withdrawal whose review went to disk in the same write), and reading that one as the whole language replaced
        // every kept row with it (2026-12-15). Such entries stay in memory until a checkpoint places them.
        // A whole checkpoint with only unplaceable entries has nothing to move, and working out every line again on each
        // open would cost a big language seconds.
        // It holds the whole language, so rows left on disk from before (a build rolled back and forward again) are
        // older than it: they are replaced, not combined in, in the same write as the checkpoint that leaves them out.
        const split = await this.kept.split(snapshot.state, { whole: true });
        if (split.placed.length > 0) {
          snapshot.state = split.lite;
          this.lines.invalidate();
          await this.commit({ meta: { ...this.checkpoints.snapshotMeta(snapshot).meta, ...this.lines.owed(), ...(this.fill?.clear() ?? {}) }, kept: { ...this.stream(), clear: true, upsert: split.rows } });
          this.fill?.forget();
        }
      }
      if (this.fill && snapshot && snapshot.reducerVersion !== this.checkpoints.version) {
        // A checkpoint a build without the fill wrote (a whole one, or a kept one of format 1) has every passage's rows:
        // what a fill of before says is still to come belongs to a checkpoint that build dropped (decisions.md 147).
        await this.commit({ meta: this.fill.clear() });
        this.fill.forget();
      }
      const state = await this.foldLocal(snapshot, { started, readMs, staleSeq, reason });
      this.sweepKept();
      return state;
    });
  }

  private sweeping: Promise<number> = Promise.resolve(0);

  /**
   * Delete, in the background, the rows a `clear` or `replaceFrom` hid: the writes above only hide a language's
   * old rows, and the store deletes them a few hundred a write, with a pause between, so neither this open nor
   * any other save waits for them (LAN-385). Each load starts it, so a sweep cut short by a restart goes on.
   */
  private sweepKept(): void {
    if (!this.kept) return;
    this.sweeping = sweepHiddenRows(this.opts.store, { ...(this.opts.sweepPauseMs !== undefined ? { pauseMs: this.opts.sweepPauseMs } : {}) })
      .catch((err: unknown) => { this.opts.diag?.expected('kept sweep', errorName(err), diagCodeOf(err), this.stream()); return 0; });
  }

  /** The sweep the last load started, ended: how many hidden rows it deleted (tests). */
  keptSwept(): Promise<number> {
    return this.sweeping;
  }

  /** The end of a load: fold the local log onto `snapshot` (or from empty), bring in what a language kept on disk needs, keep it, record it, publish. */
  private async foldLocal(
    snapshot: Snapshot | null,
    o: { started: number; readMs: number; staleSeq: number | null; reason: LoadReason }
  ): Promise<S> {
    const folding = this.elapsed();
    this.foldOwed = false;
    this.foldWhole = false;
    // What each folded event names, for the lines it owes; kept instead of the events.
    const named: ReturnType<typeof eventPassage>[] = [];
    const folded = await this.foldLog(snapshot ? (snapshot.state as unknown as S) : this.m.empty(), {
      ...(snapshot ? { after: snapshot.serverSeq } : {}),
      ...(this.lines ? { seen: (page: readonly AnyEvent[]) => { for (const e of page) { const of = eventPassage(e); if (of !== null && of !== 'settings') named.push(of); } } } : {})
    });
    this.state = folded.state;
    if (this.kept && this.lines) {
      const lang = this.state as unknown as LanguageState;
      await this.kept.hydrate(lang);
      await this.lines.open();
      await this.fill?.open();
      this.fillRunning = !!this.fill?.active();
      // The lines of what was folded again (and of what was refused, now out of the fold) are owed,
      // and worked out before anything is shown, so no list reads the language ahead of its lines.
      this.lines.touchedAt(lang, named);
      this.lines.touched(lang, (await this.opts.store.rejected(this.opts.orgId, this.opts.streamId)).map((l) => l.event));
      await this.lines.refresh().catch(this.linesFailed);
    }
    const foldMs = this.elapsed() - folding;
    this.loaded = true;
    this.foldWhole = true;
    const ms = this.elapsed() - o.started;
    if (this.records.opening) this.records.opening.loadMs += ms;
    this.opts.diag?.record('load', {
      ...this.stream(),
      n: {
        ms, events: folded.count, fromSnapshot: snapshot ? 1 : 0, readMs: o.readMs, foldMs,
        ...(o.staleSeq !== null ? { staleCheckpointSeq: o.staleSeq } : {})
      },
      t: { reason: o.reason, checkpoint: o.staleSeq !== null ? 'old_reducer' : snapshot ? 'ok' : 'none' }
    });
    this.publish();
    return this.state;
  }

  /**
   * A session is opening this stream for a person: time it from here to the
   * first sync that reads it up to date, and record that once (`open`).
   * Call before `load`. Clients that only fold or push never call it.
   */
  trackOpen(): Promise<void> {
    return this.records.trackOpen();
  }

  /** Run one step of a sync under its name: an error it throws is marked with it, unless a step inside it marked it first. */
  private async inPhase<T>(phase: SyncPhase, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      this.markFailed(err, phase);
      throw err;
    }
  }

  private markFailed(err: unknown, phase: SyncPhase): void {
    if (err && typeof err === 'object' && !this.failedIn.has(err)) this.failedIn.set(err, phase);
  }

  // ---- the single writer and what it publishes ---------------------------

  /** Every store mutation goes through here, one transaction at a time. */
  private commit(batch: WriteBatch): Promise<void> {
    if (batch.meta && Object.keys(batch.meta).length === 0) delete batch.meta;
    if (batch.events?.length === 0) delete batch.events;
    if (batch.receive?.length === 0) delete batch.receive;
    if (batch.dropNearby?.ids.length === 0) delete batch.dropNearby;
    if (batch.batches?.length === 0) delete batch.batches;
    if (batch.dropBatches?.keys.length === 0) delete batch.dropBatches;
    if (batch.attests?.length === 0) delete batch.attests;
    // An answer goes as prune passes it: its rows are gone, and so nothing can be claimed under it. A checkpoint that keeps
    // its rows for claims (`claimable`) lets the store drop only answers whose rows it let go (2026-11-24, review item 18).
    if (batch.prune && !batch.prune.claimable) batch.dropAttests = { orgId: batch.prune.orgId, streamId: batch.prune.streamId, upToSeq: batch.prune.uptoSeq };
    if (Object.keys(batch).length === 0) return Promise.resolve();
    // What the language keeps on disk changed: lookups cached from it are out of date. Lines alone change nothing they read.
    const keptChanged = batch.kept?.streamId === this.opts.streamId
      && (!!batch.kept.clear || batch.kept.replaceFrom !== undefined || (batch.kept.upsert ?? []).some((r) => r.kind !== LINE));
    // A write that fails is the store's failure, whichever step asked for it.
    return this.writer.run(() => this.opts.store.commit(batch)).then(
      () => { this.writes += 1; if (keptChanged) this.kept?.changed(); },
      (err: unknown) => { this.markFailed(err, 'store'); throw err; }
    );
  }

  /**
   * A write past the writer, straight to the store (a snapshot's pieces, rows read aside before their checkpoint):
   * a failure is the store's, as through `commit`, whichever step asked for it.
   */
  private storeWrite(batch: WriteBatch): Promise<void> {
    return this.opts.store.commit(batch).catch((err: unknown) => { this.markFailed(err, 'store'); throw err; });
  }

  /**
   * Bumped by every write this client commits, with the fold's revision: what a nearby room's summary was worked out
   * from has not changed while both stay the same (2026-11-24 review, P1).
   */
  get writeStamp(): string {
    return `${this.revision}:${this.writes}`;
  }

  /** How many local writes are queued or in flight; zero means everything shown is on disk. */
  get saving(): number {
    return this.writer.size;
  }

  /**
   * Resolves once every local write queued so far is on disk or failed (`WriteQueue.settled`). The screen shows a tap
   * before its write lands, behind other writes that can take seconds: before the app restarts itself, it waits for
   * this, or the tap is gone after the restart (LAN-458).
   */
  saved(): Promise<void> {
    return this.writer.settled();
  }

  /**
   * Be told after every change to what a screen should show: a fold
   * revision (memory) and the number of writes still in flight (disk).
   * Listeners receive the live state; treat it as read-only.
   */
  subscribe(listener: (s: PublishedState<S>) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The fold revision `subscribe` publishes, for a screen catching up outside a publish. */
  get publishedRevision(): number {
    return this.revision;
  }

  private publish(): void {
    const snap = {
      state: this.state, revision: this.revision, saving: this.writer.size,
      ...(this.lines ? { lines: this.lines.view() } : {}), ...(this.fill ? { fill: this.fill.progress() } : {})
    };
    for (const l of this.listeners) l(snap);
  }

  /** Each passage's line, for lists: kept beside a language kept on disk, else read off the state. */
  passageLines(): PassageLines {
    return this.lines ? this.lines.view() : languageLines(this.state as unknown as LanguageState);
  }

  /** Events were folded: their passages' lines are owed, worked out once the burst is over. */
  private folded(events: readonly AnyEvent[]): void {
    if (!this.lines) return;
    this.lines.touched(this.state as unknown as LanguageState, events);
    this.scheduleLines(LINES_AFTER_MS);
  }

  private scheduleLines(ms: number): void {
    if (!this.lines) return;
    if (this.linesAt) clearTimeout(this.linesAt);
    this.linesAt = setTimeout(() => {
      this.linesAt = undefined;
      void this.lines?.refresh().then((changed) => { if (changed) this.publish(); }).catch(this.linesFailed);
    }, ms);
  }

  /**
   * Passages' lines that could not be worked out stay owed, and the next change tries again: counted on the
   * hourly `expected` tally for this language, so a failure that never clears shows.
   */
  private readonly linesFailed = (err: unknown): void => {
    this.opts.diag?.expected('passage lines', errorName(err), diagCodeOf(err), this.stream());
  };

  /** Work out every owed line now (tests, and a screen that must not show a stale list). */
  async settleLines(): Promise<void> {
    if (this.linesAt) { clearTimeout(this.linesAt); this.linesAt = undefined; }
    if (this.lines && await this.lines.refresh()) this.publish();
  }

  /**
   * Fold the local log onto `initial` a page at a time, so the log is
   * never held whole (decisions.md 143): a phone back from a month
   * offline can hold tens of thousands of events of its own. Redactions
   * go first, as a whole fold applies them, so a target on any page is
   * never applied; the fold is order-independent otherwise (invariant 2).
   * `after` skips what a checkpoint at that seq holds. `initial` is folded
   * onto in place: callers pass a checkpoint just parsed, which nothing
   * else holds (cloning it copied the whole language on every load,
   * performance-audit.md item 7).
   */
  private async foldLog(
    initial: S, o: { after?: number; confirmedOnly?: boolean; seen?: (page: readonly AnyEvent[]) => void } = {}
  ): Promise<{ state: S; count: number }> {
    const keep = (l: LocalEvent) => (!o.confirmedOnly || l.status === 'confirmed')
      && (o.after === undefined || l.event.serverSeq === undefined || l.event.serverSeq > o.after);
    let state = initial;
    let count = 0;
    for (const type of [REDACTED, undefined]) {
      for (let after: string | null = null; ;) {
        const size = this.opts.logPageSize ?? LOG_PAGE;
        const page = await this.opts.store.page(this.opts.orgId, this.opts.streamId, after, size, type);
        if (page.length === 0) break;
        after = page[page.length - 1]!.event.id;
        // On the second round the redactions come again: they are applied already, and folding one twice is a no-op (invariant 3).
        const events = page.filter(keep).map((l) => l.event).filter((e) => type !== undefined || e.type !== REDACTED);
        state = this.m.fold(events, state);
        count += events.length;
        o.seen?.(events);
        if (page.length < size) break;
      }
    }
    return { state, count };
  }

  // ---- checkpoints -------------------------------------------------------
  // A checkpoint is a snapshot held locally (PLAN.md invariant 10). Cold start
  // takes the server's; afterwards the device rolls its own every
  // `checkpointEvery` confirmed events and prunes what the checkpoint covers,
  // so replay on launch is bounded by recent history, not stream age.

  /**
   * An update changed the reducer, and the checkpoint is from the old one.
   * This reducer cannot read it (invariant 10), and the events it covers
   * were pruned from the log, so folding what is left gives part of the
   * language, and a checkpoint taken from that would keep it partial for
   * good. Drop the checkpoint and put the cursor back to the start, in one
   * write: the next pull takes the server's snapshot for this reducer, or
   * pulls the whole stream again when there is none (the organization
   * stream never has one). Until then the screen shows the events still
   * here, the person's unsent work among them, as a first download does.
   * Nothing below the cursor is missing again, so no checkpoint can be
   * partial. A redaction waiting on the old checkpoint waits no more: it is
   * gone, and `snapshotMinSeq` still turns away a snapshot from before it.
   * The rows a language keeps on disk and every line came from this
   * checkpoint, so they go with it (decisions.md 143): hidden in this write,
   * and deleted after it in the background (`sweepKept`), since deleting a
   * big language's rows here held the open for seconds (LAN-385).
   */
  private async dropStaleCheckpoint(copyLost = false): Promise<void> {
    await this.commit({
      meta: {
        [this.checkpoints.snapshotKey()]: '', [this.checkpoints.snapshotSeqKey()]: '', [this.redactionKey()]: '', ...(this.lines ? { [this.lines.owedKey()]: '' } : {}), ...(this.fill?.clear() ?? {}), ...(await this.copyMark.copyGone(0)),
        // Back to the start: nothing here is the server's newest any more (2026-11-24, review item 27).
        [this.copyMark.downloadedKey()]: '0', ...(copyLost ? { [this.copyMark.copyLostKey()]: '1' } : {})
      },
      cursor: { orgId: this.opts.orgId, streamId: this.opts.streamId, seq: 0 },
      ...(this.kept ? { kept: { ...this.stream(), clear: true } } : {})
    });
    // Forgotten only now: a fill forgotten before a write that failed left the checkpoint on disk with nothing to drop it again.
    this.fill?.forget();
    this.copyMark.heldCopy(false);
  }

  /**
   * Save a checkpoint, move the cursor to it and prune behind it. Answers
   * the length of its text. `stateText` is the state as the server sent it;
   * `kept` and `meta` are what a language kept on disk writes beside the
   * checkpoint, in the same commit (decisions.md 143).
   */
  private async saveSnapshot(
    snap: Snapshot,
    o: { stateText?: string | undefined; kept?: WriteBatch['kept'] | undefined; meta?: Record<string, string> | undefined; own?: boolean } = {}
  ): Promise<number> {
    const { orgId, streamId } = this.opts;
    const seq = Math.max(snap.serverSeq, await this.opts.store.cursor(orgId, streamId));
    const { meta, chars } = this.checkpoints.snapshotMeta(snap, o.stateText);
    await this.commit({
      // The server's snapshot replaces a starting copy, in the same write.
      meta: { ...meta, ...(o.meta ?? {}), ...(await this.copyMark.copyGone(seq)) },
      cursor: { orgId, streamId, seq },
      prune: { orgId, streamId, uptoSeq: snap.serverSeq, ...(o.own ? this.claimablePrune() : {}) },
      ...(o.kept ? { kept: o.kept } : {})
    });
    this.copyMark.heldCopy(false);
    return chars;
  }

  /**
   * Cold start: adopt the server snapshot if there is one we can use. It is
   * fetched in pieces and every piece is persisted first, so a link that
   * drops mid-way resumes from the pieces already here (PLAN.md section 2:
   * small deltas succeed). Pieces are separate rows: persistence cost is
   * linear in snapshot size, not quadratic in piece count.
   *
   * The pieces are bookkeeping, not state: they are written straight to the
   * store, past the writer that tells screens a save is under way. Through
   * it, every piece redrew the app twice, and on a 2 GB phone the redraws
   * were three quarters of a 46-second first open of a 40 MB language.
   */
  private adoptServerSnapshot(why: SnapshotWhy): Promise<number> {
    return this.inPhase('snapshot', () => this.fetchServerSnapshot(why));
  }

  private async fetchServerSnapshot(why: SnapshotWhy): Promise<number> {
    const started = this.elapsed();
    const minSeq = Number((await this.opts.store.meta(this.checkpoints.minSnapshotKey())) ?? 0);
    const { orgId, streamId } = this.opts;
    // Waiting for a snapshot past a redaction: where the newest is, a row, before downloading the cut's head to find
    // it older; the head carries what the whole language shares.
    let meta: SnapshotMeta | null | undefined;
    if (minSeq > 0) meta = await this.opts.transport.snapshotMeta(orgId, streamId, this.m.version);
    // The server's cut first: the shared part and the lines, then the passages filled in behind (decisions.md 147).
    this.fillFallback = null;
    if (meta === undefined || (meta !== null && meta.serverSeq >= minSeq)) {
      const cut = await this.adoptServerCut(why, minSeq, started);
      if (cut !== null) return cut;
    }
    const fallback = this.fillFallback;
    this.fillFallback = null;
    if (meta === undefined) meta = await this.opts.transport.snapshotMeta(orgId, streamId, this.m.version);
    if (!meta) {
      // A cold device with no snapshot for its reducer folds the whole log: the first thing to check when a first download is slow.
      // The organization's stream and a person's never have one (`snapshotWorker`): no news there, so no record.
      this.records.recordSnapshot({ ms: this.elapsed() - started }, 'none', why, streamId !== ORG_STREAM && orgId !== PERSON_ORG);
      this.reducerDropped = false;
      this.noSnapshotUntil = this.elapsed() + NO_SNAPSHOT_RECHECK_MS;
      // A starting copy is never pulled onto, or anything forged in it would stay for good. The organization stream
      // never has a snapshot, so it is pulled aside and written in one commit; a language's copy is dropped first.
      if (await this.copyMark.holdsStartingCopy()) {
        if (this.opts.streamId === ORG_STREAM) return this.replaceCopyByPull();
        await this.dropStaleCheckpoint();
        await this.refold('other');
      }
      return 0;
    }
    if (meta.serverSeq < minSeq) {
      // Waiting for a snapshot past a redaction: this one is older, so do not
      // download it to find that out (performance-audit.md item 7).
      this.records.recordStale({ ms: this.elapsed() - started, seq: meta.serverSeq }, why, meta.serverSeq, minSeq);
      return 0;
    }
    if (fallback) await this.records.recordFallback(fallback, why, meta.serverSeq);
    let index: { seq: number; chunks: number; version: number; said?: boolean } = { seq: 0, chunks: 0, version: 0 };
    try {
      const parsed = JSON.parse((await this.opts.store.meta(this.pieces.chunkKey())) || '{}') as Partial<typeof index>;
      // An older build stored every piece inside this one row; ignore it and refetch.
      if (typeof parsed.seq === 'number' && typeof parsed.chunks === 'number') {
        // A build that kept no reducer version gets 0, which is no reducer's: its pieces are cleared and refetched.
        index = { seq: parsed.seq, chunks: parsed.chunks, version: typeof parsed.version === 'number' ? parsed.version : 0, ...(parsed.said ? { said: true } : {}) };
      }
    } catch { /* refetch */ }
    // Pieces already here from a download a dropped link cut short. A language
    // kept on disk only notes which, from their keys, and reads the text once after the last piece comes: reading
    // every saved piece's text first held up each resume of a large language by up to 38 MB of reads (LAN-524).
    // Pieces are reused only for the same snapshot: a quiet language keeps its seq across an app update, and
    // another reducer's pieces joined to these would parse as garbage or as the wrong state (invariant 10).
    const saved = new Map<number, string>();
    if (index.seq === meta.serverSeq && index.version === this.m.version) {
      if (this.kept) {
        for (const i of await this.pieces.heldPieces(index.seq, index.chunks)) saved.set(i, '');
      } else {
        for (let i = 0; i < index.chunks; i++) {
          const text = await this.opts.store.meta(this.pieces.chunkPieceKey(index.seq, i));
          if (text) saved.set(i, text);
        }
      }
    } else {
      // A download begun before is of a snapshot the server has moved past: what came of it goes, and is said once.
      if (index.chunks > 0 && !index.said) this.records.recordSnapshot({ chunks: index.chunks, seq: index.seq }, 'moved', why);
      // Pieces of another snapshot are no use: drop them and say whose pieces follow, before any arrives.
      await this.pieces.clearChunks(index);
      index = { seq: meta.serverSeq, chunks: meta.chunks, version: this.m.version };
      await this.storeWrite({ meta: { [this.pieces.chunkKey()]: JSON.stringify(index) } });
    }
    let got = 0;
    const onChunk = (serverSeq: number, i: number, text: string) => this.storeWrite({ meta: { [this.pieces.chunkPieceKey(serverSeq, i)]: text } }).then(() => { got += 1; });
    let snap: Snapshot | null;
    let stateText: string | undefined;
    const fetched = { chunks: meta.chunks, resumedChunks: saved.size, bytes: meta.bytes, seq: meta.serverSeq };
    try {
      if (this.kept) {
        const complete = await downloadPieces(this.opts.transport, orgId, streamId, this.m.version, meta, {
          have: (i) => saved.has(i), onChunk, inFlight: SNAPSHOT_PIECES_IN_FLIGHT
        });
        snap = complete ? { orgId, streamId, reducerVersion: this.m.version, serverSeq: meta.serverSeq, state: emptyLanguageState() } : null;
      } else {
        snap = await fetchSnapshot(this.opts.transport, orgId, streamId, this.m.version, {
          meta, saved, inFlight: SNAPSHOT_PIECES_IN_FLIGHT, onChunk, onJoined: (text) => { stateText = text; }
        });
      }
    } catch (err) {
      // Cut short: how far it got, so a download that never finishes on a weak link shows.
      const have = saved.size + got;
      if (have < meta.chunks) this.records.recordCutShort({ ms: this.elapsed() - started, ...fetched, savedChunks: have }, why);
      throw err;
    }
    // Fetching pieces is waiting on the network; writing the language and folding it after this is the phone's work
    // (`writeMs` here, and a `load` record).
    const downloaded = this.elapsed();
    const ms = downloaded - started;
    if (!snap) {
      // The server's snapshot moved on while this one came: what came is of no use; the next asks again.
      this.records.recordSnapshot({ ms, ...fetched, savedChunks: saved.size + got }, 'moved', why);
      await this.storeWrite({ meta: { [this.pieces.chunkKey()]: JSON.stringify({ ...index, said: true }) } }).catch(() => {});
      return 0;
    }
    if (snap.serverSeq < minSeq) {
      this.records.recordStale({ ms, ...fetched }, why, snap.serverSeq, minSeq);
      return 0;
    }
    this.reducerDropped = false;
    let kept: WriteBatch['kept'];
    let owed: Record<string, string> = {};
    if (this.kept && this.lines) {
      // A phone with a language here reads the new copy aside and switches to it with its checkpoint,
      // so dying part-way keeps what it had. A first download has nothing to keep: its rows go in place,
      // since moving 160,000 rows took Koro Miyan 200 s on a test phone (`load` drops rows with no checkpoint).
      const first = (await this.checkpoints.checkpointSeq()) === null;
      const into = first ? this.opts.streamId : this.pieces.incomingStream();
      snap.state = await this.pieces.readKept(meta.serverSeq, meta.chunks, into);
      // Every passage's line, worked out before the language opens, so no list shows it half known.
      owed = { ...await this.lines.build(snap.state, into), ...(this.fill?.clear() ?? {}) };
      if (!first) kept = { ...this.stream(), replaceFrom: this.pieces.incomingStream() };
    }
    await this.pieces.clearChunks(index);
    await this.storeWrite({ meta: { [this.pieces.chunkKey()]: '' } });
    await this.saveSnapshot(snap, { stateText, kept, meta: owed });
    this.fill?.forget();
    // Rows written in place bypass the commits that say the table changed.
    this.kept?.changed();
    // Taken: the download's time, and the time writing it took on the phone, which a big language spends minutes on.
    this.records.recordSnapshot({ ms, ...fetched, writeMs: this.elapsed() - downloaded }, 'ok', why);
    if (this.loaded && !this.kept) {
      // The checkpoint is committed: fold the local tail onto the state already parsed, rather than reading it back and parsing it again.
      await this.inPhase('load', async () => {
        const started = this.elapsed();
        await this.foldLocal(snap, { started, readMs: 0, staleSeq: null, reason: 'snapshot' });
      });
    } else {
      // A language kept on disk reads its small checkpoint back and brings the passages on screen in with it.
      await this.refold('snapshot');
    }
    return snap.serverSeq;
  }

  /**
   * A first download from the server's cut (decisions.md 147): what the
   * whole language shares and every passage's line, from the newest
   * snapshot, kept as the checkpoint in one write that replaces whatever
   * the phone kept of the language before; then the Map opens, and the
   * passages' rows are filled in behind. Null when the server has no cut
   * of the newest snapshot, or no lines of this LINES_VERSION that hold at
   * or past it: the whole snapshot is then read in pieces as before.
   *
   * The cursor goes back to the snapshot, even below a checkpoint the
   * phone had (a redaction's new snapshot): the events past it are pulled
   * again, since the rows that held them are gone.
   */
  private async adoptServerCut(why: SnapshotWhy, minSeq: number, started: number): Promise<number | null> {
    const t = this.opts.transport;
    if (!this.kept || !this.lines || !this.fill) return null;
    // Each way back to the whole snapshot says why, so support sees a phone that should have filled and did not.
    // Recorded once the whole snapshot is taken: a language with no snapshot at all is the `snapshot` record's `none`.
    const fallback = (reason: FillFallback): null => {
      this.fillFallback = reason;
      return null;
    };
    if (!this.fill.possible || !t.snapshotHead) return fallback('no_rpc');
    let head: Awaited<ReturnType<NonNullable<Transport['snapshotHead']>>>;
    let failed = false;
    try {
      head = await t.snapshotHead(this.opts.orgId, this.opts.streamId, this.m.version, LINES_VERSION, true);
    } catch (err) {
      // Offline, refused or too old: as for any call. A failure of the cut alone leaves the whole snapshot to download.
      if (err instanceof OfflineError || err instanceof NotAuthorizedError || err instanceof ClientTooOldError) throw err;
      // A server from before the cut has no such function.
      if (err instanceof MissingRpcError) return fallback('no_rpc');
      head = null;
      failed = true;
    }
    if (failed) return fallback('error');
    if (!head || head.shared === undefined) return fallback('no_cut');
    if (!head.lines) return fallback('no_lines');
    if (head.lines.seq < head.serverSeq) return fallback('old_lines');
    const lines = head.lines;
    const bytes = JSON.stringify(head).length;
    if (head.serverSeq < minSeq) {
      this.records.recordStale({ ms: this.elapsed() - started, seq: head.serverSeq }, why, head.serverSeq, minSeq);
      return 0;
    }
    this.records.recordSnapshot({ ms: this.elapsed() - started, chunks: 0, resumedChunks: 0, bytes, seq: head.serverSeq }, 'ok', why);
    this.reducerDropped = false;
    const shared = head.shared as LanguageState;
    shared.appliedEventIds ??= {};
    const serverLines = lines.lines as PassageLine[];
    const snap: Snapshot = { orgId: this.opts.orgId, streamId: this.opts.streamId, reducerVersion: this.m.version, serverSeq: head.serverSeq, state: shared };
    const { orgId, streamId } = this.opts;
    // Pieces of a whole-snapshot download cut short are no use now.
    await this.pieces.dropChunks();
    await this.commit({
      meta: { ...this.checkpoints.snapshotMeta(snap).meta, ...this.lines.adopt(shared), ...this.fill.begin({ ...head, lines }, this.elapsed()), ...(await this.copyMark.copyGone(head.serverSeq)) },
      cursor: { orgId, streamId, seq: head.serverSeq },
      prune: { orgId, streamId, uptoSeq: head.serverSeq },
      kept: { ...this.stream(), clear: true, upsert: serverLines.map(lineRow) }
    });
    this.copyMark.heldCopy(false);
    // The Map opens on the shared part and the lines.
    await this.refold('snapshot');
    const extent = this.fill.extent();
    this.opts.diag?.record('fill', {
      ...this.stream(),
      n: { msToMap: this.elapsed() - started, headKb: Math.round(bytes / 1024), passages: extent.passages, rows: extent.rows },
      t: { event: 'start', why }
    });
    // Passages the phone's own events touch (its unsent work, events pulled before) are filled in while the link is up;
    // a small language is filled in whole.
    try {
      const filled = this.fill.rowsLeft() <= (this.opts.fillAtOnceRows ?? FILL_AT_ONCE_ROWS) ? await this.fill.step(Infinity) : await this.fill.fillWanted();
      if (filled.length > 0) await this.afterFill();
    } catch (err) {
      // Offline, or the cut went away this instant: the fill goes on (or starts over) at the next step.
      if (!(err instanceof OfflineError) && !(err instanceof CutGoneError)) throw err;
    }
    return head.serverSeq;
  }

  /** Run a fill step; if the cut it fills from is gone, start the language over (`cutGone`) and say nothing was filled. */
  private async fillOrStartOver(step: () => Promise<string[]>): Promise<string[]> {
    try {
      const filled = await step();
      if (this.foldOwed) await this.refold('other');
      return filled;
    } catch (err) {
      if (!(err instanceof CutGoneError)) throw err;
      await this.cutGone();
      return [];
    }
  }

  /**
   * The server no longer has a cut this checkpoint can be filled from (a
   * server rolled back to before the cut): drop the checkpoint and the rows,
   * as for another reducer's, so the next pull downloads the language again
   * from whatever the server has. Unsent work stays in the log.
   */
  private async cutGone(): Promise<void> {
    this.startedOver += 1;
    this.opts.diag?.record('fill', { ...this.stream(), t: { event: 'restart', reason: 'cut_gone' } });
    this.fillRunning = false;
    await this.dropStaleCheckpoint();
    await this.refold('other');
  }

  private startedOver = 0;

  /** How many times this client dropped its language to download it again because the cut it was filling from went away. */
  get restarts(): number {
    return this.startedOver;
  }

  /** Lines of passages just filled in are worked out, and screens told. */
  private async afterFill(): Promise<void> {
    this.revision += 1;
    await this.lines?.refresh().catch(this.linesFailed);
    this.publish();
    this.noteFillDone();
  }

  /** Why the cut was not taken on this attempt, for the `fill` record once the whole snapshot is. */
  private fillFallback: FillFallback | null = null;

  /** A fill seen running in this session: its end is recorded once, when the last passage's rows arrive. */
  private fillRunning = false;

  private noteFillDone(): void {
    if (!this.fillRunning || !this.fill || this.fill.active()) return;
    this.fillRunning = false;
    const extent = this.fill.extent();
    this.opts.diag?.record('fill', {
      ...this.stream(),
      n: { passages: extent.passages, rows: extent.rows, ...(extent.startedAt !== undefined ? { ms: this.elapsed() - extent.startedAt } : {}) },
      t: { event: 'done' }
    });
  }

  /**
   * Roll the confirmed prefix into a local checkpoint and prune it, and
   * record what that cost (`checkpoint`): it serializes the whole state, so
   * on a big language it is the phone's longest single piece of work.
   */
  private async checkpoint(cursor: number): Promise<void> {
    await this.inPhase('checkpoint', async () => {
      const { orgId, streamId } = this.opts;
      const counting = this.opts.diag?.isEnabled ?? false;
      const before = counting ? await this.opts.store.count(orgId, streamId) : 0;
      const started = this.elapsed();
      const taken = await this.takeCheckpoint(cursor);
      const ms = this.elapsed() - started;
      if (!counting || !taken) return;
      const { chars, path } = taken;
      const pruned = Math.max(0, before - (await this.opts.store.count(orgId, streamId)));
      this.opts.diag?.record('checkpoint', { ...this.stream(), n: { ms, kb: Math.round(chars / 1024), seq: cursor, pruned }, t: { path } });
    });
  }

  /** Null when nothing was written: something was folded while the stored copies were read, and the next pull tries again. */
  private async takeCheckpoint(cursor: number): Promise<{ chars: number; path: 'fast' | 'slow' } | null> {
    // A starting copy's checkpoint keeps the sender's seq with the cursor at 0: one taken now would write 0 over it.
    if (await this.copyMark.holdsStartingCopy()) return null;
    // With nothing unconfirmed, the live state is the confirmed fold up to the
    // cursor (a rejection or redaction refolds it from the log). Save it as
    // is: parsing the last checkpoint, cloning it and replaying onto it held
    // the state four times over. A local append during the await, or one not
    // yet on disk, would put a pending event in it; then take the slow path.
    // Nearby rows count too: saved here, a teammate's event would be confirmed for good.
    const revision = this.revision;
    const unconfirmed = await this.opts.store.unconfirmedCount(this.opts.orgId, this.opts.streamId);
    if (unconfirmed === 0 && this.writer.size === 0 && revision === this.revision) {
      const live = this.state;
      let state = { ...live } as unknown as LanguageState;
      this.m.compact(state as unknown as S);
      let kept: WriteBatch['kept'];
      let placed: Awaited<ReturnType<KeptLanguage['split']>>['placed'] = [];
      let owed: Record<string, string> = {};
      if (this.kept && this.lines) {
        // Each passage's records and the verdicts go to disk with this checkpoint (decisions.md 143), taken as they are now.
        const split = await this.kept.split(state);
        // Something was folded while the stored copies were read: the state is no longer the confirmed one; next time.
        if (revision !== this.revision || this.writer.size !== 0) return null;
        state = split.lite;
        placed = split.placed;
        kept = { ...this.stream(), upsert: split.rows };
        // The lines still owed: the events that owe them are pruned here.
        owed = this.lines.owed();
      }
      const snap: Snapshot = {
        orgId: this.opts.orgId, streamId: this.opts.streamId, reducerVersion: this.m.version, serverSeq: cursor, state
      };
      const { orgId, streamId } = this.opts;
      const { meta, chars } = this.checkpoints.snapshotMeta(snap);
      await this.commit({
        meta: { ...meta, ...owed },
        prune: { orgId, streamId, uptoSeq: cursor, ...this.claimablePrune() },
        ...(kept ? { kept } : {})
      });
      // Memory lets go of what is on disk now and not open, unless something was folded meanwhile.
      if (this.kept && revision === this.revision && this.state === live) {
        this.kept.shed(live as unknown as LanguageState, placed);
        await this.compactGuard(live as unknown as LanguageState, revision);
      } else this.kept?.stored(placed);
      return { chars, path: 'fast' };
    }
    const base = (await this.checkpoints.localSnapshot()) ?? {
      orgId: this.opts.orgId,
      streamId: this.opts.streamId,
      reducerVersion: this.m.version,
      serverSeq: 0,
      state: this.m.empty() as unknown as LanguageState
    };
    const { state } = await this.foldLog(base.state as unknown as S, { after: base.serverSeq, confirmedOnly: true });
    this.m.compact(state);
    if (this.kept && this.lines) {
      const split = await this.kept.split(state as unknown as LanguageState, { tailOnly: true });
      const chars = await this.saveSnapshot({ ...base, serverSeq: cursor, state: split.lite }, { kept: { ...this.stream(), upsert: split.rows }, meta: this.lines.owed(), own: true });
      this.kept.stored(split.placed);
      // What was pulled is on disk now, though work is still to send: without this, a phone that cannot send holds all it pulls.
      const live = this.state;
      const now = this.revision;
      if (await this.shedAroundUnsent()) await this.compactGuard(live as unknown as LanguageState, now);
      return { chars, path: 'slow' };
    }
    return { chars: await this.saveSnapshot({ ...base, serverSeq: cursor, state: state as unknown as LanguageState }, { own: true }), path: 'slow' };
  }

  /**
   * A checkpoint of this phone's own log keeps the rows it drops for claims, on a phone that shares
   * nearby and holds a certificate, so can be vouched for (2026-11-24, review item 18): every confirmed
   * row from the last checkpoint to this one, so what the side table holds runs on unbroken. A server's
   * snapshot keeps none, and nor does a checkpoint on a phone without a certificate, which clears it.
   */
  private claimablePrune(): { claimable?: NearbyClaimableBound } {
    const bound = this.nearbyPart?.claimable;
    return bound ? { claimable: bound } : {};
  }

  /**
   * Memory lets go of passages not open while work is still to send: all
   * but what the local log holds is on disk with the last checkpoint
   * (`KeptLanguage.shedAround`). False when it let go of nothing, because
   * something was being written or folded; the next time does it. The
   * caller holds the stream's turn.
   */
  private async shedAroundUnsent(): Promise<boolean> {
    const base = await this.checkpoints.localSnapshot();
    // An event folded but not in the log yet would be taken for one on disk.
    if (!this.kept || !base || this.foldOwed || this.writer.size !== 0) return false;
    const live = this.state;
    const revision = this.revision;
    const { state: log } = await this.foldLog(base.state as unknown as S, { after: base.serverSeq });
    return this.kept.shedAround(live as unknown as LanguageState, log as unknown as LanguageState, () => revision === this.revision && this.state === live);
  }

  /**
   * After a checkpoint of a language kept on disk, the live state's guard
   * against applying an event twice keeps only the events still in the log,
   * as a relaunch has it (decisions.md 143). The ids inside the checkpoint
   * are never needed again: a pull asks for what is past the cursor, and a
   * refold starts from the checkpoint, whose guard is empty. Kept, the guard
   * grew by an id per event pulled in a session, the most a pull of the
   * whole log held. Our own events pushed but not yet pulled stay in the log
   * and in the guard, so their pull is not folded twice. Only ids the guard
   * already holds stay: an event in the log this state never folded (another
   * client on this device wrote it, as New language writes a new language's
   * stream while it is open) must still fold when its pull comes, or a Whole
   * Bible language lost its checks past the first checkpoint. Skipped when
   * something was folded while the log was read: the next checkpoint does it.
   */
  private async compactGuard(live: LanguageState, revision: number): Promise<void> {
    const ids: Record<string, true> = {};
    const held = live.appliedEventIds;
    for (let after: string | null = null; ;) {
      const size = this.opts.logPageSize ?? LOG_PAGE;
      const page = await this.opts.store.page(this.opts.orgId, this.opts.streamId, after, size);
      for (const l of page) if (held[l.event.id]) ids[l.event.id] = true;
      if (page.length < size) break;
      after = page[page.length - 1]!.event.id;
    }
    if (revision === this.revision && (this.state as unknown) === live) live.appliedEventIds = ids;
  }

  /**
   * Hold these passages' recordings in memory, for a screen that shows them
   * and the passages next to it (decisions.md 143). A language that keeps
   * everything in memory has nothing to do.
   */
  async loadUnits(unitIds: readonly string[]): Promise<void> {
    if (!this.kept || !this.loaded) return;
    if (await this.kept.load(this.state as unknown as LanguageState, unitIds)) {
      this.revision += 1;
      this.publish();
    }
    // A pull lets go of passages at its checkpoint, and one reading passage after passage may pull nothing to take one:
    // a checkpoint when memory has taken in many, which sheds. With anything unconfirmed (a nearby row too) there is
    // nothing new to write, so memory lets go of what the last one wrote: someone offline with work to send reads on.
    if (this.kept.holdsTooMany() && !this.opts.deferCheckpoint?.() && !(await this.copyMark.holdsStartingCopy())) {
      const { store, orgId, streamId } = this.opts;
      const started = this.elapsed();
      await this.exclusive(async () => {
        if (!this.kept?.holdsTooMany()) return;
        if ((await store.unconfirmedCount(orgId, streamId)) > 0) await this.shedAroundUnsent();
        else await this.checkpoint(await store.cursor(orgId, streamId));
      }).catch((err: unknown) => this.recordStepFailure(started, err, 'checkpoint')); // a disk error: the next pull's checkpoint lets go instead
    }
    // A passage whose rows are still on the server is filled in now, if the server can be reached (decisions.md 147).
    if (this.fill?.active() && this.kept.wantedUnits().length > 0) {
      const started = this.elapsed();
      await this.exclusive(async () => {
        if ((await this.inPhase('fill', () => this.fillOrStartOver(() => this.fill!.fillWanted()))).length > 0) await this.afterFill();
      }).catch((err: unknown) => this.recordStepFailure(started, err, 'fill')); // offline: the screen says the passage is not on this device yet
    }
  }

  /**
   * Fill these passages in now, if their rows are still on the server, without
   * holding them in memory: for a reader that then reads them from disk
   * (`withPassages`), such as the organization's Durable Object answering
   * for a few passages (decisions.md 147). Throws `OfflineError` when the
   * server cannot be reached.
   */
  fillUnits(unitIds: readonly string[]): Promise<void> {
    if (!this.fill?.active() || !this.kept || unitIds.every((u) => this.kept!.isFilled(u))) return Promise.resolve();
    return this.exclusive(async () => {
      this.kept!.want(unitIds);
      if ((await this.fillOrStartOver(() => this.fill!.fillWanted())).length > 0) await this.afterFill();
    });
  }

  /** Are all this passage's rows on this device (decisions.md 147)? Always, for a language held in memory or filled in. */
  isFilled(unitId: string): boolean {
    return !this.kept || this.kept.isFilled(unitId);
  }

  /** Passages filled in of those the server has rows for, while a fill runs; null otherwise. */
  fillProgress(): { filled: number; total: number } | null {
    return this.fill?.progress() ?? null;
  }

  /** What this language keeps on disk, for the file planner; null when it keeps everything in memory. */
  keptRecords(): KeptLanguage | null {
    return this.kept;
  }

  /** Is this passage's whole record in memory? Always, for a language held whole in memory. */
  isLoaded(unitId: string): boolean {
    return !this.kept || this.kept.isLoaded(unitId);
  }

  /**
   * The language with these passages' records read in from disk: for a
   * screen that lists a few passages beyond those in memory (a key term's
   * uses, the Inbox). A language held whole in memory answers with its state.
   */
  async withPassages(unitIds: readonly string[], kinds: readonly string[] = PART_KINDS): Promise<LanguageState> {
    const lang = this.getState() as unknown as LanguageState;
    return this.kept ? this.kept.view(lang, unitIds, kinds) : lang;
  }

  getState(): S {
    if (!this.loaded) throw new Error('call load() first');
    return this.state;
  }

  /** Record an intent. Durable locally and visible in state before this resolves. */
  async append<T extends EventType>(
    type: T,
    payload: EventPayloads[T],
    parentEventId?: string
  ): Promise<AnyEvent> {
    if (!this.loaded) throw new Error('call load() first');
    const event = {
      id: this.newEventId(),
      type,
      orgId: this.opts.orgId,
      streamId: this.opts.streamId,
      actorId: this.opts.actorId,
      deviceId: this.opts.deviceId,
      hlc: this.clock.next(),
      payload,
      ...(parentEventId ? { parentEventId } : {})
    } as AnyEvent;
    await this.applyLocal([event]);
    return event;
  }

  /**
   * Fold local events into memory now, so the screen shows the result
   * before the disk is touched, then commit the events and the clock as one
   * write. The promise resolves when that commit is durable ("saved
   * locally"); until then `saving` is above zero.
   */
  private async applyLocal(events: AnyEvent[]): Promise<void> {
    for (const event of events) {
      const tooLarge = eventSizeError(event);
      if (tooLarge) throw new EventTooLargeError(`${event.type}: ${tooLarge}`);
    }
    for (const event of events) this.state = this.m.apply(this.state, event);
    this.folded(events);
    // The writer publishes as soon as the commit is queued, carrying this
    // revision and saving > 0: the screen moves now, and can say "saved"
    // only once the queue drains.
    this.revision += 1;
    try {
      await this.commit({
        events: events.map((event) => ({ event, status: 'pending' as const })),
        meta: this.clockMeta()
      });
    } catch (err) {
      await this.refold('other');
      throw err;
    }
    // Redacting something already folded needs a refold to take effect.
    if (events.some((e) => e.type === 'v1.Redacted')) await this.refold('redaction');
  }

  /**
   * Record many intents in one transaction (template instantiation, bulk
   * assignment). Same guarantees as `append`, one store write. An item may
   * carry its own id (a command's stable id): re-appending it is an upsert
   * of the same row, so a retried command does not double-write.
   */
  async appendMany<T extends EventType>(items: { id?: string; type: T; payload: EventPayloads[T] }[]): Promise<AnyEvent[]> {
    if (!this.loaded) throw new Error('call load() first');
    const events = items.map(
      ({ id, type, payload }) =>
        ({
          id: id ?? this.newEventId(),
          type,
          orgId: this.opts.orgId,
          streamId: this.opts.streamId,
          actorId: this.opts.actorId,
          deviceId: this.opts.deviceId,
          hlc: this.clock.next(),
          payload
        }) as AnyEvent
    );
    await this.applyLocal(events);
    return events;
  }

  /** An id that names its author, so a teammate holding it before the server does cannot take it first (docs/nearby-sync-plan.md 5.4). */
  private newEventId(): string {
    return newCommandId(this.opts.actorId, this.newId());
  }

  private clockKey(): string {
    return `hlc:${this.opts.deviceId}`;
  }

  private offsetKey(): string {
    return `clockOffset:${this.opts.deviceId}`;
  }

  private redactionKey(): string {
    return `redactionPending:${this.opts.orgId}/${this.opts.streamId}`;
  }

  /** The clock's last stamp, for the commit that carries the events it stamped. */
  private clockMeta(): Record<string, string> {
    const last = this.clock.last();
    return last ? { [this.clockKey()]: last } : {};
  }

  /**
   * Syncs, pushes, pulls and refolds of one stream on one phone run one at a
   * time, whichever client starts them. Two syncs at once (the scheduler's
   * and a "sync now") each sent the same pending events: the server took the
   * first copy and refused the second, whose take id it found already used,
   * and the client marked the take refused and folded it out, though the
   * server had it (REC-016). A refold in one while the other pulled could
   * likewise drop the page being pulled. Two clients at once (a session
   * closed mid-download and the one reopened) would each download a first
   * snapshot, and a language kept on disk would lose the rows each clears
   * for the other, so the turn is kept per store and stream, not per client.
   */
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    return inTurn(this.opts.store, this.opts.orgId, this.opts.streamId, work);
  }

  /**
   * Push pending events, at most `pushBatchesPerRun` batches. The outbox is
   * read one page at a time, never whole. Returns how many were accepted
   * and rejected, and whether pending work remains.
   */
  push(): Promise<{ accepted: number; rejected: number; more: boolean }> {
    return this.exclusive(() => this.pushNow());
  }

  private async pushNow(): Promise<{ accepted: number; rejected: number; more: boolean }> {
    let accepted = 0;
    let rejected = 0;
    let more = false;
    const clockAhead: { local: LocalEvent; reason: string }[] = [];
    // A new language's events refused because its organization stream had
    // not arrived yet: send them again now; the server decides.
    const again = new Set(this.opts.deliverOnly ? [] : await this.requeue(['NOT_LISTED']));
    const requeued = again.size;
    /** Of those, refused again as not listed: a language never listed is refused on every poll, and nothing changed. */
    let refusedAgain = 0;
    try {
      let afterHlc: string | null = null;
      for (let batches = 0; ; ) {
        // Only this actor's events. A shared device may hold another user's
        // queued events; pushing them under this session would be rejected
        // (actorId must match the caller) and wrongly marked as refused.
        const page = await this.opts.store.pendingPage(this.opts.orgId, this.opts.streamId, afterHlc, this.pushBatchSize);
        if (page.length === 0) break;
        afterHlc = page[page.length - 1]!.event.hlc;
        let batch = page.filter((p) => p.event.actorId === this.opts.actorId);
        // An undo of a teammate's unsent set-aside waits for delivery (docs/nearby-sync-plan.md section 6).
        if (this.nearbyPart) batch = await this.nearbyPart.holdBack(batch);
        if (batch.length === 0) continue;
        const fits = fitting(batch);
        if (fits < batch.length) {
          batch = batch.slice(0, fits);
          afterHlc = batch[fits - 1]!.event.hlc;
        }
        if (batches >= this.pushBatchesPerRun) {
          more = true;
          break;
        }
        batches += 1;
        // One bounded request per batch. Each batch's results are persisted
        // before the next is sent, so a dropped link keeps what got through.
        const results = await this.opts.transport.append(batch.map((p) => p.event));
        const byId = new Map(batch.map((p) => [p.event.id, p]));
        const writes: LocalEvent[] = [];
        let notListed = false;
        for (const r of results) {
          const local = byId.get(r.id);
          if (!local) continue;
          const code = r.accepted ? null : rejectCodeOf(r.reason ?? undefined);
          if (code) {
            const field = REJECT_FIELD[code];
            this.refusals[field] = (this.refusals[field] ?? 0) + 1;
          }
          if (code === 'NOT_LISTED') notListed = true;
          if (r.accepted) {
            accepted += 1;
            this.progress.pushed += 1;
            writes.push({
              event: { ...local.event, serverSeq: r.serverSeq ?? undefined } as AnyEvent,
              status: 'confirmed'
            });
          } else if (code === 'CLOCK_AHEAD') {
            // Not a refusal of the intent, only of its timestamp. Handled below.
            clockAhead.push({ local, reason: r.reason ?? '' });
          } else {
            rejected += 1;
            this.progress.rejected += 1;
            if (code === 'NOT_LISTED' && again.has(r.id)) { refusedAgain += 1; this.progress.refusedAgain += 1; }
            writes.push({ event: local.event, status: 'rejected', rejectReason: r.reason ?? 'rejected' });
          }
        }
        const taken = writes.filter((w) => w.status === 'confirmed').map((w) => w.event);
        await this.commit({ events: writes, ...(taken.length ? { meta: { [this.history.sentKey()]: '1' } } : {}) });
        if (taken.length) this.opts.onSent?.(taken);
        // The server refuses the whole stream until the language is listed:
        // the rest would be refused too, and reporting more would run sync
        // again at once, refolding each time (performance-audit.md item 7).
        // The next push asks again.
        if (notListed) break;
      }
      if (clockAhead.length > 0 && !this.opts.deliverOnly) await this.restamp(clockAhead);
    } finally {
      // A rejection means the fold contains something the server refused.
      // Refold from the log; the rejected event is excluded by `all()`.
      // Re-queued events left the fold when they were refused: refold to bring them back.
      // Unless every one queued again was refused again and nothing else was: the fold left them out before, and still
      // does, so folding again would change nothing (and wrote a `load` record on every poll of a language never listed).
      const unchanged = requeued > 0 && refusedAgain === requeued && rejected === refusedAgain && clockAhead.length === 0 && this.foldWhole;
      if (!this.opts.deliverOnly && !unchanged && (rejected > 0 || clockAhead.length > 0 || requeued > 0)) {
        await this.refold(rejected > 0 || clockAhead.length > 0 ? 'rejected' : 'requeue');
      }
    }
    return { accepted, rejected, more };
  }

  /**
   * The server refused these because this device's clock runs ahead of it
   * (audit L2): left alone, every register this device sets would win
   * forever. Adopt the server's time as an offset, then give the events new
   * clocks in their original order. Ids and payloads are unchanged, so the
   * server's idempotency and every parent pointer still hold; they go out
   * on the next push.
   */
  private async restamp(items: { local: LocalEvent; reason: string }[]): Promise<void> {
    const serverMs = Number(/server (?:time|now) (\d+)/.exec(items[0]!.reason)?.[1]);
    if (Number.isFinite(serverMs) && serverMs > 0) {
      this.clockOffsetMs += serverMs - this.wall();
    } else {
      // No server time in the reason: fall back to one day back per attempt
      // rather than looping on the same refusal.
      this.clockOffsetMs -= 24 * 60 * 60 * 1000;
    }
    // A fresh clock, seeded only by the corrected wall time, so the new
    // stamps are not dragged forward by the old ones.
    this.clock = new HlcClock(this.opts.deviceId, this.wall);
    const ordered = [...items].sort((a, b) => (a.local.event.hlc < b.local.event.hlc ? -1 : 1));
    const events = ordered.map(({ local }) => ({ event: { ...local.event, hlc: this.clock.next() } as AnyEvent, status: 'pending' as const }));
    // Written with no `via`: the old digest no longer matches, and signing picks these up again in a later batch.
    await this.commit({ events, meta: { ...this.clockMeta(), [this.offsetKey()]: String(this.clockOffsetMs), [this.nearbyKey('nearbyRestamped')]: '1' } });
    this.pullCompares = true;
  }

  /**
   * Put refused events back in the queue. Called with membership codes when
   * a pull shows this actor's membership changed (audit L1), or by the UI
   * for a manual retry. Invalid payloads are never retried.
   */
  retryRejected(
    codes: readonly RejectCode[] = ['NOT_MEMBER', 'NOT_ALLOWED', 'NOT_LISTED', 'UNKNOWN'],
    reason: LoadReason = 'requeue'
  ): Promise<number> {
    return this.exclusive(() => this.retryNow(codes, reason));
  }

  private async retryNow(codes: readonly RejectCode[], reason: LoadReason = 'requeue'): Promise<number> {
    const n = (await this.requeue(codes)).length;
    if (n > 0) {
      this.records.requeuedSinceRecord += n;
      await this.refold(reason);
    }
    return n;
  }

  /**
   * Mark this actor's refusals with these codes pending again; the caller refolds.
   * Never a row with a `via`: it came from a teammate's phone, and naming this actor
   * proves nothing, so pending would push a forged event as them (docs/nearby-sync-plan.md 5.4).
   */
  private async requeue(codes: readonly RejectCode[]): Promise<string[]> {
    // Push asks for not-listed refusals on every run: read only those, not every refusal kept.
    const store = this.opts.store;
    const candidates = codes.length === 1 && codes[0] === 'NOT_LISTED' && store.rejectedWith
      ? await store.rejectedWith(this.opts.orgId, this.opts.streamId, NOT_LISTED_TEXT)
      : await store.rejected(this.opts.orgId, this.opts.streamId);
    const mine = candidates.filter(
      (l) => !l.via && l.event.actorId === this.opts.actorId && codes.includes(rejectCodeOf(l.rejectReason))
    );
    if (mine.length === 0) return [];
    await this.commit({ events: mine.map((l) => ({ event: l.event, status: 'pending' as const })) });
    return mine.map((l) => l.event.id);
  }

  /** Can a row here differ from the server's copy: a nearby row, or a restamp? A phone with neither reads nothing for it. */
  private async comparesHere(): Promise<boolean> {
    this.pullCompares ??= !!(await this.opts.store.meta(this.nearbyKey('nearbyRestamped'))) || (await this.opts.store.nearbyCount(this.opts.orgId, this.opts.streamId)) > 0;
    return this.pullCompares;
  }

  /**
   * A fill's write. The rows it keeps can be the target of a nearby undo that landed first, so
   * nearby's step 10 runs again over them in the same commit; the fold drops what it refuses
   * once the fill step ends. A phone with no nearby rows here reads nothing for it.
   */
  private async commitFill(batch: WriteBatch): Promise<void> {
    if (this.nearbyPart && batch.kept?.upsert?.length && (await this.comparesHere())) {
      const refused = await this.nearbyPart.filled(batch.kept.upsert);
      if (refused.length > 0) {
        batch.events = [...(batch.events ?? []), ...refused];
        this.foldOwed = true;
      }
    }
    await this.commit(batch);
  }

  /** Pull the whole stream's tail and fold it. Returns number of new events. */
  pull(): Promise<number> {
    return this.exclusive(async () => {
      let total = 0;
      for (;;) {
        const r = await this.pullNow(Infinity);
        total += r.pulled;
        if (!r.more) return total;
      }
    });
  }

  /**
   * Pull pages until caught up or `budgetMs` of wall time has passed.
   * `more` says the budget ended it; `sync()` reports that so the scheduler
   * runs again at once instead of waiting for the next poll.
   */
  pullSlice(budgetMs: number = this.pullBudgetMs): Promise<{ pulled: number; more: boolean }> {
    return this.exclusive(() => this.pullNow(budgetMs));
  }

  private async pullNow(budgetMs: number): Promise<{ pulled: number; more: boolean }> {
    if (await this.resolvePendingRedaction()) return await this.pullNow(budgetMs);
    const started = this.wall();
    let after = await this.opts.store.cursor(this.opts.orgId, this.opts.streamId);
    // A stream with nothing yet would ask for a snapshot on every sync; ask again after a while.
    // A starting copy takes the first-download route too, which replaces it (docs/nearby-sync-plan.md 14.1, 6).
    const copy = await this.copyMark.holdsStartingCopy();
    // A download from the start: until a pull here reaches the server's newest, what this stream holds is no copy to give
    // (2026-11-24, review item 27). Marked before the first page moves the cursor, whether or not a starting copy is held:
    // one a build before the mark took has none, and the first download that replaces it would count as downloaded between
    // its slices, its cursor past 0 and no mark, and give what it held so far as a whole copy.
    let downloaded = await this.opts.store.meta(this.copyMark.downloadedKey());
    if (after === 0 && downloaded !== '0') {
      await this.commit({ meta: { [this.copyMark.downloadedKey()]: '0' } });
      downloaded = '0';
    }
    if (after === 0 && this.elapsed() >= this.noSnapshotUntil && (copy || (await this.checkpoints.checkpointSeq()) === null)) {
      after = await this.adoptServerSnapshot(this.reducerDropped ? 'reducer' : 'cold');
    }
    // Only the server's first download ends a starting copy: nothing is ever pulled on top of one.
    if (copy && await this.copyMark.holdsStartingCopy()) return { pulled: 0, more: false };
    let total = 0;
    let more = false;
    let redacted = false;
    let redactedInsideCheckpoint = false;
    /** The newest redaction whose target is inside the checkpoint: a snapshot at or past it will do. */
    let redactionSeq = 0;
    let membershipChanged = false;
    /** Something this phone sent is not on the server any more, and waits to be sent again. */
    let resend = false;
    let base = (await this.checkpoints.checkpointSeq()) ?? 0;
    // A nearby copy or a restamp can differ from the server's. Everyone else reads nothing here.
    // So does a phone holding a teammate's row in another language, whose id the server may hold here.
    const compares = (await this.comparesHere()) || (!!this.nearbyPart && await this.nearbyPart.holdsAny());
    let differs = false;
    const sent = !!(await this.opts.store.meta(this.history.sentKey()));
    let checked = false;
    for (;;) {
      const from = after;
      // The first page starts with the event at the cursor again: gone, or received at another time, the server went back to a backup.
      const again = !checked && from > 0;
      const size = again ? Math.max(2, this.pullPageSize) : this.pullPageSize;
      const answer = await this.opts.transport.pull(this.opts.orgId, this.opts.streamId, again ? from - 1 : from, size);
      if (again) {
        const mark = await this.history.markAt(from);
        if (wentBack(mark, answer.find((e) => e.serverSeq === from))) {
          await this.followServerBack(from, mark);
          // What the server lost waits to be sent again: another sync at once.
          return { pulled: (await this.pullNow(budgetMs)).pulled, more: true };
        }
      }
      checked = true;
      const page = answer.filter((e) => (e.serverSeq ?? 0) > from);
      const last = answer.length < size;
      this.pages += 1;
      // Passages this page has news of past the server's lines are filled in before it is folded, so no list shows them stale.
      // Its rows' calls count as the pull's network time; parsing and writing them is the phone's.
      if (this.fill?.active()) {
        try {
          await this.fill.beforeFold(page);
          this.noteFillDone();
        } catch (err) {
          if (!(err instanceof CutGoneError)) throw err;
          await this.cutGone();
          return { pulled: total, more: true };
        }
      }
      // The guard in `apply` ignores the server's copy of an id already folded, and the fold keeps the old copy, so a row that differs folds again below.
      let nearby: { events: LocalEvent[]; meta: Record<string, string> } | null = null;
      if (compares && page.length > 0) {
        const here = byId(await this.opts.store.getMany(page.map((e) => e.id)));
        differs = page.some((e) => { const l = here.get(e.id); return !!l && !sameEventBytes(l.event, e); }) || differs;
        nearby = (await this.nearbyPart?.pulled(page, here)) ?? null;
        if (nearby?.events.length) differs = true;
      }
      const writes: LocalEvent[] = [];
      let folded = 0;
      /** Each event on this page by id, with its seq: where a redaction on the page finds a target pulled with it. */
      const inPage = new Map<string, number | undefined>(page.map((e) => [e.id, e.serverSeq]));
      for (const event of page) {
        const seq = event.serverSeq;
        if (seq === undefined) continue;
        // Upsert: a pending event of ours whose ack was lost becomes confirmed, and a nearby copy too, losing its `via`.
        writes.push({ event, status: 'confirmed' });
        // A malformed clock on the server cannot be read, and must not stop every phone's pull: the event still folds.
        if (isHlc(event.hlc)) this.clock.receive(event.hlc);
        this.state = this.m.apply(this.state, event);
        folded += 1;
        if (event.type === 'v1.Redacted') {
          redacted = true;
          // The target is not in the local log: it lives inside the checkpoint,
          // which cannot be edited. Only a fresh snapshot removes it. So too
          // when rows the fill brought hold it, or the server's lines of
          // passages not filled in yet do (decisions.md 147).
          // This page is written after the loop: a target on it is in the log too, not in the checkpoint.
          const target = inPage.has(event.payload.eventId)
            ? { seq: inPage.get(event.payload.eventId) }
            : await this.opts.store.get(event.payload.eventId).then((l) => (l ? { seq: l.event.serverSeq } : null));
          const fromServer = this.fill ? Math.max(this.fill.rowsSeq, this.fill.active() ? this.fill.linesSeq : 0) : 0;
          if (!target || (target.seq ?? Infinity) <= fromServer) {
            redactedInsideCheckpoint = true;
            redactionSeq = Math.max(redactionSeq, seq);
          }
        }
        // What this actor may do changed: their membership, or a role's privileges.
        if (((event.type === 'v1.MemberAdded' || event.type === 'v1.MemberRemoved') && event.payload.profileId === this.opts.actorId)
          || event.type === 'v1.RoleDefined' || event.type === 'v1.RoleRetired') {
          membershipChanged = true;
        }
        after = Math.max(after, seq);
        total += 1;
        this.progress.pulled += 1;
      }
      // One page, one transaction: events, cursor and clock. A crash between
      // them cannot leave the cursor ahead of the log.
      if (folded > 0) {
        // Lines catch up before the page is shown: a list never reads a passage ahead of its line.
        this.lines?.touched(this.state as unknown as LanguageState, page);
        await this.lines?.refresh().catch(this.linesFailed);
        this.revision += 1;
      }
      // The last page: this stream now holds everything up to the server's newest (2026-11-24, review item 27), in the
      // same write as the cursor, and a copy lost to an update is no longer missing.
      const caughtUp = last && downloaded !== '1' ? { [this.copyMark.downloadedKey()]: '1', [this.copyMark.copyLostKey()]: '' } : {};
      // What this phone sent since its last pull is on this page or a later one, or the server lost it (LAN-755).
      const lost = sent ? await this.history.lostIn(from, last ? Infinity : after, new Set(page.map((e) => e.id)), (e) => this.madeHere(e)) : [];
      if (lost.length > 0) resend = true;
      await this.commit({
        events: [...writes, ...(nearby?.events ?? []), ...lost],
        cursor: { orgId: this.opts.orgId, streamId: this.opts.streamId, seq: after },
        meta: { ...this.clockMeta(), ...nearby?.meta, ...caughtUp, ...this.history.mark(answer.at(-1)), ...(sent && last ? { [this.history.sentKey()]: '' } : {}) }
      });
      if (last) downloaded = '1';
      this.opts.onPullProgress?.(total);
      // A language kept on disk checkpoints as it goes (decisions.md 143): its checkpoint is the small shared
      // part, and each one moves the passages folded so far onto disk and out of memory, so a pull of the whole
      // log from the start (a reducer bump before the server has a snapshot for it, a redaction waited out)
      // never holds the whole language. Not once a redaction was pulled in this slice: the refold below undoes
      // its target from the log, and a checkpoint before that would prune the target and keep its effects.
      // Nor once a copy here differed: the live state still holds the old copy, and the fast path would save it as confirmed.
      if (this.kept && !redacted && !differs && !this.foldOwed && folded > 0 && after - base >= this.checkpointEvery && !this.opts.deferCheckpoint?.()) {
        await this.checkpoint(after);
        base = after;
      }
      if (last) break;
      if (this.wall() - started >= budgetMs) {
        more = true;
        break;
      }
      await this.opts.yieldBetweenPages?.();
    }
    if (redactedInsideCheckpoint) {
      // Prefer a server snapshot at or past this point over re-pulling the
      // whole log (audit L3). Until one exists the checkpoint stays, the
      // target stays visible for a bounded time, and every pull retries.
      // Past the redaction, not past what this slice pulled: a snapshot taken
      // right after the redaction excludes the target, and the events after
      // it are already here (performance-audit.md item 7).
      await this.commit({ meta: { [this.checkpoints.minSnapshotKey()]: String(redactionSeq), [this.redactionKey()]: JSON.stringify({ seq: redactionSeq, since: this.wall() }) } });
      if (await this.resolvePendingRedaction()) {
        const rest = await this.pullNow(budgetMs);
        return { pulled: total + rest.pulled, more: rest.more || resend };
      }
      await this.refold('redaction');
      return { pulled: total, more: more || resend };
    }
    // A redaction may target an event already folded; only a refold undoes it.
    if (redacted) await this.refold('redaction');
    else if (differs || this.foldOwed) await this.refold('other');
    // Still catching up: a language held whole in memory skips the checkpoint
    // (it serializes the whole state) and takes one when the tail is reached;
    // nothing is pruned before it, so a crash mid-catch-up only costs a longer
    // fold on launch. A language kept on disk checkpointed as it went (above).
    if (!more && after - base >= this.checkpointEvery && !this.opts.deferCheckpoint?.()) await this.checkpoint(after);
    // Our membership changed on the server: work refused for membership
    // reasons may be acceptable now. Queue it; the next push decides. The
    // app passes the news on to its language clients.
    if (membershipChanged) {
      await this.retryNow(['NOT_MEMBER', 'NOT_ALLOWED'], 'membership');
      this.opts.onMembershipChanged?.();
    }
    return { pulled: total, more: more || resend };
  }

  /** An event this phone can send: this person's, from any device of theirs, or one somebody else made on this phone. */
  private madeHere(e: AnyEvent): boolean {
    return e.actorId === this.opts.actorId || e.deviceId === this.opts.deviceId;
  }

  /**
   * The database was put back to a backup (LAN-755). Go back to the last event both hold, so the events that took the
   * lost ones' numbers are pulled, and queue this person's lost events again, and those anyone else made on this phone
   * for when they sign in. An event of ours the server does hold is answered as a duplicate. What a teammate made stays
   * here as it is: their own phone sends it again.
   *
   * Nothing leaves the screen when the checkpoint is from before that point. One from after it holds lost events that
   * are no longer in the log, and so does a fill's: it is dropped, as another reducer's is, and the language comes
   * again from the server, with the log of this phone on top.
   */
  private async followServerBack(cursor: number, mark: number | null): Promise<void> {
    const { orgId, streamId, store } = this.opts;
    const shared = await this.history.lastShared(cursor, mark);
    const seq = shared?.serverSeq ?? 0;
    const again = await this.history.lostIn(seq, Infinity, new Set(), (e) => this.madeHere(e));
    const keeps = seq > 0 && ((await this.checkpoints.checkpointSeq()) ?? 0) <= seq
      && (this.fill?.rowsSeq ?? 0) <= seq && (!this.fill?.active() || this.fill.linesSeq <= seq);
    this.opts.diag?.expected('server went back', keeps ? 'kept' : 'downloaded again', undefined, this.stream());
    const meta: Record<string, string> = { [this.history.key()]: '', ...this.history.mark(shared) };
    // A redaction the server lost is waited for no more.
    if (Number((await store.meta(this.checkpoints.minSnapshotKey())) ?? 0) > seq) Object.assign(meta, { [this.checkpoints.minSnapshotKey()]: '', [this.redactionKey()]: '' });
    if (this.nearbyPart) {
      // The Worker's word on rows of the lost numbers, and the rows kept for it, are about events that are not there.
      const claimed = this.nearbyKey('nearbyClaimed');
      if (Number((await store.meta(claimed)) ?? 0) > seq) meta[claimed] = String(seq);
      await this.commit({ dropAttests: { orgId, streamId, upToSeq: Number.MAX_SAFE_INTEGER } });
    }
    // Pieces of a snapshot cut short: another one can come with the same number.
    await this.pieces.dropChunks();
    await this.commit({ events: again, meta, ...(keeps ? { cursor: { orgId, streamId, seq } } : {}), ...(this.nearbyPart ? { prune: { orgId, streamId, uptoSeq: 0 } } : {}) });
    if (keeps) return;
    await this.dropStaleCheckpoint();
    await this.refold('other');
  }

  /** How long a redacted-inside-checkpoint device waits for a snapshot before re-pulling the whole log. */
  static readonly REDACTION_SNAPSHOT_WAIT_MS = 30 * 60 * 1000;

  /**
   * A redaction targeted something inside our checkpoint. Try to replace the
   * checkpoint with a server snapshot that already excludes it. Returns true
   * when state was rebuilt and the caller should pull again from the new
   * cursor. After the wait window, fall back to dropping the checkpoint and
   * re-pulling everything, which is always correct, only expensive.
   */
  private async resolvePendingRedaction(): Promise<boolean> {
    const raw = await this.opts.store.meta(this.redactionKey());
    if (!raw) return false;
    const { seq, since } = JSON.parse(raw) as { seq: number; since: number };
    // adoptServerSnapshot fetches in persisted pieces and refuses anything
    // older than snapshotMinSeq, which pull() set to the redaction's seq.
    let adopted = 0;
    try {
      adopted = await this.adoptServerSnapshot('redaction');
    } catch (err) {
      if (!(err instanceof OfflineError)) throw err;
    }
    if (adopted >= seq && adopted > 0) {
      await this.commit({ meta: { [this.redactionKey()]: '' } });
      return true;
    }
    if (this.wall() - since < SyncClient.REDACTION_SNAPSHOT_WAIT_MS) return false;
    await this.commit({
      meta: { [this.redactionKey()]: '', [this.checkpoints.snapshotKey()]: '', [this.checkpoints.snapshotSeqKey()]: '' },
      cursor: { orgId: this.opts.orgId, streamId: this.opts.streamId, seq: 0 },
      // What was kept on disk came from the checkpoint dropped here, and so did every line.
      ...(this.kept ? { kept: { ...this.stream(), clear: true } } : {}),
      ...(this.lines ? { meta: { [this.redactionKey()]: '', [this.checkpoints.snapshotKey()]: '', [this.checkpoints.snapshotSeqKey()]: '', [this.lines.owedKey()]: '' } } : {})
    });
    await this.refold('redaction');
    return true;
  }

  /**
   * Push then pull. Everything stays queued unless the server accepted it, so
   * each outcome is reported rather than guessed at by the caller:
   *
   * - `offline`: the request never reached the server. Only this means the
   *   device is offline.
   * - `refused`: the server answered and refused this actor (not a member
   *   who may read the stream). The device is online; more syncing will not help until
   *   membership or the session changes.
   * - `tooOld`: the server no longer accepts this client's protocol version.
   *
   * A sign-in that could not be renewed (`UnrenewedError`) is offline here
   * too; only its `sync` record says `unrenewed`.
   *
   * One runs at a time (`exclusive`). Asked for while one runs, a sync
   * starts after it, so it sends what was written before it was asked for.
   */
  sync(): Promise<SyncResult> {
    this.nextSync ??= this.exclusive(() => {
      this.nextSync = null;
      return this.syncNow();
    });
    return this.nextSync;
  }

  private async syncNow(): Promise<SyncResult> {
    const started = this.elapsed();
    this.restartRun();
    if (this.records.opening) this.records.opening.syncs += 1;
    let result: SyncResult;
    let unrenewed = false;
    let refusedIn: SyncPhase | undefined;
    try {
      const { accepted, rejected, more: morePush } = await this.inPhase('push', () => this.pushNow());
      // Push, deliver teammates' signed work, pull (docs/nearby-sync-plan.md section 6).
      const moreNear = !this.opts.deliverOnly && this.nearbyPart ? await this.inPhase('deliver', () => this.nearbyPart!.deliver()) : false;
      const { pulled, more: morePull } = await this.inPhase('pull', () => this.pullNow(this.pullBudgetMs));
      // Up to date: passages a screen or this phone's own work asked for are filled in now (decisions.md 147); the rest by `fillSome`.
      if (!morePull && this.fill?.active() && this.kept?.wantedUnits().length) {
        if ((await this.inPhase('fill', () => this.fillOrStartOver(() => this.fill!.fillWanted()))).length > 0) await this.afterFill();
      }
      if (!this.opts.deliverOnly) await this.inPhase('pull', () => this.afterPull(morePull));
      result = { ...IDLE, pushed: accepted, rejected, pulled, more: morePush || !!moreNear || morePull, filling: !!this.fill?.active() };
    } catch (err) {
      unrenewed = err instanceof UnrenewedError;
      if (err instanceof OfflineError) result = { ...IDLE, offline: true };
      else if (err instanceof ClientTooOldError) result = { ...IDLE, tooOld: true };
      else if (err instanceof NotAuthorizedError) {
        result = { ...IDLE, refused: err.message };
        refusedIn = this.failedIn.get(err);
      } else {
        await this.records.recordSync(started, this.soFar(), 'error', this.failureOf(err, 'push'));
        throw err;
      }
    }
    const outcome: SyncOutcome = result.offline ? (unrenewed ? 'unrenewed' : 'offline') : result.tooOld ? 'too_old' : result.refused !== null ? 'refused' : 'ok';
    // A sync that stopped part-way says what it moved before it stopped; the caller is told nothing moved, as before.
    await this.records.recordSync(started, outcome === 'ok' ? result : this.soFar(), outcome, refusedIn ? { phase: refusedIn } : {});
    await this.records.recordOpen(result);
    return result;
  }

  /** Count a run's network time, pages and work from here (a `sync()`, or a fill step between them). */
  private restartRun(): void {
    this.pages = 0;
    this.calls.restart();
    this.refusals = {};
    this.progress = { pushed: 0, rejected: 0, pulled: 0, refusedAgain: 0 };
  }

  /** What the run moved so far, as a result for its record. */
  private soFar(): SyncResult {
    const { pushed, rejected, pulled } = this.progress;
    return { ...IDLE, pushed, rejected, pulled };
  }

  /** A failure's tags for its `sync` record: its class, where it happened (the innermost step that said), and its code. */
  private failureOf(err: unknown, phase: SyncPhase): { error: string; phase: SyncPhase; code?: string } {
    const code = diagCodeOf(err);
    return {
      error: errorName(err),
      phase: (typeof err === 'object' && err !== null ? this.failedIn.get(err) : undefined) ?? phase,
      ...(code ? { code } : {})
    };
  }

  /**
   * A step outside `sync()` failed (a fill slice, a passage's fill or a checkpoint a screen asked for), and its
   * caller carries on or shows only a status line: a `sync` record, through the same hourly throttle, so a step that
   * fails every time shows. Offline is no news. `net`: the step restarted the run's clock, so its network ms are its own.
   */
  private async recordStepFailure(started: number, err: unknown, phase: SyncPhase, net = false): Promise<void> {
    if (err instanceof OfflineError || err instanceof CutGoneError) return;
    const outcome: SyncOutcome = err instanceof NotAuthorizedError ? 'refused' : err instanceof ClientTooOldError ? 'too_old' : 'error';
    const failure = outcome === 'error' ? this.failureOf(err, phase) : { phase: this.failureOf(err, phase).phase };
    await this.records.recordSync(started, net ? this.soFar() : IDLE, outcome, failure, { net });
  }

  /** Push, pull, then attest and sweep (docs/nearby-sync-plan.md section 6); the sweep and what it settles wait until nothing more is to pull. */
  private async afterPull(morePull: boolean): Promise<void> {
    await this.nearbyPart?.afterSync(morePull);
  }

  /**
   * Fill in passages' rows for a while, once a sync has read the language up
   * to date (decisions.md 147): what a screen or this phone's own work asked
   * for, then `fillFirst` (the person's offline scope), then the rest. A
   * session calls it between syncs while `filling`, so audio transfers,
   * which wait while a sync pulls, share the link with it.
   */
  fillSome(budgetMs: number = this.fillBudgetMs): Promise<{ filled: number; filling: boolean; offline: boolean }> {
    return this.exclusive(async () => {
      if (!this.fill?.active() || !this.loaded) return { filled: 0, filling: false, offline: false };
      const started = this.elapsed();
      this.restartRun();
      try {
        const filled = await this.inPhase('fill', () => this.fillOrStartOver(() => this.fill!.step(budgetMs, this.opts.fillFirst, this.elapsed)));
        if (filled.length > 0) await this.afterFill();
        return { filled: filled.length, filling: this.fill.active(), offline: false };
      } catch (err) {
        if (err instanceof OfflineError) return { filled: 0, filling: this.fill.active(), offline: true };
        // The session shows only a status line: the record says what failed, and where.
        await this.recordStepFailure(started, err, 'fill', true);
        throw err;
      }
    });
  }

  // ---- a starting copy (docs/nearby-sync-plan.md 14.1, 4 and 6) ------------------------
  // A newcomer with no server takes a teammate's checkpoint as its own, with the cursor at 0
  // and a marker, until the server's first download replaces it. Everyone else gets state only
  // from the server: a phone with anything from it refuses one, but for someone being let in on a
  // phone that held this team's data before (`adoptAsNewcomer`).

  /** Does this stream hold a teammate's starting copy, not yet replaced by the server's? */
  holdsCopy(): Promise<boolean> {
    return this.copyMark.holdsStartingCopy();
  }

  /**
   * Take a teammate's starting copy as this stream's checkpoint, in one commit with the cursor at
   * 0, the marker, and `nearbyClaimed` at the copy's seq so claims resume above it. A language kept
   * on disk takes its lines and a fill of the passages whose rows follow (`fillFromCopy`). Throws
   * for a phone with anything from the server, and for a copy of the other kind.
   *
   * `over` is the join's alone (`adoptAsNewcomer`, nearbyCopy.ts): it says what of the server's data here stays, and the
   * copy takes the place of the rest in the same commit. Unsent work is never touched.
   */
  adoptStartingCopy(copy: StartingCopy, over?: (here: CopyHere) => CopyOver | 'kept'): Promise<'taken' | 'kept'> {
    return this.exclusive(async () => {
      const { orgId, streamId, store } = this.opts;
      if (typeof copy.state !== 'object' || copy.state === null || !Number.isSafeInteger(copy.serverSeq) || copy.serverSeq < 0 || !copy.kept !== !this.fill) {
        throw new CopyNotKept('not a starting copy this stream can take');
      }
      const held = await this.copyMark.holdsStartingCopy();
      const cursor = await store.cursor(orgId, streamId);
      const checkpoint = await this.checkpoints.checkpointSeq();
      let way: CopyOver | undefined;
      if (over && !held) {
        const said = over({ cursor, checkpoint: checkpoint ?? 0, whole: !this.fill?.active() && await this.copyMark.downloadedHere() });
        if (said === 'kept') return said;
        way = said;
      } else if (!over && (cursor !== 0 || (!held && checkpoint !== null))) {
        throw new CopyNotKept('only a phone with nothing from the server takes a starting copy');
      }
      const state = copy.state as LanguageState;
      state.appliedEventIds ??= {};
      const snap: Snapshot = { orgId, streamId, reducerVersion: this.m.version, serverSeq: copy.serverSeq, state };
      const claimed = this.nearbyKey('nearbyClaimed');
      let meta: Record<string, string> = {
        ...this.checkpoints.snapshotMeta(snap).meta, [this.copyMark.copyKey()]: String(copy.serverSeq),
        [claimed]: String(Math.max(way?.claimed === null ? 0 : Number((await store.meta(claimed)) ?? 0) || 0, way?.claimed ?? 0, copy.serverSeq)),
        // Not the server's: the first download that replaces it starts from 0 (review item 27). A copy lost is found again (item 26).
        [this.copyMark.downloadedKey()]: '0', [this.copyMark.copyLostKey()]: '',
        // A redaction waiting for a snapshot past it waits for one of the data that goes.
        ...(way ? { [this.redactionKey()]: '' } : {})
      };
      let kept: WriteBatch['kept'];
      if (copy.kept && this.lines && this.fill) {
        const lines = copy.kept.lines as unknown as PassageLine[];
        meta = { ...meta, ...this.lines.adopt(state), ...this.fill.begin({ serverSeq: copy.serverSeq, units: copy.kept.units, lines: { seq: copy.serverSeq, lines } }, this.elapsed()) };
        kept = { ...this.stream(), clear: true, upsert: lines.map(lineRow) };
      }
      await this.pieces.dropChunks();
      await this.commit({ meta, cursor: { orgId, streamId, seq: 0 }, ...(kept ? { kept } : {}), ...(way ? { prune: { ...this.stream(), uptoSeq: way.upto } } : {}) });
      // A download of the server's cut that was under way here is not the copy's fill.
      if (way) this.fill?.forget();
      this.copyMark.heldCopy(true);
      await this.refold('snapshot');
      return 'taken';
    });
  }

  /**
   * Fill a starting copy's passages from a teammate's link, until done. A link that drops throws
   * `OfflineError`, and what came stays; the next call goes on. Nothing for a stream with no copy.
   */
  fillFromCopy(rows: FillRows): Promise<{ filled: number; filling: boolean }> {
    return this.exclusive(async () => {
      const fill = this.fill;
      if (!fill || !this.loaded || !(await this.copyMark.holdsStartingCopy())) return { filled: 0, filling: false };
      let filled = 0;
      fill.rowsFrom(rows);
      try {
        while (fill.active()) {
          const done = await this.fillOrStartOver(() => fill.step(Infinity, this.opts.fillFirst, this.elapsed));
          if (done.length === 0) break;
          filled += done.length;
          await this.afterFill();
        }
      } finally {
        if (this.copyMark.held) fill.rowsFrom(this.copyMark.noCopyRows);
      }
      return { filled, filling: fill.active() };
    });
  }

  /**
   * What a starting copy of this stream carries, for a sender: a language kept on disk gives its
   * checkpoint, which holds only confirmed work, its lines, and the passages it has rows for; any
   * other stream its confirmed fold. A language kept on disk with none yet, because it is younger
   * than `checkpointEvery` and the server had no snapshot, takes one now. Null when it has none
   * to give: a fill still running, or nothing from the server.
   */
  startingCopy(): Promise<StartingCopy | null> {
    return this.exclusive(async () => {
      const { store, orgId, streamId } = this.opts;
      // A stream not yet downloaded to the server's newest (a first download cut short, or a checkpoint another reducer
      // dropped) gives no copy, which would be part of it (2026-11-24, review item 27). A whole copy held here goes on.
      if (!(await this.copyMark.holdsStartingCopy()) && !(await this.copyMark.downloadedHere())) return null;
      let base = await this.checkpoints.localSnapshot();
      if (this.kept) {
        if (this.fill?.active()) return null;
        if (!base && !(await this.copyMark.holdsStartingCopy())) {
          const cursor = await store.cursor(orgId, streamId);
          if (cursor > 0) {
            await this.checkpoint(cursor);
            base = await this.checkpoints.localSnapshot();
          }
        }
        if (!base) return null;
        const lines = (await store.keptAll(orgId, streamId, LINE)).map((r) => JSON.parse(r.json) as { unitId: string });
        const units = (await store.keptUnits(orgId, streamId, PART_KINDS)).filter((u) => u !== '').map((unitId) => ({ unitId, rows: 1 }));
        return { serverSeq: base.serverSeq, state: base.state, kept: { lines, units: [...units, { unitId: '', rows: 1 }] } };
      }
      const { state } = await this.foldLog(base ? (base.state as unknown as S) : this.m.empty(), { ...(base ? { after: base.serverSeq } : {}), confirmedOnly: true });
      this.m.compact(state);
      return { serverSeq: Math.max(base?.serverSeq ?? 0, await store.cursor(orgId, streamId)), state };
    });
  }

  /**
   * The links to library items a language kept on disk holds in its passages' rows, which its
   * checkpoint no longer carries (decisions.md 143), for the documents a starting copy names
   * (`docsThisLanguageUses`). Empty for any other stream.
   */
  async keptPassageLinks(): Promise<LanguageState['passageLinks']> {
    const part = PART_OF_KIND.get('passageLinks');
    if (!this.kept || !part) return {};
    const out = { passageLinks: {} } as LanguageState;
    for (const row of await this.opts.store.keptAll(this.opts.orgId, this.opts.streamId, part.kind)) putEntry(out, part, row.id, JSON.parse(row.json));
    return out.passageLinks;
  }

  /** One passage's rows for a starting copy, in (kind, id) order, file verdicts under `''`; null for a passage not filled in here. */
  async startingCopyRows(unitId: string): Promise<KeptRecord[] | null> {
    const { store, orgId, streamId } = this.opts;
    if (!this.kept || !this.isFilled(unitId)) return null;
    const rows = unitId === '' ? await store.keptAll(orgId, streamId, FILE) : await store.keptByUnit(orgId, streamId, PART_KINDS, [unitId]);
    return rows.map((r) => (unitId === '' ? { ...r, unitId: '' } : r)).sort((a, b) => (a.kind !== b.kind ? (a.kind < b.kind ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /**
   * As `startingCopyRows`, with the seq of the checkpoint those rows belong to, read together in
   * the stream's turn (2026-11-24, review item 4): a newcomer resumes a fill only from a teammate
   * whose checkpoint is the one its copy came from. Null as there, and with no checkpoint.
   */
  startingCopyRowsAt(unitId: string): Promise<{ serverSeq: number; rows: KeptRecord[] } | null> {
    return this.exclusive(async () => {
      const serverSeq = await this.checkpoints.checkpointSeq();
      if (serverSeq === null) return null;
      const rows = await this.startingCopyRows(unitId);
      return rows ? { serverSeq, rows } : null;
    });
  }

  /**
   * Whether `startingCopy` would give a copy now, without building one, for Let someone in before
   * it shows the code (2026-11-24, review item 5): `filling`, the passages' rows still coming, with
   * how far; `downloading`, not yet downloaded to the server's newest (`downloadedKey`); `nothing`,
   * nothing from the server at all. Only the internet ends either, so the screen says so.
   */
  async canGiveCopy(): Promise<CopyReadiness> {
    const held = await this.copyMark.holdsStartingCopy();
    if (this.fill?.active()) return { ok: false, why: 'filling', fill: this.fill.progress() };
    if (held) return { ok: true };
    if (await this.copyMark.downloadedHere()) return { ok: true };
    return { ok: false, why: (await this.opts.store.cursor(this.opts.orgId, this.opts.streamId)) > 0 ? 'downloading' : 'nothing' };
  }

  /**
   * What a person let in offline still needs of a teammate's starting copy for this stream
   * (2026-11-24, review items 6 and 26), or null: `filling`, a copy held whose passages' rows are
   * still to come; `lost`, a copy another reducer could not read was dropped (`copyLostKey`) and
   * nothing came since; `missing`, nothing here at all, from a teammate or the server. A stream
   * with anything from the server needs none: a phone with that refuses a copy.
   */
  async copyNeed(): Promise<CopyNeed> {
    if (await this.copyMark.holdsStartingCopy()) return this.fill?.active() ? 'filling' : null;
    if ((await this.opts.store.cursor(this.opts.orgId, this.opts.streamId)) > 0 || (await this.checkpoints.checkpointSeq()) !== null) return null;
    return (await this.opts.store.meta(this.copyMark.copyLostKey())) === '1' ? 'lost' : 'missing';
  }

  /**
   * Drop a starting copy held here, its passages' rows and its lines with it, so a whole copy from
   * another teammate takes its place (2026-11-24, review item 4): the fill resumes only from a
   * teammate whose checkpoint is the one the copy came from. The log stays, unsent work and all, as
   * when another reducer drops a checkpoint. Throws on a stream that holds no copy.
   */
  dropStartingCopy(): Promise<void> {
    return this.exclusive(async () => {
      if (!(await this.copyMark.holdsStartingCopy())) throw new Error('only a starting copy is dropped for another');
      this.fillRunning = false;
      await this.dropStaleCheckpoint();
      await this.refold('other');
    });
  }

  /**
   * The organization stream has no snapshot, so a starting copy of it is replaced by a pull from 0
   * into a client aside on a `MemoryStore`, as reports.ts does, written here in one commit: a poor
   * link that drops part-way leaves the person the organization they had.
   */
  private async replaceCopyByPull(): Promise<number> {
    const { orgId, streamId, actorId, deviceId, transport, now, newId } = this.opts;
    const aside = new SyncClient<S>({ orgId, streamId, actorId, deviceId, transport, store: new MemoryStore(), materializer: this.m, checkpointEvery: Number.MAX_SAFE_INTEGER, ...(now ? { now } : {}), ...(newId ? { newId } : {}) });
    await aside.load();
    await aside.pull();
    const seq = await aside.opts.store.cursor(orgId, streamId);
    const state = aside.getState();
    this.m.compact(state);
    const snap = { orgId, streamId, reducerVersion: this.m.version, serverSeq: seq, state } as unknown as Snapshot;
    // Pulled aside to the server's newest: this stream is downloaded in the same write (2026-11-24, review item 27).
    await this.commit({
      meta: { ...this.checkpoints.snapshotMeta(snap).meta, ...(await this.copyMark.copyGone(seq)), [this.copyMark.downloadedKey()]: '1', [this.copyMark.copyLostKey()]: '' },
      cursor: { orgId, streamId, seq }, prune: { orgId, streamId, uptoSeq: seq }
    });
    this.copyMark.heldCopy(false);
    await this.refold('snapshot');
    return seq;
  }

  private stream(): { orgId: string; streamId: string } {
    return { orgId: this.opts.orgId, streamId: this.opts.streamId };
  }

  /** The local log as the sync status screen shows it. */
  async inspect(): Promise<SyncInspection> {
    const { orgId, streamId } = this.opts;
    // Read before the rows: when it is 0, every write queued before this call is in them.
    const saving = this.writer.size;
    const [pending, rejected, nearby, total, cursor, checkpointSeq] = await Promise.all([
      this.opts.store.pending(orgId, streamId),
      this.opts.store.rejected(orgId, streamId),
      this.opts.store.nearbyCount(orgId, streamId),
      this.opts.store.count(orgId, streamId),
      this.opts.store.cursor(orgId, streamId),
      this.checkpoints.checkpointSeq()
    ]);
    return { pending, rejected, nearby, total, cursor, checkpointSeq, saving };
  }

  /**
   * This session's own unsent events: what it can still deliver. Another
   * person's queued events on a shared phone are theirs to send (push skips
   * them), so they are never "waiting to send" here and never hold up this
   * person's sign-out (decisions.md 11, 12).
   */
  async pendingCount(): Promise<number> {
    return this.opts.store.pendingCountBy(this.opts.orgId, this.opts.streamId, this.opts.actorId);
  }

  /**
   * The same events themselves: what the person's waiting work is made of (waitingWork.ts).
   * Asked after every change, so each is read from the log and parsed once and then kept by its
   * id while it waits: someone weeks offline has thousands, and each recording read them all.
   */
  async ownPending(): Promise<AnyEvent[]> {
    const { store, orgId, streamId, actorId } = this.opts;
    const ids = await store.pendingIdsBy(orgId, streamId, actorId);
    const unread = ids.filter((id) => !this.ownUnsent.has(id));
    const read = new Map(unread.length ? (await store.getMany(unread)).map((l) => [l.event.id, l.event]) : []);
    const now = new Map<string, AnyEvent>();
    for (const id of ids) {
      const event = this.ownUnsent.get(id) ?? read.get(id);
      if (event) now.set(id, event);
    }
    this.ownUnsent = now;
    return [...now.values()];
  }
  private ownUnsent: ReadonlyMap<string, AnyEvent> = new Map();

  /** Events of this stream the server refused, kept in the log (invariant 1): what the person must be told about. */
  async refusedCount(): Promise<number> {
    const { store, orgId, streamId } = this.opts;
    return store.rejectedCount ? store.rejectedCount(orgId, streamId) : (await store.rejected(orgId, streamId)).length;
  }

  // ---- nearby sync ---------------------------------------------------------
  // A nearby phone is not a server (docs/nearby-sync-plan.md 5.1). The work is in
  // `nearbyClient.ts`, behind `@langquest-next/sync/nearby`, which only the Android app
  // passes in (`nearby`), so the web app does not carry it. These hand on to it.

  /** The key of one of nearby's device meta rows for this stream, and one signer when given. */
  private nearbyKey(what: string, signer?: string): string {
    return nearbyKey(this.opts.orgId, this.opts.streamId, what, signer);
  }

  private get near(): NearbyPart {
    if (!this.nearbyPart) throw new Error('this client was made without nearby sharing (the nearby option)');
    return this.nearbyPart;
  }

  signUnsigned(signer: NearbySigner): Promise<NearbySigned> { return this.near.signUnsigned(signer); }
  /** Who this phone carries signed work of here, for a starting copy's names (review item 12); none on a client without nearby sharing. */
  async nearbyAuthors(): Promise<ReadonlySet<string>> { return this.nearbyPart ? this.nearbyPart.nearbyAuthors() : new Set(); }
  nearbyHave(): Promise<{ cursor: number; claimedSeq: number; vector: NearbyVector }> { return this.near.nearbyHave(); }
  nearbyUncounted(them: NearbyVector): Promise<{ key: string; n: number }[]> { return this.near.nearbyUncounted(them); }
  nearbyBatchPage(key: string, n: number): Promise<NearbyBatchPage | null> { return this.near.nearbyBatchPage(key, n); }
  nearbyNextClaims(them: { cursor: number; claimedSeq: number }): Promise<{ page: NearbyClaimsPage; throughSeq: number } | null> { return this.near.nearbyNextClaims(them); }
  nearbyHoldsLess(them: { cursor: number; claimedSeq: number }): Promise<boolean> { return this.near.nearbyHoldsLess(them); }
  get nearbyFarAhead(): readonly { actorId: string; hlc: string }[] { return this.near.nearbyFarAhead; }
  startNearbyBudget(): Promise<void> { return this.near.startNearbyBudget(); }
  receiveNearby(page: NearbyPage, intake: NearbyIntake): Promise<NearbyReceipt> { return this.near.receiveNearby(page, intake); }
  retryNearby(gate: NearbyGate): Promise<number> { return this.near.retryNearby(gate); }
  nearbyDoorAgain(gate: NearbyGate): Promise<number> { return this.near.nearbyDoorAgain(gate); }
  nearbyApplyRevoked(list: RevocationList): Promise<number> { return this.near.nearbyApplyRevoked(list); }
  nearbyMeta(key: string): Promise<string | null> { return this.near.nearbyMeta(key); }
  writeNearbyMeta(rows: Record<string, string>): Promise<void> { return this.near.writeNearbyMeta(rows); }
  get nearbyWallNow(): number { return this.near.nearbyWallNow; }
  get nearbyHelloNow(): number { return this.near.nearbyHelloNow; }

  /** What nearby sharing reaches of this client (`NearbyPort`), and nothing else. */
  private nearbyPort(): NearbyPort {
    const { store, transport, orgId, streamId, actorId, deviceId, diag } = this.opts;
    return {
      store, transport, orgId, streamId, actorId, deviceId, diag,
      version: this.m.version,
      keptOnDisk: !!this.kept,
      loaded: () => this.loaded,
      exclusive: (work) => this.exclusive(work),
      commit: (batch) => this.commit(batch),
      refold: (reason = 'other') => this.refold(reason),
      lang: () => this.state as unknown as LanguageState,
      apply: (e) => { this.state = this.m.apply(this.state, e); },
      foldedNow: async (events) => {
        // Lines catch up before the page is shown: a list never reads a passage ahead of its line.
        this.lines?.touched(this.state as unknown as LanguageState, events);
        await this.lines?.refresh().catch(this.linesFailed);
        this.revision += 1;
      },
      touched: (events) => this.lines?.touched(this.state as unknown as LanguageState, events),
      lastStamp: () => this.clock.last(),
      receiveClock: (hlc) => this.clock.receive(hlc),
      wall: () => this.wall(),
      clockMeta: () => this.clockMeta(),
      compareFromNow: () => { this.pullCompares = true; },
      key: (what, signer) => this.nearbyKey(what, signer),
      checkpointSeq: () => this.checkpoints.checkpointSeq(),
      pushNow: () => this.pushNow()
    };
  }
}

/** How many of these events, from the first, one append call sends: all that PUSH_BATCH_BYTES holds, and at least one. */
function fitting(batch: readonly LocalEvent[]): number {
  let bytes = 0;
  for (let i = 0; i < batch.length; i++) {
    bytes += JSON.stringify(batch[i]!.event).length;
    if (bytes > PUSH_BATCH_BYTES) return Math.max(1, i);
  }
  return batch.length;
}
