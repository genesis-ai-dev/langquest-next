/**
 * The second copy of the recordings, as the job container runs it every six hours (docs/blobs.md, The second copy;
 * docs/server-jobs.md): copies what R2 holds and Backblaze does not, reads some files back, and records a
 * `second_copy` job run. The first copy of everything takes more than one run: each stops taking new files after
 * five hours and says how many are `left`. The log prints counts, never names.
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... API_URL=... SECOND_COPY_B2_KEY=... npx tsx server/secondCopy.ts
 * Run by hand it leaves no job run.
 */
import { workerBlobs } from '@langquest-next/sync/server';
import { b2SignIn, b2Store } from './b2';
import { errorClassOf, noJobRuns } from './jobRuns';
import { recordCrashes } from './jobCrash';
import { copyRecordings, countsOf, emptyReport, outcomeOf } from './secondCopyJob';

/** Before the job's time limit (apps/web/worker/jobsModel.ts) and before the next run is due. */
const COPY_FOR_MS = 5 * 3_600_000;

const url = process.env['SUPABASE_URL'];
const apiUrl = process.env['API_URL'];
const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
const b2Key = process.env['SECOND_COPY_B2_KEY'];
if (!url || !key || !apiUrl || !b2Key) {
  console.error('SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, API_URL and SECOND_COPY_B2_KEY are required');
  process.exit(1);
}
const started = Date.now();
const record = process.env['LANGQUEST_JOB'] === 'second-copy' ? recordCrashes('second_copy', url, key, started) : noJobRuns;

let stopping = false;
process.once('SIGTERM', () => {
  stopping = true;
  console.error('SIGTERM: finishing the files in hand');
});

const report = emptyReport();
let error: unknown;
try {
  await copyRecordings(workerBlobs(apiUrl, key), b2Store(await b2SignIn(b2Key)), {
    report, shouldStop: () => stopping, timeUp: () => Date.now() - started > COPY_FOR_MS, log: (line) => console.log(line)
  });
} catch (e) {
  error = e;
}
await record({
  job: 'second_copy', startedAt: started, ms: Date.now() - started, outcome: outcomeOf(report, error, stopping), n: countsOf(report),
  ...(error !== undefined ? { errorClass: errorClassOf(error) } : stopping ? { errorClass: 'sigterm' } : {})
});
console.log(`second copy: ${JSON.stringify(countsOf(report))}, ${Math.round((Date.now() - started) / 1000)} s`);
if (error !== undefined) {
  console.error(`failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
if (stopping) process.exit(75);
