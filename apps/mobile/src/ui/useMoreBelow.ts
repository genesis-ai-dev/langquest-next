import { useCallback, useRef, useState } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { moreBelow, type ScrollMeasure } from './moreBelowModel';

/**
 * Measures a scroll view (or list) for the down arrow at its foot
 * (`MoreBelow`). Spread `scrollProps` on the scroll view; the arrow shows
 * while `show` is true. A screen with its own `onScroll` calls
 * `scrollProps.onScroll` from it.
 */
export function useMoreBelow() {
  const m = useRef<ScrollMeasure>({ view: 0, content: 0, y: 0 });
  const [show, setShow] = useState(false);
  const update = useCallback(() => setShow(moreBelow(m.current)), []);
  const onLayout = useCallback((e: LayoutChangeEvent) => { m.current.view = e.nativeEvent.layout.height; update(); }, [update]);
  const onContentSizeChange = useCallback((_w: number, h: number) => { m.current.content = h; update(); }, [update]);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => { m.current.y = e.nativeEvent.contentOffset.y; update(); }, [update]);
  return { show, scrollProps: { onLayout, onContentSizeChange, onScroll, scrollEventThrottle: 32 } };
}
