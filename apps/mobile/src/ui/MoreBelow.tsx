import { useEffect, useRef } from 'react';
import { Animated, Platform, StyleSheet } from 'react-native';
import { ChevronDown } from './icons';
import { lift } from './shadow';
import { C, space, withAlpha } from './theme';
import { touches } from './touches';
import { useReduceMotion } from './useReduceMotion';

/**
 * A small down arrow at the foot of a scrolling page that is longer than the
 * screen (Caleb, 2026-12-02; `moreBelowModel.ts` says when). It takes no
 * touches, so what it sits over still takes taps, and screen readers skip it:
 * they read the whole page. It fades out once the person scrolls down; with
 * reduce motion on, it comes and goes at once. Put it after the scroll view,
 * in the view that holds the scroll view.
 */
export function MoreBelow(props: { show: boolean }) {
  const still = useReduceMotion();
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const to = props.show ? 1 : 0;
    if (still) { fade.setValue(to); return; }
    const run = Animated.timing(fade, { toValue: to, duration: 200, useNativeDriver: Platform.OS !== 'web' });
    run.start();
    return () => run.stop();
  }, [props.show, still, fade]);
  return (
    <Animated.View testID="more-below" style={[touches.none, styles.arrow, { opacity: fade }]}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <ChevronDown size={18} color={C.muted} strokeWidth={2.4} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  arrow: {
    position: 'absolute', bottom: space.md, alignSelf: 'center', width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center', backgroundColor: withAlpha(C.card, 0.92),
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, ...lift({ opacity: 0.08, radius: 6, y: 2 })
  }
});
