import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { NearbyMark } from '@langquest-next/core/nearby';
import { MemoryLibraryFileOrigins, SqliteLibraryFileOrigins, type LibraryFileOrigins } from '../src/libraryFileOrigins';
import { MemoryNearbyMarks, SqliteNearbyMarks, type NearbyMarks } from '../src/nearbyMarks';
import { SqliteFileLedger } from '../src/fileLedger';
import type { SqlDriver } from '../src/sqliteStore';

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

/**
 * The phone's driver for the file ledger's database (`writeConnectionDriver` in apps/mobile/src/storage/store.ts):
 * statements on the main connection, which waits for no lock, and transactions one at a time on a write
 * connection of their own, which waits up to five seconds.
 */
function phoneDriver(file: string): { driver: SqlDriver; close: () => void } {
  const main = new DatabaseSync(file);
  const writer = new DatabaseSync(file, { timeout: 5000 });
  writer.exec('pragma journal_mode = wal');
  const on = (db: DatabaseSync): SqlDriver => ({
    run: async (sql, params = []) => { db.prepare(sql).run(...(params as never[])); },
    all: async <T,>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...(params as never[])) as T[]
  });
  const tx = on(writer);
  let queue: Promise<unknown> = Promise.resolve();
  const driver: SqlDriver = {
    ...on(main),
    transaction: (fn) => {
      const next = queue.then(async () => {
        writer.exec('begin immediate');
        try { await fn(tx); writer.exec('commit'); } catch (e) { writer.exec('rollback'); throw e; }
      });
      queue = next.catch(() => {});
      return next;
    }
  };
  return { driver, close: () => { main.close(); writer.close(); } };
}

const hash = (n: number) => n.toString(16).padStart(64, '0');
const mark = (n: number, over: Partial<NearbyMark> = {}): NearbyMark => ({ hash: hash(n), format: 'm4a', languageId: 'luke', group: 'backup', copies: 0, ...over });
const sorted = (marks: NearbyMark[]) => [...marks].sort((a, b) => (a.hash < b.hash ? -1 : 1));

// The ledger's nearby marks (docs/nearby-sync-plan.md 5.6), on both stores.
for (const [name, make] of [
  ['SQLite', async () => { const db = nodeDriver(); await SqliteFileLedger.open(db); return SqliteNearbyMarks.open(db); }],
  ['memory', async () => new MemoryNearbyMarks()]
] as const) {
  describe(`nearby marks (${name})`, () => {
    let marks: NearbyMarks;
    beforeEach(async () => { marks = await make(); });

    it('keeps one mark per file, the newest group and copies replacing the old', async () => {
      await marks.put([mark(1), mark(2, { group: 'review', copies: 2, languageId: 'mark' })]);
      await marks.put([mark(1, { group: 'needed', copies: 3 })]);
      expect(sorted(await marks.all())).toEqual([mark(1, { group: 'needed', copies: 3 }), mark(2, { group: 'review', copies: 2, languageId: 'mark' })]);
    });

    it('drops marks, and many at once', async () => {
      const many = Array.from({ length: 450 }, (_, i) => mark(i + 1));
      await marks.put(many);
      expect(await marks.all()).toHaveLength(450);
      await marks.drop(many.slice(0, 400).map((m) => m.hash));
      expect(sorted(await marks.all())).toEqual(many.slice(400));
      await marks.drop([]);
      await marks.put([]);
      expect(await marks.all()).toHaveLength(50);
    });
  });
}

it('a row this build cannot read counts as no mark, and so as protected', async () => {
  const db = nodeDriver();
  const marks = await SqliteNearbyMarks.open(db);
  await db.run(`insert into nearby_files (hash, format, language_id, grp, copies) values (?, ?, ?, ?, ?)`, [hash(1), 'm4a', 'luke', 'someday', 0]);
  await marks.put([mark(2)]);
  expect(await marks.all()).toEqual([mark(2)]);
});

// 2026-11-24 (security review): only a file known to have come from the library is passed on as one.
describe.each([
  ['memory', async (): Promise<LibraryFileOrigins> => new MemoryLibraryFileOrigins()],
  ['SQLite', async (): Promise<LibraryFileOrigins> => { const db = nodeDriver(); await SqliteFileLedger.open(db); return SqliteLibraryFileOrigins.open(db); }]
] as const)('where library files came from, %s', (_name, make) => {
  it('knows only the hashes it was told, each once, and nothing that is not a hash', async () => {
    const o = await make();
    const a = 'a'.repeat(64);
    const b = 'b'.repeat(64);
    await o.add([a, a, '../x']);
    expect(await o.has([a, b, '../x'])).toEqual(new Set([a]));
    await o.add([b]);
    expect(await o.has([a, b])).toEqual(new Set([a, b]));
    expect(await o.has([])).toEqual(new Set());
  });
});

// 2026-12-04: once FIA's guides named their files by hash, phones fetching them noted where 38 of them came from in
// vain ("library files: where they came from", ERR_INTERNAL_SQLITE_ERROR): the note was written on the main
// connection, which waits for no lock, while the next file's download held the write connection's.
it('makes its record and notes where a file came from while a download is writing the ledger, as on a phone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'library-origins-'));
  const { driver, close } = phoneDriver(join(dir, 'langquest-files.db'));
  try {
    await SqliteFileLedger.open(driver);
    /** A download marks its file kept: the write connection holds its lock until `release`. */
    const marking = (n: number) => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => { release = resolve; });
      const done = driver.transaction!(async (tx) => {
        await tx.run(`insert into kept_files (hash, format) values (?, ?)`, [hash(n), 'jpg']);
        await held;
      });
      return { release, done };
    };
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    // A new phone's first note makes the record's table while a download writes.
    const first = marking(1);
    await tick();
    const opening = SqliteLibraryFileOrigins.open(driver);
    first.release();
    await first.done;
    const origins = await opening;
    // The next note, while the next download writes.
    const second = marking(2);
    await tick();
    const noting = origins.add([hash(3)]);
    second.release();
    await Promise.all([second.done, noting]);
    expect(await origins.has([hash(1), hash(2), hash(3)])).toEqual(new Set([hash(3)]));
  } finally {
    close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// 2026-12-04: new phones stuck on "Loading…" after signing in. Opening a language opens the nearby marks while the
// library record makes its table in a transaction, and the marks' table was made on the main connection, which waits
// for no lock: "database is locked", the language never opened, and the table was never made, so it failed again on
// every launch. The ledger's own tables were made the same way.
it('a new phone makes the ledger’s and the marks’ tables while another write holds the database', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'file-ledger-open-'));
  const { driver, close } = phoneDriver(join(dir, 'langquest-files.db'));
  try {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    // The library record makes its table, holding the write connection's lock until `release`.
    const recording = driver.transaction!(async (tx) => {
      await tx.run(`create table if not exists library_files (hash text primary key)`);
      await held;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const ledger = SqliteFileLedger.open(driver);
    const marks = SqliteNearbyMarks.open(driver);
    const settled = Promise.allSettled([ledger, marks]);
    release();
    await recording;
    expect((await settled).map((r) => (r.status === 'rejected' ? String(r.reason) : r.status))).toEqual(['fulfilled', 'fulfilled']);
    await (await marks).put([mark(1)]);
    await (await ledger).keep([{ hash: hash(1), format: 'm4a' }]);
    expect(await (await marks).all()).toEqual([mark(1)]);
    expect(await (await ledger).kept()).toEqual(new Map([[hash(1), 'm4a']]));
  } finally {
    close();
    rmSync(dir, { recursive: true, force: true });
  }
});
