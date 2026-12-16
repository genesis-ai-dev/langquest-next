import { applyLanguageEvent, emptyLanguageState, foldLanguage, REDUCER_VERSION, type AnyEvent, type HlcClock, type LanguageState, type PassageLines } from '@langquest-next/core';
import type { Diagnostics } from './diagnostics';
import type { NearbyMaker } from './nearbyClient';
import type { EventStore, Transport } from './types';

/**
 * How a stream's events become state. The language materializer is the
 * default; the organization stream (core `org.ts`) supplies its own.
 * Everything else in the client (log, outbox, cursor, checkpoints,
 * snapshots) is the same for both, which is the point: one sync path, two
 * folds.
 */
export interface Materializer<S> {
  empty(): S;
  apply(state: S, event: AnyEvent): S;
  fold(events: Iterable<AnyEvent>, initial: S): S;
  /** Drop bookkeeping a checkpoint no longer needs (applied ids). */
  compact(state: S): void;
  /** Snapshots are tagged with this; a mismatch means fold the log instead. */
  version: number;
}

/** The default: a language's work (core `reducer.ts`). */
export const LANGUAGE_MATERIALIZER: Materializer<LanguageState> = {
  empty: emptyLanguageState,
  apply: applyLanguageEvent,
  fold: foldLanguage,
  compact: (s) => {
    s.appliedEventIds = {};
  },
  version: REDUCER_VERSION
};

/** What screens subscribe to: the fold, its revision, and how many local writes are not yet on disk. */
export interface PublishedState<S = LanguageState> {
  state: S;
  revision: number;
  saving: number;
  /** Each passage's line, for a language kept on disk (`passageLines`). */
  lines?: PassageLines;
  /** Passages filled in of those the server has rows for, while a fill runs (decisions.md 147). */
  fill?: { filled: number; total: number } | null;
}

/** What one `sync()` attempt did, and why it did nothing when it did nothing. */
export interface SyncResult {
  pushed: number;
  rejected: number;
  pulled: number;
  /** The server refuses this client's protocol version. */
  tooOld: boolean;
  /** The server could not be reached at all. */
  offline: boolean;
  /** The server was reached and refused this actor; its reason, else null. */
  refused: string | null;
  /** The run stopped at a push or pull budget with work left; run again soon. */
  more: boolean;
  /**
   * Passages' rows are still to fill in from the server (decisions.md 147):
   * the language is up to date and every line exact, and the next sync
   * fills in more. Run again soon while online.
   */
  filling: boolean;
}

export interface SyncClientOptions<S = LanguageState> {
  /** Defaults to the language reducer. */
  materializer?: Materializer<S>;
  orgId: string;
  /** The stream: `ORG_STREAM`, a language id, or a profile id under `PERSON_ORG`. */
  streamId: string;
  actorId: string;
  deviceId: string;
  store: EventStore;
  transport: Transport;
  /** Supply a clock for tests; otherwise one is seeded from the store. */
  clock?: HlcClock;
  now?: () => number;
  newId?: () => string;
  pullPageSize?: number;
  /** Pending events per append call, at most: no more than PUSH_BATCH_BYTES of them. Small so a weak link makes progress. */
  pushBatchSize?: number;
  /** Push batches per `sync()` before turning to pull, so an offline backlog cannot starve incoming work. */
  pushBatchesPerRun?: number;
  /** Wall time one `sync()` may spend pulling before it yields with `more: true`. */
  pullBudgetMs?: number;
  /** Confirmed events since the last local checkpoint before taking a new one. */
  checkpointEvery?: number;
  /** Local events folded at once when the log is read back (`foldLog`); small in tests, so a fold spans many pages. */
  logPageSize?: number;
  /**
   * Called between pull pages so a long catch-up shares the thread with
   * the screen (mobile passes a macrotask yield). Nothing is folded while it
   * waits; what is already folded is already in state.
   */
  yieldBetweenPages?: () => Promise<void>;
  /** A checkpoint clones the whole state; skip it while this is true (recording) and take it on a later pull. */
  deferCheckpoint?: () => boolean;
  /** Progress per pulled page: events so far this pull. */
  onPullProgress?: (pulled: number) => void;
  /**
   * Field diagnostics (docs/diagnostics.md): timings of load, snapshot and
   * sync, split into waiting on the network and working on the phone.
   */
  diag?: Diagnostics;
  /**
   * How long one call to the server may go without an answer before the sync
   * stops waiting, as offline, and counts it on the `expected` tally
   * (`withRequestLimit`). REQUEST_LIMIT_MS when left out; short in tests.
   */
  requestLimitMs?: number;
  /** When anything last came from the server (ms): a call waits on past its limit while a long answer is coming. */
  heardAt?: () => number;
  /**
   * Nearby sharing, from `nearbyClient(platform)` in `@langquest-next/sync/nearby`: only the
   * Android app passes it, so the web app does not carry that code. Without it the client
   * takes no teammate's page, and a sync neither attests nor sweeps.
   */
  nearby?: NearbyMaker;
  /**
   * Push only, for a person who handed a shared phone on (`deliverQueued`,
   * decisions.md 60): the client never folds, writes projections or
   * re-stamps clocks, because the phone's own client owns those. An event
   * refused for its clock stays queued for the person's own next session.
   */
  deliverOnly?: boolean;
  /**
   * This actor's membership changed in what was just pulled (only the
   * organization stream holds memberships). The app re-queues work its
   * language clients had refused for membership, which may pass now.
   */
  onMembershipChanged?: () => void;
  /**
   * A language stream only: keep its recordings and file verdicts on the
   * phone rather than in memory, and hold in memory only the passages
   * `loadUnits` asks for (decisions.md 143).
   */
  keepOnDisk?: boolean;
  /** Events of this device's that the server just accepted: the device's own record of what went up (sentLog.ts). */
  onSent?: (events: readonly AnyEvent[]) => void;
  /**
   * A name for this launch, given in development only. A language kept on
   * disk (`keepOnDisk`) keeps a line per passage, and opens on those kept
   * under this code's `LINES_VERSION` and settings; given a launch, only on
   * those the same launch kept, so code being changed is seen at once.
   */
  build?: string;
  /**
   * The passages to fill in first after those a screen or this phone's own
   * work asked for: the person's offline scope (decision 61). Read at each
   * fill step.
   */
  fillFirst?: () => Iterable<string>;
  /** Wall time one `sync()` may spend filling in passages' rows once the language is up to date. */
  fillBudgetMs?: number;
  /** A first download fills a language of at most this many rows in at once (`FILL_AT_ONCE_ROWS`); a test sets 0 to watch a fill run. */
  fillAtOnceRows?: number;
  /** Rows a fill asks for at once (`ROWS_PER_PAGE`); a test makes it small. */
  fillPageRows?: number;
  /** The kept checkpoint format this build writes; a test sets an older one to play a build from before. */
  keptFormat?: number;
  /** The pause between two writes that delete hidden kept rows (`SWEEP_PAUSE_MS`); a test sets 0. */
  sweepPauseMs?: number;
}
