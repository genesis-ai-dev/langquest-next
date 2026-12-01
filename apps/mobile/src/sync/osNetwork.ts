import * as Network from 'expo-network';
import { AppState } from 'react-native';
import { noteExpected } from '../diagnostics/report';
import { saysOffline } from './networkWake';
import { networkTracker, OFFLINE_REREAD_MS, sameNetwork, type OsNetwork } from './osNetworkModel';

export type { OsNetwork } from './osNetworkModel';

/**
 * The operating system's network state, one copy for the whole app (useOsNetwork.ts, wake.ts): expo-network's events,
 * and its state read again where an event may never come (osNetworkModel.ts says why). Read when the first listener
 * comes, when the app is back in front, when someone presses Sync now (`readOsNetworkAgain`), and every
 * `OFFLINE_REREAD_MS` while it says offline and the app is in front. A read that changes nothing tells no one. Listens
 * only while someone listens.
 */

type Listener = (s: OsNetwork) => void;

const listeners = new Set<Listener>();
let tracker = networkTracker();
let running: { stop: () => void; arm: () => void; read: () => void } | null = null;

function tell(s: OsNetwork): void {
  for (const hear of [...listeners]) hear(s);
}

function start(): NonNullable<typeof running> {
  let timer: ReturnType<typeof setInterval> | null = null;
  const read = () => {
    const token = tracker.startRead();
    Network.getNetworkStateAsync().then((s) => {
      const before = tracker.state;
      const next = tracker.finishRead(token, s);
      if (next && !sameNetwork(before, next)) {
        tell(next);
        arm();
      }
    }, (e: unknown) => noteExpected('network state', e));
  };
  // Only while it says offline: online, nothing goes stale that a read would mend, and no timer runs.
  const arm = () => {
    const offline = saysOffline(tracker.state);
    if (offline && !timer) timer = setInterval(() => { if (AppState.currentState === 'active') read(); }, OFFLINE_REREAD_MS);
    if (!offline && timer) { clearInterval(timer); timer = null; }
  };
  const subscription = Network.addNetworkStateListener((s) => {
    tell(tracker.event(s));
    arm();
  });
  const app = AppState.addEventListener('change', (state) => { if (state === 'active') read(); });
  read();
  return {
    stop: () => {
      subscription.remove();
      app.remove();
      if (timer) clearInterval(timer);
    },
    arm,
    read
  };
}

/** Be told each event, and each read that changes the state. Returns the unsubscribe. */
export function onOsNetwork(hear: Listener): () => void {
  listeners.add(hear);
  running ??= start();
  return () => {
    listeners.delete(hear);
    if (listeners.size > 0 || !running) return;
    running.stop();
    running = null;
    tracker = networkTracker();
  };
}

/** The state as last heard or read; `{}` (unknown, which is not offline) before the first. */
export function osNetworkNow(): OsNetwork {
  return tracker.state;
}

/** Read the state again now: Sync now, where the person says the phone is online and the app may not know it. */
export function readOsNetworkAgain(): void {
  running?.read();
}
