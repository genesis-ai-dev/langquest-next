import type { AnyEvent, LocalEventStatus } from './events';
import { canonicalJson, isHash } from './libraryDocs';
import { isBase64url, nearbyPayloadError, utf8Encode } from './nearbySigning';

/**
 * A backup file (docs/backups.md): a phone's unsent work, sealed for the server and for its
 * person's password, written to a card or a stick and brought back later. This file holds
 * its bytes and its JSON; `backupSeal.ts` holds the seal. Nothing here reads a disk.
 *
 * One file is: `LQBACKUP`, the header's length (4 bytes) and the header in the clear, then
 * records (each piece, then the sealed index last), then a trailer naming where the index
 * starts and `LQBKEND1`. A file without its trailer was cut short and is refused whole.
 * The folder an Android phone keeps holds the same records as files of their own.
 */

export const BACKUP_VERSION = 1;
export const BACKUP_MAGIC = 'LQBACKUP';
export const BACKUP_END = 'LQBKEND1';
/** Pieces are sealed this many plain bytes at a time, so a recording never has to fit in memory. */
export const BACKUP_CHUNK_BYTES = 1 << 20;
export const BACKUP_TAG_BYTES = 16;
/** A part closes before this many bytes: FAT32 sticks take at most 4 GB a file, and messaging apps about 2 GB. */
export const BACKUP_PART_BYTES = 2_000_000_000;
export const BACKUP_HEADER_MAX = 64 * 1024;
/** The index lists every recording: 10,000 of them take about 3 MB. */
export const BACKUP_INDEX_MAX = 32 * 1024 * 1024;
/** One events piece, plain: a batch of 200 events is at most 512 KiB of text (core `NEARBY_BATCH_MAX_TEXT_BYTES`). */
export const BACKUP_EVENTS_PIECE_MAX = 4 * 1024 * 1024;
export const BACKUP_TRAILER_BYTES = 16;
/** A record's head: id length, id, kind, sealed length (8 bytes). */
export const BACKUP_RECORD_KINDS = { events: 1, file: 2, index: 3 } as const;
export type BackupRecordKind = keyof typeof BACKUP_RECORD_KINDS;
export const BACKUP_INDEX_ID = 'index';

/**
 * The id an index is sealed under. Each part and each folder update has one of its own: one
 * key and nonce over two different indexes would undo GCM. Its record still says `index`.
 */
export const indexSealIdOf = (part: number, seq: number) => `index:${part}:${seq}`;

// ---- the header, in the clear --------------------------------------------------------

/** The data key, wrapped for the server's backup key (X25519MLKEM768). */
export interface BackupServerWrap {
  kid: string;
  /** The ephemeral X25519 public key, base64url. */
  eph: string;
  /** The ML-KEM-768 ciphertext, base64url. */
  ct: string;
  /** The data key under the key both give, base64url (32 bytes and a tag). */
  sealed: string;
}

/** The data key, wrapped under the person's password through scrypt. */
export interface BackupPasswordWrap {
  kdf: 'scrypt';
  n: number;
  r: number;
  p: number;
  salt: string;
  sealed: string;
}

export interface BackupHeader {
  v: 1;
  /** The backup's id: every part of one backup, and every update of one folder, shares it. */
  id: string;
  /** The organizations its work belongs to: ids only, never names. */
  orgIds: string[];
  /** Which part this file is, from 1. */
  part: number;
  server: BackupServerWrap;
  password: BackupPasswordWrap;
}

// ---- the index, sealed ---------------------------------------------------------------

/** A teammate's recording that Share nearby brought: it goes back in as a nearby file (decision 226). */
export interface BackupFileMark {
  group: 'needed' | 'review' | 'backup' | 'unnamed';
}

