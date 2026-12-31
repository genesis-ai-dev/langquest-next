import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { savedSession } from '../session/authState';
import { afterMiss, isPattern, isPicture, lockFor, parseLocks, parseMisses, patternSecret, takenPictures, waitLeft, type Lock, type Wrap } from '../session/lockModel';
import { addressHash, ITERATIONS, newDataKey, openWrap, seal, unseal, withWrap, type Random, type Rounds } from '../session/sealModel';
import { signingOutByChoice } from '../session/signOutCause';
import { reportError } from '../diagnostics/report';
import { localPersonIs, LOCAL_PERSON_KEY, parseLocalPerson } from '../session/localPersonModel';
import { holdsPhone } from '../session/identityModel';
import { findKeysKey } from './nearbySecrets';
import { secureStorage } from './secureStorage';
import { SESSION_KEY, supabase } from './supabase';

/**
 * Signing out of a phone locks the person's sign-in on it, so they sign back
 * in with their password or a pattern, with no connection (decisions.md 168;
 * sealModel.ts has the cryptography and what it guards against). Sign In
 * names nobody: each person with a pattern is a picture they chose, so a
 * phone that is taken shows how many signed out here, never who. A browser
 * forgets everything on sign-out instead (forgetBrowser.ts), so the web
 * build takes lock.web.ts.
 *
 * The locks, each person's data key and their sealed session live in the
 * Keychain or Keystore with the session itself (secureStorage.ts); only the
 * count of wrong guesses and the phone's salt are plain.
 *
 * A person's nearby discovery keys (nearbySecrets.ts) are sealed with their
 * session and come back with it, since only their own Share nearby uses them;
 * the install key and the certificates are not (docs/nearby-sync-plan.md 5.5,
 * Carl's answer 5, decisions.md 168 as amended). They are written only by
 * `keepFindKeys`, while their person is the one signed in; at a sign-out the
 * server forces, src/nearby/nearbySignOut.ts drops them.
 */
export const LOCKS_ON_SIGN_OUT = Platform.OS !== 'web';

const LOCKS = 'locks';
const PHONE_SALT = 'lock-phone-salt';
const keyFor = (actorId: string) => `lock-key:${actorId}`;
const sessionFor = (actorId: string) => `locked-session:${actorId}`;
const missesFor = (actorId: string) => `lock-misses:${actorId}`;
const findKeysSealedFor = (actorId: string) => `locked-find-keys:${actorId}`;

const random: Random = (n) => Crypto.getRandomBytes(n);

let writes: Promise<unknown> = Promise.resolve();
const changed = new Set<() => void>();
/** One change to the locks at a time; listeners hear about it after. */
function serial<T>(fn: () => Promise<T>): Promise<T> {
  return inTurn(fn).finally(() => { for (const l of changed) l(); });
}
/** In the same queue as `serial`, telling no listener: for writes that change no lock. */
function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  const next = writes.then(fn);
  writes = next.catch(() => {});
  return next;
}
async function readLocks(): Promise<Lock[]> {
  return parseLocks(await secureStorage.getItem(LOCKS));
}
async function writeLocks(list: Lock[]): Promise<void> {
  if (list.length > 0) await secureStorage.setItem(LOCKS, JSON.stringify(list));
  else await secureStorage.removeItem(LOCKS);
}
async function phoneSalt(): Promise<string> {
  const had = await AsyncStorage.getItem(PHONE_SALT);
  if (had) return had;
  const salt = newDataKey(random);
  await AsyncStorage.setItem(PHONE_SALT, salt);
  return salt;
}

/** Be told when anyone's lock changes. Returns the unsubscribe. */
export function onLocksChanged(listener: () => void): () => void {
  changed.add(listener);
  return () => { changed.delete(listener); };
}

const remembered = new Set<(actorId: string, password: string) => void>();
/**
 * Told of each password remembered here, once it is (signing in, Edit Profile, a reset link, a
 * password set for backups): Backups wrap a kept folder's key for it (docs/backups.md).
 */
export function onPasswordRemembered(listener: (actorId: string, password: string) => void): () => void {
  remembered.add(listener);
  return () => { remembered.delete(listener); };
}

/**
 * This person's data key, kept in the clear (in the Keychain or Keystore)
 * while they are signed in, as their session is. A new key makes their old
 * wraps and anything sealed under the old key useless, so those go.
 */
