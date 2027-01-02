// A shared key word said in a browser on a weak connection (LAN-779): its small change reaches the
// server and its recording does not. Sync said "All uploaded", and signing out erased the only copy.
//
// Real here: OrgSession and its SyncClient, the hook that sends the recordings, the Uploads rules,
// the sign-out rules, sign-out and "forget this browser". Faked: React (fakeReact), the browser's
// files and databases, the upload over the network, the server (FakeServer).
const world = vi.hoisted(() => ({
  files: new Map<string, number>(),
  onServer: new Set<string>(),
  upload: 'works' as 'works' | 'fails' | 'hangs',
  tries: 0,
  wakes: new Set<() => void>(),
  stored: (_hash: string, _size: number) => {},
  handedOver: [] as unknown[],
  os: 'web',
}));

vi.mock('react', async () => (await import('./fakeReact')).fakeReact);
vi.mock('react-native', () => ({ Platform: { get OS() { return world.os; } } }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => {}, reportError: () => 'E1' }));
vi.mock('../src/diagnostics/diagnostics', () => ({ timedTransfer: async (_dir: string, _of: unknown, run: (t: object) => Promise<number>) => run({}) }));
vi.mock('../src/library/libraryOrigins', () => ({ noteLibraryFiles: () => {} }));
vi.mock('../src/sync/blobs', () => ({ getBlobStore: async () => ({ has: (h: string) => world.files.has(h), sizeOf: (h: string) => world.files.get(h) }) }));
vi.mock('../src/sync/wake', () => ({ onWake: (l: () => void) => { world.wakes.add(l); return () => world.wakes.delete(l); } }));
vi.mock('../src/server/blobTransport', () => ({
  uploadBlob: async (_org: string, _stream: string, f: { hash: string }) => {
    world.tries += 1;
    if (world.upload === 'fails') throw new Error('Network request failed');
    if (world.upload === 'hangs') await new Promise(() => {});
    world.onServer.add(f.hash);
    world.stored(f.hash, world.files.get(f.hash)!);
  }
}));
vi.mock('../src/server/auth', () => ({ signOutHere: async () => {}, changeEmail: async () => ({}), choosePassword: async () => ({}), refreshSignIn: async () => {} }));
vi.mock('../src/server/lock', () => ({ LOCKS_ON_SIGN_OUT: false, lockAndSignOut: async () => {}, rememberAddress: async () => {}, rememberPassword: async () => {}, setLockPattern: async () => {} }));
vi.mock('../src/notifications/notifications', () => ({ tryUnregisterNotifications: async () => true, unregisterNotifications: async () => {} }));
vi.mock('../src/sync/handOver', () => ({
  get HANDS_OVER() { return world.os !== 'web'; },
  signOutHandingOver: async (_actorId: string, uploads: unknown[]) => { world.handedOver = uploads; }
}));
vi.mock('../src/storage/store', () => ({ deleteLocalDatabases: async () => {} }));
vi.mock('../src/web/webFiles', () => ({ clearAllWebFiles: async () => { world.files.clear(); } }));

import { defineSharedKeyTerm, ORG_STREAM, SEED_ROLES } from '@langquest-next/core';
import { MemoryStore, OrgSession } from '@langquest-next/sync';
import { unsentFilesHere } from '@langquest-next/sync/backup';
import { FakeServer } from '@langquest-next/sync/src/testing';
import { leaveThisDevice } from '../src/account/accountAuth';
import { unsentWork } from '../src/account/model';
import { unsentAfterSaves } from '../src/account/unsentAfterSaves';
import { useSharedRecordingUploads } from '../src/keyTerms/useSharedRecordingUploads';
import { uploadsSummary } from '../src/sync/uploadListsModel';
import { waitingHere } from '../src/sync/uploadsModel';
import { drawn } from './fakeReact';
// Loaded by the hook when there is a file to send: here at once, so no test waits for it.
import '../src/keyTerms/sendSharedRecordings';

const HASH = 'a'.repeat(64);
const settle = () => vi.advanceTimersByTimeAsync(50);
const NO_WORK = { passages: 0, teammates: 0, other: 0 };
const ADMIN = SEED_ROLES.find((r) => r.roleId === 'org_admin')!;

