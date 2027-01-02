import { HlcClock, ORG_STREAM, orgName, SEED_ROLES } from '@langquest-next/core';
import { listRestoredFiles, unsentFilesHere } from '../src/backupContents';
import { filesWaitingKey } from '../src/languageSession';
import { MemoryStore } from '../src/memoryStore';
import { ORG_LIVE_POLL_MS, OrgSession } from '../src/orgSession';
import { FakeServer } from '../src/testing/fakeServer';
import { VirtualTime } from '../src/testing/virtualTime';
import type { WatchHandlers } from '../src/types';

function phone(onSettled?: () => void) {
  const server = new FakeServer();
  const wall = { t: 0 };
  const open = () => OrgSession.open({
    orgId: 'org1', actorId: 'akol', deviceId: 'phone', store: new MemoryStore(), transport: server.transportFor(),
    client: { clock: new HlcClock('phone', () => (wall.t += 1)), newId: () => `e${(wall.t += 1)}` },
    ...(onSettled ? { onSettled } : {})
  });
  return { server, open };
}

describe('OrgSession: the organization stream on a device (decisions.md 104)', () => {
  it('is settled after the first attempt, and pulled only once the server answered', async () => {
    const { server, open } = phone();
    const session = await open();
    server.offline = true;
    await session.sync();
    expect(session.status).toMatchObject({ settled: true, pulled: false });
    server.offline = false;
    await session.sync();
    expect(session.status).toMatchObject({ settled: true, pulled: true });
    session.close();
  });

  it('says whether the fold changed or only the status, so a screen copies the fold only when it must', async () => {
    const { open } = phone();
    const session = await open();
    const told: string[] = [];
    session.subscribe((what) => told.push(what));
    await session.sync();
    expect(told).toContain('status');
    told.length = 0;
    await session.append('v1.OrgRenamed', { name: 'Village team' });
    expect(told[0]).toBe('state');
    expect(orgName(session.state)).toBe('Village team');
    session.close();
  });
});

describe('OrgSession: started, woken and closed', () => {
  it('starts syncing, can be woken, and says nothing once closed', async () => {
    const { open } = phone();
    const session = await open();
    session.start();
    session.wake();
    await until(() => session.status.settled);
    expect((await session.inspect()).pending).toEqual([]);
    let told = 0;
    session.subscribe(() => { told += 1; });
    session.close();
    session.close();
    await session.append('v1.OrgRenamed', { name: 'After' });
    expect(told).toBe(0);
  });

  it('a sync that throws still settles', async () => {
    const server = new FakeServer();
    const session = await OrgSession.open({
      orgId: 'org1', actorId: 'akol', deviceId: 'phone', store: new MemoryStore(), transport: server.transportFor(),
      aroundSync: async () => { throw new Error('boom'); }
    });
    await session.sync();
    expect(session.status).toMatchObject({ settled: true, pulled: false });
    session.close();
  });
});

describe('OrgSession: how often it polls', () => {
  /** A phone on virtual time whose organization channel is up, counting the session's syncs. */
  async function watched() {
    const server = new FakeServer();
    const time = new VirtualTime(0);
    let channel: WatchHandlers | null = null;
    let syncs = 0;
    const session = await OrgSession.open({
      orgId: 'org1', actorId: 'akol', deviceId: 'phone', store: new MemoryStore(),
      transport: { ...server.transportFor(), watch: (_org, _stream, handlers) => { channel = handlers; return () => {}; } },
      timers: { ...time, random: () => 0.5 },
      aroundSync: (run) => { syncs += 1; return run(); }
    });
    session.start();
    channel!.onStatus(true);
    await time.runFor(1_000);
    return { session, time, channel: channel!, syncs: () => syncs };
  }

  it('polls every half hour while its channel is up, not every five minutes', async () => {
    const { session, time, syncs } = await watched();
    const first = syncs();
    expect(first).toBeGreaterThan(0);
    await time.runFor(ORG_LIVE_POLL_MS - 2_000);
    expect(syncs()).toBe(first);
    await time.runFor(2 * ORG_LIVE_POLL_MS);
    expect(syncs()).toBe(first + 2);
    session.close();
  });

  it('a poke, the channel coming back and a wake still sync at once', async () => {
    const { session, time, channel, syncs } = await watched();
    const first = syncs();
    channel.onPoke();
    await time.runFor(1_000);
    expect(syncs()).toBe(first + 1);
    channel.onStatus(false);
    channel.onStatus(true);
    await time.runFor(1_000);
    expect(syncs()).toBe(first + 2);
    session.wake();
    await time.runFor(1_000);
    expect(syncs()).toBe(first + 3);
    session.close();
  });
});

async function until(ok: () => boolean | Promise<boolean>, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
}

