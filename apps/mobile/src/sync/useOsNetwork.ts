import { useSyncExternalStore } from 'react';
import { onOsNetwork, osNetworkNow, type OsNetwork } from './osNetwork';

/**
 * The operating system's network state (osNetwork.ts), redrawn when it changes. In place of expo-network's
 * `useNetworkState`, which reads once and then trusts events that Android does not always send to an app that was
 * behind another one (osNetworkModel.ts).
 */
export function useOsNetwork(): OsNetwork {
  return useSyncExternalStore(onOsNetwork, osNetworkNow, osNetworkNow);
}
