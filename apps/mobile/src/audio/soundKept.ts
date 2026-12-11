import AsyncStorage from '@react-native-async-storage/async-storage';
import { isSoundKey } from './soundKeys';

/**
 * Where this browser keeps what it worked out about recordings' sound
 * (barsStore.ts, loudnessStore.ts): among its saved keys, as its SQLite holds
 * no third database (storage/store.ts). Those share the browser's few
 * megabytes with the drafts, so past MOST they are let go of, once as the
 * page starts: a browser can work any of them out again from the recording.
 * A phone, which cannot always, keeps them in a database (soundKept.native.ts).
 */
const MOST = 4000;

let ready: Promise<void> | undefined;
function letGo(): Promise<void> {
  ready ??= (async () => {
    const keys = (await AsyncStorage.getAllKeys()).filter(isSoundKey);
    if (keys.length > MOST) await AsyncStorage.multiRemove(keys);
  })().catch(() => { /* tried again when the page next starts */ });
  return ready;
}

export async function keptSound(key: string): Promise<string | null> {
  await letGo();
  return AsyncStorage.getItem(key);
}

export async function keepSound(key: string, text: string): Promise<void> {
  await letGo();
  await AsyncStorage.setItem(key, text);
}
