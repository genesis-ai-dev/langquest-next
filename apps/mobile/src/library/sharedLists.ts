// What other organizations share, one list per kind (library/useLibrary.ts
// `useSharedItems`): the last list this phone kept, and the server's. Every
// hook asking for the same list at the same time shares one read: New
// language asked for some kinds three times as it opened, each read parsing
// the list and writing it back, and on a slow Android tablet that work held
// its six steps for 8 s (2026-12-09).
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { LibraryKind } from '@langquest-next/core';
import { noteExpected } from '../diagnostics/report';
import * as server from '../server/library';
import type { SharedItem } from './model';
import { SHARED_TEAMMATE_PREFIX } from './sharedKeys';

const keptKey = (kind: LibraryKind) => `library-shared:${kind}`;
const keptReads = new Map<string, Promise<SharedItem[] | null>>();
const serverReads = new Map<string, Promise<SharedItem[]>>();

/** One read under `key` at a time: a caller asking while one is under way is given that one. */
function once<T>(reads: Map<string, Promise<T>>, key: string, read: () => Promise<T>): Promise<T> {
  const under = reads.get(key);
  if (under) return under;
  const p = read().finally(() => reads.delete(key));
  reads.set(key, p);
  return p;
}

/** The list of this kind this phone last kept, or null when it has none. */
export function keptSharedList(kind: LibraryKind): Promise<SharedItem[] | null> {
  return once(keptReads, kind, async () => {
    const raw = await AsyncStorage.getItem(keptKey(kind));
    return raw ? (JSON.parse(raw) as SharedItem[]) : null;
  });
}

/**
 * The server's list of this kind, without this organization's own. It is
 * kept on the phone for offline after it is given, not before: on Android
 * each write waits its turn behind every other.
 */
export function serverSharedList(kind: LibraryKind, orgId: string): Promise<SharedItem[]> {
  return once(serverReads, `${kind}|${orgId}`, async () => {
    const { data, error } = await server.allSharedItems(kind);
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    const list = ((data ?? []) as SharedItem[]).filter((r) => r.org_id !== orgId);
    void keep(kind, list);
    return list;
  });
}

async function keep(kind: LibraryKind, list: SharedItem[]): Promise<void> {
  await AsyncStorage.setItem(keptKey(kind), JSON.stringify(list)).catch((e: unknown) => noteExpected('shared library', e));
  // The server's list replaces any rows a teammate's phone gave (review item 9).
  await AsyncStorage.removeItem(`${SHARED_TEAMMATE_PREFIX}${kind}`).catch((e: unknown) => noteExpected('shared library', e));
}