export interface BackupPiece {
  /** 32 hex characters, from the data key and the piece's hash, so the same piece keeps its name in a folder. */
  id: string;
  kind: 'events' | 'file';
  orgId: string;
  streamId: string;
  /** Plain bytes and their SHA-256. A recording's hash is its name in the file store. */
  size: number;
  hash: string;
  /** Sealed bytes. */
  sealed: number;
  /** Where its record starts in this part (one file); absent in a folder. */
  at?: number;
  /** An events piece: how many rows, and whose. */
  rows?: number;
  actors?: string[];
  /** A file: its format (`wav`, `m4a` and the others the store keeps), and its mark when a teammate's. */
  format?: string;
  mark?: BackupFileMark;
}

export interface BackupIndex {
  v: 1;
  id: string;
  orgIds: string[];
  part: number;
  /** This part is the backup's last. */
  last: boolean;
  /** Who saved it: a restore on a phone refuses anyone else's. */
  savedBy: string;
  savedAt: number;
  /** A folder's update number; 0 for a file. */
  seq: number;
  pieces: BackupPiece[];
}

// ---- an events piece, sealed ---------------------------------------------------------

/** One signed batch, as the phone holds it (sync `NearbyBatchRow`). */
export interface BackupBatch {
  key: string;
  n: number;
  deviceId: string;
  actorId: string;
  firstHlc: string | null;
  manifest: string;
  sig: string;
  chain: string;
}

export type BackupRowStatus = Exclude<LocalEventStatus, 'confirmed'>;

export interface BackupRow {
  event: AnyEvent;
  status: BackupRowStatus;
  rejectReason?: string;
}

/** Rows of one language (or an organization's own stream): a signed batch and its unsent rows, or unsigned rows. */
export interface BackupEvents {
  v: 1;
  orgId: string;
  streamId: string;
  batch?: BackupBatch;
  rows: BackupRow[];
}

// ---- bytes ---------------------------------------------------------------------------

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const asciiOf = (b: Uint8Array) => String.fromCharCode(...b);

