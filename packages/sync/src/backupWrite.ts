import {
  BACKUP_INDEX_ID, BACKUP_PART_BYTES, backupHeadBytes, readBackupHead, chunkCountOf, chunkOf, indexSealIdOf, parseBackupIndex, pieceIdOf, pieceKeyOf, recordHeadBytes, sealChunk, sealedSizeOf, sealPiece,
  trailerBytes, type BackupCrypto, type BackupEvents, type BackupFileMark, type BackupHeader, type BackupIndex, type BackupPiece
} from '@langquest-next/core/backup';
import { canonicalJson } from '@langquest-next/core';
import { bytesToHex, utf8Encode } from '@langquest-next/core/nearby';

/**
 * Writing a backup (docs/backups.md): one file, cut into parts past 2 GB, or a folder an
 * Android phone keeps up to date. Each piece is sealed as it is written, a recording a chunk
 * at a time, so neither needs memory for more than a chunk. The platform writes the bytes.
 */

/** A recording or other file to back up. `read` gives its bytes from `offset`. */
export interface BackupFile {
  hash: string;
  format: string;
  orgId: string;
  streamId: string;
  size: number;
  mark?: BackupFileMark;
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** One file being written, from its start. */
export interface BackupOut {
  write(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

export interface BackupTarget {
  /** The file for part `part` (from 1). */
  openPart(part: number): Promise<BackupOut>;
}

export interface BackupSeal {
  crypto: BackupCrypto;
  dataKey: Uint8Array;
  /** Part 1's header; each part gets its own number. */
  header: BackupHeader;
  savedBy: string;
  savedAt: number;
}

export interface BackupWritten {
  parts: number;
  bytes: number;
  pieces: number;
  index: BackupIndex[];
}

export interface BackupProgress {
  /** Plain bytes sealed so far, of `total`. */
  (done: number, total: number): void;
}

/** A piece ready to go: its plain bytes known (events) or read as it goes (a file). */
export type Planned = { entry: Omit<BackupPiece, 'at'>; plain?: Uint8Array; file?: BackupFile };

const hex = (b: Uint8Array) => bytesToHex(b);

/** Every piece's entry, before anything is written: the events pieces' text, the files' sizes. */
export async function planPieces(seal: Pick<BackupSeal, 'crypto' | 'dataKey'>, events: readonly BackupEvents[], files: readonly BackupFile[]): Promise<Planned[]> {
  const out: Planned[] = [];
  for (const piece of events) {
    const plain = utf8Encode(canonicalJson(piece));
    const hash = hex(await seal.crypto.sha256(plain));
    const actors = [...new Set(piece.rows.map((r) => r.event.actorId))].sort();
    out.push({
      entry: { id: await pieceIdOf(seal.crypto, seal.dataKey, hash), kind: 'events', orgId: piece.orgId, streamId: piece.streamId, size: plain.length, hash, sealed: sealedSizeOf(plain.length), rows: piece.rows.length, actors },
      plain
    });
  }
  for (const f of files) {
    out.push({
      entry: {
        id: await pieceIdOf(seal.crypto, seal.dataKey, f.hash), kind: 'file', orgId: f.orgId, streamId: f.streamId, size: f.size, hash: f.hash, sealed: sealedSizeOf(f.size),
        format: f.format, ...(f.mark ? { mark: f.mark } : {})
      },
      file: f
    });
  }
  return out;
}

/** Writes one piece's sealed bytes: whole for an events piece, a chunk at a time for a file. A file whose bytes are not its size fails. */
async function writePiece(seal: Pick<BackupSeal, 'crypto' | 'dataKey'>, p: Planned, out: BackupOut, progress: (n: number) => void): Promise<void> {
  const { crypto, dataKey } = seal;
  if (p.plain) {
    await out.write(await sealPiece(crypto, dataKey, p.entry.id, p.plain));
    progress(p.plain.length);
    return;
  }
  const file = p.file!;
  const key = await pieceKeyOf(crypto, dataKey, p.entry.id);
  for (let i = 0; i < chunkCountOf(file.size); i++) {
    const c = chunkOf(file.size, i);
    const plain = c.plain === 0 ? new Uint8Array(0) : await file.read(c.plainAt, c.plain);
    if (plain.length !== c.plain) throw new Error(`backup: ${file.hash} gave ${plain.length} bytes where ${c.plain} were due`);
    await out.write(await sealChunk(crypto, key, p.entry.id, i, c.last, plain));
    progress(c.plain);
  }
}

/** The index as it goes on the card. One the reader would refuse fails the save: nothing in that backup would ever open, and the person would be told it is saved. */
async function sealedIndex(seal: BackupSeal, index: BackupIndex): Promise<Uint8Array> {
  if (!parseBackupIndex(index)) throw new Error('backup: its index would not read back');
  return sealPiece(seal.crypto, seal.dataKey, indexSealIdOf(index.part, index.seq), utf8Encode(canonicalJson(index)));
}

/**
 * Writes a backup to one file, or to as many parts as it needs. Each part is whole on its own:
 * its head, its pieces, its sealed index and its trailer, so each restores what it holds. A part
 * is written in order and is whole only once its trailer is: a card pulled out early leaves a
 * file a restore refuses as unfinished.
 */
export async function writeBackupFile(seal: BackupSeal, planned: readonly Planned[], target: BackupTarget, o: { partBytes?: number; progress?: BackupProgress } = {}): Promise<BackupWritten> {
  const partBytes = o.partBytes ?? BACKUP_PART_BYTES;
  const total = planned.reduce((n, p) => n + p.entry.size, 0);
  let done = 0;
  const progress = (n: number) => {
    done += n;
    o.progress?.(done, total);
  };
  const written: BackupIndex[] = [];
  let bytes = 0;
  let part = 0;
  let out: BackupOut | null = null;
  let at = 0;
  let pieces: BackupPiece[] = [];
  const open = async () => {
    part += 1;
    out = await target.openPart(part);
    const head = backupHeadBytes({ ...seal.header, part });
    await out.write(head);
    at = head.length;
    pieces = [];
  };
  const close = async (last: boolean) => {
    const index: BackupIndex = { v: 1, id: seal.header.id, orgIds: seal.header.orgIds, part, last, savedBy: seal.savedBy, savedAt: seal.savedAt, seq: 0, pieces };
    const sealed = await sealedIndex(seal, index);
    const indexAt = at;
    await out!.write(recordHeadBytes(BACKUP_INDEX_ID, 'index', sealed.length));
    await out!.write(sealed);
    await out!.write(trailerBytes(indexAt));
    await out!.close();
    bytes += indexAt + recordHeadBytes(BACKUP_INDEX_ID, 'index', sealed.length).length + sealed.length + 16;
    written.push(index);
    out = null;
  };
  await open();
  for (const p of planned) {
    const head = recordHeadBytes(p.entry.id, p.entry.kind, p.entry.sealed);
    if (pieces.length > 0 && at + head.length + p.entry.sealed > partBytes) {
      await close(false);
      await open();
    }
    await out!.write(head);
    pieces.push({ ...p.entry, at });
    await writePiece(seal, p, out!, progress);
    at += head.length + p.entry.sealed;
  }
  await close(true);
  o.progress?.(total, total);
  return { parts: part, bytes, pieces: planned.length, index: written };
}

// ---- a folder ---------------------------------------------------------------------------

/** A folder the person picked (Android's Storage Access Framework). Names are plain: nothing says LangQuest. */
export interface BackupFolder {
  /** Files there now, by name, with their sizes. */
  list(): Promise<Map<string, number>>;
  create(name: string): Promise<BackupOut>;
  remove(name: string): Promise<void>;
  read(name: string, offset: number, length: number): Promise<Uint8Array>;
}

/**
 * The folder holds another backup (a stick several people use, a folder picked by mistake): an
 * update would remove that backup's pieces, so it writes nothing. A header that does not read
 * is this backup's own, cut short as it was written, and is written again.
 */
export class BackupFolderHeld extends Error {
  constructor(readonly heldId: string) {
    super('backup folder: it holds another backup');
    this.name = 'BackupFolderHeld';
  }
}

export const FOLDER_HEADER = 'header.bin';
const INDEX_FILE = /^index-(\d{1,9})\.bin$/;
const PIECE_FILE = /^([0-9a-f]{32})\.bin$/;
export const folderIndexName = (seq: number) => `index-${seq}.bin`;
/** Which update an index file is of; null for any other file. */
export const indexSeqOf = (name: string): number | null => {
  const m = INDEX_FILE.exec(name);
  return m ? Number(m[1]) : null;
};
/** A folder's index files, newest first. There are two only when an update was cut off. */
export const folderIndexes = (names: Iterable<string>): string[] => [...names].filter((n) => INDEX_FILE.test(n)).sort((a, b) => indexSeqOf(b)! - indexSeqOf(a)!);
export const folderPieceName = (id: string) => `${id}.bin`;

export interface FolderUpdated {
  seq: number;
  /** Pieces written this time, and kept from before. */
  wrote: number;
  kept: number;
  removed: number;
  index: BackupIndex;
}

/** What an update leaves in a folder though it is not in what the phone plans to write (backupKeep.ts). `names`: the folder's files and their sizes. */
export interface FolderLeaves {
  /** Of the recordings planned, those there at another size: the entries of those to keep as they are, since the phone's file is not whole. */
  better(names: ReadonlyMap<string, number>, changed: readonly Planned[]): Promise<readonly Omit<BackupPiece, 'at'>[]>;
  /** Of the pieces there that are not planned, the entries of those to leave. Without it, they all go. */
  others(names: ReadonlyMap<string, number>, gone: ReadonlySet<string>): Promise<readonly BackupPiece[]>;
}

export interface FolderUpdateOptions {
  progress?: BackupProgress;
  newHeader?: boolean;
  leave?: FolderLeaves;
}

/**
 * Brings the folder up to date with what the phone holds now. Pieces are named by id, so an
 * update writes only new pieces and a new index, then removes what the server has confirmed
 * since. A piece left half-written by a card pulled out has the wrong size, and is written
 * again. The index is written after every piece it names and the older one goes only after that,
 * so a card pulled out at any moment leaves an index that opens (backupRead.ts reads the newest that does).
 */
export async function updateBackupFolder(seal: BackupSeal, planned: readonly Planned[], folder: BackupFolder, o: FolderUpdateOptions = {}): Promise<FolderUpdated> {
  const before = await folder.list();
  const held = before.has(FOLDER_HEADER) ? readBackupHead(await folder.read(FOLDER_HEADER, 0, before.get(FOLDER_HEADER) ?? 0)) : null;
  if (held && 'header' in held && held.header.id !== seal.header.id) throw new BackupFolderHeld(held.header.id);
  if (held && 'error' in held && held.error === 'newer') throw new BackupFolderHeld('newer');
  const head = backupHeadBytes({ ...seal.header, part: 1 });
  const writeHeader = async () => {
    const out = await folder.create(FOLDER_HEADER);
    await out.write(head);
    await out.close();
  };
  // First in a new folder, so a card pulled out early leaves a folder that says whose it is; and first over one that no longer reads.
  const whole = held !== null && 'header' in held;
  const names = new Map(before);
  if (!whole) {
    await writeHeader();
    names.set(FOLDER_HEADER, head.length);
  }
  const differs = planned.filter((p) => before.get(folderPieceName(p.entry.id)) !== p.entry.sealed);
  const changed = differs.filter((p) => p.file && before.has(folderPieceName(p.entry.id)));
  const better = new Map((changed.length > 0 && o.leave ? await o.leave.better(names, changed) : []).map((e) => [e.id, e]));
  const fresh = differs.filter((p) => !better.has(p.entry.id));
  const total = fresh.reduce((n, p) => n + p.entry.size, 0);
  let done = 0;
  for (const p of fresh) {
    const out = await folder.create(folderPieceName(p.entry.id));
    await writePiece(seal, p, out, (n) => {
      done += n;
      o.progress?.(done, total);
    });
    await out.close();
  }
  // Asked with what is new on the card already: an app stopped in the background goes on from there next time.
  const keep = new Set(planned.map((p) => folderPieceName(p.entry.id)));
  const gone = new Set([...before.keys()].filter((name) => PIECE_FILE.test(name) && !keep.has(name)));
  // An index names only the header's organizations, so a piece of another cannot stay.
  const left = gone.size > 0 && o.leave ? (await o.leave.others(names, gone)).filter((p) => gone.has(folderPieceName(p.id)) && seal.header.orgIds.includes(p.orgId)) : [];
  const seq = (indexSeqOf(folderIndexes(before.keys())[0] ?? '') ?? 0) + 1;
  const index: BackupIndex = { v: 1, id: seal.header.id, orgIds: seal.header.orgIds, part: 1, last: true, savedBy: seal.savedBy, savedAt: seal.savedAt, seq, pieces: [...planned.map((p) => better.get(p.entry.id) ?? p.entry), ...left] };
  const sealed = await sealedIndex(seal, index);
  const out = await folder.create(folderIndexName(seq));
  await out.write(sealed);
  await out.close();
  // A header that changed (a new password, or the person's organizations) goes in just after the index that matches it:
  // until then the older index, still there, opens with the old one. Rewrapped for a new password it is the same size, so the caller says so.
  if (whole && (o.newHeader === true || before.get(FOLDER_HEADER) !== head.length)) await writeHeader();
  for (const p of left) gone.delete(folderPieceName(p.id));
  for (const name of before.keys()) if (gone.has(name) || INDEX_FILE.test(name)) await folder.remove(name);
  return { seq, wrote: fresh.length, kept: planned.length - fresh.length + left.length, removed: gone.size, index };
}
