import { randomBytes } from 'node:crypto';
import { patternSecret } from '../src/session/lockModel';

/**
 * Signing out of a phone and back in with no connection (decisions.md 168):
 * src/server/lock.ts and src/auth/signBackIn.ts against a phone-like store,
 * with supabase-js, the courier and diagnostics faked. The cryptography is
 * lockModel.test.ts; the courier's side is handOverSend.test.ts.
 */
const fake = vi.hoisted(() => ({
  secure: new Map<string, string>(),
  plain: new Map<string, string>(),
  signOuts: [] as unknown[],
  handOvers: new Map<string, { session: string; pushToken?: string }>(),
  pushKept: [] as string[],
  diag: [] as unknown[][]
}));

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
const store = (m: Map<string, string>) => ({
  getItem: async (k: string) => m.get(k) ?? null,
  setItem: async (k: string, v: string) => { m.set(k, v); },
  removeItem: async (k: string) => { m.delete(k); }
});
vi.mock('@react-native-async-storage/async-storage', () => ({ default: store(fake.plain) }));
vi.mock('../src/server/secureStorage', () => ({ secureStorage: store(fake.secure) }));
vi.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(randomBytes(n)) }));
vi.mock('../src/server/supabase', () => ({
  SESSION_KEY: 'sb-session',
  supabase: {
    auth: {
      stopAutoRefresh: async () => undefined,
      startAutoRefresh: async () => undefined,
      // With nothing stored, supabase-js asks the server nothing and says SIGNED_OUT.
      signOut: async (opts: unknown) => { fake.signOuts.push(opts); return { error: null }; }
    }
  }
}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined, reportError: () => 'E-0' }));
vi.mock('../src/diagnostics/authDiag', () => ({ recordAuth: (...a: unknown[]) => { fake.diag.push(a); }, since: () => 1 }));
vi.mock('../src/notifications/notifications', () => ({ keepPushToken: async (t: string) => { fake.pushKept.push(t); } }));
vi.mock('../src/sync/handOver', () => ({
  takeBackHandOver: async (actorId: string) => {
    const h = fake.handOvers.get(actorId) ?? null;
    fake.handOvers.delete(actorId);
    return h;
  }
}));

const session = (actorId: string, access = 'access-1') =>
  JSON.stringify({ access_token: access, refresh_token: `refresh-${access}`, expires_at: 1_700_000_000, user: { id: actorId } });
const Z = [0, 1, 2, 4, 6, 7, 8];
const L = [0, 3, 6, 7, 8];

async function load() {
  vi.resetModules();
  const lock = await import('../src/server/lock');
  const { signBackIn } = await import('../src/auth/signBackIn');
  const heard: string[] = [];
  lock.onUnlocked((s) => { heard.push(s.user.id); });
  return { ...lock, signBackIn, heard };
}

beforeEach(() => {
  fake.secure.clear();
  fake.plain.clear();
  fake.signOuts.length = 0;
  fake.handOvers.clear();
  fake.pushKept.length = 0;
  fake.diag.length = 0;
});

