import type { BlobRef } from '@langquest-next/core';

/**
 * Derived-work-list transfer worker (PLAN.md section 14). Used for both
 * uploads and downloads; the direction is in `work` and `transfer`.
 *
 * Rules it implements:
 * 1. No persisted queue: `work()` is recomputed on every pass.
 * 3. Grace after success: leave a hash alone for `graceMs`, then re-derive.
 * 4. `trigger()` clears backoff waits; `nudge()` does not.
 * 5. Backoff ladder, never terminal; failure counts survive a trigger.
 * 6. Concurrency, debounce, periodic tick, drain/dirty re-entrancy.
 * 7. Stop while pulling, checked before every file.
 * 8. Offline: report, attempt nothing, keep backoff.
 *
 * Beyond the plan: `isDeferred` (recording in progress) pauses transfers
 * exactly like a pull does, and an optional shared `TransferBudget` bounds
 * the bytes every worker holds in memory at once, so several large files
 * finishing together cannot spike a weak phone.
 *
 * A pile of thousands (docs/blobs.md rule 13): a pass a pull stopped goes on
 * where it was, rather than working out the whole list again for each file,
 * and `relistMs` spaces out the lists that nudges ask for.
 */
interface TransferWorkerOptions {
  /** The work list; a language that keeps recordings on disk works it out from there (decisions.md 143). */
  work: () => BlobRef[] | Promise<BlobRef[]>;
  transfer: (ref: BlobRef) => Promise<void>;
  isOnline: () => boolean;
  isPulling: () => boolean;
  /**
   * The least time between two lists that nudges ask for (`listPace`); a nudge
   * sooner goes on with the last list, and a new one follows when the time is
   * up. `trigger()` and `relist()` while online always list. Left out: every pass lists.
   */
  relistMs?: () => number;
  /** Something more important is running (recording); attempt nothing, report honestly. */
  isDeferred?: () => boolean;
  /** Shared across workers; `sizeOf` must be given with it. Unknown sizes count as one byte. */
  budget?: TransferBudget;
  sizeOf?: (ref: BlobRef) => number | undefined;
  /** The most files on their way at once. */
  concurrency: number;
  /**
   * Go from one file at a time up to `concurrency` only while the connection
   * keeps up (`AtOnce`). Left out: always as many as `concurrency` allows.
   */
  widening?: boolean;
  /**
   * Did the server answer that it will not take this file? Every other failure
   * says something of the connection, and with `widening` three in a row pause
   * all files. Left out: every failure does.
   */
  refused?: (error: unknown) => boolean;
  backoffMs: readonly number[];
  graceMs: number;
  debounceMs: number;
  tickMs: number;
  onChange?: (pending: number) => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

interface Attempt {
  failures: number;
  nextAttemptAt: number;
  lastError?: string;
}

/** How soon a pass held back by a pull or a recording looks again. */
const HELD_RETRY_MS = 1000;

export class TransferWorker {
  private attempts = new Map<string, Attempt>();
  /** When each file now waiting was first seen waiting: diagnostics' "stuck for how long". */
  private waiting = new Map<string, number>();
  private passing = false;
  private dirty = false;
  private debounceId: unknown;
  /** When the scheduled pass is due. A later request must not move this later. */
  private passAt: number | undefined;
  private tickId: unknown;
  private stopped = false;
  private lastPending = -1;
  /** The last list worked out, how many of it went since, and when it was made. */
  private listed = 0;
  private done = 0;
  private listedAt = -Infinity;
  /** What of it this pass, or the one a pull stopped, has still to try, from `next` on. */
  private queue: BlobRef[] = [];
  private next = 0;
  /** When `hasUntried` last found none. */
  private allTriedAt = -Infinity;
  /** `trigger()` asked for a list, however recent the last one is. */
  private listNow = false;
  /** Files on their way now, and how many may be. */
  private readonly moving = new Set<string>();
  private readonly atOnce: AtOnce;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (id: unknown) => void;

