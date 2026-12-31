import { emptyLanguageState, filesInUse, isStored, ORG_STREAM, referencedBlobs, type LanguageState } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseTransport } from './supabaseTransport';
import { foldStream } from './foldStream';
import type { Transport } from './types';
import { blobKey, type BlobFiles } from './workerBlobs';
import { listStreams } from './listStreams';

export interface BlobObject {
  orgId: string;
  streamId: string;
  hash: string;
  format: string;
  size: number;
}

/** A file the bucket lost, as the second copy is asked for it. `format`: the one the log names it with, when it names one. */
export interface LostFile { orgId: string; streamId: string; hash: string; format?: string | undefined }

/**
 * What the second copy said of one lost file: it is back in the bucket, `size` bytes; it has no good
 * copy; or it gave no answer, which says nothing about the file.
 */
export type SecondCopyAnswer = { size: number } | 'none' | 'no answer';

/** Everything the reconciler touches, so it can run against fakes. */
export interface ReconcilerDeps {
  streams(): Promise<{ orgId: string; streamId: string }[]>;
  transport: Transport;
  listObjects(orgId: string, streamId: string): Promise<BlobObject[]>;
  /**
   * What the bucket holds of one file now, under any format: asked before the log is told that the
   * file is gone. Absent: missing files are counted, and phones are not told.
   */
  find?(orgId: string, streamId: string, hash: string): Promise<BlobObject[]>;
  /**
   * Looks for a lost file in the second copy and puts it back in the bucket (`askSecondCopy`,
   * server/secondCopyJob.ts). Absent: there is no second copy, and phones are told at once.
   */
  bringBack?(file: LostFile): Promise<SecondCopyAnswer>;
  /** The payloads of these events of a stream: what a redaction took out of the log, which the fold leaves out. Absent: no file counts as removed. */
  payloadsOf?(orgId: string, streamId: string, eventIds: string[]): Promise<unknown[]>;
  /**
   * Does the stream's log hold any BlobStored? When it does not, no object
   * can already be confirmed and the stream need not be folded to find out
   * (an organization's or a person's stream, a language nobody has uploaded
   * to). Absent: assume it does.
   */
  hasStoredBlobs?(orgId: string, streamId: string): Promise<boolean>;
  download(o: BlobObject): Promise<Uint8Array>;
  remove(o: BlobObject): Promise<void>;
  /**
   * Put an object's bytes under another key of the same hash: a file stored under a format the
   * log does not name, with nothing under the name it does (docs/nearby-sync-plan.md section 6,
   * Repair). Absent: nothing is repaired.
   */
  copy?(from: BlobObject, to: BlobObject): Promise<void>;
  recordBlob(orgId: string, streamId: string, hash: string, size: number): Promise<void>;
  invalidateBlob(orgId: string, streamId: string, hash: string, reason: string): Promise<void>;
  /** SHA-256 hex. */
  digest(bytes: Uint8Array): Promise<string>;
}

export interface ReconcileReport {
  streams: number;
  objects: number;
  /** Files the server once confirmed that the bucket does not hold once this pass has repaired what it can: work that may be lost, counted each pass until the file is back. Counted only with `countMissing`. */
  missing: number;
  /** Of `missing`, the files this pass told phones are gone (`v1.BlobInvalidated`). */
  marked?: number;
  /** Files the bucket had lost that this pass put back from the second copy: not in `missing`. */
  restored?: number;
  /** Of `missing`, the files the second copy gave no answer for: phones were told nothing, and the next pass asks again. */
  notAsked?: number;
  confirmed: number;
  verified: number;
  invalidated: number;
  /** Objects whose bytes could not be fetched this pass: left alone, listed here. */
  unreadable: string[];
  /** Files copied to the name the log gives them, from one under another format. */
  repaired?: number;
}

