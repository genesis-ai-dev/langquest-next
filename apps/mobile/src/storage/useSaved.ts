import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { savedValue, type Codec, type SavedValue } from './savedValue';

/** The value this device keeps under `key` (savedValue.ts). `codec` is a constant of the module that asks. */
export function useSaved<T>(key: string, codec: Codec<T>): { value: T; loaded: boolean; change: SavedValue<T>['change'] } {
  const saved = useMemo(() => savedValue(key, codec), [key, codec]);
  useEffect(() => saved.load(), [saved]);
  const { value, loaded } = useSyncExternalStore(saved.subscribe, saved.get, saved.get);
  return useMemo(() => ({ value, loaded, change: saved.change }), [value, loaded, saved]);
}
