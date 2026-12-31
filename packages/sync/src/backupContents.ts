import { isHash, type AnyEvent } from '@langquest-next/core';
import { BACKUP_EVENTS_PIECE_MAX, type BackupEvents, type BackupRow } from '@langquest-next/core/backup';
import { filesNamedBy, parseBatchManifest, utf8Encode } from '@langquest-next/core/nearby';
import { AUDIO, FILE, type AudioRow } from './keptLanguage';
import { FILES_WAITING, filesWaitingKey } from './languageSession';
import type { EventStore, LocalEvent, NearbyBatchRow } from './types';
import { readUnsentFiles, UNSENT_FILES, unsentFilesKey, unsentFilesText, type UnsentFile } from './unsentFiles';

/**
 * What a backup holds (docs/backups.md): only what the server lacks. Every pending, nearby or
 * rejected row of the organizations the person saving it belongs to, whoever wrote it, the
 * files they name, and the recordings still to upload whose changes went up already
 * (`unsentFilesHere`). A signed batch goes with its rows, exactly as Share nearby sends it, so
 * the relay can deliver each row as its author's (decision 236); the rest go unsigned. A row a
 * claim brought is the server's already, and stays out.
 */
export interface BackupContents {
  pieces: BackupEvents[];
  /** Files the pieces' rows name, and those still to upload, by hash, with their stream: the app keeps only those on the phone. */
  files: BackupNamedFile[];
}

export interface BackupNamedFile {
  hash: string;
  /** Absent for a voice note: the app's store knows its format. */
  format?: string;
  orgId: string;
  streamId: string;
}

/** `org/language` of a meta key's tail; an organization's id has no slash. */
function streamOf(tail: string): Stream | null {
  const cut = tail.indexOf('/');
  return cut > 0 && cut < tail.length - 1 ? { orgId: tail.slice(0, cut), streamId: tail.slice(cut + 1) } : null;
}

/**
 * The recordings on this phone still to upload, in every language of these organizations, open or
 * not. A change goes up before its recording does, so a recording can be the server's to miss with
 * no unsent row naming it: a backup made from the rows alone left it out, and a kept folder's next
 * update removed it. Each language's session keeps the list (unsentFiles.ts); for one last open in
 * a build that kept only the count, or a list that does not read, it is worked out from the phone's tables. `have`: the files on
 * this phone; `sizeOf`: a file's size here, since one the server has at another size did not reach it whole.
 */
export async function unsentFilesHere(store: EventStore, orgIds: ReadonlySet<string>, have: ReadonlySet<string>, sizeOf?: SizeOf): Promise<BackupNamedFile[]> {
  const out: BackupNamedFile[] = [];
  const listed = new Set<string>();
  for (const [tail, text] of await store.metaUnder(UNSENT_FILES)) {
    const at = streamOf(tail);
    const files = await readUnsentFiles(store, UNSENT_FILES + tail, text);
    if (files) listed.add(tail);
    if (!at || !files || !orgIds.has(at.orgId)) continue;
    for (const f of files) if (have.has(f.hash)) out.push({ ...f, ...at });
  }
  for (const [tail, count] of await store.metaUnder(FILES_WAITING)) {
    const at = streamOf(tail);
    if (listed.has(tail) || !at || !orgIds.has(at.orgId) || !(Number(count) > 0)) continue;
    out.push(...(await unlistedFilesOf(store, at, have, sizeOf)));
  }
  return out;
}

interface Stream { orgId: string; streamId: string }
type SizeOf = (hash: string) => number | undefined;

/** Whether the server's copy is the whole file: at this size, or at any when the size here is not known. */
const wholeThere = (there: number | undefined, here: number | undefined) => there !== undefined && (here === undefined || there === here);

/** What the last checkpoint and the log since say of a closed language's recordings: named, here, and not said to be stored. */
async function unlistedFilesOf(store: EventStore, at: Stream, have: ReadonlySet<string>, sizeOf?: SizeOf): Promise<BackupNamedFile[]> {
  const named = new Map<string, BackupNamedFile>();
  for (const r of await store.keptById(at.orgId, at.streamId, AUDIO, [...have])) {
    const { f } = JSON.parse(r.json) as AudioRow;
    named.set(r.id, { hash: r.id, ...(f ? { format: f } : {}), ...at });
  }
  const stored = await storedFilesOf(store, at, have, (event) => {
    for (const f of filesNamedBy(event)) if (have.has(f.hash) && !named.has(f.hash)) named.set(f.hash, { hash: f.hash, ...(f.format ? { format: f.format } : {}), ...at });
  });
  return [...named.values()].filter((f) => isHash(f.hash) && !wholeThere(stored.get(f.hash), sizeOf?.(f.hash)));
}

