import { keepsBatch, restorePlanOf, type BackupEvents, type BackupPiece } from '@langquest-next/core/backup';
import { parseBatchManifest, type RevocationList, type Sha256, type Verify } from '@langquest-next/core/nearby';
import { listRestoredFiles } from './backupContents';
import { eventsOf, type BackupOpenError, type OpenedBackup } from './backupRead';
import { checkBatchPage, type NearbyIntake } from './nearbyIntake';
import type { NearbyMarks } from './nearbyMarks';
import type { EventStore, LocalEvent } from './types';

/**
 * Restoring a backup on the person's own phone (docs/backups.md). It needs no internet: the
 * person signed in and downloaded their languages before. Rows are only ever inserted, so a
 * backup restored twice changes nothing the second time, and rows of a language not on the
 * phone yet wait in the log until it downloads, since a fold does not depend on the order
 * rows arrive in. A teammate's recording goes back marked as a nearby file (decision 226).
 */

/** What checks a signed batch as Share nearby checks one: the chain, the signature, every row's digest. Absent with no root keys. */
export interface BackupBatchCheck {
  rootKeys: ReadonlyMap<string, string>;
  verify: Verify;
  sha256: Sha256;
  revoked?(orgId: string): RevocationList | undefined;
}

export interface BackupRestoreTarget {
  store: EventStore;
  /** Who is restoring: the index must name them as who saved it. */
  me: string;
  check?: BackupBatchCheck;
  files: {
    /** Whether it is here whole, at the size the backup says. */
    has(hash: string, size: number): Promise<boolean>;
    /** Takes a recording's bytes a chunk at a time; `commit` names it once its hash checks, `discard` drops it. */
    begin(entry: { hash: string; format: string }): Promise<{ write(bytes: Uint8Array): Promise<void>; commit(): Promise<boolean>; discard(): Promise<void> }>;
  };
  marks?: NearbyMarks;
  /** Called once per language written to, its files listed: one open on screen is read again, so what came back shows and goes at once. */
  refold?(orgId: string, streamId: string): Promise<void>;
  progress?(done: number, total: number): void;
}

export interface BackupRestoreReport {
  /** Rows written: the person's own (to push), teammates' (to deliver), and refused ones (still shown). */
  own: number;
  teammates: number;
  rejected: number;
  /** Rows already on this phone. */
  already: number;
  /** Teammates' unsigned rows: only their author can deliver them, through the web app. */
  waiting: number;
  /** Rows of a batch that did not check. */
  refused: number;
  files: number;
  filesAlready: number;
  /**
   * Pieces that failed their seal or their hash, by kind: each is refused alone. `changes` counts
   * the rows the damaged events pieces held, from the sealed index, so a person reads what was lost.
   */
  damaged: { events: number; files: number; changes: number };
  /** Organization and stream of every language the restore wrote to. */
  streams: { orgId: string; streamId: string }[];
}

export const emptyRestoreReport = (): BackupRestoreReport => ({
  own: 0, teammates: 0, rejected: 0, already: 0, waiting: 0, refused: 0, files: 0, filesAlready: 0, damaged: { events: 0, files: 0, changes: 0 }, streams: []
});

/** Why a restore stops before writing anything. */
export type BackupRestoreRefusal = BackupOpenError | 'someone-else';

const NEARBY_HELD = 'nearbyHeld';

async function checkedIds(piece: BackupEvents, check: BackupBatchCheck | undefined): Promise<Set<string> | null> {
  const { batch } = piece;
  if (!batch || !check) return null;
  const manifest = parseBatchManifest(batch.manifest, { orgId: piece.orgId, streamId: piece.streamId });
  let chain: unknown;
  try {
    chain = JSON.parse(batch.chain);
  } catch {
    return null;
  }
  if (!manifest || !Array.isArray(chain) || manifest.key !== batch.key || manifest.n !== batch.n || manifest.actorId !== batch.actorId || manifest.deviceId !== batch.deviceId) return null;
  const revoked = check.revoked?.(piece.orgId);
  const intake: NearbyIntake = {
    rootKeys: check.rootKeys, verify: check.verify, sha256: check.sha256, ...(revoked ? { revoked } : {}),
    people: () => { throw new Error('a backup\'s check reads no people'); },
    budget: { maxRows: 0, maxBytes: 0, maxManifestBytes: 0 }, peerKey: ''
  };
  const checked = await checkBatchPage(manifest, { t: 'batch', manifest: batch.manifest, sig: batch.sig, chain, events: piece.rows.map((r) => r.event) }, intake, piece.streamId);
  return 'reason' in checked ? null : new Set(checked.events.map((e) => e.id));
}

