import type { SqlDriver } from '@langquest-next/sync';
import * as SQLite from 'expo-sqlite';
import { native, statements } from './statements';

// A phone's driver: commits on one connection, reads on another. The web has one of each (store.ts), and
// phoneDriver.web.ts keeps this out of its build.

/**
 * The driver as it was: every commit on a connection of its own, opened and
 * closed by expo's `withExclusiveTransactionAsync`, each statement prepared,
 * run and finalized. Kept for the storage benchmark (storageBench.ts) only.
 */
export function exclusiveTransactionDriver(db: SQLite.SQLiteDatabase): SqlDriver {
  return {
    ...statements(db),
    transaction: (fn) => db.withExclusiveTransactionAsync((txn) => fn({ ...statements(txn) }))
  };
}

/**
 * Statements on a connection, each prepared once and kept for the life of
 * the connection: running one is then one call across the bridge instead of
 * three (prepare, run, finalize).
 */
function preparedRun(db: SQLite.SQLiteDatabase): SqlDriver['run'] {
  const cache = new Map<string, Promise<SQLite.SQLiteStatement>>();
  return async (sql, params = []) => {
    let statement = cache.get(sql);
    if (!statement) {
      statement = native(() => db.prepareAsync(sql));
      cache.set(sql, statement);
      statement.catch(() => cache.delete(sql));
    }
    const prepared = await statement;
    await native(() => prepared.executeAsync(params as SQLite.SQLiteBindParams));
  };
}

/**
 * Reads that see every commit made before they were asked for. In WAL mode a connection keeps one
 * view of the database for as long as any of its reads is open, and expo-sqlite's `getAllAsync`
 * holds its own open over several native calls. So reads that overlap share the view of the first
 * of them, and one asked for after a commit on the write connection could still answer what was
 * there before: 96 of 300 on an Android emulator with three other reads going, and a backup turned
 * on that then read itself as off (2026-12-21). A read asked for after a commit now waits for the
 * reads begun before it, whose end lets the old view go. With no commit in between none waits, and
 * a commit never does (docs/decisions/2026-12-21-a-read-sees-the-commits-before-it.md).
 */
function currentReads(all: SqlDriver['all']): { all: SqlDriver['all']; committed: () => void } {
  let commits = 0;
  // The reads open now, and how many commits their view has.
  let open = 0;
  let seen = 0;
  let waiting: (() => void)[] = [];
  return {
    committed: () => { commits += 1; },
    all: async <T,>(sql: string, params?: unknown[]) => {
      while (open > 0 && seen !== commits) await new Promise<void>((go) => { waiting.push(go); });
      if (open === 0) seen = commits;
      open += 1;
      try {
        return await all<T>(sql, params);
      } finally {
        open -= 1;
        if (open === 0) {
          const next = waiting;
          waiting = [];
          for (const go of next) go();
        }
      }
    }
  };
}

/**
 * One transaction per commit batch: tens of thousands of events after a
 * month offline must not be one fsync each. Commits run one at a time on a
 * write connection of their own, opened once with the store's pragmas, so
 * nothing else can land inside a commit and be rolled back with it: expo
 * documents that `withTransactionAsync` lets unrelated queries in. Opening
 * a connection for every commit, as `withExclusiveTransactionAsync` does,
 * cost an open and a close per append and per pull page, and that
 * connection ran at SQLite's default `synchronous = full`
 * (performance-audit.md item 1). Reads stay on the main connection; WAL
 * lets them run while a commit writes, and `currentReads` has each see the
 * commits before it.
 */
export function writeConnectionDriver(db: SQLite.SQLiteDatabase, writer: SQLite.SQLiteDatabase): SqlDriver {
  const tx: SqlDriver = { run: preparedRun(writer), all: statements(writer).all };
  const main = statements(db);
  const reads = currentReads(main.all);
  let queue: Promise<unknown> = Promise.resolve();
  return {
    run: main.run,
    all: reads.all,
    transaction: (fn) => {
      const next = queue.then(async () => {
        await native(() => writer.execAsync('BEGIN IMMEDIATE'));
        try {
          await fn(tx);
          await native(() => writer.execAsync('COMMIT'));
          reads.committed();
        } catch (e) {
          await native(() => writer.execAsync('ROLLBACK')).catch(() => {});
          throw e;
        }
      });
      queue = next.catch(() => {});
      return next;
    }
  };
}

/** A database's write connection, with the pragmas a connection does not inherit. */
export async function openWriter(name: string): Promise<SQLite.SQLiteDatabase> {
  const writer = await SQLite.openDatabaseAsync(name, { useNewConnection: true });
  await writer.execAsync('pragma journal_mode = wal; pragma synchronous = normal; pragma busy_timeout = 5000;');
  return writer;
}