  constructor(private readonly o: TransferWorkerOptions) {
    this.atOnce = new AtOnce(Math.max(1, o.concurrency), o.widening ?? false);
    this.now = o.now ?? (() => Date.now());
    this.setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = o.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  }

  start(): void {
    this.stopped = false;
    this.scheduleTick();
    this.nudge();
  }

  stop(): void {
    this.stopped = true;
    if (this.debounceId !== undefined) this.clearTimer(this.debounceId);
    if (this.tickId !== undefined) this.clearTimer(this.tickId);
    this.debounceId = undefined;
    this.passAt = undefined;
    this.tickId = undefined;
  }

  /** Retry everything now: clears waits, keeps failure counts. */
  trigger(): void {
    for (const a of this.attempts.values()) a.nextAttemptAt = 0;
    this.atOnce.goOn();
    this.listNow = true;
    this.requestPass(0);
  }

  /** Ask for a pass without touching backoff or grace. `delay` defaults to the debounce. */
  nudge(delay = this.o.debounceMs): void {
    this.requestPass(delay);
  }

  /** A nudge for what a person asked for: it lists, however recent the last list is. */
  relist(): void {
    this.listNow = true;
    this.nudge();
  }

  /** Work outstanding right now, regardless of backoff. Honest even offline. */
  async pending(): Promise<number> {
    return (await this.o.work()).length;
  }

  /**
   * Is there work this worker has not tried yet: not sent, and not failed? A
   * file that failed, or went and awaits the server's confirmation, has had
   * its turn; diagnostics wait only for files that have not
   * (languageSession.ts). Asked after every sync, so a pass with files still
   * to try answers without a new list.
   */
  async hasUntried(): Promise<boolean> {
    const now = this.now();
    if (now < this.allTriedAt + (this.o.relistMs?.() ?? 0)) return false;
    for (let i = this.next; i < this.queue.length; i += 1) if (!this.attempts.has(this.queue[i]!.hash)) return true;
    const left = (await this.o.work()).some((r) => !this.attempts.has(r.hash));
    this.allTriedAt = left ? -Infinity : now;
    return left;
  }

  /** When a file still waiting was first seen waiting by a pass; undefined when it is not waiting. */
  waitingSince(hash: string): number | undefined {
    return this.waiting.get(hash);
  }

  /** How long the file waiting longest has waited, as of the last pass; null when none is. */
  oldestWaitingMs(): number | null {
    let oldest = Infinity;
    for (const at of this.waiting.values()) oldest = Math.min(oldest, at);
    return Number.isFinite(oldest) ? this.now() - oldest : null;
  }

  private scheduleTick(): void {
    if (this.stopped) return;
    this.tickId = this.setTimer(() => {
      this.tickId = undefined;
      // Offline a pass attempts nothing (rule 8) and counts what the last one counted: a change to the
      // work asks for its own pass, and the way back online for another (trigger). A phone with no
      // signal worked out its lists every minute for nothing (docs/fleet-simulation.md, 2026-12-15).
      if (this.o.isOnline()) this.requestPass(0);
      this.scheduleTick();
    }, this.o.tickMs);
  }

  /**
   * One pass. A later request keeps an earlier deadline; a sooner request
   * replaces it. Restarting the timer on every signal used to postpone an
   * upload for as long as syncs kept arriving inside the debounce.
   */
  private requestPass(delay: number): void {
    if (this.stopped) return;
    const at = this.now() + delay;
    if (this.debounceId !== undefined && this.passAt !== undefined && at >= this.passAt) return;
    if (this.debounceId !== undefined) this.clearTimer(this.debounceId);
    this.passAt = at;
    this.debounceId = this.setTimer(() => {
      this.debounceId = undefined;
      this.passAt = undefined;
      void this.pass();
    }, delay);
  }

