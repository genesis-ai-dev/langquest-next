import { isHash, type BlobRef } from '@langquest-next/core';

/**
 * The recordings of a language still to upload, as its session last listed them (docs/backups.md).
 * A phone syncs only the language it has open, so what was recorded in another waits here until
 * that language is next opened: a backup reads these lists to hold every language's recordings,
 * with no session open (`unsentFilesHere`, backupContents.ts). The session writes its own language's
 * list each time it changes, as it does the count beside it (`filesWaitingKey`).
 */
export const UNSENT_FILES = 'files-unsent:';
export const unsentFilesKey = (orgId: string, languageId: string) => `${UNSENT_FILES}${orgId}/${languageId}`;

export const unsentFilesText = (refs: readonly BlobRef[]): string => JSON.stringify(refs.map((r) => [r.hash, r.format]));

/** A list as it was written; null for text this build cannot read. */
export function readUnsentFiles(text: string): { hash: string; format: string }[] | null {
  try {
    const rows = JSON.parse(text) as unknown;
    if (!Array.isArray(rows)) return null;
    return rows.flatMap((r) => (Array.isArray(r) && isHash(r[0]) && typeof r[1] === 'string' ? [{ hash: r[0], format: r[1] }] : []));
  } catch {
    return null;
  }
}
