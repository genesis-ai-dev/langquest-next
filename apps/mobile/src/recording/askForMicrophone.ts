// Asking for the microphone (useRecorder.ts).
import { AudioModule } from 'expo-audio';
import { Platform } from 'react-native';

/**
 * The microphone permission prompt takes the app out of `active` (iOS goes
 * `inactive`, Android `background`), which would read as leaving the app and
 * stop the very recording being asked for. While one is open, that is ignored,
 * here and by Share nearby (useNearbyWhileOpen.native.ts).
 */
let asking = 0;

export async function askForMicrophone() {
  asking++;
  try { return await granted() ?? await AudioModule.requestRecordingPermissionsAsync(); }
  finally { asking--; }
}

/**
 * On Android, the permission already given, read without asking. Many Androids
 * (15 does, the newest 16 does not) take the app off the screen for a moment
 * to answer the question even then, which turned Share nearby's radios off and
 * cut its session at every recording (2026-12-29). Null asks: not given yet, not read, or an iPhone or
 * a browser, which answer at once.
 */
async function granted() {
  if (Platform.OS !== 'android') return null;
  const now = await AudioModule.getRecordingPermissionsAsync().catch(() => null);
  return now?.granted ? now : null;
}

/** The prompt is open, so the app out of `active` is not the person leaving. */
export const microphonePromptOpen = (): boolean => asking > 0;
