import { inTransaction, type SqlDriver } from '@langquest-next/sync';

/** Rows per statement, well under SQLite's oldest bound-parameter limit (999). */
const CHUNK = 200;
/** The row that says a phone's older copies have been moved here; no recording's key is this. */
const MOVED = 'moved';

/**
 * What a phone worked out about recordings' sound (their bars, their
 * loudness), by a key naming the recording's audio, in the file ledger's
 * database. A row is never removed, so they are not kept with the saved
 * drafts and settings, whose store is 6 MB on Android.
 */
export class SqliteSoundRows {
  private constructor(private readonly db: SqlDriver) {}

  static async open(db: SqlDriver): Promise<SqliteSoundRows> {
    await inTransaction(db, (tx) => tx.run(`create table if not exists sound_rows (key text primary key, text text not null) without rowid`));
    return new SqliteSoundRows(db);
  }

  async get(key: string): Promise<string | null> {
    return (await this.db.all<{ text: string }>(`select text from sound_rows where key = ?`, [key]))[0]?.text ?? null;
  }

  async keep(key: string, text: string): Promise<void> {
    await inTransaction(this.db, (tx) => tx.run(`insert into sound_rows (key, text) values (?, ?) on conflict(key) do update set text = excluded.text`, [key, text]));
  }

  /** Older copies, moved in: one kept here since stands. */
  async moveIn(rows: readonly (readonly [string, string])[]): Promise<void> {
    if (rows.length === 0) return;
    await inTransaction(this.db, async (tx) => {
      for (let i = 0; i < rows.length; i += CHUNK) {
        const part = rows.slice(i, i + CHUNK);
        await tx.run(`insert or ignore into sound_rows (key, text) values ${part.map(() => '(?, ?)').join(', ')}`, part.flatMap(([key, text]) => [key, text]));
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
