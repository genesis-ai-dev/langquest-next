import { type RefObject, useMemo, useRef, useState } from 'react';
import { Animated, Platform, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import type { StickyScroll } from './stickyScroll';

type ScrollProps = {
  onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onContentSizeChange: (w: number, h: number) => void;
};

/**
 * What a Screen with `sticky` gives its headings on a phone (`StickyScroll`):
 * the scroll view's offset as an Animated value the native side moves, and
 * the height of what it scrolls. `native` says the scroll view must be an
 * Animated.ScrollView; on the web and without `sticky` it stays as it was,
 * and `scrollProps` are the ones passed in.
 */
export function useStickyScroll<P extends ScrollProps>(on: boolean, scroller: RefObject<ScrollViewInstance | null>, scrollProps: P) {
  const native = on && Platform.OS !== 'web';
  const y = useRef(new Animated.Value(0)).current;
  const [contentHeight, setContentHeight] = useState(0);
  const { onScroll, onContentSizeChange } = scrollProps;
  const props = useMemo(() => (native ? {
    ...scrollProps,
    onScroll: Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: true, listener: onScroll }),
    onContentSizeChange: (w: number, h: number) => { setContentHeight(h); onContentSizeChange(w, h); },
    scrollEventThrottle: 16
  } : scrollProps), [native, scrollProps, onScroll, onContentSizeChange, y]);
  const value = useMemo((): StickyScroll | null => (native ? { y, scroller, contentHeight } : null), [native, y, scroller, contentHeight]);
  return { native, scrollProps: props, value };
}