async function dataKey(actorId: string): Promise<string> {
  const had = await secureStorage.getItem(keyFor(actorId));
  if (had) return had;
  const key = newDataKey(random);
  await secureStorage.setItem(keyFor(actorId), key);
  await secureStorage.removeItem(sessionFor(actorId));
  await writeLocks((await readLocks()).map((l) => (l.actorId === actorId ? { ...l, wraps: [] } : l)));
  return key;
}

/** How far a password's stretching has gone, in rounds, of all it takes: for a bar while it is checked or set. */
export type Stretching = (done: number, total: number) => void;

/** One bar over one or more stretches of a password: their rounds counted as they go, against the total planned. */
function meter(total: number, progress?: Stretching): Rounds | undefined {
  if (!progress || total <= 0) return undefined;
  let done = 0;
  progress(0, total);
  return (rounds) => { done = Math.min(total, done + rounds); progress(done, total); };
}

/** The rounds opening a lock's password wrap takes (stored per wrap). */
const roundsToOpen = (lock: { wraps: readonly { kind: string; iterations: number }[] }) =>
  lock.wraps.filter((w) => w.kind === 'password').reduce((n, w) => n + w.iterations, 0);

async function addWrap(actorId: string, kind: Wrap['kind'], secret: string, address?: string, rounds?: Rounds): Promise<void> {
  const key = await dataKey(actorId);
  const list = await readLocks();
  const lock = list.find((l) => l.actorId === actorId) ?? { actorId, wraps: [] };
  const next = await withWrap({ ...lock, ...(address ? { address: addressHash(await phoneSalt(), address) } : {}) }, kind, secret, key, random, ITERATIONS, rounds);
  await writeLocks([...list.filter((l) => l.actorId !== actorId), next]);
}

/**
 * After signing in or setting a password online: that password signs them
 * back in here offline. The same password as before opens the key they had,
 * so a pattern they chose with it still works.
 */
export function rememberPassword(actorId: string, address: string, password: string, rounds?: Rounds): Promise<void> {
  if (!LOCKS_ON_SIGN_OUT) return Promise.resolve();
  return serial(async () => {
    if (!await secureStorage.getItem(keyFor(actorId))) {
      const lock = (await readLocks()).find((l) => l.actorId === actorId);
      const before = lock ? await openWrap(lock, 'password', password, rounds) : null;
      if (before) await secureStorage.setItem(keyFor(actorId), before);
    }
    await addWrap(actorId, 'password', password, address, rounds);
  }).then(() => { for (const l of remembered) l(actorId, password); })
    .catch((e: unknown) => { reportError('lock: remember password', e); });
}

/**
 * Their email changed on Edit Profile (LAN-304): the password they sign back
 * in with here is typed beside the new address from now on, so the lock is
 * found by that. Nothing else changes, so a pattern stays good.
 */
export function rememberAddress(actorId: string, address: string): Promise<void> {
  if (!LOCKS_ON_SIGN_OUT) return Promise.resolve();
  return serial(async () => {
    const list = await readLocks();
    const lock = list.find((l) => l.actorId === actorId);
    if (!lock) return;
    const hashed = addressHash(await phoneSalt(), address);
    await writeLocks(list.map((l) => (l === lock ? { ...l, address: hashed } : l)));
  }).catch((e: unknown) => { reportError('lock: new address', e); });
}

/**
 * Signed in on this phone by any way but the lock (a password, a code, an
 * invite): a session sealed for them earlier is not theirs to come back to
 * any more, so it goes. Their key and wraps stay.
 */
export function signedInHere(actorId: string): Promise<void> {
  if (!LOCKS_ON_SIGN_OUT) return Promise.resolve();
  return serial(async () => {
    if (await secureStorage.getItem(sessionFor(actorId)) !== null) await secureStorage.removeItem(sessionFor(actorId));
    // Sealed discovery keys go with it; this sign-in reached the server, and its next certificate answer brings them back.
    if (await secureStorage.getItem(findKeysSealedFor(actorId)) !== null) await secureStorage.removeItem(findKeysSealedFor(actorId));
  }).catch((e: unknown) => { reportError('lock: signed in', e); });
}

