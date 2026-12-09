import { CRASHED, CRASHED_RECORDED, errorClassOf, postJobRun, type JobName, type JobRun, type JobRunSink } from './jobRuns';

/**
 * The last word of a job in the job container (docs/server-jobs.md): an
 * error nobody caught (a throw before the job's own try, a promise nobody
 * awaited) used to end the process with exit 1 and no `diag.job_runs` row,
 * and the job runner, which writes a row only for a signal, took exit 1 for
 * a failure the job had recorded. Now the job's sink comes from here: once
 * the job has written its run, an uncaught error exits 1 as before; until
 * then it writes an `error` run with errorClassOf and exits
 * `CRASHED_RECORDED`, or `CRASHED` when the database did not take it, for
 * the job runner to write one (apps/web/worker/jobsModel.ts `deadRun`).
 */

export interface CrashDeps {
  /** process.on for the two events. */
  on(event: 'uncaughtException' | 'unhandledRejection', handler: (error: unknown) => void): void;
  exit(code: number): void;
  /** Writes a run; whether the database took it. Never throws. */
  post(run: JobRun): Promise<boolean>;
  log(error: unknown): void;
  now(): number;
}

const nodeDeps = (url: string, serviceKey: string): CrashDeps => ({
  on: (event, handler) => { process.on(event, handler); },
  exit: (code) => process.exit(code),
  post: (run) => postJobRun(url, serviceKey, run),
  // What Node printed before it had a handler: the stack, in the container's logs, never in the run.
  log: (error) => console.error('uncaught:', error),
  now: () => Date.now()
});

/** A container job's sink: its runs go to the database, and an error nobody caught still leaves one. */
export function recordCrashes(job: JobName, url: string, serviceKey: string, startedAt: number, deps: CrashDeps = nodeDeps(url, serviceKey)): JobRunSink {
  let written = false;
  let crashing = false;
  const crash = (error: unknown) => {
    deps.log(error);
    if (crashing) return;
    crashing = true;
    if (written) {
      deps.exit(1);
      return;
    }
    void deps.post({ job, startedAt, ms: deps.now() - startedAt, outcome: 'error', errorClass: errorClassOf(error) })
      .then((took) => deps.exit(took ? CRASHED_RECORDED : CRASHED), () => deps.exit(CRASHED));
  };
  deps.on('uncaughtException', crash);
  deps.on('unhandledRejection', crash);
  return async (run) => {
    written = true;
    await deps.post(run);
  };
}
