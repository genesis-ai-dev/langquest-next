import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect } from 'react';

/** Keeps a phone's screen awake while `on`, for work that stops when it sleeps. `tag`: whose it is, since each is let go apart from the others. */
export function useKeepAwake(tag: string, on: boolean): void {
  useEffect(() => {
    if (!on) return;
    void activateKeepAwakeAsync(tag).catch(() => undefined);
    return () => { void deactivateKeepAwake(tag).catch(() => undefined); };
  }, [tag, on]);
}
