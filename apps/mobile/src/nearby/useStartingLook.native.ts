import { useEffect, useState } from 'react';
import { NEARBY_SLOW_START_MS, startingLookOf, type StartingLook } from './startingLookModel';
import { useWhileOpenHeld } from './useNearbyWhileOpen.native';

/**
 * What Share nearby's "Starting…" says now (startingLookModel.ts): timed from when the page began to say it, and told
 * what holds the sharing room. Draws again once, as the start would have given up.
 */
export function useStartingLook(starting: boolean): StartingLook {
  const held = useWhileOpenHeld();
  const [since, setSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!starting) { setSince(null); return; }
    const at = Date.now();
    setSince(at);
    setNow(at);
    const timer = setTimeout(() => setNow(Date.now()), NEARBY_SLOW_START_MS);
    return () => clearTimeout(timer);
  }, [starting]);
  return startingLookOf({ since, now, held });
}
