import type { BlobRef } from '@langquest-next/core';

/**
 * The recordings of a language still to upload, as its session last listed them (docs/backups.md).
 * A phone syncs only the language it has open, so what was recorded in another waits here until
 * that language is next opened: a backup reads these lists to hold every language's recordings,
 * with no session open (`unsentFilesHere`, backupContents.ts). The session writes its own language's
 * list each time it changes, as it does the count beside it (`filesWaitingKey`). Only a phone reads
 * one, so the reading is there (`readUnsentFiles`), and the web app does not carry it.
 */
export const UNSENT_FILES = 'files-unsent:';
export const unsentFilesKey = (orgId: string, languageId: string) => `${UNSENT_FILES}${orgId}/${languageId}`;

export const unsentFilesText = (refs: readonly BlobRef[]): string => JSON.stringify(refs.map((r) => [r.hash, r.format]));
