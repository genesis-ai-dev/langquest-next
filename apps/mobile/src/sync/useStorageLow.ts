// The mark of a device almost out of room, for screens to follow (storageLow.ts).
import { useSyncExternalStore } from 'react';
import { onStorageLow, storageLow } from './storageLow';

/** The free space when it is low, else null. */
export function useStorageLow(): number | null {
  return useSyncExternalStore(onStorageLow, storageLow, () => null);
}
