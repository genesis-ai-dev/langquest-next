import { randomBytes } from 'node:crypto';
import { drawn } from './fakeReact';

/**
 * Backups' upkeep while someone is signed in, and what a sign-out leaves (src/backup/useBackupUpkeep.ts, backupSignOut.ts,
 * docs/backups.md), over the app's own lock (src/server/lock.ts), with supabase-js and the kept folder faked. Why: a password
 * set offline for backups waits in the Keychain or Keystore for the account to take it. Sent for the wrong person or over a
 * password the account has, it locks someone out; left behind, it opens the backups of a person who signed out.
 */

const fake = vi.hoisted(() => ({
  os: 'android',
  secure: new Map<string, string>(),
  plain: new Map<string, string>(),
  session: null as null | { user: { id: string; user_metadata?: Record<string, unknown> } },
  chosen: [] as string[],
  chooseError: null as null | { message: string },
  folder: [] as string[],
  folderFails: null as null | string,
  app: new Set<(state: string) => void>(),
  reported: [] as string[],
  noted: [] as string[]
}));

vi.mock('react', async () => (await import('./fakeReact')).fakeReact);
vi.mock('react-native', () => ({
  Platform: { get OS() { return fake.os; } },
  AppState: { currentState: 'active', addEventListener: (_: string, hear: (state: string) => void) => { fake.app.add(hear); return { remove: () => { fake.app.delete(hear); } }; } }
}));
const store = (m: Map<string, string>) => ({
  getItem: async (k: string) => m.get(k) ?? null,
  setItem: async (k: string, v: string) => { m.set(k, v); },
  removeItem: async (k: string) => { m.delete(k); }
});
vi.mock('@react-native-async-storage/async-storage', () => ({ default: store(fake.plain) }));
vi.mock('../src/server/secureStorage', () => ({ secureStorage: store(fake.secure) }));
vi.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(randomBytes(n)) }));
vi.mock('../src/server/supabase', () => ({ SESSION_KEY: 'sb-session', supabase: { auth: {} } }));
vi.mock('../src/server/auth', () => ({
  currentSession: async () => fake.session,
  choosePassword: async (password: string) => { fake.chosen.push(password); return { error: fake.chooseError }; }
}));
vi.mock('../src/diagnostics/report', () => ({
  reportError: (where: string) => { fake.reported.push(where); return 'E-0'; },
  noteExpected: (where: string) => { fake.noted.push(where); }
}));
vi.mock('../src/backup/backupPhone', () => {
  const did = async (what: string) => { if (fake.folderFails === what.split(' ')[0]) throw new Error('the card is out'); fake.folder.push(what); };
  return {
    backupOrgsHere: (who: string, orgs: string[]) => did(`orgs ${who} ${orgs.join(',')}`),
    rewrapFolder: (who: string, password: string) => did(`rewrap ${who} ${password}`),
    updateKept: (who: string) => did(`update ${who}`),
    stopFolder: (who: string) => did(`stop ${who}`)
  };
});
// The copy soon after a save has its own tests (copySoonModel).
vi.mock('../src/backup/useCopySoon', () => ({ useCopySoon: () => undefined }));

const { useBackupUpkeep } = await import('../src/backup/useBackupUpkeep');
const { backupAfterSignOut } = await import('../src/backup/backupSignOut');
const { heardUserState } = await import('../src/nearby/nearbyFlag');
const lock = await import('../src/server/lock');

let people = 0;
/** Someone new each time: the flag keeps what it heard for a person as long as the app runs. */
let me = '';
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const serverSays = async (features: Record<string, string[]> | undefined) => { heardUserState(me, features ? { orgFeatures: features } : {}); await settled(); };
const signedInAs = (id: string, user_metadata: Record<string, unknown>) => { fake.session = { user: { id, user_metadata } }; };
const mounted = (props = { actorId: me, signedIn: true }) => drawn((p: typeof props) => useBackupUpkeep(p), props);
/** A password set for backups by someone whose account has none. */
const setOffline = (password = 'river stones 9') => lock.setPasswordHere(me, 'ana@example.org', password, true);

beforeEach(() => {
  me = `ana-${++people}`;
  fake.secure.clear();
  fake.plain.clear();
  fake.app.clear();
  Object.assign(fake, { os: 'android', session: null, chosen: [], chooseError: null, folder: [], folderFails: null, reported: [], noted: [] });
  signedInAs(me, { has_password: false });
});

