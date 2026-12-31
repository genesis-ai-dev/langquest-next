import type { SqlDriver } from '@langquest-next/sync';
import type * as SQLite from 'expo-sqlite';

/**
 * expo-modules-core finds a database or statement from its id in a table that the JavaScript
 * thread grows while expo-sqlite's queue reads it, with no lock (`SharedObjectRegistry`'s
 * `toNativeObject`). A lookup made while the table grows can miss, and the call is refused as
 * "Cannot use shared object that was already released" though the object is alive: seen on an
 * Android emulator as E-QLI101 under Share nearby, which makes many shared objects. The lookup
 * comes before the call's native body, so nothing ran, and the call is asked again. A real
 * release, or any other error, still reaches the caller.
 */
export async function native<T>(call: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      // i18n-ignore: the end of expo-modules-core's message, matched, never shown; three tries in all.
      if (attempt >= 3 || !String(e).includes('already released')) throw e;
    }
  }
}

/** Statements on one connection: the database, or a transaction's own connection. Each native call is asked again after a missed lookup (above). */
export function statements(db: SQLite.SQLiteDatabase): Pick<SqlDriver, 'run' | 'all'> {
  return {
    // Step by step, so a write that ran is never run again because a later step's lookup missed.
    run: async (sql, params = []) => {
      const statement = await native(() => db.prepareAsync(sql));
      try {
        await native(() => statement.executeAsync(params as SQLite.SQLiteBindParams));
      } finally {
        await native(() => statement.finalizeAsync());
      }
    },
    // A read is asked again whole: reading twice changes nothing.
    all: async <T,>(sql: string, params: unknown[] = []) =>
      native(() => db.getAllAsync<T>(sql, params as SQLite.SQLiteBindParams))
  };
}
