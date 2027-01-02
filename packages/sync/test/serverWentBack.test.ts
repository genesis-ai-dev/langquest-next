import { HlcClock, type AnyEvent } from '@langquest-next/core';
import { MemoryStore } from '../src/memoryStore';
import { SyncClient } from '../src/syncClient';
import type { SyncClientOptions } from '../src/syncClientOptions';
import { FakeServer } from '../src/testing/fakeServer';

/**
 * The database is put back to a backup (LAN-755): every stream then gives the numbers after the backup out a second
 * time, to other events. A phone that synced after the backup must still get what teammates do next, and send again
 * what the server lost.
 */
const MINUTE = 60_000;

function world() {
  const server = new FakeServer();
  const time = { t: 1_800_000_000_000 };
  server.now = () => time.t;
  const phone = (actorId: string, o: Partial<SyncClientOptions<never>> = {}) => {
    const store = o.store ?? new MemoryStore();
    let n = 0;
    const make = () => new SyncClient({
      orgId: 'org1', streamId: 'p1', actorId, deviceId: `d-${actorId}`, store, transport: server.transportFor(),
      clock: new HlcClock(`d-${actorId}`, () => (time.t += 1)), newId: () => `${actorId}-${++n}`, ...o
    } as SyncClientOptions);
    return { client: make(), store, make };
  };
  /** Time passes between what the phones do, as it does between a backup and its restore. */
  const later = () => { time.t += 10 * MINUTE; };
  return { server, phone, later, time };
}

