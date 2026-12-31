// A draft kept on this phone as it changes (draftModel.ts, decision 127).
// The screen holds the value; a moment after each change it is written, and
// the mark in the header turns from a spinner into a check. An empty value
// removes the draft. `clear` drops it when the thing is finished. A screen
// that holds more than it keeps (a review: where you are, a field opened)
// says how the two go together (`DraftShape`), and still has one state.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useInsertionEffect, useRef, useState } from 'react';
import { reportError } from '../diagnostics/report';
import { draftWriteFailed } from './draftFailure';
import { hasContent, parseDraft, serializeDraft } from './draftModel';
import { onFlush } from './flushDrafts';
import { readDraft } from './keptDraft';
import { forgetNotesOf } from '../recording/recordingJournal';
import type { SaveStatus } from '../ui/savedModel';

const WRITE_AFTER_MS = 400;

export interface Draft<T> {
  /** Where it is kept, or null while that is not known. A voice note in it comes back under this key (recording/useNoteRecorder.ts). */
  key: string | null;
  value: T;
  set: (next: T | ((prev: T) => T)) => void;
  /** The stored draft has been read (or there was none): until then the screen shows its empty value. */
  loaded: boolean;
  /** When the draft that was opened had been kept, if one was. */
  restoredAt: number | null;
  status: SaveStatus;
  /** Writes what waits to be written now; false when the phone could not. */
  writeNow: () => Promise<boolean>;
  /** Forget it: the thing was finished (or thrown away on purpose). */
  clear: () => Promise<void>;
}

/** How what the screen holds goes to what is kept, and back. Both answer null for nothing. */
export interface DraftShape<T, S> {
  /** What to keep of the screen's value. */
  keep: (value: T) => S | null;
  /** The screen's value from what was kept, or null when it no longer fits (it is dropped then). */
  open: (stored: S) => T | null;
}

/**
 * `key` null keeps nothing (the screen is not ready to say whose or what).
 * `empty` is the value with nothing in it; `valid` says a stored value is
 * one this screen can read. Without a `shape`, what is kept is the value.
 * `was` is a key this draft was kept under before: with nothing under `key`,
 * a draft there moves to it (keptDraft.ts).
 */
export function useDraft<T>(key: string | null, empty: T, valid: (x: unknown) => x is T, shape?: undefined, was?: string): Draft<T>;
export function useDraft<T, S>(key: string | null, empty: T, valid: (x: unknown) => x is S, shape: DraftShape<T, S>, was?: string): Draft<T>;
export function useDraft<T, S>(key: string | null, empty: T, valid: (x: unknown) => x is S, shape?: DraftShape<T, S>, was?: string): Draft<T> {
  const [value, setValue] = useState<T>(empty);
  const [loaded, setLoaded] = useState(false);
  const [restoredAt, setRestoredAt] = useState<number | null>(null);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const latest = useRef<T>(empty);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emptyRef = useRef(empty);
  const validRef = useRef(valid);
  const shapeRef = useRef(shape);
  useInsertionEffect(() => {
    validRef.current = valid;
    shapeRef.current = shape;
  });
  // What is kept, or waits to be written: with a shape, a change to what is not kept writes nothing.
  const kept = useRef<unknown>(null);
  const keepOf = useCallback((v: T): unknown => (shapeRef.current ? shapeRef.current.keep(v) : v), []);

  const write = useCallback(async (k: string, v: unknown): Promise<boolean> => {
    try {
      if (hasContent(v)) await AsyncStorage.setItem(k, serializeDraft(v, Date.now()));
      else await AsyncStorage.removeItem(k);
      if (kept.current === v) setStatus(hasContent(v) ? 'saved' : 'idle');
      return true;
    } catch (e) {
      draftWriteFailed('draft: write', k, e); // i18n-ignore: log label
      setStatus('failed');
      return false;
    }
  }, []);

  // Read the stored draft whenever the key changes; a change made before it arrives wins.
  useEffect(() => {
    let live = true;
    dirty.current = false;
    setLoaded(false);
    setRestoredAt(null);
    latest.current = emptyRef.current;
    kept.current = null;
    setValue(emptyRef.current);
    setStatus('idle');
    if (!key) { setLoaded(true); return; }
    readDraft(key, was).then((raw) => {
      if (!live || dirty.current) return;
      const stored = parseDraft(raw, validRef.current);
      if (stored) {
        const shaped = shapeRef.current;
        const back = shaped ? shaped.open(stored.value) : stored.value as unknown as T;
        if (back === null) { void write(key, null); return; }
        latest.current = back;
        kept.current = stored.value;
        setValue(back);
        setRestoredAt(stored.savedAt);
        setStatus('saved');
      }
    }).catch((e: unknown) => { reportError('draft: read', e); })
      .finally(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, [key, was, write]);

  // A change is written a moment later; leaving the screen writes what is pending at once.
  const set = useCallback((next: T | ((prev: T) => T)) => {
    const v = typeof next === 'function' ? (next as (p: T) => T)(latest.current) : next;
    latest.current = v;
    setValue(v);
    const keep = keepOf(v);
    if (shapeRef.current && JSON.stringify(keep) === JSON.stringify(kept.current)) return;
    dirty.current = true;
    kept.current = keep;
    if (!key) return;
    setStatus(hasContent(keep) ? 'saving' : 'idle');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; void write(key, keep); }, WRITE_AFTER_MS);
  }, [key, keepOf, write]);

  useEffect(() => () => {
    if (timer.current && key) { clearTimeout(timer.current); timer.current = null; void write(key, kept.current); }
  }, [key, write]);

  const writeNow = useCallback(async () => {
    if (!timer.current || !key) return true;
    clearTimeout(timer.current);
    timer.current = null;
    return write(key, kept.current);
  }, [key, write]);

  // An update's restart writes what is waiting first (flushDrafts.ts).
  useEffect(() => onFlush(async () => { await writeNow(); }), [writeNow]);

  const clear = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    latest.current = emptyRef.current;
    kept.current = null;
    dirty.current = false;
    setStatus('idle');
    if (!key) return;
    await AsyncStorage.removeItem(key).catch((e: unknown) => { reportError('draft: clear', e); });
    await forgetNotesOf(key);
  }, [key]);

  return { key, value, set, loaded, restoredAt, status, writeNow, clear };
}
