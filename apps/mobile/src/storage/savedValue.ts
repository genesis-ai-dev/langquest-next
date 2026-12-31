// One value this device keeps under a key (shell/useSaved.ts), apart from
// React so it is tested without it.
import AsyncStorage from '@react-native-async-storage/async-storage';

/** How a value is read from what is kept (null when nothing is) and written back. */
export interface Codec<T> {
  read: (raw: string | null) => T;
  write: (value: T) => string;
}

export interface SavedValue<T> {
  get: () => { value: T; loaded: boolean };
  /** Change it, keep it, and tell whoever listens. A change made before the kept value is read is made to that value too. */
  change: (fn: (before: T) => T) => void;
  /** Read what is kept, once however often it is asked. */
  load: () => void;
  subscribe: (listener: () => void) => () => void;
}

/**
 * The value under `key`. Each key has a value of its own, so an answer for
 * one never lands in another, and a change made while the first read is still
 * out is not lost to it: a list kept before keeps its entries and gains the
 * new one.
 */
export function savedValue<T>(key: string, codec: Codec<T>): SavedValue<T> {
  let now: { value: T; loaded: boolean } = { value: codec.read(null), loaded: false };
  let asked = false;
  const early: ((before: T) => T)[] = [];
  const listeners = new Set<() => void>();
  const tell = (value: T, loaded: boolean) => {
    now = { value, loaded };
    for (const listener of [...listeners]) listener();
  };
  const keep = () => { AsyncStorage.setItem(key, codec.write(now.value)).catch(() => { /* kept again with the next change */ }); };
  const read = (raw: string | null): T => {
    try { return codec.read(raw); } catch { return codec.read(null); }
  };
  return {
    get: () => now,
    change: (fn) => {
      const next = fn(now.value);
      if (Object.is(next, now.value)) return;
      if (!now.loaded) early.push(fn);
      tell(next, now.loaded);
      if (now.loaded) keep();
    },
    load: () => {
      if (asked) return;
      asked = true;
      AsyncStorage.getItem(key).catch(() => null).then((raw) => {
        tell(early.reduce((value, fn) => fn(value), read(raw)), true);
        if (early.length) keep();
      }).catch(() => { /* a listener's own error is not this value's */ });
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    }
  };
}

/** Text kept as it is, or null when nothing is kept. */
export const TEXT: Codec<string | null> = { read: (raw) => raw || null, write: (value) => value ?? '' };
