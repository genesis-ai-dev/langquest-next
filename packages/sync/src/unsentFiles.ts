import { isHash } from '@langquest-next/core';

/**
 * The recordings of a language still to upload, as its session last listed them (docs/backups.md).
 * A phone syncs only the language it has open, so what was recorded in another waits here until
 * that language is next opened: a backup reads these lists to hold every language's recordings,
 * with no session open (`unsentFilesHere`, backupContents.ts). The session writes its own language's
 * list each time it changes, as it does the count beside it (`filesWaitingKey`), and keeps what
 * was listed before and it cannot name yet.
 */
export const UNSENT_FILES = 'files-unsent:';
export const unsentFilesKey = (orgId: string, languageId: string) => `${UNSENT_FILES}${orgId}/${languageId}`;

export interface UnsentFile { hash: string; format: string }

export const unsentFilesText = (refs: readonly UnsentFile[]): string => JSON.stringify(refs.map((r) => [r.hash, r.format]));

/** A list as written above; null for text this build cannot read. */
export function readUnsentFiles(text: string): UnsentFile[] | null {
  try {
    const rows = JSON.parse(text) as unknown;
    if (!Array.isArray(rows)) return null;
    return rows.flatMap((r) => (Array.isArray(r) && isHash(r[0]) && typeof r[1] === 'string' ? [{ hash: r[0], format: r[1] }] : []));
  } catch {
    return null;
  }
}
