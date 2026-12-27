// Hold to act (Caleb, 2026-12-03; docs/decisions/2026-12-03-a-note-says-what-it-is-on.md): a row that a tap
// opens or plays also takes a hold, which adds a note on it. While the finger is down the row fills from
// the left, so the hold shows before it lands; letting go early empties it. A screen reader has no hold:
// it gets the same thing as a named action ("Add a note") on the row.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, type AccessibilityActionEvent } from 'react-native';

/** How long a finger stays down before a hold counts. */
const HOLD_MS = 500;

/** What a hold does and the name a screen reader gives it, or nothing for a row that takes no hold. */
export interface HoldSpec { label: string; onHold: () => void }

/** The press handlers a Pressable takes for a hold, and how far the fill has gone (0 to 1). */
export function useHold(spec: HoldSpec | undefined) {
  const [fill] = useState(() => new Animated.Value(0));
  const run = useRef<Animated.CompositeAnimation | null>(null);
  const to = (value: number, ms: number) => {
    run.current?.stop();
    run.current = Animated.timing(fill, { toValue: value, duration: ms, easing: Easing.linear, useNativeDriver: false });
    run.current.start();
  };
  if (!spec) return { fill, press: {} };
  return {
    fill,
    press: {
      delayLongPress: HOLD_MS,
      onPressIn: () => to(1, HOLD_MS),
      onPressOut: () => to(0, 150),
      onLongPress: () => { to(0, 150); spec.onHold(); },
      accessibilityActions: [{ name: 'longpress' as const, label: spec.label }],
      onAccessibilityAction: (e: AccessibilityActionEvent) => { if (e.nativeEvent.actionName === 'longpress') spec.onHold(); }
    }
  };
}

/**
 * The first-time hint's finger (decisions above): it presses, the row fills, it lets go, again. With reduce
 * motion it stays still, half way. `on` false leaves it at rest.
 */
export function useHoldDemo(on: boolean, still: boolean): Animated.Value {
  const [at] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!on || still) { at.setValue(on ? 0.5 : 0); return; }
    at.setValue(0);
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(400),
      Animated.timing(at, { toValue: 1, duration: HOLD_MS * 2, easing: Easing.linear, useNativeDriver: false }),
      Animated.delay(500),
      Animated.timing(at, { toValue: 0, duration: 250, useNativeDriver: false })
    ]));
    loop.start();
    return () => loop.stop();
  }, [at, on, still]);
  return at;
}