function u32(n: number): Uint8Array {
  return Uint8Array.of((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
}

function readU32(b: Uint8Array, at: number): number {
  return ((b[at]! << 24) >>> 0) + (b[at + 1]! << 16) + (b[at + 2]! << 8) + b[at + 3]!;
}

/** A length up to 2^53 as 8 bytes, big-endian. */
function u64(n: number): Uint8Array {
  const out = new Uint8Array(8);
  out.set(u32(Math.floor(n / 2 ** 32)), 0);
  out.set(u32(n >>> 0), 4);
  return out;
}

function readU64(b: Uint8Array, at: number): number {
  const hi = readU32(b, at);
  return hi >= 2 ** 21 ? -1 : hi * 2 ** 32 + readU32(b, at + 4);
}

/** UTF-8 to text, or null for bytes that are not UTF-8: a header is read before anything checks it. */
export function utf8Decode(bytes: Uint8Array): string | null {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const a = bytes[i]!;
    let c: number;
    let n: number;
    if (a < 0x80) { c = a; n = 1; }
    else if (a >= 0xc2 && a < 0xe0) { c = a & 0x1f; n = 2; }
    else if (a >= 0xe0 && a < 0xf0) { c = a & 0x0f; n = 3; }
    else if (a >= 0xf0 && a < 0xf5) { c = a & 0x07; n = 4; }
    else return null;
    if (i + n > bytes.length) return null;
    for (let k = 1; k < n; k++) {
      const b = bytes[i + k]!;
      if ((b & 0xc0) !== 0x80) return null;
      c = (c << 6) | (b & 0x3f);
    }
    if ((n === 3 && (c < 0x800 || (c >= 0xd800 && c <= 0xdfff))) || (n === 4 && (c < 0x10000 || c > 0x10ffff))) return null;
    out += String.fromCodePoint(c);
    i += n;
  }
  return out;
}

/** The start of a file and of a folder's `header` file: magic, length, header. */
export function backupHeadBytes(header: BackupHeader): Uint8Array {
  const text = utf8Encode(canonicalJson(header));
  const out = new Uint8Array(12 + text.length);
  out.set(ascii(BACKUP_MAGIC), 0);
  out.set(u32(text.length), 8);
  out.set(text, 12);
  return out;
}

export type BackupHeadRead = { header: BackupHeader; length: number } | { need: number } | { error: 'not-a-backup' | 'newer' };

/**
 * Reads the head from the first bytes of a file. Answers `need` when more bytes must be read
 * first, and `newer` for a format this build does not know, so the screen can say to update.
 */
export function readBackupHead(bytes: Uint8Array): BackupHeadRead {
  if (bytes.length < 12) return { need: 12 };
  if (asciiOf(bytes.subarray(0, 8)) !== BACKUP_MAGIC) return { error: 'not-a-backup' };
  const length = readU32(bytes, 8);
  if (length === 0 || length > BACKUP_HEADER_MAX) return { error: 'not-a-backup' };
  if (bytes.length < 12 + length) return { need: 12 + length };
  const text = utf8Decode(bytes.subarray(12, 12 + length));
  let value: unknown;
  try {
    value = text === null ? null : JSON.parse(text);
  } catch {
    value = null;
  }
  if (isObj(value) && typeof value['v'] === 'number' && value['v'] > BACKUP_VERSION) return { error: 'newer' };
  const header = parseBackupHeader(value);
  return header ? { header, length: 12 + length } : { error: 'not-a-backup' };
}

export function recordHeadBytes(id: string, kind: BackupRecordKind, sealed: number): Uint8Array {
  const idBytes = ascii(id);
  const out = new Uint8Array(1 + idBytes.length + 1 + 8);
  out[0] = idBytes.length;
  out.set(idBytes, 1);
  out[1 + idBytes.length] = BACKUP_RECORD_KINDS[kind];
  out.set(u64(sealed), 2 + idBytes.length);
  return out;
}

/** A record head's length for this id. */
export const recordHeadLength = (id: string) => id.length + 10;

export function readRecordHead(bytes: Uint8Array): { id: string; kind: BackupRecordKind; sealed: number; length: number } | null {
  const idLength = bytes[0];
  if (idLength === undefined || idLength === 0 || bytes.length < idLength + 10) return null;
  const id = asciiOf(bytes.subarray(1, 1 + idLength));
  const code = bytes[1 + idLength];
  const kind = (Object.keys(BACKUP_RECORD_KINDS) as BackupRecordKind[]).find((k) => BACKUP_RECORD_KINDS[k] === code);
  const sealed = readU64(bytes, 2 + idLength);
  if (!kind || sealed < 0 || !isPieceId(id, kind)) return null;
  return { id, kind, sealed, length: idLength + 10 };
}

export function trailerBytes(indexAt: number): Uint8Array {
  const out = new Uint8Array(BACKUP_TRAILER_BYTES);
  out.set(u64(indexAt), 0);
  out.set(ascii(BACKUP_END), 8);
  return out;
}

/** Where the index starts, from a file's last 16 bytes; null when the file was cut short. */
export function readTrailer(bytes: Uint8Array): number | null {
  if (bytes.length !== BACKUP_TRAILER_BYTES || asciiOf(bytes.subarray(8)) !== BACKUP_END) return null;
  const at = readU64(bytes, 0);
  return at < 12 ? null : at;
}

// ---- a folder packed into one upload ----------------------------------------------------

/**
 * A kept folder packed into one file, for the web app's Upload a backup folder: the folder's
 * `header` file first, so the upload's head reads as any backup file's, then `LQBKPACK`, the
 * list's length (4 bytes) and the list, `[name, size]` pairs as JSON, then each file's bytes in
 * the list's order. A browser writes it with no key (apps/mobile/src/backup/backupFolderPack.ts,
 * which may not import this entry): every file in it is sealed already.
 */
export const BACKUP_PACK_MAGIC = 'LQBKPACK';
/** 40,000 files at about 50 bytes a name. */
export const BACKUP_PACK_LIST_MAX = 2 * 1024 * 1024;
const PACK_NAME = /^(index-\d{1,9}|[0-9a-f]{32})\.bin$/;

export interface BackupPackFile {
  name: string;
  size: number;
}

export type BackupPackListRead = { files: BackupPackFile[]; length: number } | { need: number } | { error: 'not-a-pack' | 'damaged' };

/** The list's bytes, to follow a folder's header file. */
export function backupPackListBytes(files: readonly BackupPackFile[]): Uint8Array {
  const text = utf8Encode(JSON.stringify(files.map((f) => [f.name, f.size])));
  const out = new Uint8Array(12 + text.length);
  out.set(ascii(BACKUP_PACK_MAGIC), 0);
  out.set(u32(text.length), 8);
  out.set(text, 12);
  return out;
}

/**
 * Reads the list from the bytes right after a header. `not-a-pack`: a backup file's first record
 * is there instead (a record starts with its id's length, never with `L`). `need`: read that many
 * bytes first. A name that is not a folder's piece or index, a size that is not a count, or a
 * name twice is `damaged`.
 */
export function readBackupPackList(bytes: Uint8Array): BackupPackListRead {
  if (bytes.length < 12) return bytes.length >= 8 && asciiOf(bytes.subarray(0, 8)) !== BACKUP_PACK_MAGIC ? { error: 'not-a-pack' } : { need: 12 };
  if (asciiOf(bytes.subarray(0, 8)) !== BACKUP_PACK_MAGIC) return { error: 'not-a-pack' };
  const length = readU32(bytes, 8);
  if (length === 0 || length > BACKUP_PACK_LIST_MAX) return { error: 'damaged' };
  if (bytes.length < 12 + length) return { need: 12 + length };
  let value: unknown;
  try {
    value = JSON.parse(utf8Decode(bytes.subarray(12, 12 + length)) ?? '');
  } catch {
    return { error: 'damaged' };
  }
  if (!Array.isArray(value)) return { error: 'damaged' };
  const files: BackupPackFile[] = [];
  const seen = new Set<string>();
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length !== 2) return { error: 'damaged' };
    const [name, size] = pair as unknown[];
    if (typeof name !== 'string' || !PACK_NAME.test(name) || seen.has(name) || !isCount(size)) return { error: 'damaged' };
    seen.add(name);
    files.push({ name, size });
  }
  return { files, length: 12 + length };
}