/**
 * The hashes the server once confirmed that none of the listed objects has under the name the log
 * gives it (`<hash>.<format>`, from `referencedBlobs`), or under any name when the log names no
 * format for it. A recording whose bytes sit only under another extension counts as missing,
 * since phones ask for the name and would find nothing, until the reconciler repairs it. One
 * the log already says is gone still counts: it is lost until a phone has sent it again.
 */
export function missingHashes(state: LanguageState, listed: Iterable<{ hash: string; format: string }>): string[] {
  const names = new Set<string>();
  const hashes = new Set<string>();
  for (const o of listed) {
    names.add(`${o.hash}.${o.format}`);
    hashes.add(o.hash);
  }
  const refs = referencedBlobs(state);
  return Object.keys(state.blobs).filter((hash) => {
    const ref = refs.get(hash);
    return ref ? !names.has(`${hash}.${ref.format}`) : !hashes.has(hash);
  });
}

/**
 * The server's own check on the bucket, independent of the Worker's
 * confirmation after each upload (decisions.md 17, 69).
 *
 * - Every object under org/stream/ that the log does not consider stored
 *   gets a BlobStored confirmation (heals a confirmation that never landed).
 * - With `verify`, each object's bytes are hashed; a mismatch with its name
 *   removes the object and appends BlobInvalidated, so devices holding the
 *   real file upload it again and nobody downloads garbage.
 * - With `countMissing`, a file the server once confirmed that the bucket has
 *   under no name, looked for once more, is put back from the second copy.
 *   Only when that has none either does it get a BlobInvalidated: a phone
 *   that holds it keeps it and sends it again, and does not clear the last
 *   copy to make room (`finishedEvictableOf`).
 *
 * Idempotent: a second pass over an unchanged bucket does nothing.
 */
export async function reconcileBlobs(deps: ReconcilerDeps, opts: {
  verify: boolean; pageSize?: number; countMissing?: boolean; lookAtMost?: number; shouldStop?: () => boolean;
  /** No lost file is taken in hand once this says so; the pass goes on and counts them. */
  timeUp?: () => boolean;
  report?: ReconcileReport; copyRetryMs?: readonly number[];
}): Promise<ReconcileReport> {
  const report: ReconcileReport = opts.report ?? { streams: 0, objects: 0, missing: 0, confirmed: 0, verified: 0, invalidated: 0, unreadable: [] };
  const turns: Turns = { lost: opts.lookAtMost ?? LOOK_AT_MOST, told: opts.lookAtMost ?? LOOK_AT_MOST };
  const stop = () => opts.shouldStop?.() === true || opts.timeUp?.() === true;
  for (const { orgId, streamId } of await deps.streams()) {
    if (opts.shouldStop?.()) break;
    report.streams += 1;
    // The files first: a stream with none has nothing to confirm or verify, so it is not folded,
    // unless the caller counts what is missing (a stream whose files all went is the worst case).
    const objects = [...await deps.listObjects(orgId, streamId)];
    if (objects.length === 0 && !opts.countMissing) continue;
    // A log with no BlobStored holds nothing as stored: nothing to fold, and nothing can be missing.
    const stored = (await deps.hasStoredBlobs?.(orgId, streamId)) !== false;
    if (objects.length === 0 && !stored) continue;
    // A stream with files is folded when it can be repaired, confirmations or not: a file under the wrong format would be confirmed otherwise.
    const state = stored || (objects.length > 0 && deps.copy) ? await foldStream(deps.transport, orgId, streamId, opts.pageSize ?? 1000) : emptyLanguageState();
    // Repair before counting: a file this pass copies to the name the log gives it is not missing.
    if (deps.copy) objects.push(...await repairFormats(deps.copy, state, objects, report, opts.copyRetryMs ?? COPY_RETRY_MS));
    if (opts.countMissing) {
      const missing = await withoutRemoved(deps, { orgId, streamId }, state, missingHashes(state, objects));
      report.missing += missing.length;
      if (deps.find) await bringBackOrTell(deps, deps.find, { orgId, streamId }, state, missing, objects, report, turns, stop);
    }
    const unconfirmed: BlobObject[] = [];
    for (const o of objects) {
      report.objects += 1;
      if (opts.verify) {
        // A failed fetch is not evidence of corruption. Skip, report, retry next pass.
        let bytes: Uint8Array;
        try {
          bytes = await deps.download(o);
        } catch (err) {
          report.unreadable.push(`${orgId}/${streamId}/${o.hash}: ${(err as Error).message}`);
          continue;
        }
        report.verified += 1;
        const actual = await deps.digest(bytes);
        if (actual !== o.hash) {
          await deps.remove(o);
          await deps.invalidateBlob(orgId, streamId, o.hash, `hash mismatch: bytes hash to ${actual}`);
          report.invalidated += 1;
          continue;
        }
      }
      const verdict = state.blobs[o.hash];
      if (!isStored(state, o.hash) || verdict?.size !== o.size) unconfirmed.push(o);
    }
    // Each confirmation is its own call; a few at a time, as the log takes them in any order.
    await inParallel(unconfirmed, RECORD_AT_ONCE, async (o) => {
      await deps.recordBlob(orgId, streamId, o.hash, o.size);
      report.confirmed += 1;
    });
  }
  return report;
}

