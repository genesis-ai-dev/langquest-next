/**
 * The backup job (docs/backup-files-plan.md 6.2): opens the backups people uploaded through the
 * web app (apps/web/worker/backups.ts) with the server's backup key, which never leaves this
 * container, and delivers their work (server/backupOpenJob.ts). It takes the oldest queued upload
 * and every queued part of the same backup with it, reads each through the Worker in ranges,
 * sends signed batches through the relay as the uploader and the uploader's own unsigned work as
 * their push, stores the files those events name, then records what came of each part and
 * deletes the file. Rows past their week expire first, everyone's.
 *
 * The file is deleted once opened, whether everything in it was delivered or not: what waits
 * belongs to other authors or other parts, and the person who uploaded it still holds the file to
 * upload again or pass on. A part the job could not finish because it was stopped goes back to
 * the queue; one left opening by a run that died is queued again after the job's time limit.
 *
 * The job runner starts it when an upload is complete (apps/web/worker/jobsModel.ts;
 * scripts/build-jobs.mjs bundles this file). Run by hand it leaves no job run:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... API_URL=... BACKUP_SERVER_KEYS=... npx tsx server/backupOpen.ts
 * The log prints ids and counts, never content.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AnyEvent } from '@langquest-next/core';
import { parseBackupSecrets } from '@langquest-next/core/backup';
import { BLOB_WAITS_MS } from '@langquest-next/sync/server';
import { nodeBackupCrypto } from './backupCrypto';
import { openUploads, rangeReadable, Stopped, type BatchAnswer, type ClaimedUpload, type OpenDeps, type Verdict } from './backupOpenJob';
import { check } from './dbError';
import { recordCrashes } from './jobCrash';
import { errorClassOf, noJobRuns } from './jobRuns';

/** The job's time limit (jobsModel.ts): a row still opening after it was left by a run that did not end well. */
const STALE_MS = 120 * 60_000;
/** No new backup is taken after this, so the one in hand ends before the time limit's SIGTERM. */
const TAKE_UNTIL_MS = 90 * 60_000;

const url = process.env['SUPABASE_URL'] ?? 'http://127.0.0.1:54421';
const apiUrl = process.env['API_URL'];
const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
if (!key || !apiUrl) {
  console.error('SUPABASE_SERVICE_ROLE_KEY and API_URL are required');
  process.exit(1);
}
const started = Date.now();
// In the job container an error nobody caught still leaves a run (server/jobCrash.ts).
const record = process.env['LANGQUEST_JOB'] === 'backup-open' ? recordCrashes('backup_open', url, key, started) : noJobRuns;
const secrets = parseBackupSecrets(process.env['BACKUP_SERVER_KEYS']);
if (secrets.length === 0) {
  // Without a key every backup would fail as one the server cannot open: leave them queued for when it is set.
  console.error('BACKUP_SERVER_KEYS is missing or does not read: no backup was opened');
  await record({ job: 'backup_open', startedAt: started, ms: Date.now() - started, outcome: 'error', errorClass: 'not_configured' });
  process.exit(1);
}
const service = createClient(url, key, { auth: { persistSession: false } });
const base = apiUrl.replace(/\/$/, '');
const iso = (ms: number) => new Date(ms).toISOString();

let stopping = false;
process.once('SIGTERM', () => {
  stopping = true;
  console.error('SIGTERM: stopping the backup in hand');
});

/** A status that says the Worker or R2 failed for a moment, so the same request can work again. */
const mayWorkAgain = (status: number) => status === 429 || status >= 500;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * One request to the Worker with the service key, asked again while it fails for a moment, with
 * the waits a file's read has (BLOB_WAITS_MS). Each is safe to send again: a range read changes
 * nothing, the server answers an event it has as already there, and a file's name is its content.
 */
