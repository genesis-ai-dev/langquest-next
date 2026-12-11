import { type RefObject, useCallback, useMemo, useRef, useState } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { moreBelow, nextStop, type ScrollMeasure } from './moreBelowModel';
import { useReduceMotion } from './useReduceMotion';

/** A scroll view or a list: what the arrow needs to scroll it. */
export type Scrollable = {
  scrollTo?: (to: { y: number; animated?: boolean }) => void;
  scrollToOffset?: (to: { offset: number; animated?: boolean }) => void;
};

/**
 * Measures a scroll view (or list) for the down arrow at its foot
 * (`MoreBelow`). Spread `scrollProps` on the scroll view; the arrow shows
 * while `show` is true, and a tap on it calls `scrollDown`, which scrolls
 * the view `scroller` holds most of a window down.
 */
export function useMoreBelow(scroller: RefObject<Scrollable | null>) {
  const m = useRef<ScrollMeasure>({ view: 0, content: 0, y: 0 });
  const [show, setShow] = useState(false);
  const still = useReduceMotion();
  const update = useCallback(() => setShow(moreBelow(m.current)), []);
  const onLayout = useCallback((e: LayoutChangeEvent) => { m.current.view = e.nativeEvent.layout.height; update(); }, [update]);
  const onContentSizeChange = useCallback((_w: number, h: number) => { m.current.content = h; update(); }, [update]);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => { m.current.y = e.nativeEvent.contentOffset.y; update(); }, [update]);
  const scrollDown = useCallback(() => {
    const s = scroller.current;
    const y = nextStop(m.current);
    if (s?.scrollToOffset) s.scrollToOffset({ offset: y, animated: !still });
    else s?.scrollTo?.({ y, animated: !still });
  }, [scroller, still]);
  const scrollProps = useMemo(() => ({ onLayout, onContentSizeChange, onScroll, scrollEventThrottle: 32 }), [onLayout, onContentSizeChange, onScroll]);
  return { show, scrollDown, scrollProps };
}