describe('signing out of a phone, locked', () => {
  it('someone with no password or pattern here is not signed out: Sign Out asks for a pattern first', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    expect(await lock.lockWays('akol')).toEqual([]);
    await expect(lock.lockAndSignOut('akol')).rejects.toThrow();
    expect(fake.secure.get('sb-session')).toBe(session('akol'));
  });

  it('seals the session without asking the server, and the pattern brings the same session back offline', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    expect(await lock.setLockPattern('akol', Z, 3)).toEqual({ kind: 'ok' });
    expect(await lock.lockWays('akol')).toEqual(['pattern']);
    await lock.lockAndSignOut('akol');
    expect(fake.secure.has('sb-session')).toBe(false);
    expect(fake.signOuts).toEqual([{ scope: 'local' }]);
    // Nothing kept in the clear: not the session, the key or the pattern.
    for (const v of [...fake.secure.values(), ...fake.plain.values()]) {
      expect(v).not.toContain('refresh-access-1');
      expect(v).not.toContain(Z.join('-'));
    }
    expect(await lock.lockWays('akol')).toEqual([]);
    expect(await lock.patternPeople()).toEqual([{ actorId: 'akol', picture: 3 }]);

    expect(await lock.signBackIn('pattern', patternSecret(L), { actorId: 'akol' })).toEqual({ kind: 'wrong' });
    expect(fake.secure.has('sb-session')).toBe(false);
    expect(await lock.signBackIn('pattern', patternSecret(Z), { actorId: 'akol' })).toEqual({ kind: 'ok' });
    expect(fake.secure.get('sb-session')).toBe(session('akol'));
    expect(lock.heard).toEqual(['akol']);
    // Signed in again: off the Sign In screen, and ready to lock again at the next sign-out.
    expect(await lock.patternPeople()).toEqual([]);
    expect(await lock.lockWays('akol')).toEqual(['pattern']);
  });

  it('their password opens it too, matched by what they type, never a stored name', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    await lock.rememberPassword('akol', 'Akol@Example.org', 'correct horse');
    await lock.lockAndSignOut('akol');
    expect([...fake.secure.values(), ...fake.plain.values()].join()).not.toMatch(/akol@example|correct horse/i);
    // A password-only lock shows no picture on Sign In.
    expect(await lock.patternPeople()).toEqual([]);
    expect(await lock.signBackIn('password', 'correct horse', { address: 'mary@example.org' })).toEqual({ kind: 'none' });
    expect(await lock.signBackIn('password', 'wrong', { address: 'akol@example.org' })).toEqual({ kind: 'wrong' });
    expect(await lock.signBackIn('password', 'correct horse', { address: ' akol@example.org' })).toEqual({ kind: 'ok' });
    expect(fake.secure.get('sb-session')).toBe(session('akol'));
  });

  it('an email added or changed on Edit Profile finds the lock from then on, and the old address no longer does (LAN-304)', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    await lock.rememberPassword('akol', 'akol-482@people.langquest.org', 'correct horse');
    await lock.rememberAddress('akol', 'Akol@Example.org');
    // Nobody else's lock is touched, and someone with no lock here gets none.
    await lock.rememberAddress('mary', 'mary@example.org');
    await lock.lockAndSignOut('akol');
    expect([...fake.secure.values(), ...fake.plain.values()].join()).not.toMatch(/akol@example/i);
    expect(await lock.signBackIn('password', 'correct horse', { address: 'akol-482@people.langquest.org' })).toEqual({ kind: 'none' });
    expect(await lock.signBackIn('password', 'correct horse', { address: 'mary@example.org' })).toEqual({ kind: 'none' });
    expect(await lock.signBackIn('password', 'correct horse', { address: 'akol@example.org' })).toEqual({ kind: 'ok' });
  });

  it('two people never share a picture, and one person\'s wrong guesses never hold up the other', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    await lock.setLockPattern('akol', Z, 3);
    await lock.lockAndSignOut('akol');
    fake.secure.set('sb-session', session('mary'));
    expect(await lock.setLockPattern('mary', L, 3)).toEqual({ kind: 'pictureTaken' });
    expect((await lock.lockPictures('mary')).taken).toEqual([3]);
    // The same pattern is allowed: the picture says whose lock to open.
    expect(await lock.setLockPattern('mary', Z, 5)).toEqual({ kind: 'ok' });
    await lock.lockAndSignOut('mary');
    expect(await lock.patternPeople()).toEqual([{ actorId: 'akol', picture: 3 }, { actorId: 'mary', picture: 5 }]);

    const tries = [];
    for (let i = 0; i < 5; i++) tries.push((await lock.signBackIn('pattern', patternSecret(L), { actorId: 'akol' })).kind);
    expect(tries).toEqual(['wrong', 'wrong', 'wrong', 'wrong', 'wrong']);
    expect((await lock.signBackIn('pattern', patternSecret(Z), { actorId: 'akol' })).kind).toBe('wait');
    expect(await lock.signBackIn('pattern', patternSecret(Z), { actorId: 'mary' })).toEqual({ kind: 'ok' });
    expect(fake.secure.get('sb-session')).toBe(session('mary'));
  });

  it('the same password typed online later brings back the key, so the pattern still opens; a new password starts over', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    await lock.rememberPassword('akol', 'akol@example.org', 'pw-one');
    await lock.setLockPattern('akol', Z, 3);
    await lock.lockAndSignOut('akol');
    // Back in online by the server, with a new session.
    fake.secure.set('sb-session', session('akol', 'access-2'));
    await lock.signedInHere('akol');
    expect(await lock.patternPeople()).toEqual([]);
    await lock.rememberPassword('akol', 'akol@example.org', 'pw-one');
    expect((await lock.lockWays('akol')).sort()).toEqual(['password', 'pattern']);
    await lock.lockAndSignOut('akol');
    expect(await lock.signBackIn('pattern', patternSecret(Z), { actorId: 'akol' })).toEqual({ kind: 'ok' });
    expect(fake.secure.get('sb-session')).toBe(session('akol', 'access-2'));

    // A password changed elsewhere opens nothing old: only it counts now.
    await lock.lockAndSignOut('akol');
    fake.secure.set('sb-session', session('akol', 'access-3'));
    await lock.signedInHere('akol');
    await lock.rememberPassword('akol', 'akol@example.org', 'pw-two');
    expect(await lock.lockWays('akol')).toEqual(['password']);
    expect((await lock.lockPictures('akol')).mine).toBe(3);
  });
});