/** What this person can sign back in with on this phone; empty when they must choose a pattern first. */
export async function lockWays(actorId: string): Promise<Wrap['kind'][]> {
  if (!LOCKS_ON_SIGN_OUT) return [];
  await writes;
  // Wraps around an old key open nothing: they count only while the key they wrap is here.
  if (!await secureStorage.getItem(keyFor(actorId))) return [];
  return (await readLocks()).find((l) => l.actorId === actorId)?.wraps.map((w) => w.kind) ?? [];
}

/** Pictures someone else on this phone already has, and this person's own, if any. */
export async function lockPictures(actorId: string): Promise<{ taken: number[]; mine: number | null }> {
  await writes;
  const list = await readLocks();
  const mine = list.find((l) => l.actorId === actorId)?.picture;
  return { taken: takenPictures(list, actorId), mine: isPicture(mine) ? mine : null };
}

export type PatternChoice = { kind: 'ok' } | { kind: 'pictureTaken' };

/**
 * Choose the picture and pattern this person signs back in with. Two people
 * on one phone never share a picture; they may share a pattern, since the
 * picture says whose lock to open.
 */
export function setLockPattern(actorId: string, dots: readonly number[], picture: number): Promise<PatternChoice> {
  return serial(async (): Promise<PatternChoice> => {
    if (!isPicture(picture) || takenPictures(await readLocks(), actorId).includes(picture)) return { kind: 'pictureTaken' };
    await addWrap(actorId, 'pattern', patternSecret(dots));
    await writeLocks((await readLocks()).map((l) => (l.actorId === actorId ? { ...l, picture } : l)));
    return { kind: 'ok' };
  });
}

/** Seal a session under the person's key; throws when they have nothing to come back with. */
async function sealUnderKey(actorId: string, raw: string): Promise<void> {
  const key = await secureStorage.getItem(keyFor(actorId));
  const lock = (await readLocks()).find((l) => l.actorId === actorId);
  if (!key || !lock?.wraps.length) throw new Error('No password or pattern to lock with.');
  await secureStorage.setItem(sessionFor(actorId), JSON.stringify(seal(key, raw, random)));
}

/**
 * The person's discovery keys go under their key with their session, and never stay in the
 * clear once they are signed out: with no key to seal them under, they simply go, and the next
 * certificate answer brings them back. Inside `serial`.
 */
async function sealFindKeys(actorId: string): Promise<void> {
  const raw = await secureStorage.getItem(findKeysKey(actorId));
  if (raw === null) return;
  const key = await secureStorage.getItem(keyFor(actorId));
  if (key) await secureStorage.setItem(findKeysSealedFor(actorId), JSON.stringify(seal(key, raw, random)));
  await secureStorage.removeItem(findKeysKey(actorId));
}

/**
 * Keep this person's discovery keys (nearbySecrets.ts) in the clear, or drop them (`null`). A
 * write lands only while the session stored here is theirs: a certificate answer that comes back
 * after they signed out (sealed above, at sign-out) or after someone else signed in is dropped,
 * and their next answer once they are back brings the keys again. In the same queue as sign-out,
 * which never waits on the network, so neither can hold the other up. Answers whether it was kept.
 *
 * A local person (docs/nearby-sync-plan.md 14.1, 5) has no session: their key comes in the grant
 * that let them in, and later by hand-on. It lands while no session is stored here and the local
 * person's record, granted, is theirs; once first contact gives them a session it is theirs as
 * anyone's is, and their sign-out seals it above.
 */
export function keepFindKeys(actorId: string, raw: string | null): Promise<boolean> {
  return inTurn(async () => {
    if (raw === null) { await secureStorage.removeItem(findKeysKey(actorId)); return true; }
    const session = savedSession(await secureStorage.getItem(SESSION_KEY));
    if (session ? session.user.id !== actorId : !localPersonIs(parseLocalPerson(await secureStorage.getItem(LOCAL_PERSON_KEY)), actorId)) return false;
    await secureStorage.setItem(findKeysKey(actorId), raw);
    return true;
  });
}

/** Has anyone signed out of this phone with a lock to come back to? Then it is no phone with nobody on it (14.1, 3). */
export async function anyLocks(): Promise<boolean> {
  await writes;
  return (await readLocks()).length > 0;
}

/** Back at sign-in from the lock, with the key that opened it. Inside `serial`. */
async function unsealFindKeys(actorId: string, key: string): Promise<void> {
  const raw = unseal(key, await secureStorage.getItem(findKeysSealedFor(actorId)));
  if (raw !== null) await secureStorage.setItem(findKeysKey(actorId), raw);
  await secureStorage.removeItem(findKeysSealedFor(actorId));
}

