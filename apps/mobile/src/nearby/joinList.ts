import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteExpected } from '../diagnostics/report';

/**
 * A join offline whose download list this phone has not shown yet (docs/offline-content-plan.md section 7): the
 * passages the teammate chose for the newcomer, kept from the grant until the list for them is shown on the Map
 * (map/JoinList.native.tsx), where the newcomer chooses what comes with them. In the phone's own storage: it names
 * passages only, and goes once the list was answered or closed.
 */
const JOIN_LIST_KEY = (orgId: string, languageId: string) => `join-list:${orgId}/${languageId}`;

/** The join gave these passages: their list is still to show. Never throws, since a join does not fail over it. */
export async function noteJoinList(orgId: string, languageId: string, unitIds: readonly string[]): Promise<void> {
  if (unitIds.length === 0) return;
  await AsyncStorage.setItem(JOIN_LIST_KEY(orgId, languageId), JSON.stringify([...unitIds])).catch((e: unknown) => noteExpected('join list: write', e));
}

/** The passages whose list is still to show; null when there is none. */
export async function readJoinList(orgId: string, languageId: string): Promise<string[] | null> {
  try {
    const raw: unknown = JSON.parse((await AsyncStorage.getItem(JOIN_LIST_KEY(orgId, languageId))) ?? 'null');
    const ids = Array.isArray(raw) ? raw.filter((u): u is string => typeof u === 'string' && u.length > 0) : [];
    return ids.length ? ids : null;
  } catch (e) {
    noteExpected('join list: read', e);
    return null;
  }
}

/** The list was answered or closed: it is not shown again by itself. */
export async function clearJoinList(orgId: string, languageId: string): Promise<void> {
  await AsyncStorage.removeItem(JOIN_LIST_KEY(orgId, languageId)).catch((e: unknown) => noteExpected('join list: clear', e));
}
