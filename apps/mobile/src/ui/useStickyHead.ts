import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, type Animated, type LayoutChangeEvent, type ViewInstance, type ViewStyle } from 'react-native';
import { StickyOffsetContext, StickyScrollContext } from './stickyScroll';

const web = Platform.OS === 'web';

/**
 * A heading that stays at the top of the screen while the part it heads
 * scrolls under it, and scrolls away with the part's end (Caleb, 2026-12-10:
 * an open kind of reference material keeps its heading in view, so one tap
 * closes it again). Headings nest: one inside another's part stays just
 * under it (`StickyOffsetContext`).
 *
 * Put `box` and `onBoxLayout` on the view that holds the heading and its
 * part, and `headStyle` and `onHeadLayout` on the heading, drawn before the
 * part. Give the part `below` as `StickyOffsetContext`.
 *
 * On the web the heading is CSS `position: sticky`; nothing that holds it
 * may clip with `overflow: hidden` (use `clip`). On a phone the heading
 * moves down inside its box as the screen's scroll view scrolls, driven on
 * the native side, as React Native's own sticky headers are; it needs a
 * Screen with `sticky`. Off (`on` false), the heading stays where it is.
 */
export function useStickyHead(on: boolean) {
  const scroll = useContext(StickyScrollContext);
  const offset = useContext(StickyOffsetContext);
  const box = useRef<ViewInstance>(null);
  const [head, setHead] = useState(0);
  const [place, setPlace] = useState<{ top: number; height: number } | null>(null);
  const native = on && !web && !!scroll;
  const measure = useCallback(() => {
    const inner = scroll?.scroller.current?.getInnerViewRef();
    if (!native || !inner || !box.current) return;
    box.current.measureLayout(inner, (_x, top, _w, height) => {
      setPlace((cur) => (cur && cur.top === top && cur.height === height ? cur : { top, height }));
    }, () => {});
  }, [native, scroll]);
  // Something above that opens or closes moves the box without changing it.
  const contentHeight = scroll?.contentHeight;
  useEffect(() => { measure(); }, [measure, contentHeight]);
  const onBoxLayout = useCallback(() => { measure(); }, [measure]);
  const onHeadLayout = useCallback((e: LayoutChangeEvent) => { setHead(e.nativeEvent.layout.height); }, []);
  const headStyle = useMemo((): Animated.WithAnimatedValue<ViewStyle> | null => {
    if (!on) return null;
    if (web) return { position: 'sticky', top: offset, zIndex: 2 } as unknown as ViewStyle;
    if (!native || !scroll || !place) return null;
    const travel = place.height - head;
    if (travel <= 0) return null;
    const start = place.top - offset;
    return {
      zIndex: 2,
      transform: [{ translateY: scroll.y.interpolate({ inputRange: [start, start + travel], outputRange: [0, travel], extrapolate: 'clamp' }) }]
    };
  }, [on, native, scroll, place, head, offset]);
  // On: the heading is drawn apart from its part, ready to move, even before the first measure.
  const active = on && (web || !!scroll);
  return { active, box, onBoxLayout, onHeadLayout, headStyle, below: offset + head };
}