/**
 * Sign out of this phone, locked, asking the server nothing: the session is
 * sealed with the person's key and only their password or pattern opens it
 * again. Nothing queued goes anywhere; it is still here when they are back.
 */
export function lockAndSignOut(actorId: string): Promise<void> {
  return signingOutByChoice(async () => {
    await supabase.auth.stopAutoRefresh();
    try {
      await serial(async () => {
        const raw = await secureStorage.getItem(SESSION_KEY);
        if (raw) await sealUnderKey(actorId, raw);
        await sealFindKeys(actorId);
        await secureStorage.removeItem(keyFor(actorId));
        await secureStorage.removeItem(SESSION_KEY);
      });
      // Nothing stored now: this forgets the session in memory and tells the app, with no server call.
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
    } finally {
      void supabase.auth.startAutoRefresh();
    }
  });
}

/**
 * The session a hand-over keeps for the courier (decisions.md 60) is sealed
 * too, so its owner can come back with it. The key stays in the clear while
 * the courier holds the session in the clear anyway; when the courier is
 * done, `keepLockedAfterHandOver` seals its last copy and drops the key.
 */
export function sealHandedOver(actorId: string, raw: string): Promise<void> {
  if (!LOCKS_ON_SIGN_OUT) return Promise.resolve();
  return serial(async () => {
    // Sign Out asks for a way back first; without one the hand-over goes on as before.
    if (await secureStorage.getItem(keyFor(actorId)) === null) { await sealFindKeys(actorId); return; }
    await sealUnderKey(actorId, raw);
    await sealFindKeys(actorId);
  });
}

/**
 * The courier sent everything (decisions.md 60). With a lock here the
 * session stays good, sealed in its latest form, so its owner can still
 * come back to this phone offline; without one, the caller ends it.
 */
export function keepLockedAfterHandOver(actorId: string, raw: string | null): Promise<boolean> {
  if (!LOCKS_ON_SIGN_OUT) return Promise.resolve(false);
  return serial(async () => {
    if (!raw || await secureStorage.getItem(sessionFor(actorId)) === null) return false;
    await sealUnderKey(actorId, raw);
    await secureStorage.removeItem(keyFor(actorId));
    return true;
  }).catch((e: unknown) => { reportError('lock: hand-over done', e); return false; });
}

/** The server ended the session a hand-over kept: no lock can bring it back, so the lock's copy goes with it. */
export function dropLockedSession(actorId: string): Promise<void> {
  if (!LOCKS_ON_SIGN_OUT) return Promise.resolve();
  return serial(async () => {
    await secureStorage.removeItem(sessionFor(actorId));
    await secureStorage.removeItem(findKeysSealedFor(actorId));
    await secureStorage.removeItem(keyFor(actorId));
  }).catch((e: unknown) => { reportError('lock: session gone', e); });
}

export type Opened = { kind: 'ok'; actorId: string; key: string } | { kind: 'none' } | { kind: 'wrong' } | { kind: 'wait'; ms: number };

/**
 * Try a password (with the address typed beside it) or the pattern of the
 * person whose picture was tapped. `none`: no lock here fits, or nothing is
 * sealed to come back to, so the caller asks the server instead. Wrong
 * guesses count for that person's lock alone.
 */
export function openLock(kind: Wrap['kind'], secret: string, who: { address?: string; actorId?: string }): Promise<Opened> {
  if (!LOCKS_ON_SIGN_OUT) return Promise.resolve({ kind: 'none' });
  return serial(async (): Promise<Opened> => {
    const hashed = who.address ? addressHash(await phoneSalt(), who.address) : null;
    const lock = lockFor(await readLocks(), kind, { ...(who.actorId ? { actorId: who.actorId } : {}), addressHash: hashed });
    if (!lock || await secureStorage.getItem(sessionFor(lock.actorId)) === null) return { kind: 'none' };
    const misses = parseMisses(await AsyncStorage.getItem(missesFor(lock.actorId)));
    const ms = waitLeft(misses, Date.now());
    if (ms > 0) return { kind: 'wait', ms };
    const key = await openWrap(lock, kind, secret);
    if (!key) {
      await AsyncStorage.setItem(missesFor(lock.actorId), JSON.stringify(afterMiss(misses, Date.now())));
      return { kind: 'wrong' };
    }
    return { kind: 'ok', actorId: lock.actorId, key };
  });
}

