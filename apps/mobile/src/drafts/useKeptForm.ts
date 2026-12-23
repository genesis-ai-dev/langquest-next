// A form of many fields kept on this phone as it changes (decision 127,
// docs/decisions/2026-12-03-an-update-keeps-the-page-and-new-language.md):
// the screen keeps its own state, and gives this hook one plain value of
// everything worth keeping. It is written a moment after it changes, and
// written at once before an update restarts the app (flushDrafts.ts). On
// opening, a kept value is handed back to the screen once (`restore`).
//
// useDraft.ts holds the value itself; this hook is for a screen whose state
// already lives in many hooks (New language's six steps).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useInsertionEffect, useRef, useState } from 'react';
import { reportError } from '../diagnostics/report';
import { draftWriteFailed } from './draftFailure';
import { parseDraft, serializeDraft } from './draftModel';
import { onFlush } from './flushDrafts';

const WRITE_AFTER_MS = 400;

export interface KeptForm {
  /** The kept value has been read and handed back (or there was none): until then the screen shows a spinner. */
  loaded: boolean;
  /** Forget it and keep nothing more while the screen is open: the form was finished or left on purpose. */
  clear: () => void;
}

/**
 * `key` null keeps nothing. `value` null means nothing worth keeping (the
 * kept one is removed). `valid` says a stored value is one this version can
 * read; one it cannot is dropped.
 */
export function useKeptForm<T>(key: string | null, value: T | null, valid: (x: unknown) => x is T, restore: (kept: T, savedAt: number) => void): KeptForm {
  const [loaded, setLoaded] = useState(false);
  const latest = useRef<string | null>(null);
  const written = useRef<string | null>(null);
  const stopped = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const validRef = useRef(valid);
  useInsertionEffect(() => { validRef.current = valid; });
  const restoreRef = useRef(restore);
  useInsertionEffect(() => { restoreRef.current = restore; });

  // Writes and the removal on `clear` go one after another, so a removal never lands before a write.
  const chain = useRef<Promise<void>>(Promise.resolve());
  const write = useCallback((): Promise<void> => {
    if (!key || stopped.current) return chain.current;
    const v = latest.current;
    if (v === written.current) return chain.current;
    written.current = v;
    chain.current = chain.current.then(async () => {
      if (v === null) await AsyncStorage.removeItem(key);
      else await AsyncStorage.setItem(key, v);
    }).catch((e: unknown) => {
      written.current = null;
      draftWriteFailed('kept form: write', key, e); // i18n-ignore: log label
    });
    return chain.current;
  }, [key]);

  // Read the kept value once for each key, and hand it back before anything is written.
  useEffect(() => {
    let live = true;
    setLoaded(false);
    stopped.current = false;
    written.current = null;
    if (!key) { setLoaded(true); return; }
    AsyncStorage.getItem(key).then((raw) => {
      if (!live) return;
      const kept = parseDraft(raw, validRef.current);
      if (kept) restoreRef.current(kept.value, kept.savedAt);
    }).catch((e: unknown) => { reportError('kept form: read', e); })
      .finally(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, [key]);

  // Each change is written a moment later, once the kept value has been read.
  const text = value === null ? null : JSON.stringify(value);
  useEffect(() => {
    if (!loaded || !key || stopped.current) return;
    latest.current = text === null ? null : serializeDraft(JSON.parse(text) as T, Date.now());
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; void write(); }, WRITE_AFTER_MS);
  }, [text, loaded, key, write]);

  // Leaving the screen, or an update's restart, writes what is waiting at once.
  useEffect(() => {
    const now = async () => {
      if (!timer.current) { await chain.current; return; }
      clearTimeout(timer.current);
      timer.current = null;
      await write();
    };
    const stop = onFlush(now);
    return () => { stop(); void now(); };
  }, [write]);

  const clear = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    stopped.current = true;
    if (key) chain.current = chain.current.then(() => AsyncStorage.removeItem(key)).catch((e: unknown) => { reportError('kept form: clear', e); });
  }, [key]);

  return { loaded, clear };
}
