/**
 * The clock and timers a session waits on: the platform's by default, and
 * simulated ones in the fleet (docs/fleet-simulation.md), so the app's own
 * `LanguageSession` and `OrgSession` run there on simulated time. Each
 * default reads the global at call time, so a test's fake timers still apply.
 */
export interface SessionTimers {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** Random in [0, 1) for the scheduler's backoff jitter; `Math.random` when absent. */
  random?(): number;
}

export const PLATFORM_TIMERS: SessionTimers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
};

/** The scheduler's and a transfer worker's timer options, from a session's timers. */
export function schedulerTimers(t: SessionTimers): { now: () => number; setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (h: unknown) => void; random?: () => number } {
  return { now: t.now, setTimeout: t.setTimeout, clearTimeout: t.clearTimeout, ...(t.random ? { random: t.random } : {}) };
}

export function workerTimers(t: SessionTimers): { now: () => number; setTimer: (fn: () => void, ms: number) => unknown; clearTimer: (id: unknown) => void } {
  return { now: t.now, setTimer: t.setTimeout, clearTimer: t.clearTimeout };
}
