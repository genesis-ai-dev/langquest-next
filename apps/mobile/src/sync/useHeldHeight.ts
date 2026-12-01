import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { onMove } from '../shell/nav';
import { moveStore } from './moveStore';
import { holdAfterLayout, holdAfterMove, type HeightHold } from './uploadsModel';

/**
 * The upload bar's least height: the tallest it has been on this screen, until the first move to
 * another (uploadsModel.ts `HeightHold`). It lets go as a move starts, in the turn the shell starts
 * it (`onMove`), or when the stack's top says a move the phone started (an iPhone's swipe back), as
 * "All uploaded" goes (useJustEmptied.ts), so the bar takes a line less only as one screen gives way
 * to the next. Give the bar `onLayout`, and `minHeight` when it is above zero.
 */
export function useHeldHeight(screenKey: string): { minHeight: number; onLayout: (e: LayoutChangeEvent) => void } {
  const [store] = useState(() => moveStore<HeightHold>({ tallest: 0 }));
  const hold = useSyncExternalStore(store.subscribe, store.get, store.get);
  useEffect(() => onMove((to) => store.set(holdAfterMove(store.get(), to))), [store]);
  const on = useRef(screenKey);
  useEffect(() => {
    if (on.current === screenKey) return;
    on.current = screenKey;
    store.set(holdAfterMove(store.get(), screenKey));
  }, [screenKey, store]);
  const onLayout = useCallback((e: LayoutChangeEvent) => store.set(holdAfterLayout(store.get(), e.nativeEvent.layout.height)), [store]);
  return { minHeight: hold.tallest, onLayout };
}