// ---- reading JSON it did not write -----------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown, max = Number.MAX_SAFE_INTEGER): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
const BACKUP_ID = /^[0-9a-f]{32}$/;
/** An organization's, a stream's or a person's id: no slash, no control character, and not one of the server's own (`_`). */
const isRef = (v: unknown): v is string => typeof v === 'string' && /^[^_/\s][^/\s]{0,127}$/.test(v);
/** A stream id may be an organization's own (`_org` and the like), which carry work too. */
const isStreamRef = (v: unknown): v is string => typeof v === 'string' && /^[^/\s]{1,128}$/.test(v);
const isKid = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const FORMAT = /^[a-z0-9]{2,5}$/;
const MARK_GROUPS: ReadonlySet<string> = new Set(['needed', 'review', 'backup', 'unnamed']);

export const isBackupId = (v: unknown): v is string => typeof v === 'string' && BACKUP_ID.test(v);
export const isPieceId = (v: string, kind: BackupRecordKind) => (kind === 'index' ? v === BACKUP_INDEX_ID : BACKUP_ID.test(v));

/** scrypt's cost stays where a phone can afford it, and where a crafted file cannot make one take minutes. */
export const BACKUP_SCRYPT_LIMITS = { minN: 2 ** 10, maxN: 2 ** 20, maxR: 16, maxP: 4, maxBytes: 256 * 1024 * 1024 };

function parsePasswordWrap(v: unknown): BackupPasswordWrap | null {
  if (!isObj(v) || v['kdf'] !== 'scrypt') return null;
  const { n, r, p, salt, sealed } = v;
  const L = BACKUP_SCRYPT_LIMITS;
  if (!isCount(n, L.maxN) || n < L.minN || (n & (n - 1)) !== 0) return null;
  if (!isCount(r, L.maxR) || r < 1 || !isCount(p, L.maxP) || p < 1 || 128 * n * r > L.maxBytes) return null;
  if (!isBase64url(salt, 16) || !isBase64url(sealed, 48)) return null;
  return { kdf: 'scrypt', n, r, p, salt, sealed };
}

