import { useEffect } from 'react';
import { keepHelpAudio } from './helpAudio';
import { isUnmetered } from './networkModel';
import { whenIdle } from '../ui/whenIdle';

/**
 * How long after a line found no connection the rest are tried again: a phone can stay on a Wi-Fi that has stopped
 * working, or drop one request, with no change of network to start them.
 */
const RETRY_AFTER_MS = 2 * 60_000;

/**
 * Help speaks offline too: keep the recorded help lines of the app's language
 * (decision 81). They are fetched one after another, so they wait until the
 * organization's first sync has settled (`settled`) and the screen has
 * finished drawing, rather than competing with that sync on a slow link, and
 * only go over Wi-Fi or a cable, never a data plan. Help plays from the
 * network meanwhile (helpAudio.ts). A line already kept is not fetched again.
 * Leaving Wi-Fi ends a run under way, after the line it is fetching.
 * `networkType` is the operating system's connection (expo-network's
 * `NetworkStateType`), handed in by the app (useOsNetwork).
 */
export function useKeepHelpAudio(settled: boolean, networkType: string | undefined): void {
  const go = settled && isUnmetered(networkType);
  useEffect(() => {
    if (!go) return;
    const stop = new AbortController();
    let later: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      void keepHelpAudio(stop.signal).then((left) => {
        if (left === 'later' && !stop.signal.aborted) later = setTimeout(run, RETRY_AFTER_MS);
      });
    };
    const cancel = whenIdle(run);
    return () => { cancel(); stop.abort(); clearTimeout(later); };
  }, [go]);
}
