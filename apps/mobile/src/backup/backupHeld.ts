// i18n-ignore-file: marks of what a backup holds; no words shown to people.
/**
 * What a saved backup holds, kept on the phone as short marks of each change and each recording
 * (docs/backups.md), so the Backup fold can say what is not in it yet: the one thing a person asks
 * of a backup is whether their work is in it. Marks and not whole ids, since a phone weeks offline
 * holds thousands: ten characters each, which no two of one phone's changes or recordings share in
 * practice. Pure.
 */
export interface BackupHeld { rows: string; files: string }

/** What a save would hold now, by id. */
export interface BackupIds { rows: readonly string[]; files: readonly string[] }

const MARK = 10;
/** An id ends in its random part, and a recording's hash is random from its start. */
const rowMark = (id: string) => id.replace(/[^0-9A-Za-z]/g, '').slice(-MARK).padStart(MARK, '0');
const fileMark = (hash: string) => hash.slice(0, MARK).padStart(MARK, '0');

export const heldOf = (ids: BackupIds): BackupHeld => ({ rows: ids.rows.map(rowMark).join(''), files: ids.files.map(fileMark).join('') });

const marksIn = (text: string) => new Set(text.match(new RegExp(`.{${MARK}}`, 'g')) ?? []);

/** How many of these are in none of the backups; null with no backup to look in. */
export function notHeld(now: BackupIds, backups: readonly (BackupHeld | null)[]): { changes: number; recordings: number } | null {
  const held = backups.filter((b): b is BackupHeld => b !== null);
  if (held.length === 0) return null;
  const rows = marksIn(held.map((b) => b.rows).join(''));
  const files = marksIn(held.map((b) => b.files).join(''));
  return { changes: now.rows.filter((id) => !rows.has(rowMark(id))).length, recordings: now.files.filter((h) => !files.has(fileMark(h))).length };
}

export function readHeld(text: string | undefined): BackupHeld | null {
  try {
    const v = JSON.parse(text ?? 'null') as Partial<BackupHeld> | null;
    return v && typeof v.rows === 'string' && typeof v.files === 'string' ? { rows: v.rows, files: v.files } : null;
  } catch {
    return null;
  }
}