describe('the app lock (decisions.md 253)', () => {
  it('opens with the signed-in person\'s own pattern, under the key they hold now, and counts misses with Sign In', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    expect(await lock.checkPattern('akol', Z)).toEqual({ kind: 'none' });
    await lock.setLockPattern('akol', Z, 3);
    expect(await lock.checkPattern('akol', Z)).toEqual({ kind: 'ok' });
    // Still signed in: nothing sealed, nothing signed out.
    expect(fake.secure.get('sb-session')).toBe(session('akol'));
    expect(fake.signOuts).toEqual([]);
    // Too short is not a guess; a wrong pattern is, and the fifth waits, as on Sign In.
    expect(await lock.checkPattern('akol', [0, 1])).toEqual({ kind: 'wrong' });
    const tries = [];
    for (let i = 0; i < 5; i++) tries.push((await lock.checkPattern('akol', L)).kind);
    expect(tries).toEqual(['wrong', 'wrong', 'wrong', 'wrong', 'wrong']);
    expect((await lock.checkPattern('akol', Z)).kind).toBe('wait');
    // Signed out after that (Forgot?): Sign In waits too, since it is the same pattern.
    await lock.lockAndSignOut('akol');
    expect((await lock.signBackIn('pattern', patternSecret(Z), { actorId: 'akol' })).kind).toBe('wait');
  });

  it('a pattern made under an older key opens nothing, and someone else\'s pattern never opens this person\'s lock', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    await lock.rememberPassword('akol', 'akol@example.org', 'pw-one');
    await lock.setLockPattern('akol', Z, 3);
    await lock.lockAndSignOut('akol');
    fake.secure.set('sb-session', session('mary'));
    await lock.setLockPattern('mary', L, 5);
    expect(await lock.checkPattern('mary', Z)).toEqual({ kind: 'wrong' });
    expect(await lock.checkPattern('mary', L)).toEqual({ kind: 'ok' });
    await lock.lockAndSignOut('mary');
    // Akol back with a new password: their old pattern's key is gone.
    fake.secure.set('sb-session', session('akol', 'access-2'));
    await lock.signedInHere('akol');
    await lock.rememberPassword('akol', 'akol@example.org', 'pw-two');
    expect(await lock.checkPattern('akol', Z)).toEqual({ kind: 'none' });
  });
});

describe('work handed to the courier (decisions.md 60)', () => {
  it('coming back takes the kept session, its newest form, and the notifications it had not disconnected yet', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    await lock.setLockPattern('akol', Z, 3);
    // What keepSessionAndSignOut does: the session moves to the courier's key, sealed too, the key kept.
    await lock.sealHandedOver('akol', session('akol'));
    fake.secure.delete('sb-session');
    expect(await lock.patternPeople()).toEqual([{ actorId: 'akol', picture: 3 }]);
    fake.handOvers.set('akol', { session: session('akol', 'renewed'), pushToken: 'push-1' });
    expect(await lock.signBackIn('pattern', patternSecret(Z), { actorId: 'akol' })).toEqual({ kind: 'ok' });
    expect(fake.secure.get('sb-session')).toBe(session('akol', 'renewed'));
    expect(fake.pushKept).toEqual(['push-1']);
  });

  it('once everything went, the newest session stays sealed for them and the key goes', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    await lock.setLockPattern('akol', Z, 3);
    await lock.sealHandedOver('akol', session('akol'));
    fake.secure.delete('sb-session');
    expect(await lock.keepLockedAfterHandOver('akol', session('akol', 'renewed'))).toBe(true);
    expect([...fake.secure.keys()].some((k) => k.startsWith('lock-key:'))).toBe(false);
    expect(await lock.signBackIn('pattern', patternSecret(Z), { actorId: 'akol' })).toEqual({ kind: 'ok' });
    expect(fake.secure.get('sb-session')).toBe(session('akol', 'renewed'));
  });

  it('someone with no lock here: the courier ends the session as before', async () => {
    const lock = await load();
    expect(await lock.keepLockedAfterHandOver('akol', session('akol'))).toBe(false);
  });

  it('a session the server ended takes the lock\'s copy with it: Sign In stops offering it', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    await lock.setLockPattern('akol', Z, 3);
    await lock.sealHandedOver('akol', session('akol'));
    fake.secure.delete('sb-session');
    await lock.dropLockedSession('akol');
    expect(await lock.patternPeople()).toEqual([]);
    expect(await lock.signBackIn('pattern', patternSecret(Z), { actorId: 'akol' })).toEqual({ kind: 'none' });
  });
});