async function ask(what: string, path: string, init: RequestInit & { headers?: Record<string, string> }, accept: (status: number) => boolean = (s) => s >= 200 && s < 300): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= BLOB_WAITS_MS.length;
    const res = await fetch(`${base}${path}`, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${key}` } }).catch((e: unknown) => {
      if (last) throw e;
      return null;
    });
    if (res && accept(res.status)) return res;
    if (res && (!mayWorkAgain(res.status) || last)) throw new Error(`${what} (${res.status}): ${(await res.text()).slice(0, 200)}`);
    if (res) await res.body?.cancel();
    await wait(BLOB_WAITS_MS[attempt]!);
  }
}

const blobPath = (name: string) => `/api/blobs/${name.split('/').map(encodeURIComponent).join('/')}`;

const deps: OpenDeps = {
  crypto: nodeBackupCrypto(),
  secrets,
  file: (u) => rangeReadable(u.sizeBytes, async (offset, length) => {
    const res = await ask(`read ${u.id}`, `/api/backup-files/${u.id}`, { headers: { range: `bytes=${offset}-${offset + length - 1}` } }, (s) => s === 206 || s === 200);
    const bytes = new Uint8Array(await res.arrayBuffer());
    // A whole file answered for a range (it is that small) is cut to what was asked.
    return res.status === 200 ? bytes.subarray(offset, offset + length) : bytes;
  }),
  async deliver(u, body) {
    const res = await ask(`deliver ${u.id}`, `/api/backup-files/${u.id}/deliver`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const answer = (await res.json()) as { batches?: { refused?: string; verdicts?: { id: string; accepted: boolean; reason: string | null }[] }[] };
    const b = answer.batches?.[0];
    if (!b) throw new Error(`deliver ${u.id}: no answer for the batch`);
    const out: BatchAnswer = { verdicts: (b.verdicts ?? []).map((v) => ({ id: v.id, accepted: v.accepted, reason: v.reason })) };
    return b.refused !== undefined ? { ...out, refused: b.refused } : out;
  },
  async append(author, events: AnyEvent[], clientVersion) {
    const r = await service.rpc('backup_append_events', { p_author: author, p_events: events, p_client_version: clientVersion });
    check(r, 'backup_append_events');
    return ((r.data ?? []) as { id: string; accepted: boolean; reason: string | null }[]).map((v): Verdict => ({ id: v.id, accepted: v.accepted, reason: v.reason }));
  },
  async namedBy(name, profileId, eventId) {
    const r = await service.rpc('blob_named_by', { p_name: name, p_profile: profileId, p_event: eventId });
    check(r, 'blob_named_by');
    return r.data === true;
  },
  async eventsNaming(orgId, streamId, hashes) {
    const r = await service.rpc('backup_file_events', { p_org: orgId, p_stream: streamId, p_hashes: hashes });
    check(r, 'backup_file_events');
    return ((r.data ?? []) as { hash: string; event_id: string }[]).map((v) => ({ hash: v.hash, eventId: v.event_id }));
  },
  async hasFile(name) {
    return (await ask(`look for ${name}`, blobPath(name), { method: 'HEAD' }, (s) => s === 200 || s === 404)).status === 200;
  },
  async putFile(name, bytes) {
    // 4xx: the store refused it (not its hash, too big, a name it does not keep); it counts as damaged, not as the job failing.
    const res = await ask(`store ${name}`, blobPath(name), { method: 'PUT', body: bytes as BodyInit }, (s) => s === 200 || (s >= 400 && s < 500 && s !== 429));
    await res.body?.cancel();
    return res.status === 200;
  },
  shouldStop: () => stopping
};

/** Expires every upload past its week, a batch at a time: rows are marked, and their files deleted by the Worker. */
async function expireOld(): Promise<number> {
  let n = 0;
  for (let i = 0; i < 50; i++) {
    const res = await ask('expire', '/api/backup-files/expire', { method: 'POST' });
    const { expired, more } = (await res.json()) as { expired: number; more: boolean };
    n += expired;
    if (!more) break;
  }
  return n;
}

interface DbUpload { id: string; backup_id: string; part: number; uploaded_by: string; org_ids: string[]; size_bytes: number | string }

/**
 * The oldest queued upload and every queued part of the same backup, claimed together by one
 * conditional update; null when nothing is queued, empty when another run took them first.
 */
async function claim(db: SupabaseClient): Promise<ClaimedUpload[] | null> {
  const queued = await db.from('backup_uploads').select('uploaded_by,backup_id').eq('status', 'queued').order('created_at', { ascending: true }).limit(1);
  check(queued, 'backup_uploads queue');
  const next = (queued.data ?? [])[0] as { uploaded_by: string; backup_id: string } | undefined;
  if (!next) return null;
  const won = await db.from('backup_uploads').update({ status: 'opening', started_at: iso(Date.now()) })
    .eq('uploaded_by', next.uploaded_by).eq('backup_id', next.backup_id).eq('status', 'queued').select('id,backup_id,part,uploaded_by,org_ids,size_bytes');
  check(won, 'backup_uploads claim');
  return ((won.data ?? []) as DbUpload[]).map((r) => ({ id: r.id, backupId: r.backup_id, part: r.part, uploadedBy: r.uploaded_by, orgIds: r.org_ids, sizeBytes: Number(r.size_bytes) }));
}

async function settle(id: string, fields: Record<string, unknown>): Promise<void> {
  check(await service.from('backup_uploads').update(fields).eq('id', id).eq('status', 'opening'), 'backup_uploads settle');
}

async function deleteFile(id: string): Promise<void> {
  await ask(`delete ${id}`, `/api/backup-files/${id}`, { method: 'DELETE' }, (s) => s === 204 || s === 404).then((r) => r.body?.cancel(), (e: unknown) => {
    // Left for the week's end: the Worker deletes it when the row expires.
    console.error(`backup ${id}: the file was not deleted: ${e instanceof Error ? e.message : String(e)}`);
  });
}

/**
 * `failed`: parts the job could not finish (the server failed it); `unopened`: parts whose file
 * did not open (no key for it, damaged, cut short), which is the file's doing, not the job's.
 */
const n = { parts: 0, failed: 0, unopened: 0, requeued: 0, expired: 0, delivered: 0, already: 0, refused: 0, waiting: 0, filesStored: 0, filesAlready: 0, filesWaiting: 0, damaged: 0 };
let fatal: unknown;
/** The first group the server failed: its class, for the run. */
let firstFailure: string | undefined;
try {
  n.expired = await expireOld();
  // Rows a run left opening when it died: taken again, which delivers nothing twice.
  const stale = await service.from('backup_uploads').update({ status: 'queued', started_at: null }).eq('status', 'opening').lt('started_at', iso(Date.now() - STALE_MS)).select('id');
  check(stale, 'backup_uploads stale');
  n.requeued += (stale.data ?? []).length;
  for (let group = await claim(service); group !== null && !stopping && Date.now() - started < TAKE_UNTIL_MS; group = await claim(service)) {
    if (group.length === 0) continue;
    let outcomes: Awaited<ReturnType<typeof openUploads>>;
    try {
      outcomes = await openUploads(group, deps);
    } catch (e) {
      if (e instanceof Stopped || stopping) {
        // Stopped part way: back to the queue, for the next run to deliver again from the start.
        for (const u of group) await settle(u.id, { status: 'queued', started_at: null });
        n.requeued += group.length;
        break;
      }
      const code = errorClassOf(e);
      firstFailure ??= code;
      console.error(`backup ${group.map((u) => u.id).join(',')} failed: ${code}: ${e instanceof Error ? e.message : String(e)}`);
      for (const u of group) {
        await settle(u.id, { status: 'failed', error: 'server-error', finished_at: iso(Date.now()) });
        await deleteFile(u.id);
      }
      n.failed += group.length;
      continue;
    }
    for (const u of group) {
      const o = outcomes.get(u.id);
      if (!o || 'error' in o) {
        const code = o?.error ?? 'damaged';
        n.unopened += 1;
        console.log(`backup ${u.id}: ${code}`);
        await settle(u.id, { status: 'failed', error: code, finished_at: iso(Date.now()) });
      } else {
        const r = o.result;
        n.parts += 1;
        for (const a of r.byAuthor) {
          n.delivered += a.delivered;
          n.already += a.already;
          n.waiting += a.waiting;
          n.refused += Object.values(a.refused).reduce((s, k) => s + k, 0);
        }
        n.filesStored += r.files.stored;
        n.filesAlready += r.files.already;
        n.filesWaiting += r.files.waiting;
        n.damaged += r.damaged + r.files.damaged;
        console.log(`backup ${u.id}: ${r.byAuthor.length} authors, ${r.files.stored} files stored, ${r.files.waiting} waiting, ${r.damaged + r.files.damaged} damaged`);
        await settle(u.id, { status: 'done', result: r, error: null, finished_at: iso(Date.now()) });
      }
      await deleteFile(u.id);
    }
  }
} catch (e) {
  fatal = e;
}
// As the other container jobs: an error when the server failed every part it took, partial when some, `sigterm` when stopped.
await record({
  job: 'backup_open', startedAt: started, ms: Date.now() - started,
  outcome: fatal !== undefined ? 'error' : n.failed > 0 || stopping ? (n.parts > 0 ? 'partial' : 'error') : 'ok',
  n,
  ...(fatal !== undefined ? { errorClass: errorClassOf(fatal) } : firstFailure ? { errorClass: firstFailure } : stopping ? { errorClass: 'sigterm' } : {})
});
console.log(`backup open: ${n.parts} opened, ${n.failed} failed, ${n.expired} expired, ${Math.round((Date.now() - started) / 1000)} s`);
if (fatal !== undefined) {
  console.error(`failed: ${fatal instanceof Error ? fatal.message : String(fatal)}`);
  process.exit(1);
}
if (stopping) process.exit(75);
