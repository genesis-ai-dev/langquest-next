import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';
import { localPersonHolds } from './localPerson';
import { secureStorage } from './secureStorage';
import { sessionStorageKey } from './sessionKey';
import { answerAtOnceWhileOffline, sessionSafeFetch, type RenewalWatch } from './sessionSafeFetch';
import { signOutThisDevice } from './signOut';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anon = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

/**
 * Why this build cannot reach a server, or null when it can.
 *
 * `EXPO_PUBLIC_*` is inlined at bundle time, so a build made without those
 * values has them `undefined` here forever; an EAS build never sees `.env`
 * because it is gitignored. This used to `throw` at module scope, which is
 * the worst possible way to say so: the import fails, `registerRootComponent`
 * never runs, and the release app is a white screen with nothing to read.
 * Report it as a value and let `App` put it on the screen. The one release
 * build allowed a local server is `npm run export:web -- development`, which
 * sets EXPO_PUBLIC_LOCAL_RELEASE for the web smoke test against a local stack.
 */
export const supabaseConfigError: string | null = !url || !anon
  // i18n-ignore: for the developer who made the build (it names env vars); computed before any language is chosen
  ? 'This build has no server configuration. EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY were not set when it was built (see apps/mobile/.env.example).'
  : !__DEV__ && process.env.EXPO_PUBLIC_LOCAL_RELEASE !== '1' && /^https?:\/\/(127\.0\.0\.1|localhost|10\.0\.2\.2|192\.168\.)/.test(url)
    // i18n-ignore: for the developer who made the build (a local server URL in a device build)
    ? `This build points at ${url}, which only exists on a developer machine. A device build needs the hosted Supabase URL.`
    : null;

/** Where Storage objects live, for native uploads that bypass the JS heap. */
export const supabaseUrl = url ?? 'https://unconfigured.invalid';
export const supabaseAnonKey = anon ?? 'unconfigured';

/** Where the session is kept (sessionKey.ts). */
export const SESSION_KEY = sessionStorageKey(supabaseUrl);

/**
 * A Supabase client that keeps its sign-in through a busy network, sends
 * nothing as no one while the sign-in waits to renew, and answers at once
 * offline instead of after half a minute of retries (sessionSafeFetch.ts).
 * The phone's own client also sends nothing as no one while a local person
 * holds the phone (docs/nearby-sync-plan.md 14.1, 5 "Requests"): they have
 * no session until first contact, and a request as no one would be refused,
 * not offline, which would mark their work as refused. A helper's code made
 * for them is the one exception (sessionSafeFetch.ts).
 */
function clientAt(storageKey: string, autoRefreshToken: boolean, main = false) {
  const watch: RenewalWatch = { failedAt: null };
  const hasSavedSession = async () => (await secureStorage.getItem(storageKey)) !== null;
  const client = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { storage: secureStorage, storageKey, autoRefreshToken, persistSession: true, detectSessionInUrl: false },
    // Every answer to the heartbeat says the server is still there (reachability.ts):
    // a shorter beat than the default 25 s, so the app's own check rarely has to ask.
    realtime: { heartbeatIntervalMs: 15_000 },
    global: {
      fetch: sessionSafeFetch({
        anonKey: supabaseAnonKey, watch, hasSavedSession,
        ...(main ? { localPersonHolds } : {})
      })
    }
  });
  answerAtOnceWhileOffline(client.auth, { watch, readSaved: () => secureStorage.getItem(storageKey) });
  savedSessions.set(client, hasSavedSession);
  return client;
}

/** Each client's question "is a sign-in still saved?", for a call that finds no token (`hasSavedSignIn`). */
const savedSessions = new WeakMap<object, () => Promise<boolean>>();

/**
 * Whether this client's storage still holds a sign-in. A client that finds no
 * session while this says yes is waiting to renew one, which is offline, not
 * signed out (accessToken.ts, as sessionSafeFetch.ts says for the database).
 */
export function hasSavedSignIn(client: object): Promise<boolean> {
  return savedSessions.get(client)?.() ?? Promise.resolve(false);
}

// A placeholder keeps `createClient` from throwing when the config is
// missing; nothing calls it, because App shows the error instead.
export const supabase = clientAt(SESSION_KEY, true, true);

/** Sign out of this device only, online or not (signOut.ts, decision 87). */
export function signOutHere(): Promise<void> {
  return signOutThisDevice(supabase, secureStorage, SESSION_KEY);
}

/**
 * A client for someone signed out of this phone whose work is still to
 * go (decisions.md 60). Its session lives under `storageKey`, so a renewed
 * token is kept there and survives a restart; it renews only when used.
 */
export function clientKeptAt(storageKey: string) {
  return clientAt(storageKey, false);
}
