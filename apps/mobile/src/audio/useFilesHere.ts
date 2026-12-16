import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { BlobStore } from '../sync/blobs';

/**
 * Which of these files are on this device, as a value that changes when one
 * of them arrives, leaves or (on the web, where a file is read first) can be
 * played: a player follows its own files, so the hundreds that land in a
 * download do not each draw it again.
 */
export function useFilesHere(store: BlobStore | null | undefined, hashes: readonly string[]): string {
  // Once playable, always so here: a browser lets go of the files played longest ago, and asks for them again only when one is drawn.
  const playable = useRef(new Set<string>()).current;
  const subscribe = useCallback((heard: () => void) => {
    if (!store) return () => undefined;
    const stops = [store.onChange(heard), store.onUrlReady(heard)];
    return () => { for (const stop of stops) stop(); };
  }, [store]);
  const get = () => {
    if (!store) return '';
    let out = '';
    for (const hash of hashes) {
      if (!store.has(hash)) { out += '0'; continue; }
      if (store.isPlayable(hash)) playable.add(hash);
      out += playable.has(hash) ? '2' : '1';
    }
    return out;
  };
  return useSyncExternalStore(subscribe, get, get);
}
