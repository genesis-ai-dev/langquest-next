// Whether an account agreed, on this phone, that an AI from another company
// reads what it sends from help mode (LAN-642; the privacy policy's "What
// Claude gets"). Apple's guideline 5.1.2(i) asks an app to name such a reader
// and to get a yes before the first words go. Kept per account, as a shared
// phone has several; nobody signed in is asked each time, since nobody can
// say who agreed before. A yes that was not kept, or cannot be read, is asked
// for again.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteExpected } from '../diagnostics/report';

// Raise the version when who reads feedback, or what they get, changes: everyone is then asked again.
const keyOf = (actorId: string) => `feedback-ai-agreed:v1:${actorId}`;

/** `actorId` null: nobody is signed in on this phone. */
export async function aiAgreed(actorId: string | null): Promise<boolean> {
  if (actorId === null) return false;
  try {
    return (await AsyncStorage.getItem(keyOf(actorId))) === '1';
  } catch (e) {
    noteExpected('feedback: read agreement', e);
    return false;
  }
}

export async function keepAiAgreed(actorId: string | null): Promise<void> {
  if (actorId === null) return;
  await AsyncStorage.setItem(keyOf(actorId), '1').catch((e: unknown) => noteExpected('feedback: keep agreement', e, 'write'));
}