export type Checked = { kind: 'ok' } | { kind: 'none' } | { kind: 'wrong' } | { kind: 'wait'; ms: number };

/**
 * The app lock (decisions.md 253): does this pattern open the lock of the
 * person signed in here? It opens their pattern's wrap and finds the key
 * they hold now. `none`: they have no pattern under that key. Wrong guesses
 * count with Sign In's, since it is the same pattern; too short a pattern
 * is not a guess.
 */
export function checkPattern(actorId: string, dots: readonly number[]): Promise<Checked> {
  if (!LOCKS_ON_SIGN_OUT) return Promise.resolve({ kind: 'none' });
  return serial(async (): Promise<Checked> => {
    const key = await secureStorage.getItem(keyFor(actorId));
    const lock = lockFor(await readLocks(), 'pattern', { actorId });
    if (!key || !lock) return { kind: 'none' };
    const misses = parseMisses(await AsyncStorage.getItem(missesFor(actorId)));
    const ms = waitLeft(misses, Date.now());
    if (ms > 0) return { kind: 'wait', ms };
    if (!isPattern(dots)) return { kind: 'wrong' };
    if (await openWrap(lock, 'pattern', patternSecret(dots)) !== key) {
      await AsyncStorage.setItem(missesFor(actorId), JSON.stringify(afterMiss(misses, Date.now())));
      return { kind: 'wrong' };
    }
    await AsyncStorage.removeItem(missesFor(actorId));
    return { kind: 'ok' };
  });
}

/**
 * Backups (docs/backups.md, decision 168 as amended): does this password open the password
 * wrap of the person signed in here? Checked offline, so a mistyped password is caught before
 * the phone writes a backup nobody can open. `none`: they have no password here (they joined by
 * a code, or use a pattern), and set one first (`setPasswordHere`). Wrong guesses count with
 * Sign In's, since it is the same password.
 */
export function checkPassword(actorId: string, password: string, progress?: Stretching): Promise<Checked> {
  return checking(actorId, password, (lock) => meter(roundsToOpen(lock), progress));
}

function checking(actorId: string, password: string, roundsFor: (lock: { wraps: readonly { kind: string; iterations: number }[] }) => Rounds | undefined): Promise<Checked> {
  if (!LOCKS_ON_SIGN_OUT) return Promise.resolve({ kind: 'none' });
  return serial(async (): Promise<Checked> => {
    const key = await secureStorage.getItem(keyFor(actorId));
    // Found by whose it is, as lockWays finds it: lockFor finds a password lock by the address typed beside it at Sign In.
    const lock = (await readLocks()).find((l) => l.actorId === actorId && l.wraps.some((w) => w.kind === 'password'));
    if (!key || !lock) return { kind: 'none' };
    const misses = parseMisses(await AsyncStorage.getItem(missesFor(actorId)));
    const ms = waitLeft(misses, Date.now());
    if (ms > 0) return { kind: 'wait', ms };
    if (!password || await openWrap(lock, 'password', password, roundsFor(lock)) !== key) {
      await AsyncStorage.setItem(missesFor(actorId), JSON.stringify(afterMiss(misses, Date.now())));
      return { kind: 'wrong' };
    }
    await AsyncStorage.removeItem(missesFor(actorId));
    return { kind: 'ok' };
  });
}

const pendingFor = (actorId: string) => `backup-password-pending:${actorId}`;

/**
 * Someone with no password here sets one for their backups, offline too (decision 168 as
 * amended): it becomes their password wrap at once, so it signs them back in here and opens
 * their backups. `forAccount`: their account has no password either (a looked-after account),
 * so it waits in the Keychain or Keystore, device-only, until they are next online, when
 * `settlePendingPassword` makes it their account password. An account that has one keeps it:
 * they type that one here, and nothing waits.
 */
