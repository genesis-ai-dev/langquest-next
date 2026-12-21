/**
 * The copy of every Linear issue of the LangQuest Next team into the database
 * (docs/issues-plan.md step 1, migration 20261221233000_issues_copy.sql):
 * server/issuesCopyModel.ts run by the job container every half hour, at :25
 * and :55 UTC (apps/web/worker/jobsModel.ts; scripts/build-jobs.mjs bundles
 * this file). It reads the issues and comments Linear changed since the last
 * whole run, and the files on uploads.linear.app they name, with the Linear
 * key the app's Worker hands it (LINEAR_API_KEY), and records an
 * `issues_copy` job run: `issues`, `comments`, `files` and the rest, `partial`
 * when a file failed or the run stopped early. The log prints counts, never
 * what an issue says.
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... LINEAR_API_KEY=... npx tsx server/issuesCopy.ts
 * Run by hand it leaves no job run.
 */
import { createClient } from '@supabase/supabase-js';
import { linearGql } from '../scripts/linear-client.mjs';
import { recordCrashes } from './jobCrash';
import { errorClassOf, noJobRuns } from './jobRuns';
import { copyLinear, freshReport, linearFiles, reportNumbers, type CommentRow, type FileGot, type IssueRow } from './issuesCopyModel';

const url = process.env['SUPABASE_URL'] ?? 'http://127.0.0.1:54421';
const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
const linear = process.env['LINEAR_API_KEY'];
if (!key || !linear) {
  console.error('SUPABASE_SERVICE_ROLE_KEY and LINEAR_API_KEY are required');
  process.exit(1);
}
const started = Date.now();
// In the job container an error nobody caught still leaves a run (server/jobCrash.ts).
const record = process.env['LANGQUEST_JOB'] === 'issues-copy' ? recordCrashes('issues_copy', url, key, started) : noJobRuns;
const service = createClient(url, key, { auth: { persistSession: false } });

let stopping = false;
process.once('SIGTERM', () => {
  stopping = true;
  console.error('SIGTERM: finishing the page in hand');
});
const report = freshReport();

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await service.rpc(name, args);
  if (error) throw Object.assign(new Error(`${name}: ${error.message}`), { code: error.code });
  return data as T;
}

const plainFetch = (input: string, init?: RequestInit) => fetch(input, init);
const gql = linearGql(linear, plainFetch);

let error: unknown;
try {
  await copyLinear({
    gql,
    file: linearFiles(plainFetch, linear),
    db: {
      since: () => rpc<string | null>('ops_issue_copy_since', {}),
      issues: (rows: IssueRow[]) => rpc<number>('ops_issues_copy', { p_issues: rows }),
      comments: (rows: CommentRow[]) => rpc<number>('ops_issue_comments_copy', { p_comments: rows }),
      filesWanted: (limit) => rpc<string[]>('ops_issue_files_wanted', { p_limit: limit }),
      putFile: (path, got: FileGot) => rpc<void>('ops_issue_file_put', {
        p_path: path, p_result: got.result, p_type: got.result === 'gone' ? null : got.type,
        p_size: got.result === 'too_big' ? got.size : null,
        p_bytes: got.result === 'kept' ? Buffer.from(got.bytes).toString('base64') : null
      }),
      done: (since, n) => rpc<void>('ops_issue_copy_done', { p_since: since, p_n: n })
    },
    stopping: () => stopping,
    now: () => Date.now()
  }, report);
} catch (e) {
  error = e;
}
const errorClass = error !== undefined ? errorClassOf(error) : report.firstError ?? (stopping ? 'sigterm' : null);
await record({
  job: 'issues_copy', startedAt: started, ms: Date.now() - started,
  outcome: error !== undefined && report.issues + report.comments + report.files === 0 ? 'error'
    : error !== undefined || stopping || report.filesFailed > 0 ? 'partial' : 'ok',
  n: reportNumbers(report),
  ...(errorClass ? { errorClass } : {})
});
console.log(`issues copy: ${report.issues} issues, ${report.comments} comments (${report.commentsWaiting} wait), ${report.files} files `
  + `(${report.filesTooBig} too big, ${report.filesGone} gone, ${report.filesFailed} failed), ${report.calls} Linear calls, `
  + `${report.whole ? 'whole' : 'not whole'}, ${Math.round((Date.now() - started) / 1000)} s`);
if (error !== undefined) {
  console.error(`failed: ${errorClass}`);
  process.exit(1);
}
if (stopping) process.exit(75);
