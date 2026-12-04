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

/**
 * The phone's driver (apps/mobile/src/storage/store.ts, `writeConnectionDriver`): statements on a
 * read connection with no busy wait, commits one at a time on a write connection of their own, in
 * WAL. A write on the read connection while a commit is open is refused at once.
 */
function twoConnectionDriver(): { driver: SqlDriver; close: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'origins-'));
  const path = join(dir, 'files.db');
  const writer = new DatabaseSync(path);
  writer.exec('pragma journal_mode = wal; pragma busy_timeout = 5000;');
  const reader = new DatabaseSync(path);
  const on = (db: DatabaseSync): SqlDriver => ({
    run: async (sql, params = []) => { db.prepare(sql).run(...(params as never[])); },
    all: async <T,>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...(params as never[])) as T[]
  });
  let queue: Promise<unknown> = Promise.resolve();
  const driver: SqlDriver = {
    ...on(reader),
    transaction: (fn) => {
      const next = queue.then(async () => {
        writer.exec('begin immediate');
        try { await fn(on(writer)); writer.exec('commit'); } catch (e) { writer.exec('rollback'); throw e; }
      });
      queue = next.catch(() => {});
      return next;
    }
  };
  return { driver, close: () => { reader.close(); writer.close(); rmSync(dir, { recursive: true, force: true }); } };
}

// LAN-377: new phones fetching many guide files lost where they came from, while the file ledger wrote.
it('where library files came from is written down while the file ledger is writing', async () => {
  const { driver, close } = twoConnectionDriver();
  try {
    const ledger = await SqliteFileLedger.open(driver);
    /** The ledger writing down a file that just arrived: its commit is open when this answers, until `release`. */
    const keepOpen = async (n: number) => {
      let release = () => {};
      const held = new Promise<void>((resolve) => { release = resolve; });
      let started = () => {};
      const open = new Promise<void>((resolve) => { started = resolve; });
      const keeping = driver.transaction!(async (tx) => {
        await tx.run(`insert into kept_files (hash, format) values (?, ?)`, [hash(n), 'm4a']);
        started();
        await held;
      });
      await open;
      return { release, keeping };
    };

    // The record's first use, while the ledger writes: its table is made.
    const first = await keepOpen(1);
    const opening = SqliteLibraryFileOrigins.open(driver);
    first.release();
    await first.keeping;
    const origins = await opening;

    // A guide file noted while the ledger writes down the next one.
    const second = await keepOpen(2);
    const adding = origins.add([hash(1), hash(2)]);
    second.release();
    await second.keeping;
    await adding;

    expect(await origins.has([hash(1), hash(2), hash(3)])).toEqual(new Set([hash(1), hash(2)]));
    expect([...(await ledger.kept()).keys()].sort()).toEqual([hash(1), hash(2)]);
  } finally {
    close();
  }
});