describe('OrgSession: a moment to send diagnostics', () => {
  it('comes once the server answered and nothing of this person is left to send, or it refused them', async () => {
    // Why: only a language session sent diagnostics, so a phone that never
    // opened a language (a new member, a stuck invite) never sent any.
    let settled = 0;
    const { server, open } = phone(() => { settled += 1; });
    const session = await open();
    await session.append('v1.OrgRenamed', { name: 'Village team' });
    server.offline = true;
    await session.sync();
    expect(settled).toBe(0);
    server.offline = false;
    await session.sync();
    await until(() => settled === 1);
    await session.append('v1.OrgRenamed', { name: 'Another name' });
    server.refuse = 'not a member';
    await session.sync();
    expect(settled).toBe(2);
    session.close();
  });
});

describe('OrgSession: a shared word\'s recording the server lacks (LAN-779)', () => {
  const [SAID, OTHER] = ['a'.repeat(64), 'b'.repeat(64)];
  /** A phone of `akol`'s with this role in the organization, holding `files`. */
  async function holding(roleId: 'org_admin' | 'viewer', files: Set<string>) {
    const server = new FakeServer();
    const store = new MemoryStore();
    const open = async () => {
      const opened = await OrgSession.open({ orgId: 'org1', actorId: 'akol', deviceId: 'phone', store, transport: server.transportFor() });
      opened.filesChanged((h) => files.has(h));
      return opened;
    };
    const session = await open();
    const role = SEED_ROLES.find((r) => r.roleId === roleId)!;
    await session.append('v1.OrgCreated', { name: 'Kabwa' });
    await session.append('v1.RoleDefined', { roleId, name: role.name, privileges: role.privileges });
    await session.append('v1.MemberAdded', { profileId: 'akol', roleId, scope: { level: 'org' } });
    await session.append('v1.OrgKeyTermRecordingSet', { termId: 't', blobHash: SAID, format: 'm4a', durationMs: 900 });
    const listed = async () => (await unsentFilesHere(store, new Set(['org1']), files)).map((f) => f.hash);
    return { server, store, session, open, listed };
  }

  it('waits after its change went up, until the server says it keeps the file', async () => {
    const { server, store, session, listed } = await holding('org_admin', new Set([SAID]));
    await session.sync();
    expect((await session.inspect()).pending).toEqual([]);
    await until(() => session.status.pending === 1 && session.status.work === 1);
    expect(session.unsentFiles()).toEqual([{ hash: SAID, format: 'm4a', unitId: '' }]);
    await until(async () => (await listed()).length === 1);
    expect(await store.meta(filesWaitingKey('org1', ORG_STREAM))).toBe('1');
    server.storeBlob('org1', ORG_STREAM, SAID, 4_000);
    await session.sync();
    await until(() => session.status.pending === 0 && session.status.work === 0);
    await until(async () => (await listed()).length === 0);
    expect(await store.meta(filesWaitingKey('org1', ORG_STREAM))).toBe('0');
    session.close();
  });

  it('counts a file once it is here, and holds nobody back for one they may not send', async () => {
    const files = new Set<string>();
    const mine = await holding('org_admin', files);
    await mine.session.sync();
    await until(() => mine.session.status.pending === 0);
    files.add(SAID);
    mine.session.filesChanged();
    expect(mine.session.status).toMatchObject({ pending: 1, work: 1 });
    mine.session.close();
    const theirs = await holding('viewer', new Set([SAID]));
    await theirs.session.sync();
    expect(theirs.session.unsentFiles()).toEqual([]);
    // A backup holds it all the same: the server lacks it.
    await until(async () => (await theirs.listed()).length === 1);
    theirs.session.close();
  });

  it('leaves the saved list as it is until this device\'s files are read', async () => {
    const { server, store, session, listed } = await holding('org_admin', new Set([SAID]));
    await session.sync();
    await until(async () => (await listed()).length === 1);
    session.close();
    const again = await OrgSession.open({ orgId: 'org1', actorId: 'akol', deviceId: 'phone', store, transport: server.transportFor() });
    await again.sync();
    await new Promise((r) => setTimeout(r, 20));
    expect(await listed()).toEqual([SAID]);
    again.close();
  });

  it('keeps one a restore listed until the organization is read up to date', async () => {
    const { server, store, session, open, listed } = await holding('org_admin', new Set([SAID, OTHER]));
    await session.sync();
    await until(async () => (await listed()).length === 1);
    session.close();
    await listRestoredFiles(store, [{ orgId: 'org1', streamId: ORG_STREAM, hash: OTHER, format: 'm4a', size: 10 }]);
    const again = await open();
    server.offline = true;
    await again.append('v1.OrgRenamed', { name: 'Village team' });
    await again.sync();
    expect((await listed()).sort()).toEqual([SAID, OTHER]);
    // Read up to date, no word names it: it waits for nothing.
    server.offline = false;
    await again.sync();
    await until(async () => (await listed()).length === 1);
    expect(await listed()).toEqual([SAID]);
    again.close();
  });
});
