import type { BackupPiece } from '@langquest-next/core/backup';
import { storedFilesOf } from './backupContents';
import { eventsOf, openBackupFolder, type BackupFolderReadable, type OpenedBackup } from './backupRead';
import { folderPieceName, updateBackupFolder, type BackupFolder, type BackupSeal, type FolderUpdated, type FolderUpdateOptions, type Planned } from './backupWrite';
import type { EventStore } from './types';

/**
 * What an update of a kept folder leaves there though the phone would not write it now
 * (docs/backups.md). An update once removed every piece the phone could not account for, which
 * took the last copy of a recording whose file the phone had lost, and of whatever another phone
 * of the same person had written there. A piece goes only when the server is known to have what
 * it holds:
 *
 * - changes: each is in this phone's log (then its own pieces hold it, if it is still unsent), or
 *   a backup this phone made held it, when it was unsent here. An unsent change leaves a phone's
 *   log only once the server has it, but a checkpoint then takes the confirmed row too, so the
 *   log alone cannot tell one the server has from one this phone never saw.
 * - a recording: it is on this phone (then this phone's lists say whether it is unsent), or the
 *   language's own record says the server stored it, at this size.
 *
 * What is left there longer than it need be costs a card some space, and restores as work already
 * on the server.
 */
export interface PhoneHolds {
  store: EventStore;
  /** Whether a recording's file is on this phone. */
  hasFile(file: { hash: string; format?: string }): boolean;
  /** Whether this phone held this change unsent when it last made a backup. */
  wasUnsent(id: string): boolean;
}

export async function updateKeptFolder(
  seal: BackupSeal, planned: readonly Planned[], folder: BackupFolder & BackupFolderReadable, holds: PhoneHolds, o: Omit<FolderUpdateOptions, 'leave'> = {}
): Promise<FolderUpdated> {
  return updateBackupFolder(seal, planned, folder, {
    ...o,
    leave: async (names, gone) => {
      // Listed once already: a card is asked for each file's name, one question a file.
      const was = await openBackupFolder({ ...folder, list: async () => new Map(names) }, seal.crypto, { dataKey: seal.dataKey, id: seal.header.id });
      // No index there opens, so nothing could restore what the pieces hold.
      if ('error' in was) return [];
      return piecesToLeave(was, was.index.pieces.filter((p) => gone.has(folderPieceName(p.id)) && names.get(folderPieceName(p.id)) === p.sealed), holds);
    }
  });
}

async function piecesToLeave(was: OpenedBackup, pieces: readonly BackupPiece[], holds: PhoneHolds): Promise<BackupPiece[]> {
  const left: BackupPiece[] = [];
  const files = new Map<string, BackupPiece[]>();
  for (const p of pieces) {
    if (p.kind === 'events') {
      if (await onlyThere(was, p, holds)) left.push(p);
    } else if (!holds.hasFile(p)) {
      const key = JSON.stringify([p.orgId, p.streamId]);
      files.set(key, [...(files.get(key) ?? []), p]);
    }
  }
  for (const group of files.values()) {
    const stored = await storedFilesOf(holds.store, group[0]!, group.map((p) => p.hash));
    left.push(...group.filter((p) => stored.get(p.hash) !== p.size));
  }
  return left;
}

/** Whether a piece holds a change that neither this phone nor, as far as it knows, the server has. One that does not open now may another time. */
async function onlyThere(was: OpenedBackup, piece: BackupPiece, holds: PhoneHolds): Promise<boolean> {
  const events = await eventsOf(was, piece);
  if (!events) return true;
  const ids = new Set(events.rows.map((r) => r.event.id).filter((id) => !holds.wasUnsent(id)));
  return ids.size > 0 && (await holds.store.getMany([...ids])).length < ids.size;
}