/**
 * `missing` without the files somebody took out of the record on purpose: a redacted event named
 * one (`v1.Redacted`: a moderator's removal, or a recording deleted in LangQuest v2), and nothing
 * uses it any more (`filesInUse`). Nobody can play such a file, and it may have been deleted from
 * the bucket for good (docs/blobs.md, When a file must go for good), so it is not lost and never
 * comes back by itself. A removed language or organization is no such case: its files are kept,
 * and a restore needs them all.
 */
async function withoutRemoved(deps: ReconcilerDeps, at: { orgId: string; streamId: string }, state: LanguageState, missing: string[]): Promise<string[]> {
  const redacted = Object.keys(state.redactions);
  // What names the organization's own files (guides, shared key words) is not in this fold, so none of them is taken for removed.
  if (!deps.payloadsOf || at.streamId === ORG_STREAM || redacted.length === 0) return missing;
  const inUse = filesInUse(state);
  if (missing.every((hash) => inUse.has(hash))) return missing;
  const named = new Set<string>();
  for (const payload of await deps.payloadsOf(at.orgId, at.streamId, redacted)) {
    for (const text of JSON.stringify(payload ?? null).match(/"[^"\\]+"/g) ?? []) named.add(text.slice(1, -1));
  }
  return missing.filter((hash) => inUse.has(hash) || !named.has(hash));
}

/** How many more files this pass may take in hand: newly lost ones, and ones phones were told about before. */
interface Turns { lost: number; told: number }

/**
 * What this pass does about `missing`. The listing is older than the fold, so each file is looked for
 * once more: one that arrived in between is not missing. One whose bytes sit under another format is
 * not lost, only waiting for its repair. A lost file is put back from the second copy, and phones hear
 * nothing of it: people in the field pay for data, so a phone sends again only what no server has. Only
 * when the second copy has none is the log told that the file is gone. When it gave no answer nothing is
 * said, since that is no word on the file, and the next pass asks again.
 *
 * A file phones were told about in an earlier pass is asked for again too, on turns of its own: files
 * nobody has would take the turns of the files lost since, every night.
 */
async function bringBackOrTell(
  deps: ReconcilerDeps, find: NonNullable<ReconcilerDeps['find']>, at: { orgId: string; streamId: string },
  state: LanguageState, missing: readonly string[], objects: readonly BlobObject[], report: ReconcileReport, turns: Turns, stop: () => boolean
): Promise<void> {
  report.marked ??= 0;
  report.restored ??= 0;
  report.notAsked ??= 0;
  const listed = new Set(objects.map((o) => o.hash));
  const gone = missing.filter((hash) => !listed.has(hash));
  const lost = gone.filter((hash) => isStored(state, hash)).slice(0, turns.lost);
  const told = deps.bringBack ? gone.filter((hash) => !isStored(state, hash)).slice(0, turns.told) : [];
  turns.lost -= lost.length;
  turns.told -= told.length;
  const refs = referencedBlobs(state);
  await inParallel([...lost, ...told], LOST_AT_ONCE, async (hash) => {
    if (stop()) return;
    if ((await find(at.orgId, at.streamId, hash)).length > 0) {
      report.missing -= 1;
      return;
    }
    const answer = deps.bringBack ? await deps.bringBack({ ...at, hash, format: refs.get(hash)?.format }) : 'none';
    if (answer === 'no answer') {
      report.notAsked! += 1;
    } else if (answer === 'none') {
      if (!isStored(state, hash)) return;
      await deps.invalidateBlob(at.orgId, at.streamId, hash, 'not in the bucket');
      report.marked! += 1;
    } else {
      report.missing -= 1;
      report.restored! += 1;
      report.objects += 1;
      // The log says it is gone, so phones would send it: it is stored again.
      if (!isStored(state, hash)) await deps.recordBlob(at.orgId, at.streamId, hash, answer.size);
    }
  });
}

/**
 * The most lost files one pass takes in hand: looks for again, puts back from the second copy, or tells
 * phones about. The nightly check finds none on most nights, and 1,000 take minutes of its two hours
 * (docs/server-jobs.md). More than that is not an accident to one file but a wrong bucket, or a listing that
 * came back empty: then it must not copy 1.2 million files back, nor have every phone send its own on its
 * person's data. The rest stay in `missing`, for the developer whom the ops dashboard's urgent line calls
 * (`npm run second-copy:restore` has no limit) and for the next night.
 */
const LOOK_AT_MOST = 1000;

/** Lost files in hand at once: each is in memory while its bytes are checked, and a guide's film is up to 50 MB. */
const LOST_AT_ONCE = 4;

/**
 * A file whose bytes sit under another format than the log's `referencedBlobs` names, with
 * nothing under the right name, is copied across (docs/nearby-sync-plan.md section 6, Repair):
 * a writer's PUT names no event, so `blob_named_by` cannot hold the extension for them, and
 * `v1.BlobStored` records only hash and size. The bytes never leave R2's side of the Worker,
 * and a second pass finds the right name there and does nothing. A few copies go at once, so
 * a night with thousands to make stays inside the job's time limit. A copy that fails is tried
 * again after each wait in `retryMs`, then left for the next night. Answers the objects made.
 */
async function repairFormats(copy: NonNullable<ReconcilerDeps['copy']>, state: LanguageState, objects: readonly BlobObject[], report: ReconcileReport, retryMs: readonly number[]): Promise<BlobObject[]> {
  const refs = referencedBlobs(state);
  const names = new Set(objects.map((o) => `${o.hash}.${o.format}`));
  // One copy for each name the bucket lacks, even when the bytes sit under two other formats.
  const wanted = new Map<string, { from: BlobObject; to: BlobObject }>();
  for (const o of objects) {
    const ref = refs.get(o.hash);
    if (!ref || ref.format === o.format) continue;
    const name = `${o.hash}.${ref.format}`;
    if (!names.has(name) && !wanted.has(name)) wanted.set(name, { from: o, to: { ...o, format: ref.format } });
  }
  const made: BlobObject[] = [];
  await inParallel([...wanted.values()], COPY_AT_ONCE, async ({ from, to }) => {
    for (let tries = 0; ; tries += 1) {
      try {
        await copy(from, to);
        break;
      } catch (err) {
        if (tries >= retryMs.length) {
          report.unreadable.push(`${from.orgId}/${from.streamId}/${from.hash}: ${(err as Error).message}`);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, retryMs[tries]));
      }
    }
    made.push(to);
    report.repaired = (report.repaired ?? 0) + 1;
  });
  return made;
}

