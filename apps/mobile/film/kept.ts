// A value the film's modules keep and a screen draws again on (film/README.md).
import { useSyncExternalStore } from 'react';

export interface Kept<T> { now(): T; set(next: T | ((before: T) => T)): void; use(): T }

export function keep<T>(start: T): Kept<T> {
  let value = start;
  const heard = new Set<() => void>();
  const now = () => value;
  const on = (l: () => void) => { heard.add(l); return () => { heard.delete(l); }; };
  return {
    now,
    set: (next) => { value = typeof next === 'function' ? (next as (before: T) => T)(value) : next; heard.forEach((l) => l()); },
    use: () => useSyncExternalStore(on, now, now)
  };
}

export const rest = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