/** Which of these files this phone knows the server has, each with its size there: from the language's last checkpoint and the log since. */
export async function storedFilesOf(store: EventStore, at: Stream, hashes: Iterable<string>, each?: (event: AnyEvent) => void): Promise<Map<string, number>> {
  const asked = new Set(hashes);
  const stored = new Map<string, number>();
  for (const r of await store.keptById(at.orgId, at.streamId, FILE, [...asked])) {
    const v = JSON.parse(r.json) as { stored?: boolean; size?: number };
    if (v.stored) stored.set(r.id, v.size ?? 0);
  }
  for (let after = 0; ;) {
    const page = await store.confirmedAfter(at.orgId, at.streamId, after, PAGE);
    for (const { event } of page) {
      each?.(event);
      if (event.type !== 'v1.BlobStored' && event.type !== 'v1.BlobInvalidated') continue;
      const { hash, size } = event.payload as { hash: string; size?: number };
      if (event.type === 'v1.BlobInvalidated') stored.delete(hash);
      else if (asked.has(hash)) stored.set(hash, size ?? 0);
    }
    if (page.length < PAGE) break;
    after = page[page.length - 1]!.event.serverSeq ?? after;
  }
  return stored;
}

/** Organizations with work this phone has and the server lacks, wherever backups are on: some may be in none. */
export async function unsentOrgsHere(store: EventStore): Promise<Set<string>> {
  const out = new Set((await store.unsentStreams()).map((s) => s.orgId));
  for (const [tail, text] of await store.metaUnder(UNSENT_FILES)) if ((await readUnsentFiles(store, UNSENT_FILES + tail, text))?.length !== 0) out.add(streamOf(tail)?.orgId ?? '');
  for (const [tail, count] of await store.metaUnder(FILES_WAITING)) if (Number(count) > 0) out.add(streamOf(tail)?.orgId ?? '');
  out.delete('');
  return out;
}

/**
 * Recordings a restore put on this phone, or found there, on their languages' lists of what is
 * still to upload: a change goes up before its recording, so one restored may have no unsent row
 * naming it, and with its language closed nothing else would say it is here, unsent. One found
 * there may be what a restore the phone stopped brought back, before it could be listed. Not one
 * the server is known to have whole. The count beside each list goes up with it. A language with
 * only the count, from an older build, keeps no list: what is here and unsent is worked out from
 * its tables, which finds a restored file too.
 */
export async function listRestoredFiles(store: EventStore, files: readonly (UnsentFile & Stream & { size: number })[]): Promise<void> {
  const byStream = new Map<string, { at: Stream; files: (UnsentFile & { size: number })[] }>();
  for (const { orgId, streamId, hash, format, size } of files) {
    const key = `${orgId}/${streamId}`;
    const s = byStream.get(key) ?? { at: { orgId, streamId }, files: [] };
    byStream.set(key, s);
    s.files.push({ hash, format, size });
  }
  for (const { at, files: restored } of byStream.values()) {
    const stored = await storedFilesOf(store, at, restored.map((f) => f.hash));
    const key = unsentFilesKey(at.orgId, at.streamId);
    const listed = await readUnsentFiles(store, key, (await store.meta(key)) ?? '');
    const waiting = Number(await store.meta(filesWaitingKey(at.orgId, at.streamId))) || 0;
    const there = new Set(listed?.map((f) => f.hash));
    const fresh = restored.filter((f) => !wholeThere(stored.get(f.hash), f.size) && !there.has(f.hash));
    if (fresh.length === 0) continue;
    if (listed || waiting === 0) await store.setMeta(key, unsentFilesText([...(listed ?? []), ...fresh]));
    await store.setMeta(filesWaitingKey(at.orgId, at.streamId), String(Math.max(waiting, listed?.length ?? 0) + fresh.length));
  }
}

/** Unsigned rows go in pieces of at most this many. */
export const BACKUP_ROWS_PER_PIECE = 500;
const PAGE = 500;

const isUnsent = (l: LocalEvent) => l.status === 'pending' || l.status === 'nearby' || l.status === 'rejected';
const rowOf = (l: LocalEvent): BackupRow => ({ event: l.event, status: l.status as BackupRow['status'], ...(l.rejectReason !== undefined ? { rejectReason: l.rejectReason } : {}) });
const sizeOf = (r: BackupRow) => utf8Encode(JSON.stringify(r)).length;