function parseServerWrap(v: unknown): BackupServerWrap | null {
  if (!isObj(v)) return null;
  const { kid, eph, ct, sealed } = v;
  if (!isKid(kid) || !isBase64url(eph, 32) || !isBase64url(ct, BACKUP_MLKEM_CT_BYTES) || !isBase64url(sealed, 48)) return null;
  return { kid, eph, ct, sealed };
}

/** The ML-KEM-768 sizes (FIPS 203). */
export const BACKUP_MLKEM_EK_BYTES = 1184;
export const BACKUP_MLKEM_CT_BYTES = 1088;

function parseOrgIds(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 64 || !v.every(isRef)) return null;
  const ids = v as string[];
  return new Set(ids).size === ids.length ? ids : null;
}

export function parseBackupHeader(v: unknown): BackupHeader | null {
  if (!isObj(v) || v['v'] !== 1) return null;
  const orgIds = parseOrgIds(v['orgIds']);
  const server = parseServerWrap(v['server']);
  const password = parsePasswordWrap(v['password']);
  const { id, part } = v;
  if (!isBackupId(id) || !orgIds || !server || !password || !isCount(part, 999) || part < 1) return null;
  return { v: 1, id, orgIds, part, server, password };
}

function parsePiece(v: unknown, orgIds: ReadonlySet<string>): BackupPiece | null {
  if (!isObj(v)) return null;
  const { id, kind, orgId, streamId, size, hash, sealed, at, rows, actors, format, mark } = v;
  if (typeof id !== 'string' || !BACKUP_ID.test(id) || (kind !== 'events' && kind !== 'file')) return null;
  if (!isRef(orgId) || !orgIds.has(orgId) || !isStreamRef(streamId) || !isCount(size) || !isHash(hash) || !isCount(sealed)) return null;
  if (sealed !== sealedSizeOf(size) || (at !== undefined && !isCount(at))) return null;
  const piece: BackupPiece = { id, kind, orgId, streamId, size, hash, sealed, ...(at !== undefined ? { at } : {}) };
  if (kind === 'events') {
    if (size > BACKUP_EVENTS_PIECE_MAX || !isCount(rows) || !Array.isArray(actors) || actors.length > rows || !actors.every(isRef)) return null;
    return { ...piece, rows, actors: actors as string[] };
  }
  if (typeof format !== 'string' || !FORMAT.test(format)) return null;
  if (mark !== undefined && (!isObj(mark) || typeof mark['group'] !== 'string' || !MARK_GROUPS.has(mark['group']))) return null;
  return { ...piece, format, ...(mark !== undefined ? { mark: { group: (mark as { group: BackupFileMark['group'] }).group } } : {}) };
}

/** Whether two entries are of one piece, wherever each copy is in the file. */
const samePiece = (a: BackupPiece, b: BackupPiece) => canonicalJson({ ...a, at: 0 }) === canonicalJson({ ...b, at: 0 });

/**
 * A backup's index, or null: then nothing in the backup opens. A piece listed again as it was is
 * read once; one id over two different pieces is refused.
 */
export function parseBackupIndex(v: unknown): BackupIndex | null {
  if (!isObj(v) || v['v'] !== 1 || !Array.isArray(v['pieces'])) return null;
  const orgIds = parseOrgIds(v['orgIds']);
  const { id, part, last, savedBy, savedAt, seq } = v;
  if (!isBackupId(id) || !orgIds || !isCount(part, 999) || part < 1 || typeof last !== 'boolean' || !isRef(savedBy) || !isCount(savedAt) || !isCount(seq)) return null;
  const allowed = new Set(orgIds);
  const pieces = new Map<string, BackupPiece>();
  for (const p of v['pieces']) {
    const piece = parsePiece(p, allowed);
    if (!piece) return null;
    const before = pieces.get(piece.id);
    // Until 2026-12-22 a phone that had signed several batches wrote each once for every batch: the same piece again is read once.
    if (before && !samePiece(before, piece)) return null;
    if (!before) pieces.set(piece.id, piece);
  }
  return { v: 1, id, orgIds, part, last, savedBy, savedAt, seq, pieces: [...pieces.values()] };
}