describe('a password set for backups while offline', () => {
  it('becomes the account\'s password when the server next answers, and then waits no more', async () => {
    await setOffline();
    const screen = mounted();
    await settled();
    // The server has said nothing yet: the phone may be offline.
    expect(fake.chosen).toEqual([]);
    expect(await lock.pendingPassword(me)).toBe('river stones 9');
    await serverSays({ o1: ['backup'] });
    expect(fake.chosen).toEqual(['river stones 9']);
    expect(await lock.pendingPassword(me)).toBeNull();
    await serverSays({ o1: ['backup'] });
    expect(fake.chosen).toHaveLength(1);
    screen.close();
  });

  it('stays waiting when the server does not take it, and goes at the next answer', async () => {
    await setOffline();
    const screen = mounted();
    fake.chooseError = { message: 'network' };
    await serverSays({ o1: ['backup'] });
    expect(await lock.pendingPassword(me)).toBe('river stones 9');
    fake.chooseError = null;
    await serverSays({ o1: ['backup'] });
    expect(fake.chosen).toEqual(['river stones 9', 'river stones 9']);
    expect(await lock.pendingPassword(me)).toBeNull();
    screen.close();
  });

  it('never replaces a password the account has, set meanwhile on another phone, or one not known to be missing', async () => {
    for (const metadata of [{ has_password: true }, {}]) {
      await setOffline();
      signedInAs(me, metadata);
      const screen = mounted();
      await serverSays({ o1: ['backup'] });
      expect(fake.chosen).toEqual([]);
      expect(await lock.pendingPassword(me)).toBeNull();
      screen.close();
    }
  });

  it('never goes to another person\'s account, nor to none, and still waits for its own', async () => {
    await setOffline();
    const screen = mounted();
    signedInAs('deng', { has_password: false });
    await serverSays({ o1: ['backup'] });
    fake.session = null;
    await serverSays({ o1: ['backup'] });
    expect(fake.chosen).toEqual([]);
    expect(await lock.pendingPassword(me)).toBe('river stones 9');
    screen.close();
  });

  it('waits while the person is signed out, and goes as they come back, on what the server said before', async () => {
    await setOffline();
    const screen = mounted({ actorId: me, signedIn: false });
    await serverSays({ o1: ['backup'] });
    expect([fake.chosen, fake.folder]).toEqual([[], []]);
    screen.props({ actorId: me, signedIn: true });
    await settled();
    expect(fake.chosen).toEqual(['river stones 9']);
    screen.close();
  });

  it('waits through an answer from a server that says nothing of what is on', async () => {
    await setOffline();
    const screen = mounted();
    await serverSays(undefined);
    expect([fake.chosen, fake.folder]).toEqual([[], []]);
    expect(await lock.pendingPassword(me)).toBe('river stones 9');
    screen.close();
  });
});

describe('the rest of the upkeep', () => {
  it('keeps which organizations have backups on, as each answer says, so Save works offline', async () => {
    const screen = mounted();
    await serverSays({ o2: ['nearby', 'backup'], o1: ['backup'], o3: ['nearby'] });
    await serverSays({ o3: ['nearby'] });
    expect(fake.folder).toEqual([`orgs ${me} o1,o2`, `orgs ${me} `]);
    screen.close();
    await serverSays({ o1: ['backup'] });
    expect(fake.folder).toHaveLength(2);
  });

  it('wraps the kept folder\'s key again for this person\'s new password, and for no one else\'s', async () => {
    const screen = mounted();
    await lock.rememberPassword(me, 'ana@example.org', 'new stones 10');
    await lock.rememberPassword('deng', 'deng@example.org', 'cattle camp 4');
    await settled();
    expect(fake.folder).toEqual([`rewrap ${me} new stones 10`]);
    // Signed out: nothing listens.
    screen.props({ actorId: me, signedIn: false });
    await lock.rememberPassword(me, 'ana@example.org', 'newer stones 11');
    await settled();
    expect(fake.folder).toHaveLength(1);
    screen.close();
  });

  it('brings Android\'s kept folder up to date as the app leaves the screen, and only then', async () => {
    const screen = mounted();
    for (const state of ['inactive', 'active', 'background']) for (const hear of fake.app) hear(state);
    await settled();
    expect(fake.folder).toEqual([`update ${me}`]);
    screen.close();
    expect(fake.app.size).toBe(0);
    fake.os = 'ios';
    const iphone = mounted();
    expect(fake.app.size).toBe(0);
    iphone.close();
  });

  it('reports a failure of each and goes on', async () => {
    const screen = mounted();
    fake.folderFails = 'orgs';
    await serverSays({ o1: ['backup'] });
    fake.folderFails = 'rewrap';
    await lock.rememberPassword(me, 'ana@example.org', 'new stones 10');
    await settled();
    fake.folderFails = 'update';
    for (const hear of fake.app) hear('background');
    await settled();
    expect(fake.reported).toEqual(['backup: upkeep', 'backup: rewrap', 'backup: folder']);
    screen.close();
  });
});

describe('what a sign-out leaves of backups', () => {
  it('nothing that opens one: the waiting password goes, and the kept folder\'s key', async () => {
    await setOffline();
    expect([...fake.secure.values()]).toContain('river stones 9');
    await backupAfterSignOut(me);
    expect(await lock.pendingPassword(me)).toBeNull();
    expect([...fake.secure.values()]).not.toContain('river stones 9');
    expect(fake.folder).toEqual([`stop ${me}`]);
  });

  it('one that fails does not keep the other, and never holds up the sign-out', async () => {
    await setOffline();
    fake.folderFails = 'stop';
    await expect(backupAfterSignOut(me)).resolves.toBeUndefined();
    expect(await lock.pendingPassword(me)).toBeNull();
    fake.folderFails = null;
    const { secureStorage } = await import('../src/server/secureStorage');
    vi.spyOn(secureStorage, 'removeItem').mockRejectedValueOnce(new Error('the Keystore is locked'));
    await expect(backupAfterSignOut(me)).resolves.toBeUndefined();
    expect(fake.folder).toEqual([`stop ${me}`]);
    expect(fake.noted).toEqual(['backup sign-out: folder', 'backup sign-out: password']);
  });
});