async function unsentRowsOf(store: EventStore, orgId: string, streamId: string): Promise<LocalEvent[]> {
  const out: LocalEvent[] = [];
  for (let after: string | null = null; ;) {
    const page = await store.pendingPage(orgId, streamId, after, PAGE);
    out.push(...page);
    if (page.length < PAGE) break;
    after = page[page.length - 1]!.event.hlc;
  }
  for (let after: string | null = null; ;) {
    const page = await store.nearbyPage(orgId, streamId, after, PAGE);
    out.push(...page);
    if (page.length < PAGE) break;
    after = page[page.length - 1]!.event.id;
  }
  out.push(...(await store.rejected(orgId, streamId)));
  return out;
}

async function batchesOf(store: EventStore, orgId: string, streamId: string): Promise<NearbyBatchRow[]> {
  const out: NearbyBatchRow[] = [];
  // `batchKeys` answers a row for each batch, not for each signer.
  for (const key of new Set((await store.batchKeys(orgId, streamId)).map((b) => b.key))) {
    for (let after = 0; ;) {
      const page = await store.batchesAfter(orgId, streamId, key, after, PAGE);
      out.push(...page);
      if (page.length < PAGE) break;
      after = page[page.length - 1]!.n;
    }
  }
  return out;
}

/** Unsigned rows, cut where a piece would pass its row count or its size. */
function unsignedPieces(orgId: string, streamId: string, rows: readonly BackupRow[]): BackupEvents[] {
  const out: BackupEvents[] = [];
  let piece: BackupRow[] = [];
  let bytes = 0;
  const close = () => {
    if (piece.length > 0) out.push({ v: 1, orgId, streamId, rows: piece });
    piece = [];
    bytes = 0;
  };
  for (const row of rows) {
    const size = sizeOf(row);
    // One row can be no bigger than an event, which the server caps far below a piece.
    if (piece.length >= BACKUP_ROWS_PER_PIECE || bytes + size > BACKUP_EVENTS_PIECE_MAX / 2) close();
    piece.push(row);
    bytes += size;
  }
  close();
  return out;
}

/** `have`: the files on this phone, for the recordings whose changes went up already; `sizeOf`: their sizes here. */
export async function backupContentsOf(store: EventStore, orgIds: ReadonlySet<string>, have: ReadonlySet<string> = new Set(), sizeOf?: SizeOf): Promise<BackupContents> {
  const pieces: BackupEvents[] = [];
  const files = new Map<string, BackupNamedFile>();
  const name = (e: AnyEvent) => {
    // Only a name the file store can hold: a hash (decision 17).
    for (const f of filesNamedBy(e)) if (isHash(f.hash) && !files.has(f.hash)) files.set(f.hash, { hash: f.hash, ...(f.format ? { format: f.format } : {}), orgId: e.orgId, streamId: e.streamId });
  };
  for (const { orgId, streamId } of await store.unsentStreams()) {
    if (!orgIds.has(orgId)) continue;
    const rows = (await unsentRowsOf(store, orgId, streamId)).filter((l) => !(l.via && 'claim' in l.via));
    const byId = new Map(rows.map((l) => [l.event.id, l]));
    const signed = new Set<string>();
    for (const b of await batchesOf(store, orgId, streamId)) {
      const manifest = parseBatchManifest(b.manifest, { orgId, streamId });
      if (!manifest) continue;
      const inBatch = manifest.events
        .map(([id]) => byId.get(id))
        .filter((l): l is LocalEvent => !!l && !!l.via && 'batch' in l.via && l.via.batch === b.n && l.via.key === b.key && isUnsent(l));
      // A batch whose rows the server has all confirmed holds nothing the server lacks.
      if (inBatch.length === 0) continue;
      for (const l of inBatch) signed.add(l.event.id);
      pieces.push({
        v: 1, orgId, streamId,
        batch: { key: b.key, n: b.n, deviceId: b.deviceId, actorId: b.actorId, firstHlc: b.firstHlc, manifest: b.manifest, sig: b.sig, chain: b.chain },
        rows: inBatch.map(rowOf)
      });
    }
    pieces.push(...unsignedPieces(orgId, streamId, rows.filter((l) => !signed.has(l.event.id)).sort((a, b) => (a.event.hlc < b.event.hlc ? -1 : 1)).map(rowOf)));
    for (const l of rows) name(l.event);
  }
  for (const f of await unsentFilesHere(store, orgIds, have, sizeOf)) if (!files.has(f.hash)) files.set(f.hash, f);
  return { pieces, files: [...files.values()] };
}
