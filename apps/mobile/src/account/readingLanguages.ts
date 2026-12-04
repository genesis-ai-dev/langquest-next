// Me → Languages I read (docs/decisions/2026-12-04-each-person-sees-their-languages-first.md):
// kept on this phone at once, so a review sorts by it offline, and sent to
// the person's own stream as `v1.ReadingLanguagesSet` through the account
// outbox, so a new phone brings it back (`get_user_state`'s readingLanguages).
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { cleanReading } from '../reference/readingModel';
import { userState } from '../server/account';
import { queueAccountAction } from './accountData';

const key = (actorId: string) => `reading-languages:${actorId}`;
const asked = new Set<string>();
const listeners = new Set<(actorId: string, list: string[]) => void>();

/** The person's languages as kept on this phone; null when none was ever kept here. */
export async function keptReading(actorId: string): Promise<string[] | null> {
  const raw = await AsyncStorage.getItem(key(actorId));
  if (raw === null) return null;
  try { return cleanReading(JSON.parse(raw) as string[]); } catch { return null; }
}

async function keep(actorId: string, list: string[]) {
  await AsyncStorage.setItem(key(actorId), JSON.stringify(list));
  for (const l of listeners) l(actorId, list);
}

/** Choose the person's languages: kept here now, sent when connected. An empty list means the app's language. */
export async function setReading(actorId: string, codes: readonly string[]): Promise<void> {
  const list = cleanReading(codes);
  await keep(actorId, list);
  await queueAccountAction(actorId, 'user_event', { type: 'v1.ReadingLanguagesSet', payload: { languages: list } },
    `${actorId}:v1.ReadingLanguagesSet:${Crypto.randomUUID()}`);
}

/**
 * On a phone that has kept no list for this person, the list their account
 * holds, if any. A list kept here (sent or still waiting to send) stays.
 */
export async function bringReading(actorId: string): Promise<void> {
  // Asked once a run: every screen that sorts uses the hook.
  if (asked.has(actorId) || await keptReading(actorId) !== null) return;
  asked.add(actorId);
  const { data, error } = await userState().then((r) => r, (e: unknown) => ({ data: null, error: e }));
  if (error) { asked.delete(actorId); return; }
  const list = (data as { readingLanguages?: unknown } | null)?.readingLanguages;
  if (Array.isArray(list) && await keptReading(actorId) === null) await keep(actorId, cleanReading(list.filter((x): x is string => typeof x === 'string')));
}

export function onReading(listener: (actorId: string, list: string[]) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