beforeEach(() => {
  vi.useFakeTimers();
  world.files.clear(); world.onServer.clear(); world.wakes.clear();
  world.tries = 0; world.upload = 'works'; world.os = 'web'; world.handedOver = [];
  vi.stubGlobal('window', { location: { reload: () => {} } });
  vi.stubGlobal('localStorage', { clear: () => {} });
  vi.stubGlobal('sessionStorage', { clear: () => {} });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** The admin's device: the organization's session, and the hook fed as useOrg and SyncEffects feed it. */
async function device() {
  const server = new FakeServer();
  const store = new MemoryStore();
  const session = await OrgSession.open({
    orgId: 'org1', actorId: 'admin', deviceId: 'web', store, transport: server.transportFor()
  });
  session.filesChanged((h) => world.files.has(h));
  world.stored = (hash, size) => { server.storeBlob('org1', ORG_STREAM, hash, size); };
  await session.append('v1.OrgCreated', { name: 'Kabwa' });
  await session.append('v1.RoleDefined', { roleId: ADMIN.roleId, name: ADMIN.name, privileges: ADMIN.privileges });
  await session.append('v1.MemberAdded', { profileId: 'admin', roleId: ADMIN.roleId, scope: { level: 'org' } });
  let asked = 0;
  const unsentFiles = async () => session.unsentFiles();
  const sync = () => session.sync();
  const org = () => ({ state: { ...session.state }, pulled: session.status.pulled, unsentFiles, sync, uploadAsked: asked });
  const hook = drawn((p: { org: ReturnType<typeof org>; waiting: number }) => useSharedRecordingUploads('org1', p.org, p.waiting), { org: org(), waiting: 0 });
  const draw = () => hook.props({ org: org(), waiting: session.status.pending });
  session.subscribe(draw);
  await session.sync();
  await settle();
  /** Sync now, as the Sync screen does it. */
  const syncNow = async () => { await session.sync(); asked += 1; draw(); await settle(); };
  return { store, session, unsentFiles, syncNow };
}
type Device = Awaited<ReturnType<typeof device>>;

/** What SharedWordSheet saves for a new word that is only said: the file is kept here, then the two changes. */
async function sayWord({ session }: Device) {
  world.files.set(HASH, 4_000);
  for (const spec of defineSharedKeyTerm(session.state, { termId: 'sk-1', language: 'eng', term: '', gloss: '' })) {
    await session.append(spec.type as 'v1.OrgKeyTermDefined', spec.payload as never);
  }
  await session.append('v1.OrgKeyTermRecordingSet', { termId: 'sk-1', blobHash: HASH, format: 'm4a', durationMs: 900 });
  await session.sync();
  await settle();
}

const uploadsLine = ({ session }: Device) => uploadsSummary(waitingHere({ work: NO_WORK, orgWork: session.status.work }), false, 0, Date.now()).title;
const holdsSignOut = ({ session }: Device) => unsentWork({
  refused: null, pending: 0, uploads: 0, work: NO_WORK,
  orgPending: session.status.pending, orgWork: session.status.work, accountQueued: 0
});
const inBackup = async ({ store }: Device) => (await unsentFilesHere(store, new Set(['org1']), new Set(world.files.keys()))).map((f) => [f.streamId, f.hash]);
const lateWork = (d: Device) => unsentAfterSaves({
  actorId: 'admin', org: { inspect: () => d.session.inspect(), unsentFiles: d.unsentFiles }, language: { refused: 'none open', inspect: async () => null }
});
const leave = (d: Device, handsOver: boolean) => leaveThisDevice('admin', handsOver, { orgId: 'org1', languageId: 'p1', unsent: async () => [], orgUnsent: d.unsentFiles });

/** Sign Out, as the screen does it: not while something holds it. */
async function signOut(d: Device): Promise<boolean> {
  if (holdsSignOut(d).length > 0 || await lateWork(d)) return false;
  await leave(d, false);
  return true;
}

describe('a shared word sent, its recording still only on this device (LAN-779)', () => {
  it('a recording that went up leaves nothing waiting, and the person may go', async () => {
    const d = await device();
    await sayWord(d);
    expect((await d.session.inspect()).pending).toEqual([]);
    expect(world.onServer.has(HASH)).toBe(true);
    expect(uploadsLine(d)).toBe('All uploaded');
    expect(await inBackup(d)).toEqual([]);
    expect(await signOut(d)).toBe(true);
    d.session.close();
  });

  it.each(['fails', 'hangs'] as const)('the upload %s: Sync says it waits, a browser keeps the person, and a backup would hold it', async (then) => {
    const d = await device();
    world.upload = 'fails';
    await sayWord(d);
    world.upload = then;
    for (const wake of world.wakes) wake();
    await settle();
    await d.syncNow();
    // The server has every change, and not the recording.
    expect((await d.session.inspect()).pending).toEqual([]);
    expect(world.onServer.has(HASH)).toBe(false);
    expect(uploadsLine(d)).toBe('1 change waiting to upload');
    expect(holdsSignOut(d)).toEqual(['1 organization change']);
    expect(await lateWork(d)).toBe(true);
    expect(await inBackup(d)).toEqual([[ORG_STREAM, HASH]]);
    expect(await signOut(d)).toBe(false);
    expect(world.files.has(HASH)).toBe(true);
    d.session.close();
  });

  it('Sync now sends it again, and then the person may go', async () => {
    const d = await device();
    world.upload = 'fails';
    await sayWord(d);
    world.upload = 'works';
    await d.syncNow();
    expect(world.onServer.has(HASH)).toBe(true);
    expect(uploadsLine(d)).toBe('All uploaded');
    expect(await inBackup(d)).toEqual([]);
    expect(await signOut(d)).toBe(true);
    d.session.close();
  });

  it('a try that failed is made again by itself, so Sign Out waiting for it ends', async () => {
    const d = await device();
    world.upload = 'fails';
    await sayWord(d);
    const tries = world.tries;
    world.upload = 'works';
    await vi.advanceTimersByTimeAsync(60_000);
    await settle();
    expect(world.tries).toBe(tries + 1);
    expect(holdsSignOut(d)).toEqual([]);
    d.session.close();
  });

  it('a phone hands the recording over as it signs out, to go up as them', async () => {
    world.os = 'ios';
    const d = await device();
    world.upload = 'fails';
    await sayWord(d);
    await leave(d, holdsSignOut(d).length > 0);
    expect(world.handedOver).toEqual([{ orgId: 'org1', languageId: ORG_STREAM, ref: { hash: HASH, format: 'm4a', unitId: '' } }]);
    d.session.close();
  });
});