/** Copies in flight at once for one stream. */
const COPY_AT_ONCE = 4;

/**
 * The waits before a failed copy is tried again. R2 refused 7 of 222 copies in one minute on
 * Nov 17, 2026 (the Worker's 502 "Try again"), after none in 56,000 uploads over 10 days.
 */
const COPY_RETRY_MS = [2_000, 10_000] as const;

/** Confirmations in flight at once for one stream. */
const RECORD_AT_ONCE = 4;

/** Run `work` over `items`, `limit` at a time; the first failure is thrown once those in flight have finished. */
async function inParallel<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let failure: { error: unknown } | undefined;
  const runner = async () => {
    while (!failure && next < items.length) {
      try {
        await work(items[next++]!);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runner));
  if (failure) throw failure.error;
}

/** Event ids in one request: they go in its address, which has a length limit. */
const IDS_AT_ONCE = 100;

/** Wire the reconciler to a service-role Supabase client and the files it checks. */
export function reconcilerDeps(service: SupabaseClient, files: BlobFiles): ReconcilerDeps {
  const key = (o: BlobObject) => blobKey(o.orgId, o.streamId, o.hash, o.format);
  const under = async (orgId: string, streamId: string, name: string) => {
    const out: BlobObject[] = [];
    for (const f of await files.list(`${orgId}/${streamId}/${name}`)) {
      const [hash, format] = (f.key.split('/')[2] ?? '').split('.');
      if (hash && format) out.push({ orgId, streamId, hash, format, size: f.size });
    }
    return out;
  };
  return {
    streams: async () => {
      return (await listStreams(service)).map((r) => ({ orgId: r.org_id, streamId: r.stream_id }));
    },
    transport: new SupabaseTransport(service),
    listObjects: (orgId, streamId) => under(orgId, streamId, ''),
    find: (orgId, streamId, hash) => under(orgId, streamId, `${hash}.`),
    hasStoredBlobs: async (orgId, streamId) => {
      const { data, error } = await service.from('events').select('id')
        .eq('org_id', orgId).eq('stream_id', streamId).eq('type', 'v1.BlobStored').limit(1);
      if (error) throw new Error(`events ${orgId}/${streamId}: ${error.message}`);
      return (data ?? []).length > 0;
    },
    payloadsOf: async (orgId, streamId, eventIds) => {
      const out: unknown[] = [];
      for (let i = 0; i < eventIds.length; i += IDS_AT_ONCE) {
        const { data, error } = await service.from('events').select('payload').eq('org_id', orgId).eq('stream_id', streamId).in('id', eventIds.slice(i, i + IDS_AT_ONCE));
        if (error) throw new Error(`events ${orgId}/${streamId}: ${error.message}`);
        for (const row of data ?? []) out.push((row as { payload: unknown }).payload);
      }
      return out;
    },
    download: (o) => files.get(key(o)),
    remove: (o) => files.remove(key(o)),
    copy: async (from, to) => files.put(key(to), await files.get(key(from))),
    recordBlob: async (orgId, streamId, hash, size) => {
      const { error } = await service.rpc('record_blob', { p_org: orgId, p_stream: streamId, p_hash: hash, p_size: size });
      if (error) throw new Error(`record_blob: ${error.message}`);
    },
    invalidateBlob: async (orgId, streamId, hash, reason) => {
      const { error } = await service.rpc('invalidate_blob', { p_org: orgId, p_stream: streamId, p_hash: hash, p_reason: reason });
      if (error) throw new Error(`invalidate_blob: ${error.message}`);
    },
    digest: async (bytes) => {
      const buf = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  };
}

export async function runBlobReconciler(service: SupabaseClient, files: BlobFiles, opts: { verify: boolean }): Promise<ReconcileReport> {
  return reconcileBlobs(reconcilerDeps(service, files), opts);
}