describe('deleting the account', () => {
  it('leaves nothing of the lock', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    await lock.rememberPassword('akol', 'akol@example.org', 'pw');
    await lock.setLockPattern('akol', Z, 3);
    await lock.forgetLock('akol');
    expect([...fake.secure.keys()].filter((k) => k !== 'sb-session')).toEqual([]);
  });
});

describe('nearby sync\'s keys (docs/nearby-sync-plan.md 5.5, decisions.md 168 as amended)', () => {
  const FIND = JSON.stringify({ 'o1/L1': { gen: 2, key: 'iojj3XQJ8ZX9UtstPLpdcspnCb8dlBIb83SIAbQPb1w', floor: 1, direct: true } });

  it('a person\'s discovery keys are sealed with their session at sign-out and come back at sign-in; the install key stays out', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    fake.secure.set('nearbyFindKeys:akol', FIND);
    fake.secure.set('nearbyFindKeys:mary', 'mary\'s, untouched');
    fake.secure.set('nearby-install-key', 'the install key');
    await lock.setLockPattern('akol', Z, 3);
    await lock.lockAndSignOut('akol');
    expect(fake.secure.has('nearbyFindKeys:akol')).toBe(false);
    expect([...fake.secure.values(), ...fake.plain.values()].join()).not.toContain('iojj3XQJ8ZX9');
    expect(fake.secure.get('nearbyFindKeys:mary')).toBe('mary\'s, untouched');
    expect(fake.secure.get('nearby-install-key')).toBe('the install key');
    expect(await lock.signBackIn('pattern', patternSecret(Z), { actorId: 'akol' })).toEqual({ kind: 'ok' });
    expect(fake.secure.get('nearbyFindKeys:akol')).toBe(FIND);
    expect([...fake.secure.keys()].some((k) => k.startsWith('locked-find-keys:'))).toBe(false);
  });

  it('handed to the courier: sealed too, or with no lock to seal them under, gone', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    fake.secure.set('nearbyFindKeys:akol', FIND);
    await lock.setLockPattern('akol', Z, 3);
    await lock.sealHandedOver('akol', session('akol'));
    fake.secure.delete('sb-session');
    expect(fake.secure.has('nearbyFindKeys:akol')).toBe(false);
    fake.handOvers.set('akol', { session: session('akol', 'renewed') });
    expect(await lock.signBackIn('pattern', patternSecret(Z), { actorId: 'akol' })).toEqual({ kind: 'ok' });
    expect(fake.secure.get('nearbyFindKeys:akol')).toBe(FIND);

    fake.secure.set('nearbyFindKeys:mary', FIND);
    await lock.sealHandedOver('mary', session('mary'));
    expect(fake.secure.has('nearbyFindKeys:mary')).toBe(false);
    expect([...fake.secure.keys()].some((k) => k === 'locked-find-keys:mary')).toBe(false);
  });

  it('signing in another way, a session the server ended, and deleting the account each drop the sealed copy', async () => {
    const lock = await load();
    for (const end of ['signedIn', 'dropped', 'deleted'] as const) {
      fake.secure.set('sb-session', session('akol'));
      fake.secure.set('nearbyFindKeys:akol', FIND);
      await lock.setLockPattern('akol', Z, 3);
      await lock.lockAndSignOut('akol');
      expect(fake.secure.has('locked-find-keys:akol')).toBe(true);
      if (end === 'signedIn') await lock.signedInHere('akol');
      if (end === 'dropped') await lock.dropLockedSession('akol');
      if (end === 'deleted') await lock.forgetLock('akol');
      expect(fake.secure.has('locked-find-keys:akol')).toBe(false);
    }
  });
});

