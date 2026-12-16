import { OfflineError, type Transport } from './types';

/**
 * How long one call to the server may go without an answer before a sync
 * stops waiting for it. A backup: the app's own fetch stops a request once
 * nothing has come for 2 minutes (apps/mobile/src/server/sessionSafeFetch.ts,
 * ANSWER_WITHIN_MS), so this fires only when that limit did not, as for a
 * request that goes around it. A sync holds its stream's turn while its call is out, and
 * without an end that stream sent and fetched nothing more until the app
 * restarted (LAN-339).
 */
export const REQUEST_LIMIT_MS = 150_000;

/** The longest a call may wait however much keeps coming (`heardAt`): longer than the app lets one answer take to come. */
const LONGEST_MS = 25 * 60_000;

/** The message of a call the sync stopped waiting for: it reads as offline. */
export const NO_ANSWER_IN_TIME = 'Network request failed: the server did not answer in time';

/**
 * `transport`, each of whose calls fails as offline once it has waited `ms`
 * for its answer; `late` hears the call's name. The call itself is not
 * stopped (nothing here can stop it), only the wait for it: the next sync
 * sends it again, and every call is safe to repeat (appends are idempotent
 * by event id). A call that answers at once (`watch`) is passed on as it is.
 * `heardAt` says when anything last came from the server: while something
 * does, a call waits on, up to LONGEST_MS, since a first download's one big
 * answer may take minutes on a slow link.
 */
export function withRequestLimit<T extends Transport>(transport: T, ms: number, late: (call: string) => void, heardAt: () => number = () => 0): T {
  return new Proxy(transport, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const out: unknown = (value as (...a: unknown[]) => unknown).apply(target, args);
        if (!isPromiseLike(out)) return out;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const waited = new Promise<never>((_, reject) => {
          const asked = Date.now();
          const wait = (after: number) => {
            timer = setTimeout(() => {
              const quietFor = Date.now() - Math.max(asked, heardAt());
              if (quietFor < ms && Date.now() - asked < LONGEST_MS) { wait(ms - quietFor); return; }
              late(String(prop));
              reject(new OfflineError(NO_ANSWER_IN_TIME));
            }, after);
          };
          wait(ms);
        });
        return Promise.race([out, waited]).finally(() => { if (timer !== undefined) clearTimeout(timer); });
      };
    }
  });
}

function isPromiseLike(v: unknown): v is PromiseLike<unknown> {
  return typeof v === 'object' && v !== null && typeof (v as { then?: unknown }).then === 'function';
}

/**
 * How long calls to the server were out, by kind, for the `sync` record's
 * network ms: the time at least one call of a kind waited for its answer.
 * Calls out together count once (a snapshot's pieces come three at a time),
 * and the phone's own work between calls (parsing a page, writing rows,
 * working out lines) is not counted, though it ran inside a step that
 * called the server.
 */
export class CallClock {
  private readonly out = new Map<string, { calls: number; since: number }>();
  private totals: Record<string, number> = {};

  constructor(private readonly now: () => number) {}

  begin(kind: string): void {
    const o = this.out.get(kind) ?? { calls: 0, since: 0 };
    if (o.calls === 0) o.since = this.now();
    o.calls += 1;
    this.out.set(kind, o);
  }

  end(kind: string): void {
    const o = this.out.get(kind);
    if (!o || o.calls === 0) return;
    o.calls -= 1;
    if (o.calls === 0) this.totals[kind] = (this.totals[kind] ?? 0) + this.now() - o.since;
  }

  /** Ms a call of `kind` was out since `restart`, a call still out counted to now. */
  ms(kind: string): number {
    const o = this.out.get(kind);
    return (this.totals[kind] ?? 0) + (o && o.calls > 0 ? this.now() - o.since : 0);
  }

  /** Count from zero; a call still out counts from now. */
  restart(): void {
    this.totals = {};
    const now = this.now();
    for (const o of this.out.values()) if (o.calls > 0) o.since = now;
  }
}

/**
 * `transport`, each of whose calls is timed on `clock` under the kind
 * `kindOf` gives its name. A call that answers at once (`watch`) is passed
 * on as it is.
 */
export function withCallClock<T extends Transport>(transport: T, clock: CallClock, kindOf: (call: string) => string): T {
  return new Proxy(transport, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const kind = kindOf(String(prop));
        clock.begin(kind);
        let out: unknown;
        try {
          out = (value as (...a: unknown[]) => unknown).apply(target, args);
        } catch (err) {
          clock.end(kind);
          throw err;
        }
        if (!isPromiseLike(out)) { clock.end(kind); return out; }
        return Promise.resolve(out).finally(() => clock.end(kind));
      };
    }
  });
}
