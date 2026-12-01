import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { NativeCapabilities } from '../../modules/nearby-link';
import { noteExpected } from '../diagnostics/report';
import type { PhoneRadio } from './nearbyLink.native';
import { radiosOffOf, radiosRecheckEvery, type NearbyOs } from './nearbyPermissionsModel';

/**
 * Reads the radios again while one the person must turn on is off and the app is in front (`radiosRecheckEvery`),
 * and tells `heard` the new facts only when which radios are off changed, so nothing draws again while they stay
 * off. Android's quick settings turn Wi-Fi on over the app and it stays in front: no focus, no return to the front,
 * and the facts read before kept saying Wi-Fi was off (2026-12-01). `radio` is null where nothing may be read.
 */
export function useRadiosRecheck(
  radio: PhoneRadio | null, facts: NativeCapabilities | null, os: NearbyOs, inFront: boolean, heard: (facts: NativeCapabilities) => void
): void {
  const every = radiosRecheckEvery(facts, os, inFront);
  const off = radiosOffOf(facts, os).join(',');
  const tell = useRef(heard);
  tell.current = heard;
  useEffect(() => {
    if (!radio || every === null) return;
    let live = true;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      radio.facts()
        .then((f) => { if (live && radiosOffOf(f, os).join(',') !== off) tell.current(f); })
        .catch((e: unknown) => noteExpected('nearby: capabilities', e));
    }, every);
    return () => { live = false; clearInterval(timer); };
  }, [radio, every, off, os]);
}
