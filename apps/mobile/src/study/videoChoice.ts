// This person's choice, on this phone, whether videos download with the
// passages they keep, where the admin lets each person choose
// (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md).
// Kept on the phone (`videos-download:<org>/<language>`), as a phone's own
// room is its own; on until turned off.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteExpected } from '../diagnostics/report';

const KEY = 'videos-download:';
const known = new Map<string, boolean | null>();
const listeners = new Set<() => void>();

const keyOf = (orgId: string, languageId: string) => `${orgId}/${languageId}`;

/** This person's choice for the language: null while it is read, or when they never chose. */
export function videoChoice(orgId: string, languageId: string): boolean | null {
  const k = keyOf(orgId, languageId);
  if (!known.has(k)) {
    known.set(k, null);
    void AsyncStorage.getItem(KEY + k).then((v) => {
      if (v === null || known.get(k) !== null) return;
      known.set(k, v === '1');
      listeners.forEach((f) => f());
    }).catch((e: unknown) => noteExpected('video choice: read', e));
  }
  return known.get(k) ?? null;
}

export function setVideoChoice(orgId: string, languageId: string, on: boolean): void {
  const k = keyOf(orgId, languageId);
  known.set(k, on);
  listeners.forEach((f) => f());
  void AsyncStorage.setItem(KEY + k, on ? '1' : '0').catch((e: unknown) => noteExpected('video choice: write', e));
}

export function onVideoChoice(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}