const add = (client: SyncClient, id: string) => client.append('v1.UnitAdded', { unitId: id, parentUnitId: null, kind: 'passage', label: id, order: id });
const passages = (client: SyncClient) => Object.keys(client.getState().units).sort();
const names = (prefix: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${String(from + i).padStart(2, '0')}`);
const onServer = (server: FakeServer) => server.stream('org1', 'p1').filter((e) => e.type === 'v1.UnitAdded').map((e) => (e as AnyEvent & { payload: { unitId: string } }).payload.unitId).sort();
/** The scheduler's part: sync again at once while there is more to do. */
async function settle(client: SyncClient) {
  for (let i = 0; i < 10; i++) if (!(await client.sync()).more) return;
  throw new Error('a sync that never ends');
}

describe('the database went back to a backup', () => {
  it('a phone gets the first new passages teammates add, and the phone that made the lost ones sends them again', async () => {
    const { server, phone, later } = world();
    const a = phone('a');
    const b = phone('b');
    await a.client.load();
    await b.client.load();
    for (const p of names('a', 1, 7)) await add(a.client, p);
    await settle(a.client);
    const backup = server.backup();
    later();
    for (const p of names('a', 8, 10)) await add(a.client, p);
    await settle(a.client);
    await settle(b.client);
    expect(passages(b.client)).toEqual(names('a', 1, 10));

    later();
    server.restore(backup);
    later();
    const c = phone('c');
    await c.client.load();
    for (const p of names('c', 1, 3)) await add(c.client, p);
    await settle(c.client);

    await settle(b.client);
    expect(passages(b.client)).toEqual([...names('a', 1, 10), ...names('c', 1, 3)]);
    await settle(a.client);
    expect(onServer(server)).toEqual([...names('a', 1, 10), ...names('c', 1, 3)]);
    await settle(b.client);
    await settle(c.client);
    for (const { client } of [a, b, c]) {
      expect(passages(client)).toEqual([...names('a', 1, 10), ...names('c', 1, 3)]);
      expect(await client.pendingCount()).toBe(0);
    }
  });

  it('sees it when the lost events came back at the same numbers, with other work lost between them', async () => {
    // Why: the phone that made the newest events can send new work first and then those, each at the number it had.
    // The number and the id at every other phone's cursor are then what they were, and only the received time is not.
    const { server, phone, later } = world();
    const a = phone('a');
    const b = phone('b');
    await a.client.load();
    await b.client.load();
    await add(a.client, 'a01');
    await settle(a.client);
    const backup = server.backup();
    later();
    await settle(b.client);
    await add(b.client, 'b01'); // number 2
    await settle(b.client);
    await add(a.client, 'a02'); // number 3
    await settle(a.client);
    await settle(b.client);
    server.restore(backup);
    later();
    await add(a.client, 'a03'); // takes number 2, and a02 comes back at 3
    await settle(a.client);
    expect(server.stream('org1', 'p1')[2]).toMatchObject({ id: 'by:a:a-2', serverSeq: 3 });
    await settle(b.client);
    expect(passages(b.client)).toEqual(['a01', 'a02', 'a03', 'b01']);
    expect(onServer(server)).toEqual(['a01', 'a02', 'a03', 'b01']);
  });

  it('follows after the app restarts, and from a build that kept no received time', async () => {
    for (const older of [false, true]) {
      const { server, phone, later } = world();
      const a = phone('a');
      await a.client.load();
      for (const p of names('a', 1, 4)) await add(a.client, p);
      await settle(a.client);
      const backup = server.backup();
      later();
      for (const p of names('a', 5, 6)) await add(a.client, p);
      await settle(a.client);
      if (older) await a.store.setMeta('received:org1/p1', '');
      server.restore(backup);
      later();
      const again = a.make();
      await again.load();
      await settle(again);
      expect(passages(again), `older ${older}`).toEqual(names('a', 1, 6));
      expect(onServer(server), `older ${older}`).toEqual(names('a', 1, 6));
    }
  });

  it('a phone whose checkpoint is from after the backup downloads the stream again, and sends what its log still holds', async () => {
    const { server, phone, later } = world();
    const a = phone('a');
    const b = phone('b', { checkpointEvery: 6 });
    await a.client.load();
    await b.client.load();
    for (const p of names('a', 1, 4)) await add(a.client, p);
    await settle(a.client);
    const backup = server.backup();
    later();
    for (const p of names('a', 5, 8)) await add(a.client, p);
    await settle(a.client);
    await settle(b.client); // checkpoint at 8, past the backup's 4
    expect((await b.client.inspect()).checkpointSeq).toBe(8);
    await add(b.client, 'b01');
    await settle(b.client);
    server.restore(backup);
    later();
    const c = phone('c');
    await c.client.load();
    for (const p of names('c', 1, 6)) await add(c.client, p);
    await settle(c.client);
    await settle(b.client);
    expect(passages(b.client)).toEqual([...names('a', 1, 4), 'b01', ...names('c', 1, 6)]);
    await settle(a.client);
    await settle(b.client);
    expect(passages(b.client)).toEqual([...names('a', 1, 8), 'b01', ...names('c', 1, 6)]);
    expect(onServer(server)).toEqual(passages(b.client));
  });

  it('a big language kept on disk follows too, whenever its snapshot and the server\'s are from', async () => {
    const take = (client: SyncClient, unitId: string) => client.append('v1.TakeComposed', { takeId: `t-${unitId}`, unitId, cardHashes: [], parentTakeId: null });
    for (const snapshot of ['before the backup', 'after the backup', 'before the backup and after the restore', 'after both'] as const) {
      const { server, phone, later } = world();
      server.serverCut = true;
      const a = phone('a');
      await a.client.load();
      for (const p of names('a', 1, 5)) await add(a.client, p);
      await take(a.client, 'a02');
      await settle(a.client);
      if (snapshot.startsWith('before')) server.makeSnapshot('org1', 'p1');
      const backup = server.backup();
      later();
      for (const p of names('a', 6, 8)) await add(a.client, p);
      await settle(a.client);
      if (snapshot.startsWith('after')) server.makeSnapshot('org1', 'p1');
      const b = phone('b', { keepOnDisk: true });
      await b.client.load();
      await settle(b.client);
      expect(passages(b.client), snapshot).toEqual(names('a', 1, 8));
      await add(b.client, 'b01');
      await take(b.client, 'a03');
      await settle(b.client);
      server.restore(backup);
      later();
      const c = phone('c');
      await c.client.load();
      await settle(c.client);
      for (const p of names('c', 1, 9)) await add(c.client, p);
      await take(c.client, 'a04');
      await settle(c.client);
      if (snapshot.endsWith('restore') || snapshot === 'after both') server.makeSnapshot('org1', 'p1');
      await settle(b.client);
      await settle(a.client);
      await settle(b.client);
      const all = [...names('a', 1, 8), 'b01', ...names('c', 1, 9)];
      expect(passages(b.client), snapshot).toEqual(all);
      expect(onServer(server), snapshot).toEqual(all);
      const reopened = b.make();
      await reopened.load();
      for (const client of [b.client, reopened]) {
        await client.settleLines();
        expect(all.filter((u) => client.passageLines().get(u).takes > 0), snapshot).toEqual(['a02', 'a03', 'a04']);
        expect(Object.keys((await client.withPassages(['a02', 'a03', 'a04'])).takes).sort(), snapshot).toEqual(['t-a02', 't-a03', 't-a04']);
      }
    }
  });

  it('work sent just before the link dropped, and not read back yet, is sent again', async () => {
    // Why: that phone's cursor is from before the backup, so nothing looks wrong where it reads on.
    const { server, phone, later } = world();
    const a = phone('a');
    await a.client.load();
    await add(a.client, 'a01');
    await settle(a.client);
    const backup = server.backup();
    later();
    for (const p of names('a', 2, 4)) await add(a.client, p);
    await a.client.push();
    expect(await a.client.pendingCount()).toBe(0);
    server.restore(backup);
    later();
    const c = phone('c');
    await c.client.load();
    await add(c.client, 'c01');
    await settle(c.client);
    await settle(a.client);
    expect(onServer(server)).toEqual([...names('a', 1, 4), 'c01']);
    expect(passages(a.client)).toEqual([...names('a', 1, 4), 'c01']);
  });

  it('a link that drops while it looks for the last shared event changes nothing, and the next sync goes on', async () => {
    const { server, phone, later } = world();
    const inner = server.transportFor();
    let left = Infinity;
    const a = phone('a', { transport: { ...inner, pull: async (...args) => { if ((left -= 1) < 0) server.offline = true; return inner.pull(...args); } } });
    await a.client.load();
    for (const p of names('a', 1, 6)) await add(a.client, p);
    await settle(a.client);
    const backup = server.backup();
    later();
    for (const p of names('a', 7, 9)) await add(a.client, p);
    await settle(a.client);
    server.restore(backup);
    later();
    left = 2;
    expect((await a.client.sync()).offline).toBe(true);
    expect(await a.client.pendingCount()).toBe(0);
    expect(await a.store.cursor('org1', 'p1')).toBe(9);
    left = Infinity;
    server.offline = false;
    await settle(a.client);
    expect(onServer(server)).toEqual(names('a', 1, 9));
  });

  it('a server that did not go back is asked nothing more, and nothing is sent or pulled again', async () => {
    const { server, phone, later } = world();
    const a = phone('a');
    await a.client.load();
    for (const p of names('a', 1, 5)) await add(a.client, p);
    await settle(a.client);
    const before = { pulls: server.pullCalls, appends: server.appendCalls };
    for (let i = 0; i < 3; i++) {
      later();
      expect(await a.client.sync()).toMatchObject({ pushed: 0, pulled: 0, more: false });
    }
    expect({ pulls: server.pullCalls - before.pulls, appends: server.appendCalls - before.appends }).toEqual({ pulls: 3, appends: 0 });
  });

  it('whatever the phones did before and after, everyone ends with everything', async () => {
    for (let seed = 1; seed <= 60; seed++) {
      let x = seed * 7919;
      const random = (n: number) => { x = (x * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((x / 2_147_483_648) * n); };
      const { server, phone, later, time } = world();
      const phones = ['a', 'b', 'c'].map((n) => phone(n, { pullPageSize: 1 + random(4), pushBatchSize: 1 + random(3) }));
      for (const p of phones) await p.client.load();
      const made: string[] = [];
      const steps = async (n: number) => {
        for (let i = 0; i < n; i++) {
          time.t += random(20_000);
          const who = random(3);
          if (random(3) > 0) { const id = `p${String(made.length).padStart(3, '0')}`; made.push(id); await add(phones[who]!.client, id); }
          else if (random(2)) await phones[who]!.client.sync();
          else await phones[who]!.client.push();
        }
      };
      await steps(random(15));
      let backup = server.backup();
      for (let round = 0; round < 1 + random(2); round++) {
        later();
        await steps(random(20));
        server.restore(backup);
        later();
        await steps(random(20));
        backup = server.backup();
      }
      for (let i = 0; i < 3; i++) for (const p of phones) await settle(p.client);
      for (const [i, p] of phones.entries()) {
        expect(passages(p.client), `seed ${seed}, phone ${i}`).toEqual(made);
        expect(await p.client.pendingCount()).toBe(0);
      }
      expect(onServer(server), `seed ${seed}`).toEqual(made);
    }
  });
});