  /**
   * One pass: work the list out if that is due, and send what may go. Files already on their way
   * go on meanwhile, and their places are filled from the new list. A signal during it runs it
   * once more.
   */
  private async pass(): Promise<void> {
    if (this.passing) {
      this.dirty = true;
      return;
    }
    this.passing = true;
    try {
      do {
        this.dirty = false;
        // Offline a pass only counts, so even a trigger waits for its turn.
        const wait = this.listNow && this.o.isOnline() ? 0 : this.listedAt + (this.o.relistMs?.() ?? 0) - this.now();
        if (wait > 0) this.requestPass(wait);
        else await this.list();
        this.sendMore();
      } while (this.dirty && !this.stopped);
    } finally {
      this.passing = false;
    }
  }

  /** Work out the list, forget what left it, and queue what may be tried now. */
  private async list(): Promise<void> {
    this.listNow = false;
    const list = await this.o.work();
    // Drop attempt records for hashes that got confirmed or disappeared.
    const live = new Set(list.map((r) => r.hash));
    for (const h of [...this.attempts.keys()]) if (!live.has(h)) this.attempts.delete(h);
    for (const h of [...this.waiting.keys()]) if (!live.has(h)) this.waiting.delete(h);
    const now = this.now();
    for (const h of live) if (!this.waiting.has(h)) this.waiting.set(h, now);
    this.queue = list.filter((r) => !this.moving.has(r.hash) && (this.attempts.get(r.hash)?.nextAttemptAt ?? 0) <= now);
    this.next = 0;
    this.listed = list.length;
    this.done = 0;
    this.listedAt = now;
    this.publish(list.length);
  }

  /** Send files until as many are on their way as may be. Asked before each file: a pull may have started since the last. */
  private sendMore(): void {
    while (!this.stopped && this.next < this.queue.length && this.moving.size < this.atOnce.width && this.o.isOnline() && !this.held()) {
      const pause = this.atOnce.pausedUntil - this.now();
      if (pause > 0) { this.requestPass(pause); return; }
      void this.send(this.queue[this.next++]!);
    }
  }

  private async send(ref: BlobRef): Promise<void> {
    this.moving.add(ref.hash);
    const bytes = Math.max(1, this.o.sizeOf?.(ref) ?? 1);
    try {
      if (this.o.budget) await this.o.budget.acquire(bytes);
      const started = this.now();
      try {
        await this.o.transfer(ref);
      } finally {
        this.o.budget?.release(bytes);
      }
      this.atOnce.went(this.now() - started);
      // Success is not completion: only the server's confirmation removes
      // it from work(). Grace prevents hammering while that round-trips.
      this.attempts.set(ref.hash, { failures: 0, nextAttemptAt: this.now() + this.o.graceMs });
      // Not one the server confirmed, and a newer list left out, while it was on its way.
      if (this.waiting.has(ref.hash)) this.done += 1;
      this.publish(Math.max(0, this.listed - this.done));
    } catch (err) {
      if (!this.o.refused?.(err)) this.atOnce.failed(this.now());
      const prev = this.attempts.get(ref.hash) ?? { failures: 0, nextAttemptAt: 0 };
      const failures = prev.failures + 1;
      const wait = this.o.backoffMs[Math.min(failures, this.o.backoffMs.length) - 1] ?? 0;
      this.attempts.set(ref.hash, {
        failures,
        nextAttemptAt: this.now() + wait,
        lastError: err instanceof Error ? err.message : String(err)
      });
    }
    this.moving.delete(ref.hash);
    this.sendMore();
    // The last one of the list: count again, so the published count is exact. A pass that tried no
    // file left the list as it found it: a change meanwhile asked for a pass of its own.
    if (this.moving.size === 0 && !this.stopped && !this.held()) this.publish((await this.o.work()).length);
  }

  /**
   * Held back by a pull or a recording: look again once it may be over, not at
   * the next tick a minute later (a part recorded just now went up only then).
   */
  private held(): boolean {
    if (!this.o.isPulling() && !this.o.isDeferred?.()) return false;
    if (this.next < this.queue.length) this.requestPass(Math.max(this.o.debounceMs, HELD_RETRY_MS));
    return true;
  }

