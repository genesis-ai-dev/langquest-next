// Reading a kept draft, also one kept under another key by an app from before (useDraft.ts).
import AsyncStorage from '@react-native-async-storage/async-storage';

/** What is kept under `key`; else what is kept under `was`, which moves to `key`. */
export async function readDraft(key: string, was?: string): Promise<string | null> {
  const raw = await AsyncStorage.getItem(key);
  if (raw !== null || was === undefined) return raw;
  const old = await AsyncStorage.getItem(was);
  if (old === null) return null;
  await AsyncStorage.setItem(key, old);
  await AsyncStorage.removeItem(was);
  return old;
}