export async function setPasswordHere(actorId: string, address: string, password: string, forAccount: boolean, progress?: Stretching): Promise<Checked> {
  if (!LOCKS_ON_SIGN_OUT) return { kind: 'none' };
  // One stretch on the bar, or two where an older wrap is opened first for the key it holds.
  const older = (await secureStorage.getItem(keyFor(actorId))) ? null : (await readLocks()).find((l) => l.actorId === actorId);
  const rounds = meter((older ? roundsToOpen(older) : 0) + ITERATIONS, progress);
  await rememberPassword(actorId, address, password, rounds);
  if (forAccount) await inTurn(() => secureStorage.setItem(pendingFor(actorId), password));
  // What a check would find, without stretching the password again for the wrap just made with
  // it (seconds on a cheap phone): the key, and a password wrap found by whose it is.
  return serial(async (): Promise<Checked> => {
    const key = await secureStorage.getItem(keyFor(actorId));
    const lock = (await readLocks()).find((l) => l.actorId === actorId && l.wraps.some((w) => w.kind === 'password'));
    if (!key || !lock) return { kind: 'none' };
    await AsyncStorage.removeItem(missesFor(actorId));
    return { kind: 'ok' };
  });
}

/** A password set here that waits to become the account's; null when none waits. */
export function pendingPassword(actorId: string): Promise<string | null> {
  if (!LOCKS_ON_SIGN_OUT) return Promise.resolve(null);
  return inTurn(() => secureStorage.getItem(pendingFor(actorId)));
}

/** It became the account's password, or the account has one now: nothing waits. */
export function dropPendingPassword(actorId: string): Promise<void> {
  if (!LOCKS_ON_SIGN_OUT) return Promise.resolve();
  return inTurn(() => secureStorage.removeItem(pendingFor(actorId)));
}

const unlocked = new Set<(session: Session) => void>();
/** App hears here who signed back in from a lock: supabase-js has no event for a session put back by hand. */
export function onUnlocked(listener: (session: Session) => void): () => void {
  unlocked.add(listener);
  return () => { unlocked.delete(listener); };
}

/**
 * Put the person's session back where supabase-js keeps it: `kept`, the
 * hand-over's copy when the courier still held one (it is the newest), else
 * the one sealed at sign-out. Answers whether there was one to put back.
 */
export async function restoreSession(actorId: string, key: string, kept: string | null): Promise<boolean> {
  const session = await serial(async () => {
    if (await secureStorage.getItem(SESSION_KEY) !== null) throw new Error('Someone is signed in on this phone.');
    // Someone let in offline holds this phone: nobody else comes back here until their first contact is over (docs/nearby-sync-plan.md 14.1, 5).
    const local = parseLocalPerson(await secureStorage.getItem(LOCAL_PERSON_KEY));
    if (holdsPhone(local) && local.profileId !== actorId) throw new Error('Someone let in offline works on this phone.');
    const raw = savedSession(kept) ? kept : unseal(key, await secureStorage.getItem(sessionFor(actorId)));
    const back = savedSession(raw);
    if (!raw || !back) return null;
    await secureStorage.setItem(SESSION_KEY, raw);
    await secureStorage.setItem(keyFor(actorId), key);
    await secureStorage.removeItem(sessionFor(actorId));
    await unsealFindKeys(actorId, key);
    await AsyncStorage.removeItem(missesFor(actorId));
    return back;
  });
  if (!session) return false;
  for (const listener of unlocked) listener(session);
  return true;
}

/** People signed out of this phone who can come back with a pattern, as the pictures they chose. Sign In shows these. */
export async function patternPeople(): Promise<{ actorId: string; picture: number }[]> {
  if (!LOCKS_ON_SIGN_OUT) return [];
  await writes;
  const out: { actorId: string; picture: number }[] = [];
  for (const l of await readLocks()) {
    if (isPicture(l.picture) && l.wraps.some((w) => w.kind === 'pattern') && await secureStorage.getItem(sessionFor(l.actorId)) !== null) {
      out.push({ actorId: l.actorId, picture: l.picture });
    }
  }
  return out.sort((a, b) => a.picture - b.picture);
}

/** Deleting the account: nothing of this person's lock stays. */
export function forgetLock(actorId: string): Promise<void> {
  if (!LOCKS_ON_SIGN_OUT) return Promise.resolve();
  return serial(async () => {
    await secureStorage.removeItem(keyFor(actorId));
    await secureStorage.removeItem(sessionFor(actorId));
    await secureStorage.removeItem(findKeysSealedFor(actorId));
    await secureStorage.removeItem(findKeysKey(actorId));
    await secureStorage.removeItem(pendingFor(actorId));
    await AsyncStorage.removeItem(missesFor(actorId));
    await writeLocks((await readLocks()).filter((l) => l.actorId !== actorId));
  });
}
