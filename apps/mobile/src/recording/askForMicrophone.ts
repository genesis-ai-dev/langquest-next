// Asking for the microphone (useRecorder.ts).
import { AudioModule } from 'expo-audio';

/**
 * The microphone permission prompt takes the app out of `active` (iOS goes
 * `inactive`, Android `background`), which would read as leaving the app and
 * stop the very recording being asked for. While one is open, that is ignored.
 */
let asking = 0;

export async function askForMicrophone() {
  asking++;
  try { return await AudioModule.requestRecordingPermissionsAsync(); }
  finally { asking--; }
}

/** The prompt is open, so the app out of `active` is not the person leaving. */
export const microphonePromptOpen = (): boolean => asking > 0;
