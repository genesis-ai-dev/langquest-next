/**
 * Job runs for field diagnostics (docs/diagnostics.md, migration
 * 20261016010000_diag_jobs.sql): one content-free row per run of a server
 * job, so support can see from `diag.jobs()` whether pushes go out, the
 * projection passes run and the import keeps up, without the Edge, Worker
 * or GitHub logs that keep a few days and that diag_reader cannot read.
 *
 * Plain fetch to PostgREST, no supabase-js, so every runtime that runs a job
 * can use it: Node (the job container), Deno (the Edge Functions, which take
 * it bundled by `npm run build:edge`: push delivery's bundle, and
 * supabase/functions/_shared/server/jobRuns.js, which the email functions'
 * _shared/jobRun.ts wraps) and both Cloudflare Workers. A run is written
 * with the service role.
 *
 * Writing a run never fails or holds up the job: it gives up after a few
 * seconds and swallows every error. A run lost that way is a gap in the
 * record, never a failed pass.
 */

/** The jobs `diag.job_schedule` knows; the database refuses any other. */
export type JobName =
  | 'projection' | 'push_delivery' | 'v2_import' | 'job_starts'
  | 'webhook_dispatch' | 'invite_email' | 'verification_email' | 'password_reset_email' | 'worker_requests' | 'worker_cron'
  | 'fold_canary' | 'blob_reconcile' | 'account_delete' | 'tutorial_publish' | 'tutorial_intake' | 'tutorial_comments' | 'tutorial_review'
  | 'user_issue_watch' | 'user_issue_look' | 'snapshot_purge' | 'org_export' | 'backup_open' | 'issues_copy' | 'second_copy' | 'github_pulls' | 'agent_starts' | 'github_compare';

export interface JobRun {
  job: JobName;
  /** Milliseconds since 1970. */
  startedAt: number;
  ms: number;
  /** `partial`: the run did some of its work (one language of several failed, some pushes did). */
  outcome: 'ok' | 'partial' | 'error';
  /** Numbers only, keys that read as code; the database drops anything else. */
  n?: Record<string, number>;
  /** errorClassOf(e): a class name, an SQLSTATE or a fixed code, never a message. */
  errorClass?: string | null;
  orgId?: string | null;
  streamId?: string | null;
  /** The account the run was for (an email function's caller); sent only when there is one. */
  profileId?: string | null;
}

export type JobRunSink = (run: JobRun) => Promise<void>;

/**
 * Exit codes of a container job that died of an error nobody caught
 * (server/jobCrash.ts), which the job runner reads (apps/web/worker/jobsModel.ts
 * `deadRun`): `CRASHED_RECORDED` when its last word, an `error` run, reached
 * the database; `CRASHED` when it did not, so the job runner writes one.
 * Beside 0, 1 (a failure the job recorded), the import's 2 and 75
 * (`STOPPED_EARLY`), every other code under 128 is one no job means.
 */
export const CRASHED_RECORDED = 70;
export const CRASHED = 71;

const WRITE_TIMEOUT_MS = 3000;
/** diag_job_ingest's `p_ms` is a Postgres integer: past this the whole row is refused, so a wrong duration is capped instead. */
const MAX_MS = 2_147_483_647;

/** Does nothing: where a job has no database to write to (a test, an environment without the key). */
export const noJobRuns: JobRunSink = async () => {};

/**
 * Writes runs through `public.diag_job_ingest`. Without a URL or key it does
 * nothing, so a Worker deployed before its key is set still runs.
 */
export function jobRunSink(url: string | undefined, serviceKey: string | undefined, fetcher: typeof fetch = fetch): JobRunSink {
  if (!url || !serviceKey) return noJobRuns;
  return async (run) => {
    await postJobRun(url, serviceKey, run, fetcher);
  };
}

/**
 * Writes one run and says whether the database took it: what a job that is
 * about to exit needs to know (server/jobCrash.ts), so the job runner can
 * write the run itself when this one was lost. Never throws.
 */
export async function postJobRun(url: string, serviceKey: string, run: JobRun, fetcher: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await fetcher(`${url.replace(/\/+$/, '')}/rest/v1/rpc/diag_job_ingest`, {
      method: 'POST',
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      headers: { 'content-type': 'application/json', apikey: serviceKey, authorization: `Bearer ${serviceKey}` },
      body: JSON.stringify({
        p_job: run.job,
        p_started_at: new Date(run.startedAt).toISOString(),
        p_ms: Math.min(MAX_MS, Math.max(0, Math.round(run.ms))),
        p_outcome: run.outcome,
        p_n: numbersOnly(run.n ?? {}),
        p_error_class: run.errorClass ?? null,
        p_org: run.orgId ?? null,
        p_stream: run.streamId ?? null,
        ...(run.profileId ? { p_profile: run.profileId } : {})
      })
    });
    await response.body?.cancel().catch(() => undefined);
    return response.ok;
  } catch {
    // A diagnostics write is never the job's failure.
    return false;
  }
}

