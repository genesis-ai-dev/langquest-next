import { parseVector, type NearbyVector } from '@langquest-next/core/nearby';
import type { EventStore } from './types';

/** What nearby keeps of a stream in the store's meta: the vector of counted batches, and its numbers. */
export interface NearbyKept {
  vector(): Promise<NearbyVector>;
  vectorMeta(vector: NearbyVector): Record<string, string>;
  number(key: string): Promise<number>;
}

export function nearbyKept(store: EventStore, key: (what: string) => string): NearbyKept {
  return {
    /** A row that cannot be read reads as nothing: an entry too low is always safe, because it costs only re-sends. */
    async vector() {
      const raw = await store.meta(key('nearbyVector'));
      if (!raw) return new Map();
      try {
        return parseVector(JSON.parse(raw), { maxRanges: Infinity }) ?? new Map();
      } catch {
        return new Map();
      }
    },
    vectorMeta: (vector) => ({ [key('nearbyVector')]: JSON.stringify(Object.fromEntries(vector)) }),
    number: async (name) => Number((await store.meta(name)) ?? 0) || 0
  };
}
