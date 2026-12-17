import { REPOSITORY } from '../../../server/tutorialFeedback';
import type { OwnTimings } from './bible';
import { serviceClient, type Env } from './env';
import type { GithubRun, OidcRule } from './githubOidc';

/**
 * The door the batch run of verse timings uses (.github/workflows/timings.yml,
 * docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md),
 * onto the timing job queue (docs/reference-material.md, "Timing jobs"):
 *
 *   GET  /api/timing-jobs                       how far the batch is
 *   POST /api/timing-jobs?plan=1     { jobs }   new batch jobs (timing_jobs_add_batch)
 *   POST /api/timing-jobs?claim=1    { worker } the next job, with the chapters it saved, or null
 *   POST /api/timing-jobs?progress=1 { job, done, total, note }
 *   POST /api/timing-jobs?save=1     { job, results }  timing@1 documents as they are made
 *   POST /api/timing-jobs?finish=1   { job, error }    the job ends (its chapters are saved already)
 *   POST /api/timing-jobs?release=1  { job }    a run near its time limit lets go of its job
 *
 * Only that workflow, run from main, gets in, with the OpenID Connect token
 * GitHub gives the job (githubOidc.ts), as the other doors of GitHub Actions
 * do (mergeChecks.ts). GitHub holds no key to production; the aligner holds
 * only the Bible Brain key.
 */
export const TIMING_JOBS_PATH = '/api/timing-jobs';
export const TIMING_JOBS_RULE: OidcRule = {
  audience: 'https://next.langquest.org/api/timing-jobs',
  workflowRef: `${REPOSITORY}/.github/workflows/timings.yml@refs/heads/main`
};
/** A book of 150 chapters at about 3 KB each fits; a plan of 1,500 jobs too. */
const MAX_BYTES = 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface TimingJobsDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  rpc(name: string, args?: Record<string, unknown>): Promise<unknown>;
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

class Refused extends Error {}

function jobOf(body: Record<string, unknown>): string {
  const job = body['job'];
  if (typeof job !== 'string' || !UUID.test(job)) throw new Refused('job: the id the claim gave');
  return job;
}

function arrayOf(body: Record<string, unknown>, key: string, max: number): unknown[] {
  const v = body[key];
  if (!Array.isArray(v) || v.length > max) throw new Refused(`${key}: an array of at most ${max}`);
  return v;
}

/** What one action asks of the database, or why it is refused. */
export function callFor(action: string, body: Record<string, unknown>, run: GithubRun): { name: string; args: Record<string, unknown> } {
  switch (action) {
    case 'plan': return { name: 'timing_jobs_add_batch', args: { p: arrayOf(body, 'jobs', 3000) } };
    case 'claim': {
      const worker = typeof body['worker'] === 'string' ? body['worker'].slice(0, 40) : 'runner';
      return { name: 'timing_job_claim', args: { p_worker: `github ${run.runId}/${run.runAttempt} ${worker}` } };
    }
    case 'progress': {
      const done = Number(body['done']);
      const total = Number(body['total']);
      if (!Number.isInteger(done) || !Number.isInteger(total) || done < 0 || total < 0) throw new Refused('done and total: whole numbers');
      return { name: 'timing_job_progress', args: { p_job: jobOf(body), p_done: done, p_total: total, p_note: String(body['note'] ?? '').slice(0, 500) } };
    }
    case 'save': return { name: 'timing_job_save', args: { p_job: jobOf(body), p_results: arrayOf(body, 'results', 200) } };
    case 'finish': {
      const error = body['error'] == null ? null : String(body['error']).slice(0, 2000);
      return { name: 'timing_job_finish', args: { p_job: jobOf(body), p_results: [], p_error: error } };
    }
    case 'release': return { name: 'timing_job_release', args: { p_job: jobOf(body) } };
    default: throw new Refused('POST with ?plan=1, ?claim=1, ?progress=1, ?save=1, ?finish=1 or ?release=1');
  }
}

export async function handleTimingJobs(request: Request, deps: TimingJobsDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return json(405, { error: 'Only GET and POST are supported.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const run = token ? await deps.verify(token, TIMING_JOBS_RULE).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${TIMING_JOBS_RULE.workflowRef} gets in, with its GitHub OIDC token.` });
  if (request.method === 'GET') return json(200, await deps.rpc('timing_batch_status'));
  const params = new URL(request.url).searchParams;
  const action = ['plan', 'claim', 'progress', 'save', 'finish', 'release'].find((a) => params.get(a) === '1') ?? '';
  const length = Number(request.headers.get('content-length') ?? NaN);
  const tooBig = `What a run sends is at most ${MAX_BYTES / 1024} KB.`;
  if (Number.isFinite(length) && length > MAX_BYTES) return json(413, { error: tooBig });
  const text = await request.text();
  if (text.length > MAX_BYTES) return json(413, { error: tooBig });
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    return json(400, { error: 'not JSON' });
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return json(400, { error: 'an object' });
  try {
    const call = callFor(action, body as Record<string, unknown>, run);
    return json(200, { [action]: (await deps.rpc(call.name, call.args)) ?? null });
  } catch (e) {
    if (e instanceof Refused) return json(400, { error: e.message });
    // The database's own refusals (a bad document, a job not open) are the run's to read.
    if (e instanceof Error && /22023|must be|no open job|not a Bible Brain id/.test(e.message)) return json(400, { error: e.message.slice(0, 300) });
    throw e;
  }
}

/** The door's database calls with the service role (index.ts). */
export function timingJobsDeps(env: Env, verify: TimingJobsDeps['verify']): TimingJobsDeps {
  return {
    verify,
    rpc: async (name, args) => {
      const { data, error } = await serviceClient(env).rpc(name, args);
      if (error) throw new Error(`${name}: ${error.code ?? ''} ${error.message}`);
      return data;
    }
  };
}

/** Our timings for the Bible routes (bible.ts `ownTimings`), read with the service role. */
export function ownTimingsOf(env: Env): OwnTimings {
  return {
    chapter: async (fileset, book, chapter) => {
      const { data, error } = await serviceClient(env).rpc('bible_brain_timing', { p_fileset: fileset, p_book: book, p_chapter: chapter });
      if (error) throw new Error(`bible_brain_timing: ${error.message}`);
      return (data ?? null) as Awaited<ReturnType<OwnTimings['chapter']>>;
    },
    filesets: async () => {
      const { data, error } = await serviceClient(env).rpc('bible_brain_timed_filesets');
      if (error) throw new Error(`bible_brain_timed_filesets: ${error.message}`);
      return Array.isArray(data) ? data.filter((x): x is string => typeof x === 'string') : [];
    }
  };
}
