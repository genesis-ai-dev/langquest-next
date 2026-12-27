// A hint that shows once per phone, the first time what it is about is on
// screen: two fingertips over a stopped recording's waveform (Caleb,
// 2026-10-30; LAN-199), and the top part of a list sliding to show the bin
// behind it (Caleb, 2026-10-16: "a little animation ... the first time they
// use it"). The web has no pinch, and a mouse has no need of the slide.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { noteExpected } from '../diagnostics/report';

const KEYS = { pinch: 'hint:pinch-waveform:v1', swipe: 'hint:swipe-part:v1' } as const;
type Hint = keyof typeof KEYS;
/** Asked once a run, by whichever waveform or list is ready first. */
const asked = new Set<Hint>();

export function useOnceHint(hint: Hint, ready: boolean): { show: boolean; done: () => void } {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!ready || asked.has(hint) || Platform.OS === 'web') return;
    asked.add(hint);
    void AsyncStorage.getItem(KEYS[hint]).then((seen) => { if (!seen) setShow(true); }, () => undefined);
  }, [hint, ready]);
  return {
    show,
    done: () => {
      setShow(false);
      void AsyncStorage.setItem(KEYS[hint], '1').catch((e: unknown) => noteExpected(`${hint} hint: keep`, e, 'write'));
    }
  };
}
