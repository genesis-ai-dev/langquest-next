vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-sqlite', () => ({}));

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { SqliteStore } from '@langquest-next/sync';
import type * as SQLite from 'expo-sqlite';
import { writeConnectionDriver } from '../src/storage/phoneDriver';

/**
 * The phone's SQL driver (src/storage/phoneDriver.ts) on expo-sqlite, against a stand-in for its
 * connections. expo-modules-core looks a shared object's id up in a table that the JavaScript
 * thread grows while expo-sqlite's queue reads it, without a lock (`SharedObjectRegistry`
 * `toNativeObject`), so a database or statement in use is now and then reported as "already
 * released" though it is not. Seen on an Android emulator with Share nearby running under the
 * Sync screen (E-QLI101, `sync inspect`). The lookup fails before the call's native body runs,
 * so the driver asks again; any other error, or the same one every time, still reaches the caller.
 */

const RACE = "Call to function 'NativeDatabase.prepareAsync' has been rejected.\n"
  + '→ Caused by: The 1st argument cannot be cast to type class expo.modules.sqlite.NativeDatabase (received class java.lang.Integer)\n'
  + '→ Caused by: Cannot use shared object that was already released';

/** A connection whose native calls fail as the race does at the given call numbers (from 1), before doing anything. */
function connection(log: string[], failing: (n: number) => Error | null) {
  let calls = 0;
  const native = async () => {
    const e = failing(++calls);
    if (e) throw e;
  };
  const statement = (sql: string) => ({
    executeAsync: async () => { await native(); log.push(`run ${sql}`); return { changes: 1, lastInsertRowId: 0 }; },
    finalizeAsync: async () => { await native(); }
  });
  const db = {
    prepareAsync: async (sql: string) => { await native(); return statement(sql); },
    // expo-sqlite's own convenience calls: prepare, run or read, finalize, each a native call.
    runAsync: async (sql: string) => {
      const st = await db.prepareAsync(sql);
      try { return await st.executeAsync(); } finally { await st.finalizeAsync(); }
    },
    getAllAsync: async (sql: string) => {
      const st = await db.prepareAsync(sql);
      try { await native(); log.push(`read ${sql}`); return [{ one: 1 }]; } finally { await st.finalizeAsync(); }
    },
    execAsync: async (sql: string) => { await native(); log.push(`exec ${sql}`); }
  };
  return db as unknown as SQLite.SQLiteDatabase;
}

const race = (...at: number[]) => (n: number) => (at.includes(n) ? new Error(RACE) : null);
const never = () => null;

describe('a lookup the race missed is asked again', () => {
  it('a read returns its rows', async () => {
    for (const at of [1, 2, 3]) {
      const log: string[] = [];
      const driver = writeConnectionDriver(connection(log, race(at)), connection([], never));
      await expect(driver.all('select 1 as one')).resolves.toEqual([{ one: 1 }]);
    }
  });

  it('a write runs once, whichever step missed', async () => {
    for (const at of [1, 2, 3]) {
      const log: string[] = [];
      const driver = writeConnectionDriver(connection(log, race(at)), connection([], never));
      await driver.run('insert into meta values (1)');
      expect(log, `call ${at}`).toEqual(['run insert into meta values (1)']);
    }
  });

  it('a commit begins, writes and commits once, and nothing is rolled back', async () => {
    // Calls on the write connection: BEGIN, prepare, execute, COMMIT.
    for (const at of [1, 2, 3, 4]) {
      const log: string[] = [];
      const driver = writeConnectionDriver(connection([], never), connection(log, race(at)));
      await driver.transaction(async (tx) => { await tx.run('insert into events values (1)'); });
      expect(log, `call ${at}`).toEqual(['exec BEGIN IMMEDIATE', 'run insert into events values (1)', 'exec COMMIT']);
    }
  });

  it('any other error, or the race every time, still reaches the caller', async () => {
    const log: string[] = [];
    const other = writeConnectionDriver(connection(log, (n) => (n === 1 ? new Error('no such table: meta') : null)), connection([], never));
    await expect(other.all('select * from meta')).rejects.toThrow('no such table');
    const always = writeConnectionDriver(connection(log, () => new Error(RACE)), connection([], never));
    await expect(always.all('select 1')).rejects.toThrow('already released');
    await expect(always.run('insert into meta values (1)')).rejects.toThrow('already released');
    expect(log).toEqual([]);
  });
});

/**
 * Why: in WAL mode a connection keeps one view of the database while any of its reads is open, and
 * expo-sqlite's `getAllAsync` holds its own open over several native calls (the first row in one,
 * the rest in another). A read asked for after a commit joined the older view and answered what was
 * there before: turning on a backup folder read itself as off (docs/backups.md, 2026-12-21).
 */