/** An events piece opened, checked against its entry, and restored; one that does not open or match is counted as damaged. */
async function restoreEventsPiece(opened: OpenedBackup, entry: BackupPiece, target: BackupRestoreTarget, report: BackupRestoreReport): Promise<void> {
  const piece = await eventsOf(opened, entry);
  if (piece && piece.orgId === entry.orgId && piece.streamId === entry.streamId) return restoreEvents(piece, target, report);
  report.damaged.events += 1;
  report.damaged.changes += entry.rows ?? 0;
}

/** Restores one events piece. Rows go in insert-only, with the batch that carries them. */
async function restoreEvents(piece: BackupEvents, target: BackupRestoreTarget, report: BackupRestoreReport): Promise<void> {
  const plan = restorePlanOf(piece, target.me, await checkedIds(piece, target.check));
  report.waiting += plan.waiting;
  report.refused += plan.refused;
  const here = new Set((await target.store.getMany(plan.rows.map((r) => r.event.id))).map((l) => l.event.id));
  const rows: LocalEvent[] = plan.rows.filter((r) => !here.has(r.event.id));
  report.already += plan.rows.length - rows.length;
  if (rows.length === 0) return;
  for (const r of rows) {
    if (r.status === 'rejected') report.rejected += 1;
    else if (r.event.actorId === target.me) report.own += 1;
    else report.teammates += 1;
  }
  const { batch } = piece;
  const nearby = rows.some((r) => r.status === 'nearby');
  await target.store.commit({
    receive: rows,
    ...(batch && keepsBatch(plan) ? { batches: [{ orgId: piece.orgId, streamId: piece.streamId, ...batch }] } : {}),
    ...(nearby ? { meta: { [NEARBY_HELD]: '1' } } : {})
  });
  wroteTo(report, piece);
}

function wroteTo(report: BackupRestoreReport, { orgId, streamId }: { orgId: string; streamId: string }): void {
  if (!report.streams.some((s) => s.orgId === orgId && s.streamId === streamId)) report.streams.push({ orgId, streamId });
}

/** Whether the recording is on the phone now. */
async function restoreFile(opened: OpenedBackup, entry: BackupPiece, target: BackupRestoreTarget, report: BackupRestoreReport): Promise<boolean> {
  if (await target.files.has(entry.hash, entry.size)) {
    report.filesAlready += 1;
    return true;
  }
  const sink = await target.files.begin({ hash: entry.hash, format: entry.format ?? 'm4a' });
  let ok = false;
  try {
    ok = await opened.file(entry, (bytes) => sink.write(bytes));
    // A teammate's recording is marked before it gets its name, as Share nearby marks one (nearbyFiles `landed`).
    if (ok && entry.mark) await target.marks?.put([{ hash: entry.hash, format: entry.format ?? 'm4a', languageId: entry.streamId, group: entry.mark.group, copies: 0 }]);
    ok = ok && (await sink.commit());
  } finally {
    if (!ok) await sink.discard();
  }
  if (ok) {
    report.files += 1;
    wroteTo(report, entry);
  } else report.damaged.files += 1;
  return ok;
}

/**
 * Restores one opened part. The index must name the person restoring as who saved it: a
 * backup comes back only on its owner's phone. Events go first, then recordings, so the
 * work shows as soon as it can.
 */
export async function restoreBackupPart(opened: OpenedBackup, target: BackupRestoreTarget, report: BackupRestoreReport = emptyRestoreReport()): Promise<BackupRestoreReport | { refusal: BackupRestoreRefusal }> {
  if (opened.index.savedBy !== target.me) return { refusal: 'someone-else' };
  const pieces = [...opened.index.pieces].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'events' ? -1 : 1));
  const total = pieces.reduce((n, p) => n + p.size, 0);
  let done = 0;
  const here: Parameters<typeof listRestoredFiles>[1][number][] = [];
  try {
    for (const entry of pieces) {
      if (entry.kind === 'events') await restoreEventsPiece(opened, entry, target, report);
      else if (await restoreFile(opened, entry, target, report)) here.push({ hash: entry.hash, format: entry.format ?? 'm4a', size: entry.size, orgId: entry.orgId, streamId: entry.streamId });
      done += entry.size;
      target.progress?.(done, total);
    }
  } finally {
    // One stopped part way keeps what it wrote, so what landed is listed all the same. An app killed before this
    // listed nothing: restored again, its files are found here, and listed then.
    await listRestoredFiles(target.store, here);
  }
  for (const s of report.streams) await target.refold?.(s.orgId, s.streamId);
  return report;
}
