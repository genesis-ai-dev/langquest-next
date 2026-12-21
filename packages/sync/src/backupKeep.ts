import type { AnyEvent } from '@langquest-next/core';
import type { BackupPiece } from '@langquest-next/core/backup';
import { bytesToHex, filesNamedBy } from '@langquest-next/core/nearby';
import { storedFilesOf } from './backupContents';
import { eventsOf, openBackupFolder, type BackupFolderReadable, type OpenedBackup } from './backupRead';
import { folderPieceName, updateBackupFolder, type BackupFile, type BackupFolder, type BackupSeal, type FolderUpdated, type FolderUpdateOptions, type Planned } from './backupWrite';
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
 * - a recording: the language's own record says the server stored it, at this size; or it is on
 *   this phone and a backup this phone made held it, so this phone's lists had it as unsent, and
 *   no longer do. On this phone and never listed is not enough: a list may be what is wrong. Nor
 *   is it for one that a change left there names, as a teammate's that only they can send.
 *
 * And a recording there whole is not written over with the phone's file when that is cut short.
 *
 * What is left there longer than it need be costs a card some space, and restores as work already
 * on the server.
 */
export interface PhoneHolds {
  store: EventStore;
  /** Whether a recording's file is on this phone. */
  hasFile(file: { hash: string; format?: string }): boolean;
  /** Whether this phone held this change, or this recording by its hash, unsent when it last made a backup. */
  wasUnsent(kind: 'events' | 'file', id: string): boolean;
}

/** `only`: what is in the folder and not on this phone, as far as it knows nowhere else. */
export interface KeptFolderUpdated extends FolderUpdated { only: { changes: number; recordings: number } }

export async function updateKeptFolder(
  seal: BackupSeal, planned: readonly Planned[], folder: BackupFolder & BackupFolderReadable, holds: PhoneHolds, o: Omit<FolderUpdateOptions, 'leave'> = {}
): Promise<KeptFolderUpdated> {
  const only = { changes: 0, recordings: 0 };
  let was: Promise<OpenedBackup | null> | null = null;
  // Opened once, from the names listed already: a card is asked for each file's name, one question a file.
  const opened = (names: ReadonlyMap<string, number>) => (was ??= openBackupFolder({ ...folder, list: async () => new Map(names) }, seal.crypto, { dataKey: seal.dataKey, id: seal.header.id })
    // With no index there that opens, nothing could restore what the pieces hold.
    .then((got) => ('error' in got ? null : got)));
  const wholeThere = (names: ReadonlyMap<string, number>, p: BackupPiece) => names.get(folderPieceName(p.id)) === p.sealed;
  const updated = await updateBackupFolder(seal, planned, folder, {
    ...o,
    leave: {
      async better(names, changed) {
        const there = new Map((await opened(names))?.index.pieces.filter((p) => wholeThere(names, p)).map((p) => [p.id, p]));
        const out: BackupPiece[] = [];
        for (const p of changed) {
          const old = there.get(p.entry.id);
          if (old && p.file && !(await isWhole(seal, p.file))) out.push(old);
        }
        return out;
      },
      async others(names, gone) {
        const folderWas = await opened(names);
        return folderWas ? piecesToLeave(folderWas, folderWas.index.pieces.filter((p) => gone.has(folderPieceName(p.id)) && wholeThere(names, p)), holds, only) : [];
      }
    }
  });
  return { ...updated, only };
}

/** Whether a recording's bytes are what its name, their hash, says. */
async function isWhole(seal: Pick<BackupSeal, 'crypto'>, f: BackupFile): Promise<boolean> {
  return bytesToHex(await seal.crypto.sha256(await f.read(0, f.size))) === f.hash;
}

async function piecesToLeave(was: OpenedBackup, pieces: readonly BackupPiece[], holds: PhoneHolds, only: KeptFolderUpdated['only']): Promise<BackupPiece[]> {
  const left: BackupPiece[] = [];
  /** Recordings that changes left there name: a teammate's, who alone can send the change, waits with it. */
  const named = new Set<string>();
  for (const p of pieces.filter((x) => x.kind === 'events')) {
    const { rows } = (await eventsOf(was, p)) ?? { rows: null };
    const changes = rows ? await onlyThere(rows.map((r) => r.event), holds) : [];
    // One that does not open now may another time.
    if (rows && changes.length === 0) continue;
    left.push(p);
    only.changes += rows ? changes.length : p.rows ?? 1;
    for (const e of changes) for (const f of filesNamedBy(e)) named.add(f.hash);
  }
  const files = new Map<string, BackupPiece[]>();
  for (const p of pieces) {
    if (p.kind !== 'file' || (holds.hasFile(p) && holds.wasUnsent('file', p.hash) && !named.has(p.hash))) continue;
    const key = JSON.stringify([p.orgId, p.streamId]);
    files.set(key, [...(files.get(key) ?? []), p]);
  }
  for (const group of files.values()) {
    const stored = await storedFilesOf(holds.store, group[0]!, group.map((p) => p.hash));
    const kept = group.filter((p) => stored.get(p.hash) !== p.size);
    only.recordings += kept.filter((p) => !holds.hasFile(p)).length;
    left.push(...kept);
  }
  return left;
}

/** Those of a piece's changes that neither this phone nor, as far as it knows, the server has. */
async function onlyThere(events: readonly AnyEvent[], holds: PhoneHolds): Promise<AnyEvent[]> {
  const unknown = events.filter((e) => !holds.wasUnsent('events', e.id));
  if (unknown.length === 0) return [];
  const here = new Set((await holds.store.getMany(unknown.map((e) => e.id))).map((l) => l.event.id));
  return unknown.filter((e) => !here.has(e.id));
}