function numbersOnly(n: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(n)) if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v);
  return out;
}

/**
 * What a job run may say about an error: what it was doing (`op` on a
 * DbError, a code-shaped name set on purpose such as `tutorial_file_503`, or
 * `put_snapshot` from "put_snapshot org/lang: …"), else its class name; then
 * its SQLSTATE or code (its own or its cause's: Node's `fetch failed` holds
 * `ECONNRESET` or `UND_ERR_…` there), else its HTTP status (`status`,
 * `statusCode`, or "(503)" in our own "list x (503): …"). The message itself
 * is never kept: it can quote a payload or a name.
 */
export function errorClassOf(error: unknown): string {
  if (!error || typeof error !== 'object') return 'unknown';
  const e = error as { name?: unknown; op?: unknown; message?: unknown; cause?: unknown; streamId?: unknown; status?: unknown; statusCode?: unknown };
  // A wrapper that names the language it stopped at says nothing itself.
  if (typeof e.streamId === 'string' && e.cause) return errorClassOf(e.cause);
  const message = typeof e.message === 'string' ? e.message : '';
  const name = typeof e.name === 'string' && e.name ? e.name : 'Error';
  const op = typeof e.op === 'string' ? e.op
    : CODE_NAME.test(name) ? name
    : message === 'fetch failed' ? 'fetch_failed'
    : (/^([a-z]+_[a-z0-9_]+)\b/.exec(message)?.[1] ?? null);
  const code = codeOf(error);
  const status = code ? null : httpStatusOf(e, message);
  const parts = [op ?? name, code ?? (status ? `http${status}` : null)].filter((p): p is string => !!p);
  return parts.join(':').replace(/[^A-Za-z0-9_.:#/-]/g, '_').slice(0, 80) || 'unknown';
}

/**
 * What a failure is called in an email function's run: `unreached` when the
 * email service or v2 never answered (a time limit, a lost connection),
 * `<where>:<code>` for a database call that failed
 * (`password_reset_begin:57014`), else `<where>:<class name>`. Never the
 * message.
 */
export function emailFailureClass(where: string, error: unknown): string {
  const e = (error && typeof error === 'object' ? error : {}) as { name?: unknown; code?: unknown };
  const name = typeof e.name === 'string' ? e.name : '';
  if (name === 'TimeoutError' || name === 'AbortError' || (error instanceof TypeError && where === 'relay')) return 'unreached';
  const code = typeof e.code === 'string' && CODE.test(e.code) ? e.code : null;
  return `${where}:${code ?? (/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(name) ? name : 'unknown')}`.slice(0, 80);
}

/**
 * What the email service answered instead of sending: its code (which the
 * function checks against the refusals it tells the person about) and the
 * run's class, that code or the status (`http502`).
 */
export async function relayRefusal(response: Response): Promise<{ code: string | null; errorClass: string }> {
  const code = await response.json().then((b) => {
    const given = (b as { code?: unknown } | null)?.code;
    return typeof given === 'string' ? given : null;
  }, () => null);
  return { code, errorClass: code ?? `http${response.status}` };
}

/** A name that reads as a code (`tutorial_file_503`, `made_23505`), not a class (`TypeError`, `DbError`). */
const CODE_NAME = /^[a-z][a-z0-9]*_[a-z0-9_]+$/;
/** SQLSTATE, PostgREST, the email service's `E_…`, Node's `ECONNRESET`, `ERR_…` and undici's `UND_ERR_…`. */
const CODE = /^[0-9A-Z]{5}$|^PGRST\d{3}$|^E_[A-Z_]{1,60}$|^E[A-Z][A-Z_]{1,30}$|^ERR_[A-Z0-9_]{1,60}$|^UND_ERR_[A-Z_]{1,40}$/;

/** The error's code, or its cause's (a few deep): a failed fetch in Node holds the socket's code only on its cause. */
function codeOf(error: unknown, depth = 0): string | null {
  if (!error || typeof error !== 'object' || depth > 3) return null;
  const e = error as { code?: unknown; cause?: unknown };
  if (typeof e.code === 'string' && CODE.test(e.code)) return e.code;
  return codeOf(e.cause, depth + 1);
}

/** An HTTP status from 400 to 599 the error carries, or that our own messages put in brackets. */
function httpStatusOf(e: { status?: unknown; statusCode?: unknown }, message: string): number | null {
  const own = typeof e.status === 'number' ? e.status : typeof e.statusCode === 'number' ? e.statusCode : null;
  const status = own ?? Number(/\((\d{3})\)/.exec(message)?.[1] ?? NaN);
  return Number.isInteger(status) && status >= 400 && status <= 599 ? status : null;
}

/** `2xx` … `5xx`: what a status says without the status itself. */
export function statusClass(status: number): '2xx' | '3xx' | '4xx' | '5xx' {
  if (status >= 500) return '5xx';
  if (status >= 400) return '4xx';
  if (status >= 300) return '3xx';
  return '2xx';
}
