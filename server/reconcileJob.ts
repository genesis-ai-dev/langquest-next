/**
 * The nightly R2 reconciliation (ops dashboard plan 5.6): the reconciler of
 * `server/blobReconciler.ts` without `--verify` (no hashing of every
 * object), run by the job container, which records a `blob_reconcile` job
 * run: `objects` (files in R2), `missing` (files the server once confirmed
 * that R2 does not have, after the run's repairs: work that may be lost,
 * counted each night until the file is back), `restored` (files R2 had lost
 * that this run brought back from the second copy at Backblaze,
 * server/secondCopyJob.ts; not missing, and phones hear nothing), `marked`
 * (missing files Backblaze does not have either, which this run told phones
 * are gone, so a phone that has one keeps it and sends it again),
 * `not_asked` (missing files Backblaze gave no answer for: phones are told
 * nothing, and the next run asks again), `orphaned` (files in R2 the log did
 * not hold as stored; each is confirmed, as the reconciler always does),
 * `repaired` (files copied to the file type the log names, from one under
 * another type) and `unreadable` (copies that failed after their retries; the
 * next run tries again). The run is `partial` when anything is missing, or
 * when it stopped before the end.
 * The job runner starts it from the Worker's job tick (apps/web/worker/jobsModel.ts;
 * scripts/build-jobs.mjs bundles this file); it needs API_URL, the Worker that
 * lists R2. With SECOND_COPY_B2_KEY it asks Backblaze for a lost file; without
 * it (a developer's machine) there is no second copy, and phones are asked at
 * once. The log prints counts, never names.
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... API_URL=... npx tsx server/reconcileJob.ts
 * Run by hand it leaves no job run.
 */
import { createClient } from '@supabase/supabase-js';
import { reconcileBlobs, reconcilerDeps, workerBlobs, type ReconcileReport } from '@langquest-next/sync/server';
import { b2SignIn, b2Store } from './b2';
import { errorClassOf, noJobRuns } from './jobRuns';
import { recordCrashes } from './jobCrash';
import { askSecondCopy } from './secondCopyJob';

/**
 * After this no more lost files are brought back, and the run only counts: before the job's time limit of 120
 * minutes (apps/web/worker/jobsModel.ts), with room for the check itself, which took 7 to 11 minutes in December 2026.
 */
const BRING_BACK_FOR_MS = 90 * 60_000;

const url = process.env['SUPABASE_URL'] ?? 'http://127.0.0.1:54421';
const apiUrl = process.env['API_URL'];
const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
if (!key || !apiUrl) {
  console.error('SUPABASE_SERVICE_ROLE_KEY and API_URL are required');
  process.exit(1);
}
const started = Date.now();
// In the job container an error nobody caught still leaves a run (server/jobCrash.ts).
const record = process.env['LANGQUEST_JOB'] === 'blob-reconcile' ? recordCrashes('blob_reconcile', url, key, started) : noJobRuns;
const service = createClient(url, key, { auth: { persistSession: false } });
const files = workerBlobs(apiUrl, key);
const b2Key = process.env['SECOND_COPY_B2_KEY'];
const deps = reconcilerDeps(service, files);
if (b2Key) deps.bringBack = askSecondCopy(files, async () => b2Store(await b2SignIn(b2Key)), (line) => console.error(line));

let stopping = false;
process.once('SIGTERM', () => {
  stopping = true;
  console.error('SIGTERM: finishing the language and the files in hand');
});
// The reconciler counts as it goes (streams, objects, missing, confirmed), so a run cut short still reports what it saw.
const report: ReconcileReport = { streams: 0, objects: 0, missing: 0, confirmed: 0, verified: 0, invalidated: 0, unreadable: [], repaired: 0 };

let error: unknown;
try {
  await reconcileBlobs(deps, {
    verify: false, countMissing: true, shouldStop: () => stopping, timeUp: () => Date.now() - started > BRING_BACK_FOR_MS, report
  });
} catch (e) {
  error = e;
}
const counts = {
  streams: report.streams, objects: report.objects, missing: report.missing, restored: report.restored ?? 0, marked: report.marked ?? 0,
  not_asked: report.notAsked ?? 0, orphaned: report.confirmed, repaired: report.repaired ?? 0, unreadable: report.unreadable.length
};
const incomplete = stopping || error !== undefined;
await record({
  job: 'blob_reconcile', startedAt: started, ms: Date.now() - started,
  outcome: error !== undefined && counts.streams <= 1 ? 'error' : incomplete || counts.missing > 0 ? 'partial' : 'ok',
  n: counts,
  ...(error !== undefined ? { errorClass: errorClassOf(error) } : stopping ? { errorClass: 'sigterm' } : {})
});
console.log(`reconcile: ${counts.streams} streams, ${counts.objects} objects, ${counts.restored} brought back from Backblaze, ${counts.missing} missing (${counts.marked} told to phones, ${counts.not_asked} with no answer from Backblaze), ${counts.orphaned} orphaned, ${counts.repaired} repaired, ${counts.unreadable} unreadable, ${Math.round((Date.now() - started) / 1000)} s`);
if (error !== undefined) {
  console.error(`failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
if (stopping) process.exit(75);
