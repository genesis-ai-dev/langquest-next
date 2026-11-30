import type { NetworkSignal } from './networkWake';

/**
 * The operating system's network state as the app keeps it (osNetwork.ts): its events, and reads the app asks for
 * where an event may never come. Android blocks a background app's network (targetSdk 35 and later), and while blocked
 * it tells the app there is no active network; back in front, it says only that the block lifted, which expo-network
 * does not pass on. A phone that left and rejoined Wi-Fi with LangQuest behind another app was told "no network" and
 * never told otherwise: Offline until the next change, with no sync, and Share nearby's radios on as if offline.
 */

/** expo-network's state: whether connected and reachable, and the kind of connection (`NetworkStateType`). */
export interface OsNetwork extends NetworkSignal {
  type?: string;
}

/** How often the app reads the state again while it says offline and the app is in front: a local call, no request. */
export const OFFLINE_REREAD_MS = 30_000;

/** A read as asked: how many events had come, and which read it is. */
export interface ReadToken {
  events: number;
  read: number;
}

/**
 * The latest state, from events and reads. A read answers some time after it is asked: an event that came in between
 * is newer, and so is a read asked after it that already answered, so either drops it (`finishRead` gives null).
 */
export interface NetworkTracker {
  readonly state: OsNetwork;
  event(s: OsNetwork): OsNetwork;
  startRead(): ReadToken;
  finishRead(token: ReadToken, s: OsNetwork): OsNetwork | null;
}

export function networkTracker(): NetworkTracker {
  let state: OsNetwork = {};
  let events = 0;
  let reads = 0;
  let applied = 0;
  return {
    get state() { return state; },
    event(s) {
      events += 1;
      state = s;
      return s;
    },
    startRead() {
      reads += 1;
      return { events, read: reads };
    },
    finishRead(token, s) {
      if (token.events !== events || token.read < applied) return null;
      applied = token.read;
      state = s;
      return s;
    }
  };
}

/** Whether two states say the same to the app: connected, reachable, and the kind of connection. */
export function sameNetwork(a: OsNetwork, b: OsNetwork): boolean {
  return a.isConnected === b.isConnected && a.isInternetReachable === b.isInternetReachable && a.type === b.type;
}
