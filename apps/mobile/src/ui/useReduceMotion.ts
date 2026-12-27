import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** The reduce-motion setting, kept current; null until the device says, for a motion that starts once and must not start wrong. */
export function useReduceMotionKnown(): boolean | null {
  const [reduce, setReduce] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    const say = (on: boolean) => { if (live) setReduce(on); };
    AccessibilityInfo.isReduceMotionEnabled().then(say, () => say(false));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', say);
    return () => { live = false; sub.remove(); };
  }, []);
  return reduce;
}

/** The reduce-motion setting, kept current (A11Y-8). */
export function useReduceMotion(): boolean {
  return useReduceMotionKnown() ?? false;
}
