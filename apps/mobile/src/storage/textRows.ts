import { inTransaction, type SqlDriver } from '@langquest-next/sync';

/** Rows per statement, well under SQLite's oldest bound-parameter limit (999). */
const CHUNK = 200;
/** The row that says a phone's older copies have been moved here; nothing kept has this key. */
const MOVED = 'moved';

/**
 * Text by key, in a table of the file ledger's database: what grows with a
 * phone's use and is seldom or never removed (recordings' bars and loudness,
 * Bible Brain's answers). It is not kept with the saved drafts and settings,
 * whose store is 6 MB on Android.
 */
export class SqliteTextRows {
  private constructor(private readonly db: SqlDriver, private readonly table: string) {}

  /** `table` is a name written in the code, never a value. */
  static async open(db: SqlDriver, table: string): Promise<SqliteTextRows> {
    await inTransaction(db, (tx) => tx.run(`create table if not exists ${table} (key text primary key, text text not null) without rowid`));
    return new SqliteTextRows(db, table);
  }

  async get(key: string): Promise<string | null> {
    return (await this.db.all<{ text: string }>(`select text from ${this.table} where key = ?`, [key]))[0]?.text ?? null;
  }

  async keys(): Promise<string[]> {
    return (await this.db.all<{ key: string }>(`select key from ${this.table} where key <> ?`, [MOVED])).map((r) => r.key);
  }

  async keep(key: string, text: string): Promise<void> {
    await inTransaction(this.db, (tx) => tx.run(`insert into ${this.table} (key, text) values (?, ?) on conflict(key) do update set text = excluded.text`, [key, text]));
  }

  /** Older copies, moved in: one kept here since stands. */
  async moveIn(rows: readonly (readonly [string, string])[]): Promise<void> {
    if (rows.length === 0) return;
    await inTransaction(this.db, async (tx) => {
      for (let i = 0; i < rows.length; i += CHUNK) {
        const part = rows.slice(i, i + CHUNK);
        await tx.run(`insert or ignore into ${this.table} (key, text) values ${part.map(() => '(?, ?)').join(', ')}`, part.flatMap(([key, text]) => [key, text]));
      }
    });
  }

  async allMoved(): Promise<boolean> {
    return (await this.get(MOVED)) !== null;
  }

  noteAllMoved(): Promise<void> {
    return this.keep(MOVED, '1');
  }
}