  private publish(pending: number): void {
    if (pending === this.lastPending) return;
    this.lastPending = pending;
    this.o.onChange?.(pending);
  }
}

/** An upload faster than this makes room for one more beside it; one slower than SLOW_MS takes a place away. */
const QUICK_MS = 4_000;
const SLOW_MS = 10_000;
/** So many failures with no file sent between them say that the connection is gone, whatever it says itself. */
const GONE_AFTER = 3;
/** How long no file is tried then; one is tried after each, and the first that goes ends it. */
const PAUSES_MS = [5_000, 10_000, 20_000, 40_000, 60_000] as const;

/**
 * How many files may be on their way at once. On a good connection most of a small file's time is
 * waiting for the answer, so several at once go several times as fast. On a poor one they only
 * share it: each takes longer, and a drop loses all of them part-way. So it starts with one, takes
 * one more after each that went quickly, one fewer after a slow one, and half after a failure.
 *
 * With no connection a file fails in milliseconds. Tried one after another, a pile of thousands
 * failed in seconds, and every file of it then waited out its own backoff with the connection long
 * back (LAN-58). So failures in a row pause the files not yet tried.
 */
class AtOnce {
  private now: number;
  private inARow = 0;
  private pauses = 0;
  pausedUntil = -Infinity;

  constructor(private readonly most: number, private readonly widening: boolean) {
    this.now = widening ? 1 : most;
  }

  get width(): number { return this.now; }

  went(ms: number): void {
    if (!this.widening) return;
    this.goOn();
    if (ms < QUICK_MS) this.now = Math.min(this.most, this.now + 1);
    else if (ms > SLOW_MS) this.now = Math.max(1, this.now - 1);
  }

  failed(at: number): void {
    if (!this.widening) return;
    this.now = Math.max(1, Math.floor(this.now / 2));
    this.inARow += 1;
    // Those on their way together fail together: one pause for them all.
    if (this.inARow < GONE_AFTER || at < this.pausedUntil) return;
    this.pausedUntil = at + PAUSES_MS[Math.min(this.pauses, PAUSES_MS.length - 1)]!;
    this.pauses += 1;
  }

  /** The connection carries files again, or someone asked for them now. */
  goOn(): void {
    this.inARow = 0;
    this.pauses = 0;
    this.pausedUntil = -Infinity;
  }
}

/**
 * Bytes-in-flight budget shared by every worker on a device. A transfer
 * waits until its bytes fit, except that one transfer always proceeds when
 * nothing else is in flight: a file larger than the budget must still move.
 */
export class TransferBudget {
  private inFlight = 0;
  private waiters: (() => void)[] = [];

  constructor(readonly maxBytes: number) {}

  bytesInFlight(): number {
    return this.inFlight;
  }

  async acquire(bytes: number): Promise<void> {
    while (this.inFlight > 0 && this.inFlight + bytes > this.maxBytes) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    this.inFlight += bytes;
  }

  release(bytes: number): void {
    this.inFlight = Math.max(0, this.inFlight - bytes);
    const woken = this.waiters.splice(0);
    for (const w of woken) w();
  }
}

/**
 * The least time between two works of a kind that each read every one of `n` files or events: none
 * for a small pile, 10 s for 50,000. Such a work after each file made a pile cost the square of its
 * size, as the old app's did; spaced so, it takes the same small share of the phone's time however
 * many wait (docs/blobs.md rule 13).
 */
export const listPace = (n: number): number => (n < 500 ? 0 : Math.floor(n / 5));

/** Start conservative (one upload, two downloads); tune on representative devices. */
export const UPLOAD_DEFAULTS = {
  concurrency: 5,
  widening: true,
  backoffMs: [30_000, 60_000, 300_000, 1_800_000],
  graceMs: 10 * 60_000,
  debounceMs: 2000,
  tickMs: 60_000
} as const;

export const DOWNLOAD_DEFAULTS = {
  concurrency: 2,
  backoffMs: [30_000, 120_000, 600_000],
  graceMs: 0,
  debounceMs: 500,
  tickMs: 60_000
} as const;

/** Files held in memory across all transfers at once: about two long WAV cards. */
export const DEFAULT_TRANSFER_BUDGET_BYTES = 24 * 1024 * 1024;
