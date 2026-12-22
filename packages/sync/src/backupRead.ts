import {
  BACKUP_INDEX_MAX, BACKUP_TAG_BYTES, BACKUP_TRAILER_BYTES, chunkCountOf, chunkOf, indexSealIdOf, openChunk, openPasswordWrap, openPiece, openServerWrap, parseBackupEvents, parseBackupIndex,
  pieceKeyOf, plainSizeOf, readBackupHead, readBackupPackList, readRecordHead, readTrailer, recordHeadLength, utf8Decode, type BackupCrypto, type BackupEvents, type BackupHeader, type BackupIndex, type BackupPiece,
  type BackupServerSecret
} from '@langquest-next/core/backup';
import { bytesToHex } from '@langquest-next/core/nearby';
import { FOLDER_HEADER, folderIndexes, folderPieceName, indexSeqOf } from './backupWrite';

/**
 * Reading a backup (docs/backups.md): one part of a file, or the folder an Android phone
 * keeps. Nothing is trusted until it opens: the header in the clear only says which keys
 * open the rest, and every piece checks its own seal and its hash.
 */

/** A file the person picked, read at any offset. */
export interface BackupReadable {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** A folder the person picked. */
export interface BackupFolderReadable {
  list(): Promise<Map<string, number>>;
  read(name: string, offset: number, length: number): Promise<Uint8Array>;
}

/** How a backup opens: the person's password, the server's secrets, or a data key one of them already gave (another part). */
export type BackupUnlock = { password: string } | { secrets: readonly BackupServerSecret[] } | { dataKey: Uint8Array; id: string };

export type BackupOpenError =
  /** Not a backup at all, or one whose header does not read. */
  | 'not-a-backup'
  /** Made by a newer build: update the app. */
  | 'newer'
  /** Cut short while it was written: no trailer, or no index. */
  | 'unfinished'
  | 'wrong-password'
  /** The server holds no secret for its key id. */
  | 'no-key'
  /** Its index does not open, or does not match its header. */
  | 'damaged';

export interface OpenedBackup {
  header: BackupHeader;
  index: BackupIndex;
  dataKey: Uint8Array;
  /** An events piece's plain bytes, or null when it fails its seal or its hash. */
  piece(entry: BackupPiece): Promise<Uint8Array | null>;
  /** A file's bytes, a chunk at a time, to `take`. False when a chunk fails its seal, or its bytes are not its hash (checked by the caller's `take` on the last). */
  file(entry: BackupPiece, take: (plain: Uint8Array, last: boolean) => Promise<void>): Promise<boolean>;
}

interface SealedIndex { part: number; seq: number; sealed(): Promise<Uint8Array> }

interface Layout {
  head(): Promise<Uint8Array>;
  /** The sealed indexes, newest first, each read when its turn comes; none in a backup cut short. */
  indexes(): Promise<SealedIndex[]>;
  /** `length` sealed bytes of a piece from `offset`. */
  piece(entry: BackupPiece, offset: number, length: number): Promise<Uint8Array>;
}

async function headOf(read: (offset: number, length: number) => Promise<Uint8Array>): Promise<{ header: BackupHeader; length: number } | { error: BackupOpenError }> {
  let bytes = await read(0, 12);
  for (let tries = 0; tries < 2; tries++) {
    const got = readBackupHead(bytes);
    if ('header' in got) return got;
    if ('error' in got) return { error: got.error };
    bytes = await read(0, got.need);
    // A file that starts as a backup but ends inside its header was cut short as it was written.
    if (bytes.length < got.need) return { error: bytes.length >= 12 ? 'unfinished' : 'not-a-backup' };
  }
  return { error: 'not-a-backup' };
}

/** A file's header, before any password: what it holds no one can tell, but which organizations it is for. */
export async function readBackupHeader(src: BackupReadable): Promise<{ header: BackupHeader } | { error: BackupOpenError }> {
  if (src.size < 12) return { error: 'not-a-backup' };
  const got = await headOf((o, n) => src.read(o, Math.min(n, src.size - o)));
  return 'error' in got ? got : { header: got.header };
}

function fileLayout(src: BackupReadable): Layout {
  return {
    head: async () => src.read(0, Math.min(12 + 64 * 1024, src.size)),
    indexes: async () => {
      if (src.size < BACKUP_TRAILER_BYTES + 12) return [];
      const at = readTrailer(await src.read(src.size - BACKUP_TRAILER_BYTES, BACKUP_TRAILER_BYTES));
      if (at === null || at >= src.size) return [];
      const head = readRecordHead(await src.read(at, Math.min(64, src.size - at)));
      if (!head || head.kind !== 'index' || head.sealed > BACKUP_INDEX_MAX + 64 * BACKUP_TAG_BYTES || at + head.length + head.sealed + BACKUP_TRAILER_BYTES !== src.size) return [];
      return [{ part: 0, seq: 0, sealed: () => src.read(at + head.length, head.sealed) }];
    },
    piece: async (entry, offset, length) => {
      if (entry.at === undefined) return new Uint8Array(0);
      return src.read(entry.at + recordHeadLength(entry.id) + offset, length);
    }
  };
}

function folderLayout(folder: BackupFolderReadable, names: Map<string, number>): Layout {
  return {
    head: async () => folder.read(FOLDER_HEADER, 0, names.get(FOLDER_HEADER) ?? 0),
    indexes: async () => folderIndexes(names.keys()).map((name) => ({ part: 1, seq: indexSeqOf(name)!, sealed: () => folder.read(name, 0, names.get(name) ?? 0) })),
    piece: (entry, offset, length) => folder.read(folderPieceName(entry.id), offset, length)
  };
}

function jsonOf(plain: Uint8Array | null): unknown {
  const text = plain ? utf8Decode(plain) : null;
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

/** The changes a piece holds; null when it fails its seal or its hash, or does not read. */
export async function eventsOf(opened: OpenedBackup, entry: BackupPiece): Promise<BackupEvents | null> {
  return parseBackupEvents(jsonOf(await opened.piece(entry)));
}

/** An index opened and checked against its header; null when it does not open or is not this backup's. */
async function indexAt(at: SealedIndex, crypto: BackupCrypto, dataKey: Uint8Array, header: BackupHeader): Promise<BackupIndex | null> {
  const part = at.part || header.part;
  const sealed = await at.sealed();
  const plainSize = plainSizeOf(sealed.length);
  const plain = plainSize < 0 ? null : await openPiece(crypto, dataKey, indexSealIdOf(part, at.seq), sealed, plainSize);
  const index = parseBackupIndex(jsonOf(plain));
  return index && index.id === header.id && index.part === part && index.seq === at.seq && index.orgIds.join() === header.orgIds.join() ? index : null;
}

async function open(layout: Layout, crypto: BackupCrypto, unlock: BackupUnlock, sizeOf: (entry: BackupPiece) => number | undefined): Promise<OpenedBackup | { error: BackupOpenError }> {
  const got = await headOf(async (o, n) => (await layout.head()).subarray(o, o + n));
  if ('error' in got) return got;
  const { header } = got;
  let dataKey: Uint8Array | null;
  if ('password' in unlock) dataKey = await openPasswordWrap(crypto, header.password, unlock.password, header.id);
  else if ('secrets' in unlock) dataKey = unlock.secrets.some((s) => s.kid === header.server.kid) ? await openServerWrap(crypto, header.server, unlock.secrets, header.id) : null;
  else dataKey = unlock.id === header.id ? unlock.dataKey : null;
  if (!dataKey) return { error: 'password' in unlock ? 'wrong-password' : 'secrets' in unlock && !unlock.secrets.some((s) => s.kid === header.server.kid) ? 'no-key' : 'damaged' };
  const indexes = await layout.indexes();
  if (indexes.length === 0) return { error: 'unfinished' };
  // An update cut off while it wrote its index left the one before beside it, whole, and what that names.
  let index: BackupIndex | null = null;
  for (const at of indexes) if ((index = await indexAt(at, crypto, dataKey, header))) break;
  if (!index) return { error: 'damaged' };
  const key = dataKey;
  return {
    header, index, dataKey: key,
    piece: async (entry) => {
      if (sizeOf(entry) !== entry.sealed) return null;
      const opened = await openPiece(crypto, key, entry.id, await layout.piece(entry, 0, entry.sealed), entry.size);
      if (!opened) return null;
      return bytesToHex(await crypto.sha256(opened)) === entry.hash ? opened : null;
    },
    file: async (entry, take) => {
      if (sizeOf(entry) !== entry.sealed) return false;
      const pieceKey = await pieceKeyOf(crypto, key, entry.id);
      for (let i = 0; i < chunkCountOf(entry.size); i++) {
        const c = chunkOf(entry.size, i);
        const chunk = await openChunk(crypto, pieceKey, entry.id, i, c.last, await layout.piece(entry, c.sealedAt, c.plain + BACKUP_TAG_BYTES));
        if (!chunk || chunk.length !== c.plain) return false;
        await take(chunk, c.last);
      }
      return true;
    }
  };
}

/** Opens one part of a backup file. */
export function openBackupFile(src: BackupReadable, crypto: BackupCrypto, unlock: BackupUnlock): Promise<OpenedBackup | { error: BackupOpenError }> {
  const ends = (entry: BackupPiece) => (entry.at !== undefined && entry.at + recordHeadLength(entry.id) + entry.sealed <= src.size ? entry.sealed : undefined);
  return open(fileLayout(src), crypto, unlock, ends);
}

/** Opens the folder an Android phone keeps, by its newest index that opens. A piece the card lost or cut short fails alone. */
export async function openBackupFolder(folder: BackupFolderReadable, crypto: BackupCrypto, unlock: BackupUnlock): Promise<OpenedBackup | { error: BackupOpenError }> {
  const names = await folder.list();
  if (!names.has(FOLDER_HEADER)) return { error: 'not-a-backup' };
  return open(folderLayout(folder, names), crypto, unlock, (entry) => names.get(folderPieceName(entry.id)));
}

/**
 * Opens what a person uploaded through the web app: a backup file, or a kept folder the browser
 * packed into one (core `BACKUP_PACK_MAGIC`), read as the folder it came from. A pack shorter
 * than its list says was cut short; a longer one is not what the browser wrote.
 */
export async function openBackupUpload(src: BackupReadable, crypto: BackupCrypto, unlock: BackupUnlock): Promise<OpenedBackup | { error: BackupOpenError }> {
  if (src.size < 12) return { error: 'not-a-backup' };
  const read = (o: number, n: number) => src.read(o, Math.max(0, Math.min(n, src.size - o)));
  const head = await headOf(read);
  if ('error' in head) return head;
  let bytes = await read(head.length, 12);
  for (let tries = 0; tries < 2; tries++) {
    const list = readBackupPackList(bytes);
    if ('error' in list) return list.error === 'not-a-pack' ? openBackupFile(src, crypto, unlock) : { error: 'damaged' };
    if ('need' in list) {
      bytes = await read(head.length, list.need);
      if (bytes.length < list.need) return { error: 'unfinished' };
      continue;
    }
    const at = new Map<string, { offset: number; size: number }>([[FOLDER_HEADER, { offset: 0, size: head.length }]]);
    let offset = head.length + list.length;
    for (const f of list.files) {
      at.set(f.name, { offset, size: f.size });
      offset += f.size;
    }
    if (offset > src.size) return { error: 'unfinished' };
    if (offset < src.size) return { error: 'damaged' };
    const folder: BackupFolderReadable = {
      list: async () => new Map([...at].map(([name, f]) => [name, f.size])),
      read: async (name, o, n) => {
        const f = at.get(name);
        return f ? read(f.offset + o, Math.min(n, f.size - o)) : new Uint8Array(0);
      }
    };
    return openBackupFolder(folder, crypto, unlock);
  }
  return { error: 'damaged' };
}
