import { useCallback, useContext, useRef, type ReactNode, type RefObject } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, ScrollView, type ScrollViewInstance, type ScrollViewProps, View, type ViewInstance } from 'react-native';
import { RevealContext } from './revealContext';
import { revealBy } from './revealModel';
import { useReduceMotion } from './useReduceMotion';

/**
 * A scroll view that brings into view what a tap opens inside it
 * (`Opened`): the note button under a verse tapped at the foot of the
 * recorder's half-height pane was cut off by the divider (LAN-646).
 */
export function RevealScroll({ scroller, onReveal, onScroll, ...rest }: ScrollViewProps & {
  /** The screen's own hold on the scroll view, when it has one. */
  scroller?: RefObject<ScrollViewInstance | null>;
  /** Called as it scrolls by itself, for a screen that tells its own scrolls from the person's. */
  onReveal?: () => void;
}) {
  const own = useRef<ScrollViewInstance>(null);
  const ref = scroller ?? own;
  const y = useRef(0);
  const still = useReduceMotion();
  const reveal = useCallback((view: ViewInstance) => {
    const pane = ref.current as unknown as ViewInstance | null;
    pane?.measureInWindow((_x, top, _w, height) => view.measureInWindow((_vx, vTop, _vw, vHeight) => {
      const by = revealBy({ top: vTop, bottom: vTop + vHeight }, { top, bottom: top + height });
      if (by === 0) return;
      onReveal?.();
      ref.current?.scrollTo({ y: Math.max(0, y.current + by), animated: !still });
    }));
  }, [ref, onReveal, still]);
  const scrolled = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    y.current = e.nativeEvent.contentOffset.y;
    onScroll?.(e);
  };
  return (
    <RevealContext.Provider value={reveal}>
      <ScrollView scrollEventThrottle={64} {...rest} ref={ref} onScroll={scrolled} />
    </RevealContext.Provider>
  );
}

/**
 * What a tap on a row opens under it, such as its note button. The tap sets
 * `tapped` to the row's `id`; once this is drawn, the `RevealScroll` around
 * it shows it whole. Drawn again for another reason (a chip opened again, a
 * recording that ended), it leaves the pane where the person put it.
 */
export function Opened(props: { id: string; tapped: RefObject<string | null>; children: ReactNode }) {
  const { id, tapped } = props;
  const reveal = useContext(RevealContext);
  const box = useRef<ViewInstance>(null);
  const drawn = () => {
    if (tapped.current !== id) return;
    tapped.current = null;
    if (box.current) reveal?.(box.current);
  };
  return <View ref={box} onLayout={drawn} collapsable={false}>{props.children}</View>;
}