const STATUSES: ReadonlySet<string> = new Set(['pending', 'nearby', 'rejected']);

function parseBatch(v: unknown): BackupBatch | null {
  if (!isObj(v)) return null;
  const { key, n, deviceId, actorId, firstHlc, manifest, sig, chain } = v;
  if (!isBase64url(key, 32) || !isCount(n) || n < 1 || typeof deviceId !== 'string' || !isRef(actorId)) return null;
  if ((firstHlc !== null && typeof firstHlc !== 'string') || typeof manifest !== 'string' || typeof sig !== 'string' || typeof chain !== 'string') return null;
  return { key, n, deviceId, actorId, firstHlc, manifest, sig, chain };
}

/**
 * An events piece, or null. Each event must be of the piece's organization and stream and of
 * the form a nearby event may take (core `nearbyPayloadError`), so nothing a crafted file holds
 * can throw in a fold.
 */
export function parseBackupEvents(v: unknown): BackupEvents | null {
  if (!isObj(v) || v['v'] !== 1 || !Array.isArray(v['rows'])) return null;
  const { orgId, streamId } = v;
  if (!isRef(orgId) || !isStreamRef(streamId)) return null;
  const batch = v['batch'] === undefined ? undefined : parseBatch(v['batch']);
  if (batch === null) return null;
  const rows: BackupRow[] = [];
  for (const r of v['rows']) {
    if (!isObj(r) || typeof r['status'] !== 'string' || !STATUSES.has(r['status'])) return null;
    const e = r['event'];
    if (!isObj(e) || nearbyPayloadError(e as unknown as AnyEvent) !== null) return null;
    if (typeof e['id'] !== 'string' || typeof e['type'] !== 'string' || e['orgId'] !== orgId || e['streamId'] !== streamId || !isRef(e['actorId'])) return null;
    if (typeof e['deviceId'] !== 'string' || typeof e['hlc'] !== 'string' || !isObj(e['payload'])) return null;
    const reason = r['rejectReason'];
    if (reason !== undefined && typeof reason !== 'string') return null;
    // A backup holds unsent work: a server number would make a load skip the row (sync `foldLog`'s `after`).
    const { serverSeq: _, ...event } = e;
    rows.push({ event: event as unknown as AnyEvent, status: r['status'] as BackupRowStatus, ...(typeof reason === 'string' ? { rejectReason: reason } : {}) });
  }
  return { v: 1, orgId, streamId, ...(batch ? { batch } : {}), rows };
}

// ---- sizes -----------------------------------------------------------------------------

/** How many chunks a piece of this many plain bytes is sealed in: always at least one, so an empty piece still ends. */
export const chunkCountOf = (size: number) => Math.max(1, Math.ceil(size / BACKUP_CHUNK_BYTES));
export const sealedSizeOf = (size: number) => size + BACKUP_TAG_BYTES * chunkCountOf(size);

/** Chunk `i` of a piece: where its plain bytes start, how many, and where its sealed bytes start. */
export function chunkOf(size: number, i: number): { plainAt: number; plain: number; sealedAt: number; last: boolean } {
  const count = chunkCountOf(size);
  const plainAt = i * BACKUP_CHUNK_BYTES;
  return { plainAt, plain: Math.min(BACKUP_CHUNK_BYTES, size - plainAt), sealedAt: plainAt + i * BACKUP_TAG_BYTES, last: i === count - 1 };
}

/** The plain size a sealed piece of this many bytes holds, or -1 when no plain size seals to it. */
export function plainSizeOf(sealed: number): number {
  const chunks = Math.max(1, Math.ceil(sealed / (BACKUP_CHUNK_BYTES + BACKUP_TAG_BYTES)));
  const plain = sealed - BACKUP_TAG_BYTES * chunks;
  return plain >= 0 && sealedSizeOf(plain) === sealed ? plain : -1;
}
