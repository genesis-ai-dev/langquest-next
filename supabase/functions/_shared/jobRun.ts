/**
 * A job run from an email Edge Function (docs/diagnostics.md, "The server"):
 * `invite_email`, `verification_email` and `password_reset_email`, one row
 * per email asked for, through `public.diag_job_ingest`. Content-free: an
 * outcome, counts, an error's class or code, the organization once the
 * database has said it is one, and the account it was for; never the
 * address, the code or a message. Pure, so the functions and the tests share
 * it.
 *
 * A function's answer used to end it before the write it fired and did not
 * await had gone, so a run could be lost. Now the write is handed to the
 * runtime (`EdgeRuntime.waitUntil`, which keeps the function alive for it
 * without holding up the answer) or, where there is none, awaited for at most
 * WAIT_MS; the write itself gives up after WRITE_MS. It never fails the email.
 */

export type EmailJob = 'invite_email' | 'verification_email' | 'password_reset_email';

export interface EmailRun {
  job: EmailJob;
  startedAt: number;
  outcome: 'ok' | 'partial' | 'error';
  n: Record<string, number>;
  /** emailFailureClass and the fixed codes here: never a message. */
  errorClass?: string | null;
  /** Only an organization the database has answered for, never one a caller typed. */
  orgId?: string | null;
  profileId?: string | null;
}

/** Just what is used of supabase-js: `rpc`, whose builder can be given an abort signal. */
export interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<unknown> & { abortSignal?(signal: AbortSignal): PromiseLike<unknown> };
}

export const WRITE_MS = 3000;
export const WAIT_MS = 2000;

/** Writes the run; resolves once it is handed to the runtime or written, never later than WAIT_MS, and never rejects. */
export function recordEmailRun(service: RpcClient, run: EmailRun, now: number = Date.now(), host: unknown = globalThis): Promise<void> {
  const call = service.rpc('diag_job_ingest', {
    p_job: run.job, p_started_at: new Date(run.startedAt).toISOString(), p_ms: Math.max(0, now - run.startedAt),
    p_outcome: run.outcome, p_n: run.n, p_error_class: run.errorClass ?? null, p_org: run.orgId ?? null,
    ...(run.profileId ? { p_profile: run.profileId } : {})
  });
  const bounded = typeof call.abortSignal === 'function' ? call.abortSignal(AbortSignal.timeout(WRITE_MS)) : call;
  const write = Promise.resolve(bounded).then(() => undefined, () => undefined);
  const runtime = (host as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (typeof runtime?.waitUntil === 'function') {
    try {
      runtime.waitUntil(write);
      return Promise.resolve();
    } catch {
      // A runtime that refuses it: wait for the write instead.
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<void>((resolve) => { timer = setTimeout(resolve, WAIT_MS); });
  return Promise.race([write, waited]).finally(() => clearTimeout(timer));
}

/** SQLSTATE, PostgREST's own, or the email service's `E_…`. */
const CODE = /^[0-9A-Z]{5}$|^PGRST\d{3}$|^E_[A-Z_]{1,60}$/;

/**
 * What a failure is called in an email run: `unreached` when the email
 * service or v2 never answered (a time limit, a lost connection), `<where>:<code>`
 * for a database call that failed (`password_reset_begin:57014`), else
 * `<where>:<class name>`. Never the message.
 */
export function emailFailureClass(where: string, error: unknown): string {
  const e = (error && typeof error === 'object' ? error : {}) as { name?: unknown; code?: unknown };
  const name = typeof e.name === 'string' ? e.name : '';
  if (name === 'TimeoutError' || name === 'AbortError' || (error instanceof TypeError && where === 'relay')) return 'unreached';
  const code = typeof e.code === 'string' && CODE.test(e.code) ? e.code : null;
  return `${where}:${code ?? (/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(name) ? name : 'unknown')}`.slice(0, 80);
}

/**
 * What the email service answered instead of sending: its code for
 * refusesRecipient, and the run's class, that code or the status (`http502`).
 */
export async function relayRefusal(response: Response): Promise<{ code: string | null; errorClass: string }> {
  const code = await response.json().then((b: { code?: unknown }) => (typeof b?.code === 'string' ? b.code : null), () => null);
  return { code, errorClass: code ?? `http${response.status}` };
}
