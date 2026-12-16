/**
 * A job run from an email Edge Function (docs/diagnostics.md, "The server"):
 * `invite_email`, `verification_email` and `password_reset_email`, one row
 * per email asked for, through `public.diag_job_ingest`. Content-free: an
 * outcome, counts, an error's class or code, the organization once the
 * database has said it is one, and the account it was for; never the
 * address, the code or a message.
 *
 * The write and what a failure is called are server/jobRuns.ts's, which
 * `npm run build:edge` bundles into ./server/jobRuns.js
 * (docs/decisions/2026-12-10-edge-functions-take-server-code-by-bundling.md);
 * only handing the write to the runtime is the Edge's own, here.
 *
 * A function's answer used to end it before the write it fired and did not
 * await had gone, so a run could be lost. Now the write is handed to the
 * runtime (`EdgeRuntime.waitUntil`, which keeps the function alive for it
 * without holding up the answer) or, where there is none, awaited for at most
 * WAIT_MS; the write itself gives up after three seconds (`postJobRun`). It
 * never fails the email.
 */
import { postJobRun, type JobName, type JobRun } from './server/jobRuns.js';

export { emailFailureClass, relayRefusal } from './server/jobRuns.js';

export type EmailJob = Extract<JobName, 'invite_email' | 'verification_email' | 'password_reset_email'>;

/** A run as an email function knows it: how long it took is measured when it is written. */
export type EmailRun = Omit<JobRun, 'job' | 'ms' | 'streamId'> & { job: EmailJob };

/** Where the run goes and when it is: the function's own project and now, unless a test says otherwise. */
export interface EmailRunDeps {
  now?: number;
  /** What holds `EdgeRuntime`: globalThis in a function. */
  host?: unknown;
  url?: string;
  serviceKey?: string;
  fetcher?: typeof fetch;
}

export const WAIT_MS = 2000;

/** Writes the run; resolves once it is handed to the runtime or written, never later than WAIT_MS, and never rejects. */
export function recordEmailRun(run: EmailRun, deps: EmailRunDeps = {}): Promise<void> {
  const env = (globalThis as { Deno?: { env: { get(name: string): string | undefined } } }).Deno?.env;
  const url = deps.url ?? env?.get('SUPABASE_URL');
  const serviceKey = deps.serviceKey ?? env?.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return Promise.resolve();
  const now = deps.now ?? Date.now();
  const write = postJobRun(url, serviceKey, { ...run, ms: now - run.startedAt }, deps.fetcher).then(() => undefined);
  const runtime = ((deps.host ?? globalThis) as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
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