describe('a read asked for after a commit sees it', () => {
  let dir: string;
  const closing: (() => void)[] = [];
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lq-driver-')); });
  afterEach(() => {
    for (const close of closing.splice(0)) close();
    rmSync(dir, { recursive: true, force: true });
  });

  const turn = () => new Promise<void>((resolve) => { setImmediate(resolve); });
  const turns = async (n: number) => { for (let i = 0; i < n; i++) await turn(); };

  /**
   * A real SQLite connection read as expo-sqlite reads: the first row, some turns of JavaScript,
   * the rest, and closed whatever happened. `held` keeps a read open until it is let go.
   */
  function phoneConnection(held: Map<string, Promise<void>> = new Map()) {
    const db = new DatabaseSync(join(dir, 'phone.db'));
    db.exec('pragma journal_mode = wal');
    closing.push(() => db.close());
    let reads = 0;
    const bind = (params: unknown) => (Array.isArray(params) ? params : []) as SQLInputValue[];
    const connection = {
      prepareAsync: async (sql: string) => {
        await turn();
        const statement = db.prepare(sql);
        return { executeAsync: async (params: unknown) => { await turn(); statement.run(...bind(params)); }, finalizeAsync: turn };
      },
      getAllAsync: async (sql: string, params: unknown) => {
        await turn();
        const rows = db.prepare(sql).iterate(...bind(params));
        try {
          const first = rows.next();
          await (held.get(sql) ?? turns(1 + (reads++ % 4)));
          return first.done ? [] : [first.value, ...rows];
        } finally {
          rows.return?.();
        }
      },
      execAsync: async (sql: string) => { await turn(); db.exec(sql); }
    };
    return connection as unknown as SQLite.SQLiteDatabase;
  }

  const SLOW = 'select n from numbers';
  async function withOneReadOpen() {
    let letGo = () => {};
    let fail: (e: Error) => void = () => {};
    const held = new Map([[SLOW, new Promise<void>((resolve, reject) => { letGo = resolve; fail = reject; })]]);
    const driver = writeConnectionDriver(phoneConnection(held), phoneConnection());
    const store = await SqliteStore.open(driver);
    await driver.run('create table numbers (n integer)');
    await driver.run('insert into numbers values (1), (2), (3)');
    return { driver, store, letGo, fail };
  }

  it('though another read was open when the commit was made', async () => {
    const { driver, store, letGo } = await withOneReadOpen();
    await store.setMeta('copy', 'off');
    const slow = driver.all(SLOW);
    // Under way, so the connection holds its view.
    expect(await store.meta('copy')).toBe('off');
    await store.setMeta('copy', 'on');
    const after = store.meta('copy');
    // Time enough to read on beside the slow one, which is what answered "off".
    await turns(20);
    letGo();
    expect(await after).toBe('on');
    expect(await slow).toHaveLength(3);
  });

  it('with reads and commits crossing all the time, and every read answers', async () => {
    const driver = writeConnectionDriver(phoneConnection(), phoneConnection());
    const store = await SqliteStore.open(driver);
    let going = true;
    let others = 0;
    const reading = [1, 2, 3].map(async () => { while (going) { await store.keptCount('o', 'l', 'unit'); others += 1; } });
    const stale: number[] = [];
    for (let i = 0; i < 100; i++) {
      await store.setMeta('n', String(i));
      if (await store.meta('n') !== String(i)) stale.push(i);
    }
    going = false;
    await Promise.all(reading);
    expect(stale).toEqual([]);
    expect(others).toBeGreaterThan(100);
  });

  it('so rows kept right after a language starts afresh go where it now keeps them', async () => {
    const { driver, store, letGo } = await withOneReadOpen();
    const row = (id: string) => ({ kind: 'unit' as const, id, unitId: id, ref: '', json: '{}' });
    const kept = { orgId: 'o', streamId: 'l' };
    await store.commit({ kept: { ...kept, upsert: [row('old')] } });
    const slow = driver.all(SLOW);
    expect(await store.keptCount('o', 'l', 'unit')).toBe(1);
    await store.commit({ kept: { ...kept, clear: true } });
    const written = store.commit({ kept: { ...kept, upsert: [row('new')] } });
    await turns(20);
    letGo();
    await Promise.all([written, slow]);
    while (await store.sweepKept(100) > 0) { /* what was set aside goes */ }
    expect(await store.keptCount('o', 'l', 'unit')).toBe(1);
  });

  it('and a read that fails lets the ones waiting for it go on', async () => {
    const { driver, store, fail } = await withOneReadOpen();
    const slow = driver.all(SLOW);
    await store.setMeta('copy', 'on');
    const after = store.meta('copy');
    await turns(20);
    fail(new Error('the card is out'));
    await expect(slow).rejects.toThrow('the card is out');
    expect(await after).toBe('on');
  });
});