describe('a local person\'s discovery key, with no session (docs/nearby-sync-plan.md 14.1, 3)', () => {
  const FIND = JSON.stringify({ 'org-1/lang-1': { gen: 4, key: 'iojj3XQJ8ZX9UtstPLpdcspnCb8dlBIb83SIAbQPb1w', floor: 2, direct: false } });

  it('is kept for the person the grant named, and for nobody else, while no session is stored', async () => {
    const lock = await load();
    const { person } = await import('./localPersonFixtures');
    const { localPersonText } = await import('../src/session/localPersonModel');
    fake.secure.set('nearby-local-person', localPersonText(person({ profileId: 'newcomer-1', stage: 'filling' })));
    expect(await lock.keepFindKeys('newcomer-1', FIND)).toBe(true);
    expect(fake.secure.get('nearbyFindKeys:newcomer-1')).toBe(FIND);
    expect(await lock.keepFindKeys('someone-else', FIND)).toBe(false);
    // A leftover record with nothing granted keeps nothing.
    fake.secure.set('nearby-local-person', localPersonText(person({ profileId: 'newcomer-2', stage: 'asking' })));
    expect(await lock.keepFindKeys('newcomer-2', FIND)).toBe(false);
    // Someone else's session here: the local person's key is not written under it.
    fake.secure.set('nearby-local-person', localPersonText(person({ profileId: 'newcomer-1', stage: 'ready' })));
    fake.secure.set('sb-session', session('akol'));
    fake.secure.delete('nearbyFindKeys:newcomer-1');
    expect(await lock.keepFindKeys('newcomer-1', FIND)).toBe(false);
    expect(fake.secure.has('nearbyFindKeys:newcomer-1')).toBe(false);
  });

  it('a lock of someone else\'s cannot be opened while a local person holds the phone', async () => {
    const lock = await load();
    fake.secure.set('sb-session', session('akol'));
    await lock.setLockPattern('akol', Z, 3);
    await lock.lockAndSignOut('akol');
    const { person } = await import('./localPersonFixtures');
    const { localPersonText } = await import('../src/session/localPersonModel');
    fake.secure.set('nearby-local-person', localPersonText(person({ profileId: 'newcomer-1', stage: 'ready' })));
    await expect(lock.signBackIn('pattern', patternSecret(Z), { actorId: 'akol' })).rejects.toThrow();
    expect(fake.secure.has('sb-session')).toBe(false);
  });
});

describe('the password a backup is sealed with (docs/backups.md)', () => {
  it('a password set here for backups checks at once, and again the next time', async () => {
    const lock = await load();
    expect(await lock.checkPassword('akol', 'river stones 9')).toEqual({ kind: 'none' });
    expect(await lock.setPasswordHere('akol', 'akol@example.org', 'river stones 9', false)).toEqual({ kind: 'ok' });
    expect(await lock.checkPassword('akol', 'river stones 9')).toEqual({ kind: 'ok' });
    expect(await lock.checkPassword('akol', 'river stones 8')).toEqual({ kind: 'wrong' });
  });

  it('the password someone signed in with checks, and not another person\'s', async () => {
    const lock = await load();
    await lock.rememberPassword('akol', 'akol@example.org', 'river stones 9');
    await lock.rememberPassword('deng', 'deng@example.org', 'cattle camp 4');
    expect(await lock.checkPassword('akol', 'river stones 9')).toEqual({ kind: 'ok' });
    expect(await lock.checkPassword('deng', 'cattle camp 4')).toEqual({ kind: 'ok' });
    expect(await lock.checkPassword('akol', 'cattle camp 4')).toEqual({ kind: 'wrong' });
  });

  it('a bar follows the stretching while it checks or sets, and ends full', async () => {
    const lock = await load();
    const seen = (log: [number, number][]) => ({
      first: log[0], last: log[log.length - 1],
      rising: log.every(([done], i) => i === 0 || done >= log[i - 1]![0]),
      oneTotal: new Set(log.map(([, total]) => total)).size === 1
    });
    // Set: the new wrap alone, one stretch; nothing stretches it again to check it.
    const set: [number, number][] = [];
    expect(await lock.setPasswordHere('akol', 'akol@example.org', 'river stones 9', false, (d, t) => { set.push([d, t]); })).toEqual({ kind: 'ok' });
    expect(seen(set)).toEqual({ first: [0, 10_000], last: [10_000, 10_000], rising: true, oneTotal: true });
    // Check: one stretch, and a wrong password fills it too.
    for (const typed of ['river stones 9', 'river stones 8']) {
      const check: [number, number][] = [];
      await lock.checkPassword('akol', typed, (d, t) => { check.push([d, t]); });
      expect(seen(check)).toEqual({ first: [0, 10_000], last: [10_000, 10_000], rising: true, oneTotal: true });
    }
  });
});
