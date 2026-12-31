import { DatabaseSync } from 'node:sqlite';
import type { SqlDriver } from '@langquest-next/sync';
import { SqliteTextRows } from '../src/storage/textRows';

/** node:sqlite driver, the test twin of the expo-sqlite driver in apps/mobile, with transactions. */
function nodeDriver(): SqlDriver {
  const db = new DatabaseSync(':memory:');
  const driver: SqlDriver = {
    run: async (sql, params = []) => { db.prepare(sql).run(...(params as never[])); },
    all: async <T,>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...(params as never[])) as T[],
    transaction: async (fn) => {
      db.exec('begin');
      try { await fn(driver); } catch (e) { db.exec('rollback'); throw e; }
      db.exec('commit');
    }
  };
  return driver;
}

// What a phone keeps out of the store its drafts are saved in: recordings' bars and loudness, Bible Brain's answers.
describe('the rows of a table of text by key', () => {
  it('keeps a row per key, the latest one', async () => {
    const driver = nodeDriver();
    const rows = await SqliteTextRows.open(driver, 'sound_rows');
    expect(await rows.get('bars:v1:a')).toBeNull();
    await rows.keep('bars:v1:a', '012');
    await rows.keep('bars:v1:a', '0vv');
    await rows.keep('loudness:v1:a', '{}');
    expect(await (await SqliteTextRows.open(driver, 'sound_rows')).get('bars:v1:a')).toBe('0vv');
    expect(await rows.get('loudness:v1:a')).toBe('{}');
  });

  it('takes the older copies, however many, without writing over one kept since', async () => {
    const rows = await SqliteTextRows.open(nodeDriver(), 'sound_rows');
    await rows.keep('bars:v1:7', 'new');
    await rows.moveIn(Array.from({ length: 950 }, (_, i) => [`bars:v1:${i}`, `old${i}`] as const));
    expect(await rows.get('bars:v1:7')).toBe('new');
    expect(await rows.get('bars:v1:949')).toBe('old949');
  });

  it('remembers that the older copies have all been moved', async () => {
    const driver = nodeDriver();
    const rows = await SqliteTextRows.open(driver, 'sound_rows');
    expect(await rows.allMoved()).toBe(false);
    await rows.noteAllMoved();
    expect(await (await SqliteTextRows.open(driver, 'sound_rows')).allMoved()).toBe(true);
    await rows.keep('bars:v1:a', '012');
    expect(await rows.keys()).toEqual(['bars:v1:a']);
  });
});
