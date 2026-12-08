// Me → Languages I know (docs/decisions/2026-12-04-each-person-sees-their-languages-first.md):
// kept on this phone at once, so a review sorts by it offline. The sheet
// (KnownSheet.tsx) also sends it to the person's own stream, so a new phone
// brings it back here (`get_user_state`'s languagesKnown).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { cleanKnown } from '../reference/knownModel';
import { userState } from '../server/account';

const key = (actorId: string) => `languages-known:${actorId}`;
const asked = new Set<string>();
const listeners = new Set<(actorId: string, list: string[]) => void>();

/** The person's languages as kept on this phone; null when none was ever kept here. */
export async function keptKnown(actorId: string): Promise<string[] | null> {
  const raw = await AsyncStorage.getItem(key(actorId));
  if (raw === null) return null;
  try { return cleanKnown(JSON.parse(raw) as string[]); } catch { return null; }
}

async function keep(actorId: string, list: string[]) {
  await AsyncStorage.setItem(key(actorId), JSON.stringify(list));
  for (const l of listeners) l(actorId, list);
}

/** Keep the person's languages on this phone (an empty list means the app's language); the sheet also sends them (`recordUserSetting`). */
export async function keepKnown(actorId: string, codes: readonly string[]): Promise<string[]> {
  const list = cleanKnown(codes);
  await keep(actorId, list);
  return list;
}

/**
 * On a phone that has kept no list for this person, the list their account
 * holds, if any. A list kept here (sent or still waiting to send) stays.
 */
export async function bringKnown(actorId: string): Promise<void> {
  // Asked once a run: every screen that sorts uses the hook.
  if (asked.has(actorId) || await keptKnown(actorId) !== null) return;
  asked.add(actorId);
  const { data, error } = await userState().then((r) => r, (e: unknown) => ({ data: null, error: e }));
  if (error) { asked.delete(actorId); return; }
  const list = (data as { languagesKnown?: unknown } | null)?.languagesKnown;
  if (Array.isArray(list) && await keptKnown(actorId) === null) await keep(actorId, cleanKnown(list.filter((x): x is string => typeof x === 'string')));
}

export function onKnown(listener: (actorId: string, list: string[]) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
