// The device side of sources: the Bible Brain client with its answers kept
// on this device (answersKept.ts), and the person's own Bibles (among the
// saved keys, per account, organization and language). Account deletion
// forgets the keys that name the account (accountDeletion.ts); kept Bible
// Brain answers are public text, shared by every account on the phone.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteExpected } from '../diagnostics/report';
import { writeFailureCode } from '../drafts/draftFailure';
import { reportsServer } from '../reports/reportsServer';
import { limitedFetch } from '../server/sessionSafeFetch';
import { answersKept } from './answersKept';
import { BibleBrainClient, CACHE_PREFIX, textKey, type JsonCache } from './bibleBrain';

const kept = new Set<string>();
export const listeners = new Set<() => void>();
const notify = () => { for (const l of listeners) l(); };
let indexed: Promise<void> | null = null;

/** One listing of kept answers, so "on this phone" can be said without waiting. */
export function loadKeptIndex(): Promise<void> {
  indexed ??= answersKept.keys()
    .then((keys) => { for (const k of keys) kept.add(k); notify(); })
    .catch(() => undefined);
  return indexed;
}

const isHere = (k: string) => { if (!kept.has(k)) { kept.add(k); notify(); } };

const cache: JsonCache = {
  get: async (k) => {
    const text = await answersKept.get(k);
    // Found before the listing was done, or though it failed.
    if (text !== null) isHere(k);
    return text;
  },
  set: async (k, v) => {
    // The client answers all the same: a chapter that could not be kept is still shown (`textKept` says it is not here).
    try { await answersKept.keep(k, v); } catch (e) { noteExpected('bible answers: keep', e, writeFailureCode(e)); throw e; }
    isHere(k);
  }
};

/**
 * Null on a phone build that has no Worker address (EXPO_PUBLIC_API_URL): explore then says Bible Brain isn't set up.
 * Each request is held to the app's time limit and stopped when the network changes (`limitedFetch`,
 * docs/decisions/2026-11-26-every-request-ends-and-a-network-change-stops-it.md). Before, a link asked for while the
 * Wi-Fi dropped never answered on Android, and the download of a book's reference audio waited on it until the app
 * was closed (Acts, 2026-12-02).
 */
export const bibleBrain: BibleBrainClient | null = reportsServer ? new BibleBrainClient({ ...reportsServer, fetch: limitedFetch }, cache) : null;

/** A chapter's Bible Brain text is on this phone. */
export function textKept(filesetId: string, book: string, chapter: number): boolean {
  return kept.has(CACHE_PREFIX + textKey(filesetId, book, chapter));
}

// ---- My Bibles ------------------------------------------------------------------------------

/** A Bible the translator chose for themselves: a library source, or one explored on Bible Brain. */
export interface MyBible {
  itemId: string;
  kind: 'library' | 'biblebrain';
  name: string;
  abbreviation: string;
  language: string;
  bibleId?: string;
}

export const myKey = (actorId: string, orgId: string, languageId: string) => `my-bibles:${actorId}:${orgId}:${languageId}`;
export const myListeners = new Set<() => void>();

export async function readMine(key: string): Promise<MyBible[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    const list = raw ? (JSON.parse(raw) as MyBible[]) : [];
    return Array.isArray(list) ? list.filter((b) => b && typeof b.itemId === 'string') : [];
  } catch {
    return [];
  }
}

