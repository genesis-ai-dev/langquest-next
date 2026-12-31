import type { AnyEvent } from './events';
import type { BackupEvents, BackupIndex, BackupRowStatus } from './backupFormat';
import type { NearbyVia } from './nearbySend';

/**
 * What a restore writes from one events piece (docs/backups.md). A backup is opened with the
 * person's password, so their own rows are their own word and go back as they were: unsent
 * rows `pending`, to push under their session; refused rows `rejected`, still shown
 * (invariant 1). A teammate's row needs its author's signature, as on Share nearby: in a batch
 * that checks, it goes in `nearby`, to be delivered as a relay's (decision 236); unsigned, only
 * its author can deliver it, through the web app, and it waits in the file. Rows are only ever
 * inserted, so a piece restored twice, or pieces in any order, give the same log.
 */
export interface RestoredRow {
  event: AnyEvent;
  status: BackupRowStatus;
  rejectReason?: string;
  via?: NearbyVia;
}

export interface RestorePlan {
  rows: RestoredRow[];
  /** Teammates' unsigned rows: only their author can deliver them. */
  waiting: number;
  /** Rows of a batch that did not check, or that its manifest does not name. */
  refused: number;
}

/**
 * @param checked the batch's chain, signature and every row's digest checked (sync
 *   `checkBatchPage`), with the ids that passed; null when the phone could not check it (no
 *   root keys) or it failed.
 */
export function restorePlanOf(piece: BackupEvents, me: string, checked: ReadonlySet<string> | null): RestorePlan {
  const plan: RestorePlan = { rows: [], waiting: 0, refused: 0 };
  const { batch } = piece;
  for (const row of piece.rows) {
    const e = row.event;
    const own = e.actorId === me;
    const signed = !!batch && checked !== null && checked.has(e.id) && e.actorId === batch.actorId;
    const via: NearbyVia | undefined = signed && batch ? { batch: batch.n, key: batch.key } : undefined;
    const reason = row.rejectReason !== undefined ? { rejectReason: row.rejectReason } : {};
    if (own) {
      // A row back from a teammate (`nearby`) is theirs to push too: the password says it is theirs.
      plan.rows.push({ event: e, status: row.status === 'rejected' ? 'rejected' : 'pending', ...(row.status === 'rejected' ? reason : {}), ...(via ? { via } : {}) });
    } else if (signed && via) {
      plan.rows.push({ event: e, status: row.status === 'rejected' ? 'rejected' : 'nearby', ...(row.status === 'rejected' ? reason : {}), via });
    } else if (batch) plan.refused += 1;
    else plan.waiting += 1;
  }
  return plan;
}

/** The batch goes in with its rows when one of them carries it, so this phone can pass them on and deliver them. */
export const keepsBatch = (plan: RestorePlan) => plan.rows.some((r) => r.via !== undefined);

/** What a backup holds, in the words the screen uses: "12 recordings and 340 changes, from 3 people · 410 MB". */
export function backupSummaryOf(indexes: readonly BackupIndex[]): { recordings: number; changes: number; people: number; bytes: number; orgIds: string[] } {
  const people = new Set<string>();
  const orgIds = new Set<string>();
  let recordings = 0;
  let changes = 0;
  let bytes = 0;
  for (const index of indexes) {
    for (const id of index.orgIds) orgIds.add(id);
    for (const p of index.pieces) {
      bytes += p.sealed;
      if (p.kind === 'file') recordings += 1;
      else {
        changes += p.rows ?? 0;
        for (const a of p.actors ?? []) people.add(a);
      }
    }
  }
  return { recordings, changes, people: people.size, bytes, orgIds: [...orgIds].sort() };
}

/**
 * Which parts of a backup a restore was given, and which are still missing. Each part's
 * index names its number and whether it is the last, so the screen can ask for the rest.
 */
export function partsOf(indexes: readonly Pick<BackupIndex, 'part' | 'last'>[]): { have: number[]; missing: number[]; knownTotal: number | null } {
  const have = [...new Set(indexes.map((i) => i.part))].sort((a, b) => a - b);
  const last = indexes.find((i) => i.last);
  const knownTotal = last ? last.part : null;
  const upTo = knownTotal ?? (have.length > 0 ? have[have.length - 1]! : 0);
  const missing: number[] = [];
  for (let n = 1; n <= upTo; n++) if (!have.includes(n)) missing.push(n);
  return { have, missing, knownTotal };
}
