import AsyncStorage from '@react-native-async-storage/async-storage';
import type { KeptTable } from '../storage/keptTable';
import { CACHE_PREFIX } from './bibleBrain';

/** Where this browser keeps Bible Brain's answers (store.ts): among its saved keys. A phone keeps them in a database (answersKept.native.ts). */
export const answersKept: KeptTable = {
  get: (key) => AsyncStorage.getItem(key),
  keep: (key, text) => AsyncStorage.setItem(key, text),
  keys: async () => (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(CACHE_PREFIX))
};
