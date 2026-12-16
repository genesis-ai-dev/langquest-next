import { useEffect } from 'react';
import { keepHelpAudio } from './helpAudio';
import { isUnmetered } from './networkModel';
import { whenIdle } from '../ui/whenIdle';

/**
 * Help speaks offline too: keep the recorded help lines of the app's language
 * (decision 81). They are fetched one after another, so they wait until the
 * organization's first sync has settled (`settled`) and the screen has
 * finished drawing, rather than competing with that sync on a slow link, and
 * only go over Wi-Fi or a cable, never a data plan. Help plays from the
 * network meanwhile (helpAudio.ts). A line already kept is not fetched again.
 * `networkType` is the operating system's connection (expo-network's
 * `NetworkStateType`), handed in by the app (useOsNetwork).
 */
export function useKeepHelpAudio(settled: boolean, networkType: string | undefined): void {
  const go = settled && isUnmetered(networkType);
  useEffect(() => {
    if (!go) return;
    return whenIdle(() => { void keepHelpAudio(); });
  }, [go]);
}
