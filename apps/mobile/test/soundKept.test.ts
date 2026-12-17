import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlDriver } from '@langquest-next/sync';

// A recording's bars and loudness are kept in a database, not with the saved
// drafts, whose store is 6 MB on Android. What a phone kept there before is
// found while it waits to be moved, and moved once: a phone cannot work a
// part's bars out again from its AAC file.

const saved = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => saved.get(k) ?? null,
  getAllKeys: async () => [...saved.keys()],
  multiGet: async (keys: string[]) => keys.map((k) => [k, saved.get(k) ?? null]),
  multiRemove: async (keys: string[]) => { for (const k of keys) saved.delete(k); }
} }));
let driver: SqlDriver;
vi.mock('../src/storage/store', () => ({ fileLedgerDriver: async () => driver }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined }));

function database(): SqlDriver {
  const db = new DatabaseSync(':memory:');
  return {
    run: async (sql, params = []) => { db.prepare(sql).run(...(params as never[])); },
    all: async <T,>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...(params as never[])) as T[]
  };
}

/** The app as it starts: the module's own state is gone, what is saved is not. */
async function start() {
  vi.resetModules();
  return import('../src/audio/soundKept.native');
}

describe('what a phone keeps about recordings\' sound', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    saved.clear();
    driver = database();
  });

  it('keeps nothing among the saved drafts, and has it after a restart', async () => {
    const first = await start();
    await first.keepSound('bars:v1:a', '0v0');
    expect(saved.size).toBe(0);
    expect(await (await start()).keptSound('bars:v1:a')).toBe('0v0');
  });

  it('finds what was saved before, then moves it, and leaves every other saved key alone', async () => {
    for (let i = 0; i < 450; i++) saved.set(`bars:v1:${i}`, `b${i}`);
    saved.set('loudness:v1:a', '{"l":1}');
    saved.set('guide-draft:v1:x', 'a draft');
    const app = await start();
    expect(await app.keptSound('bars:v1:3')).toBe('b3');
    await app.keepSound('bars:v1:4', 'newer');
    await vi.advanceTimersByTimeAsync(10_000);
    expect([...saved]).toEqual([['guide-draft:v1:x', 'a draft']]);
    expect(await app.keptSound('bars:v1:449')).toBe('b449');
    expect(await app.keptSound('bars:v1:4')).toBe('newer');
    expect(await app.keptSound('loudness:v1:a')).toBe('{"l":1}');
  });

  it('goes on moving after a restart cut it short', async () => {
    for (let i = 0; i < 450; i++) saved.set(`bars:v1:${i}`, `b${i}`);
    await (await start()).keptSound('bars:v1:0');
    await vi.advanceTimersByTimeAsync(5050);
    expect(saved.size).toBe(250);
    vi.clearAllTimers();
    const again = await start();
    expect(await again.keptSound('bars:v1:0')).toBe('b0');
    expect(await again.keptSound('bars:v1:449')).toBe('b449');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(saved.size).toBe(0);
    expect(await again.keptSound('bars:v1:449')).toBe('b449');
  });
});
