import { isHash, type AnyEvent } from '@langquest-next/core';
import { BACKUP_EVENTS_PIECE_MAX, type BackupEvents, type BackupRow } from '@langquest-next/core/backup';
import { filesNamedBy, parseBatchManifest, utf8Encode } from '@langquest-next/core/nearby';
import type { EventStore, LocalEvent, NearbyBatchRow } from './types';

/**
 * What a backup holds (docs/backups.md): only what the server lacks. Every pending, nearby or
 * rejected row of the organizations the person saving it belongs to, whoever wrote it, and
 * the files they name. A signed batch goes with its rows, exactly as Share nearby sends it, so
 * the relay can deliver each row as its author's (decision 236); the rest go unsigned. A row a
 * claim brought is the server's already, and stays out.
 */
export interface BackupContents {
  pieces: BackupEvents[];
  /** Files the pieces' rows name, by hash, with their stream: the app keeps only those on the phone. */
  files: BackupNamedFile[];
}

export interface BackupNamedFile {
  hash: string;
  /** Absent for a voice note: the app's store knows its format. */
  format?: string;
  orgId: string;
  streamId: string;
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
  for (const { key } of await store.batchKeys(orgId, streamId)) {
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

export async function backupContentsOf(store: EventStore, orgIds: ReadonlySet<string>): Promise<BackupContents> {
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
  return { pieces, files: [...files.values()] };
}
