import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { onMove } from '../shell/nav';
import { doneAfterCount, doneAfterMove, holdAfterLayout, holdAfterMove, type DoneMark, type HeightHold } from './uploadsModel';

/** A value a move can change in the turn the move starts, which React reads in step with the navigator's own state. */
function moveStore<T>(initial: T) {
  let mark = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => mark,
    set(next: T) {
      if (next === mark) return;
      mark = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    }
  };
}

/**
 * True once `total` (what waits to upload) falls to zero from something, until
 * the first move to another screen at least DONE_SHOWN_MS later (uploadsModel.ts
 * `DoneMark`): the bar goes as one screen gives way to the next, never under
 * someone's tap.
 *
 * "As" is one draw: the bar must go in the draw that brings the next screen.
 * The native stack gives a screen its height as it opens, and a screen that
 * opened under the bar keeps that height, its footer 52 pt above its place,
 * until the phone has had time to say the new one; then the footer moves down
 * under the tap aimed at it (2 s later on a slow machine, 2026-11-17). So the
 * mark sits in a store React reads as it reads the navigator's state
 * (`useSyncExternalStore`), and the shell's moves end it as they start
 * (`onMove`). `screenKey`, the stack's top a draw or two after a move, says
 * the moves the phone starts (an iPhone's swipe back).
 */
export function useJustEmptied(total: number, screenKey: string): boolean {
  return useBarMoves(total, screenKey).done;
}

/**
 * The upload bar's two things a move ends, in the same turn (useJustEmptied above): "All uploaded"
 * (`done`), and the bar's least height, the tallest it has been on this screen (uploadsModel.ts
 * `HeightHold`). Give the bar `onLayout`, and `minHeight` when it is above zero.
 */
export function useBarMoves(total: number, screenKey: string): { done: boolean; minHeight: number; onLayout: (e: LayoutChangeEvent) => void } {
  const [bar] = useState(() => {
    const store = moveStore<{ mark: DoneMark; hold: HeightHold }>({ mark: null, hold: { tallest: 0 } });
    const put = (mark: DoneMark, hold: HeightHold) => {
      const now = store.get();
      if (mark !== now.mark || hold !== now.hold) store.set({ mark, hold });
    };
    const moved = (to: string) => put(doneAfterMove(store.get().mark, to, Date.now()), holdAfterMove(store.get().hold, to));
    const onLayout = (e: LayoutChangeEvent) => put(store.get().mark, holdAfterLayout(store.get().hold, e.nativeEvent.layout.height));
    return { store, put, moved, onLayout };
  });
  const now = useSyncExternalStore(bar.store.subscribe, bar.store.get, bar.store.get);
  const was = useRef(total);
  useEffect(() => {
    const before = was.current;
    was.current = total;
    bar.put(doneAfterCount(bar.store.get().mark, before, total, Date.now()), bar.store.get().hold);
  }, [total, bar]);
  useEffect(() => onMove(bar.moved), [bar]);
  const on = useRef(screenKey);
  useEffect(() => {
    if (on.current === screenKey) return;
    on.current = screenKey;
    bar.moved(screenKey);
  }, [screenKey, bar]);
  return { done: now.mark !== null, minHeight: now.hold.tallest, onLayout: bar.onLayout };
}
