import { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View, type ViewInstance } from 'react-native';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import type { ArrowClear } from './arrowClear';
import { ChevronDown } from './icons';
import { lift } from './shadow';
import { C, space, target, withAlpha } from './theme';
import { touches } from './touches';
import { useArrowShift } from './useArrowShift';
import { useReduceMotion } from './useReduceMotion';

const SIZE = 32;

/**
 * A small down arrow at the foot of a scrolling page that is longer than the
 * screen (Caleb, 2026-12-02; `moreBelowModel.ts` says when). A tap on it
 * scrolls the page most of a screen down (`useMoreBelow`'s `scrollDown`); the
 * tap never reaches what the arrow sits over (Caleb, 2026-12-02, on an
 * Android tablet). Its touch area is a 48-point square around the smaller circle drawn.
 * It sits in the middle, or at a side when a choice or a play button is there, and
 * does not show when one is at each of these places (`arrowShift`, LAN-479).
 * It fades out once the person scrolls down, and while hidden it takes no
 * touches and screen readers skip it; with reduce motion on, it comes and goes
 * at once. Put it after the scroll view, in the view that holds the scroll view.
 */
export function MoreBelow(props: { show: boolean; onPress: () => void; /** The page's choices, to keep off (`useMoreBelow`). */ clear?: ArrowClear }) {
  const line = useRef<ViewInstance>(null);
  const { shift, look } = useArrowShift(line, props.show, props.clear);
  const show = props.show && shift !== null;
  const still = useReduceMotion();
  const [fade] = useState(() => new Animated.Value(0));
  const label = t('common.moreBelow');
  const spot = useHelpSpot(label, t('common.moreBelowHelp'), show ? props.onPress : undefined);
  useEffect(() => {
    const to = show ? 1 : 0;
    if (still) { fade.setValue(to); return; }
    const run = Animated.timing(fade, { toValue: to, duration: 200, useNativeDriver: Platform.OS !== 'web' });
    run.start();
    return () => run.stop();
  }, [show, still, fade]);
  return (
    <Animated.View ref={line} onLayout={look} style={[show ? touches.boxNone : touches.none, styles.place, { opacity: fade }]}
      accessibilityElementsHidden={!show} importantForAccessibility={show ? 'auto' : 'no-hide-descendants'} aria-hidden={!show}>
      <Pressable testID="more-below" onPress={spot.onPress} disabled={!show} accessibilityRole="button" accessibilityLabel={label} style={[styles.touch, { transform: [{ translateX: shift ?? 0 }] }]}>
        {({ pressed }) => (
          // In a browser a disabled Pressable still lets its child take touches, so the hidden circle says for itself that it takes none.
          <View style={[styles.arrow, pressed && styles.pressed, !show && touches.none]}>
            <ChevronDown size={18} color={C.muted} strokeWidth={2.4} />
            <HelpBadge spot={spot} />
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // The touch area is the 48-point square (A11Y-009); the circle drawn in its middle is smaller.
  place: { position: 'absolute', bottom: space.md - (target.min - SIZE) / 2, left: 0, right: 0, alignItems: 'center' },
  touch: { width: target.min, height: target.min, alignItems: 'center', justifyContent: 'center' },
  arrow: {
    width: SIZE, height: SIZE, borderRadius: SIZE / 2,
    alignItems: 'center', justifyContent: 'center', backgroundColor: withAlpha(C.card, 0.92),
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, ...lift({ opacity: 0.08, radius: 6, y: 2 })
  },
  pressed: { backgroundColor: C.light }
});
