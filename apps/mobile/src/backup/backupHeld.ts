// i18n-ignore-file: marks of what a backup holds; no words shown to people.
/**
 * What a saved backup holds, kept on the phone as short marks of each change and each recording
 * (docs/backups.md), so the Backup fold can say what is not in it yet: the one thing a person asks
 * of a backup is whether their work is in it. Marks and not whole ids, since a phone weeks offline
 * holds thousands: ten characters each, which no two of one phone's changes or recordings share in
 * practice. They also tell a kept folder's update which of the changes there were once unsent here
 * (sync's backupKeep.ts). Pure.
 */
export interface BackupHeld { rows: string; files: string }

/** What a save would hold now, by id. */
export interface BackupIds { rows: readonly string[]; files: readonly string[] }

const MARK = 10;
/**
 * Of the whole id, since one is not always random where it ends: a change made with another is
 * named after it (`<id>:archive`), so marks of its last letters were shared, and unsaved work read
 * as saved. A hash of 53 bits (cyrb53), written in ten base-36 digits (which hold 51): two of
 * 10,000 changes share a mark on one phone in tens of millions.
 */
function rowMark(id: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < id.length; i++) {
    const c = id.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return ((2097151 & b) * 4294967296 + (a >>> 0)).toString(36).slice(-MARK).padStart(MARK, '0');
}
/** A recording's hash is random from its start. */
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

/** Whether any of these backups held a change, or a recording by its hash. */
export function heldIn(backups: readonly (BackupHeld | null)[]): (kind: 'events' | 'file', id: string) => boolean {
  const rows = marksIn(backups.map((b) => b?.rows ?? '').join(''));
  const files = marksIn(backups.map((b) => b?.files ?? '').join(''));
  return (kind, id) => (kind === 'file' ? files.has(fileMark(id)) : rows.has(rowMark(id)));
}

export function readHeld(text: string | undefined): BackupHeld | null {
  try {
    const v = JSON.parse(text ?? 'null') as Partial<BackupHeld> | null;
    return v && typeof v.rows === 'string' && typeof v.files === 'string' ? { rows: v.rows, files: v.files } : null;
  } catch {
    return null;
  }
}
