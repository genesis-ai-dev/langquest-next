import * as Updates from 'expo-updates';
import { Platform } from 'react-native';
import { BUILD_ID } from '../build/webBuild';

/** A development launch has no build to name: each one counts as new. */
const LAUNCH = `launch:${Date.now()}`;

/** This build of the app: the commit a web page was built from, or a phone's runtime and update. */
export function appBuild(): string {
  if (__DEV__) return LAUNCH;
  if (Platform.OS === 'web') return BUILD_ID || LAUNCH;
  return Updates.updateId ? `${Updates.runtimeVersion ?? ''}:${Updates.updateId}` : LAUNCH;
}

/**
 * A development launch's name, for the lines a phone keeps of each passage
 * (decisions.md 143): each launch works them out again, so changed code is
 * seen at once. A release works them out again only under a new
 * `LINES_VERSION`.
 */
export const DEV_LAUNCH: string | undefined = __DEV__ ? LAUNCH : undefined;
