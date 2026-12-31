import { CRASHED, CRASHED_RECORDED, errorClassOf, type JobName, type JobRun } from '../../../server/jobRuns';

/**
 * What the job runner knows without the platform (jobs.ts holds the
 * Durable Object): which jobs the image runs, how long each may take, when
 * a tick starts them, and what a stop leaves behind. Pure, so tests drive it
 * without Cloudflare.
 */

/** A job the image runs (decisions.md 141). */
interface JobSpec {
  /** Its name in `diag.job_schedule`. */
  job: JobName;
  /** The command: its bundle (scripts/build-jobs.mjs) and arguments. */
  entrypoint: readonly string[];
  /**
   * How long a run may take: the container's lifetime once its object goes
   * idle, and the alarm that stops a run still going. At most six hours,
   * the platform's limit.
   */
  timeLimitMs: number;
}

export const JOBS = {
  // The projection pass, every language (decisions.md 68, 141). The workflow gave it 30 minutes.
  projection: { job: 'projection', entrypoint: ['node', 'projections.mjs'], timeLimitMs: 45 * 60_000 },
  // LangQuest v2 → Next (decisions.md 94, 141); `--all` reads every confirmed project whole. The workflow gave it 340 minutes.
  'v2-import': { job: 'v2_import', entrypoint: ['node', 'v2.mjs', 'sync'], timeLimitMs: 340 * 60_000 },
  // Three languages folded afresh and compared with their stored snapshot and lines (server/foldCanary.ts, ops dashboard plan 5.4).
  'fold-canary': { job: 'fold_canary', entrypoint: ['node', 'canary.mjs'], timeLimitMs: 60 * 60_000 },
  // The R2 reconciliation without hashing every object (server/reconcileJob.ts, plan 5.6).
  'blob-reconcile': { job: 'blob_reconcile', entrypoint: ['node', 'reconcile.mjs'], timeLimitMs: 120 * 60_000 },
  // The tutorial videos the ops dashboard's Publish chose, put up on YouTube (server/tutorialPublish.ts, decisions.md 180):
  // until YouTube refuses for the day, about 5 seconds a video (December 2026). The 1,500 a day we asked Google for take
  // about two hours; a run stopped at the limit leaves the rest for the next.
  'tutorial-publish': { job: 'tutorial_publish', entrypoint: ['node', 'publish.mjs'], timeLimitMs: 240 * 60_000 },
  // The films the nightly filming made on GitHub, brought into R2 and listed for Publish (server/tutorialIntake.ts):
  // most nights a few, the first full set about 705 of about 10 MB, each a download and an upload.
  'tutorial-intake': { job: 'tutorial_intake', entrypoint: ['node', 'intake.mjs'], timeLimitMs: 120 * 60_000 },
  // The comments on the tutorial videos, kept for Claude's nightly look (server/tutorialComments.ts, decisions.md 186):
  // a day's comments, a page of 100 a call (1 of YouTube's units), and at most 20 new issues.
  'tutorial-comments': { job: 'tutorial_comments', entrypoint: ['node', 'comments.mjs'], timeLimitMs: 60 * 60_000 },
  // The organization export (server/orgExport.ts, decisions.md 206): started when an admin asks, builds one zip a request.
  'org-export': { job: 'org_export', entrypoint: ['node', 'orgexport.mjs'], timeLimitMs: 240 * 60_000 },
  // Backups uploaded through the web app (server/backupOpen.ts, docs/backup-files-plan.md 6.2): started when an
  // upload is complete, opens each with the server's backup key and delivers its work. A part is at most about 2 GB.
  'backup-open': { job: 'backup_open', entrypoint: ['node', 'backupopen.mjs'], timeLimitMs: 120 * 60_000 },
  // The second copy of the recordings, at Backblaze (server/secondCopy.ts, docs/blobs.md). It stops taking new files
  // after five hours by itself; the limit is under the six hours between two runs.
  'second-copy': { job: 'second_copy', entrypoint: ['node', 'secondcopy.mjs'], timeLimitMs: 340 * 60_000 }
} as const satisfies Record<string, JobSpec>;

export type JobKey = keyof typeof JOBS;

/**
 * The job a run's end starts (decisions.md 192): the films an intake took in
 * go up at once, not at the next scheduled time.
 */
export const AFTER: Partial<Record<JobKey, JobKey>> = { 'tutorial-intake': 'tutorial-publish' };

export const isJobKey = (name: string | undefined): name is JobKey => !!name && Object.hasOwn(JOBS, name);

/** The Worker's cron that starts jobs (wrangler.jsonc triggers): every five minutes. */
export const JOB_TICK = '*/5 * * * *';

/**
 * What a job tick at `scheduledTime` starts: the pass every tick; the v2
 * import every 15 minutes, and at 03:15 UTC a whole read of every project
 * (the workflow's 03:17, on the nearest tick); the fold canary at 04:05 UTC
 * and the R2 reconciliation at 04:35, after the import's whole read and
 * apart from each other so a night never runs three heavy jobs at once. The
 * tutorial jobs (decision 192): the filming starts the intake itself when its
 * films are in (tutorialFilmed.ts), and the publish follows each intake
 * (AFTER). One more intake at five past midnight in California, when
 * YouTube's day of uploads and units begins, takes in what the filming could
 * not say, and the publish after it puts up what the day before had no room
 * for. The day's comments on the videos are read first, at midnight in
 * California, before that intake: the uploads that follow use up YouTube's
 * day of units, and a reading at 23:50 UTC found none left on 4 to 9
 * November 2026 (186, amended 2026-11-13). The copy of the Linear issues runs
 * each half hour at :25 and :55, apart from the import's quarter hours
 * (docs/issues-plan.md). The second copy of the recordings runs every six hours, at 05:20, 11:20, 17:20 and 23:20
 * UTC, after the night's reconciliation: a new recording waits at most about six hours for it.
 */
export function jobsDue(scheduledTime: number): { key: JobKey; all?: true }[] {
  const t = new Date(scheduledTime);
  const minute = t.getUTCMinutes();
  const due: { key: JobKey; all?: true }[] = [{ key: 'projection' }];
  if (minute % 15 === 0) due.push(t.getUTCHours() === 3 && minute === 15 ? { key: 'v2-import', all: true } : { key: 'v2-import' });
  if (t.getUTCHours() === 4 && minute === 5) due.push({ key: 'fold-canary' });
  if (t.getUTCHours() === 4 && minute === 35) due.push({ key: 'blob-reconcile' });
  if (t.getUTCHours() % 6 === 5 && minute === 20) due.push({ key: 'second-copy' });
  if (pacificHour(t) === 0 && minute === 0) due.push({ key: 'tutorial-comments' });
  if (pacificHour(t) === 0 && minute === 5) due.push({ key: 'tutorial-intake' });
  return due;
}

/** The hour in California, where YouTube's day begins; its minutes are UTC's. */
const PACIFIC = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' });
const pacificHour = (t: Date) => Number(PACIFIC.formatToParts(t).find((p) => p.type === 'hour')!.value);

/**
 * The command for a run of the v2 import: `--all` when a whole read is
 * owed, which waits for the run under way rather than being dropped.
 */
export function entrypointFor(key: JobKey, all: boolean): string[] {
  return key === 'v2-import' && all ? [...JOBS[key].entrypoint, '--all'] : [...JOBS[key].entrypoint];
}

/**
 * Node's heap limit in a job's container, MB: room under the instance's 4 GiB
 * (standard-1, wrangler.jsonc) for what Node keeps outside the heap, so a
 * language too big fails its own fold instead of the container being killed.
 */
export const HEAP_LIMIT_MB = 3072;

/** What the object remembers about the run under way: when it started, and whether it carries the import's whole read. */
export interface RunMark { startedAt: number; all?: true }

/**
 * The exit code of a run that stopped early on SIGTERM after recording its
 * own row (server/projections.ts, server/v2.ts): it finished the language or
 * project in hand and left the rest for the next run. Under 128, so the
 * object writes no row of its own.
 */
export const STOPPED_EARLY = 75;

/**
 * Is the import's whole read still owed after this run? Yes when the run
 * carried it and stopped before finishing: early on SIGTERM, killed, or
 * stopped without a code. A run that finished, or failed on its own (exit
 * 1, or 2 for refused events), does not owe it again: the next night's does.
 */
export function stillOwesWholeRead(mark: RunMark | undefined, exit: Exit): boolean {
  return !!mark?.all && (exit === null || exit === STOPPED_EARLY || exit >= 128);
}

/**
 * Does a run that ended so go on five minutes later, not at its next scheduled time, up to six hours on? The second
 * copy, stopped by the platform's SIGTERM: a copy of everything takes hours, longer than Cloudflare leaves a container
 * alone. That end is a drained exit, or no code at all when the object was made again meanwhile and only found the
 * container stopped: so the first copy ended on 2026-12-29 at 08:22 UTC, after 966,461 files, and it waited three
 * hours. A run that was killed or failed waits for its time, as it could do so again every five minutes.
 */
export const goesOnSoon = (key: JobKey, exit: Exit): boolean => key === 'second-copy' && (exit === STOPPED_EARLY || exit === null);

/**
 * How often the object wakes while a run lasts. A Durable Object is held
 * only about 70 seconds after a call (production showed the tick's call
 * ending at 73 s), and the platform stops a container soon after its object
 * goes idle, so a run longer than that was cut off and its end went unseen.
 * An alarm every minute keeps the object coming back: it renews the
 * container's keep-alive, stops a run past its limit, and records a run that
 * has ended.
 */
export const HEARTBEAT_MS = 60_000;

/** What a heartbeat does for the run under way. */
type Beat =
  | { do: 'none' }
  | { do: 'record' }
  | { do: 'renew'; keepAliveMs: number; next: number }
  | { do: 'stop'; next: number };

/**
 * A heartbeat's decision: nothing when no run is marked; record a run whose
 * container has stopped; send SIGTERM to one past its time limit (and come
 * back to record it); otherwise renew the keep-alive for the time it has left
 * (never less than two beats) and come back in a minute.
 */
export function heartbeat(key: JobKey, mark: RunMark | undefined, running: boolean, now: number): Beat {
  if (!mark) return { do: 'none' };
  if (!running) return { do: 'record' };
  const left = mark.startedAt + JOBS[key].timeLimitMs - now;
  if (left <= 0) return { do: 'stop', next: now + HEARTBEAT_MS };
  return { do: 'renew', keepAliveMs: Math.max(left, 2 * HEARTBEAT_MS), next: now + HEARTBEAT_MS };
}

/**
 * What a job tick found for one job (jobs.ts `tick`): `overdue` is a run
 * still going past its time limit, which the heartbeat's SIGTERM has not
 * ended (a hung run); `running` one within it.
 */
export type TickAnswer = 'started' | 'running' | 'overdue' | 'disabled';

/** A run found going: within its time limit, or past it. A run with no mark is taken as within. */
export function goingState(key: JobKey, mark: RunMark | undefined, now: number): 'running' | 'overdue' {
  return mark && now - mark.startedAt > JOBS[key].timeLimitMs ? 'overdue' : 'running';
}

/** One job's answer to a tick, or the error its object threw. */
export type TickResult = { key: JobKey; answer: TickAnswer } | { key: JobKey; error: unknown };

/** What starts a refusal's message, so the tick's run says the job was refused for its settings. */
export const NOT_CONFIGURED = 'not_configured';

/**
 * A job the tick could not start, as its run says it: the job, then why.
 * `not_configured` (jobEnv refused it), `max_instances` (the platform's
 * limit, read from its words as refusedStart does), `overloaded` (Cloudflare's
 * flag on a Durable Object call's error), else errorClassOf.
 */
export function startFailureClass(key: JobKey, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const why = message.startsWith(`${NOT_CONFIGURED}:`) ? NOT_CONFIGURED
    : /maximum number of running container instances/i.test(message) ? 'max_instances'
    : (error as { overloaded?: unknown } | null)?.overloaded === true ? 'overloaded'
    : errorClassOf(error);
  return `${JOBS[key].job}:${why}`.slice(0, 80);
}

/**
 * The `job_starts` run of one tick: how many jobs it started, found going,
 * found going past their time limit, found switched off or could not start,
 * and for each job due its own key (`started_v2_import`, `running_v2_import`,
 * `overdue_v2_import`, `failed_v2_import`), which diag.jobs reads so a job is
 * not called stale while a run of it is known to be going within its limit.
 * The error class is the first failure in the order the jobs were due, so
 * two ticks that fail alike say the same.
 */
export function startsRun(results: readonly TickResult[], startedAt: number, now: number): JobRun {
  const n: Record<string, number> = { started: 0, running: 0, overdue: 0, disabled: 0, failed: 0 };
  let errorClass: string | null = null;
  for (const r of results) {
    const job = JOBS[r.key].job;
    if ('error' in r) {
      n['failed']! += 1;
      n[`failed_${job}`] = 1;
      errorClass ??= startFailureClass(r.key, r.error);
      continue;
    }
    // `running` counts every run found going, as before `overdue` was counted apart.
    n[r.answer === 'overdue' ? 'running' : r.answer]! += 1;
    if (r.answer === 'overdue') n['overdue']! += 1;
    if (r.answer !== 'disabled') n[`${r.answer}_${job}`] = 1;
  }
  const failed = n['failed']!;
  return {
    job: 'job_starts', startedAt, ms: now - startedAt, n,
    outcome: failed === 0 ? 'ok' : failed < results.length ? 'partial' : 'error',
    ...(errorClass ? { errorClass } : {})
  };
}

/** How a run ended: its exit code, or null when the container stopped without one (it failed to start, or the platform stopped it). */
export type Exit = number | null;

/**
 * The exit code a failed `container.monitor()` carries, or null for a stop
 * without one. The platform's Error holds the code only in its message
 * (`@cloudflare/containers` reads it the same way, `getExitCodeFromError`),
 * in two forms, matched lower-cased:
 * - "Container exited with unexpected exit code: 75": the process's own code.
 * - "Runtime signalled the container to exit: 9": the runtime stopped it.
 *   The library hands that number on as the code; whether it is a signal
 *   number (9, 15) or already 128 plus one is not documented, so a number
 *   under 128 is read as a signal and becomes 128 plus it (137 killed, 143
 *   terminated). Either reading ends at 128 or more, a stop the object records.
 * A newer runtime also sets `exitCode` on the Error; that is read first.
 */
export function exitCodeOf(error: unknown): Exit {
  const property = (error as { exitCode?: unknown } | null)?.exitCode;
  if (typeof property === 'number') return property;
  if (!(error instanceof Error)) return null;
  const message = error.message.toLowerCase();
  const exited = /container exited with unexpected exit code:\s*(\d+)/.exec(message);
  if (exited) return Number(exited[1]);
  const signalled = /runtime signalled the container to exit:\s*(\d+)/.exec(message);
  if (signalled) {
    const n = Number(signalled[1]);
    return n > 0 && n < 128 ? 128 + n : n;
  }
  return null;
}

/**
 * The exits after which the process wrote its own row: 0, 1 (a failure it
 * recorded), the import's 2 (refused events), STOPPED_EARLY and
 * CRASHED_RECORDED (server/jobCrash.ts wrote the error nobody caught).
 */
const RECORDED_EXITS: ReadonlySet<number> = new Set([0, 1, 2, STOPPED_EARLY, CRASHED_RECORDED]);

/**
 * The job run a stop leaves when the process could not write its own: an
 * exit code of 128 or more is a signal (137 killed, which is out of memory
 * on Cloudflare; 143 the time limit's SIGTERM), a stop without a code is
 * the platform's, CRASHED an error nobody caught whose own row did not
 * reach the database, and any other code one no job exits with. A run
 * whose mark was lost with the object is dated from the stop.
 */
export function deadRun(key: JobKey, mark: RunMark | undefined, exit: Exit, now: number): JobRun | null {
  if (exit !== null && RECORDED_EXITS.has(exit)) return null;
  const startedAt = mark?.startedAt ?? now;
  return {
    job: JOBS[key].job, startedAt, ms: now - startedAt, outcome: 'error',
    errorClass: exit === null ? 'stopped' : exit === 137 ? 'killed:137' : exit === CRASHED ? 'crashed' : `exit:${exit}`
  };
}

/**
 * A start the platform refused is tried again by the job's own object
 * (docs/decisions/2026-11-19-a-refused-job-start-is-tried-again.md): five
 * minutes on, when the runs that held the instances have had time to end,
 * and for an hour at most. Why: on 2026-11-19 the upload run that follows
 * the midnight intake was refused ("Maximum number of running container
 * instances exceeded"), nothing tried again, and no video went up that day.
 */
export const START_RETRY_MS = 5 * 60_000;
export const START_TRIES = 12;

/** When to try again after `tries` refused starts in a row, or null once the hour of tries is spent. */
export function retryAt(tries: number, now: number): number | null {
  return tries < START_TRIES ? now + START_RETRY_MS : null;
}

/**
 * The run of a start that was refused: written at once by the object, since
 * no process began to write one. `start:max_instances` is the platform's
 * limit of running instances (wrangler.jsonc `max_instances`), read from its
 * message because the Error carries no code; `start:failed` is any other.
 */
export function refusedStart(key: JobKey, startedAt: number, now: number, error: unknown): JobRun {
  const message = error instanceof Error ? error.message : String(error);
  return {
    job: JOBS[key].job, startedAt, ms: now - startedAt, outcome: 'error',
    errorClass: /maximum number of running container instances/i.test(message) ? 'start:max_instances' : 'start:failed'
  };
}

/**
 * A failed call to a job's object, as the ops dashboard's line says it: the
 * error's class and the flags Cloudflare sets on a Durable Object call's
 * error (developers.cloudflare.com/durable-objects/best-practices/error-handling),
 * never its message. `retryable`: a fault of the platform, such as a lost
 * connection, that a new stub may ask again. `overloaded`: the object has too
 * much to do, and asking again adds to it. Why: on 2026-11-18 at 09:33 UTC
 * one status call to the idle fold canary's object ran 12.5 s and was cut
 * inside Cloudflare (its analytics: clientDisconnected) while the other job
 * objects answered at once, and the line said only "(Error)".
 */
export function callFailure(error: unknown): { text: string; askAgain: boolean } {
  const e = error as { retryable?: unknown; overloaded?: unknown } | null;
  const retryable = e?.retryable === true;
  const overloaded = e?.overloaded === true;
  const name = error instanceof Error ? error.constructor.name : 'unknown';
  return {
    text: [name, ...(retryable ? ['retryable'] : []), ...(overloaded ? ['overloaded'] : [])].join(', '),
    askAgain: retryable && !overloaded
  };
}

/**
 * What the Worker hands a job's container: the database for every job, v2's keys and the Worker's
 * address for the import, the OAuth client for publishing, and the server's backup key for opening backups.
 */
interface JobSettings {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  API_URL?: string | undefined;
  V2_IMPORT_ENABLED?: string | undefined;
  V2_IMPORT_CONCURRENCY?: string | undefined;
  V2_SUPABASE_ANON_KEY?: string | undefined;
  V2_DATABASE_URL?: string | undefined;
  YOUTUBE_CLIENT_ID?: string | undefined;
  YOUTUBE_CLIENT_SECRET?: string | undefined;
  BACKUP_SERVER_KEYS?: string | undefined;
  SECOND_COPY_B2_KEY?: string | undefined;
}

/**
 * The container's environment for a job, or why it must not start: the
 * import waits for its switch (Caleb's go-ahead, docs/v2-import.md) and
 * cannot read v2 without its key. v2's read-only login is optional, as it
 * was on GitHub: without it people come over by id until they sign in.
 */
export function jobEnv(key: JobKey, s: JobSettings): { env: Record<string, string> } | { skip: 'disabled' } | { refuse: string } {
  const env: Record<string, string> = {
    SUPABASE_URL: s.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: s.SUPABASE_SERVICE_ROLE_KEY, LANGQUEST_JOB: key,
    // A container's environment at start replaces the image's ENV, so the heap
    // limit comes from here: production reported 13,056 MB in a 4 GiB instance.
    NODE_OPTIONS: `--max-old-space-size=${HEAP_LIMIT_MB}`
  };
  if (key === 'projection' || key === 'fold-canary') return { env };
  // The reconciliation lists R2 through the Worker, and takes a file R2 lost from Backblaze. Until a person applies
  // that key it still runs, and asks phones at once.
  if (key === 'blob-reconcile') {
    if (!s.API_URL) return { refuse: 'blob reconcile: API_URL not set on the Worker' };
    return { env: { ...env, API_URL: s.API_URL, ...(s.SECOND_COPY_B2_KEY ? { SECOND_COPY_B2_KEY: s.SECOND_COPY_B2_KEY } : {}) } };
  }
  // Publishing reads the videos from the Worker and needs the OAuth client to use a channel's refresh token.
  // Until the client is in .env.production it stays off, as the import does before its switch.
  if (key === 'tutorial-publish') {
    if (!s.YOUTUBE_CLIENT_ID || !s.YOUTUBE_CLIENT_SECRET) return { skip: 'disabled' };
    if (!s.API_URL) return { refuse: 'tutorial publish: API_URL not set on the Worker' };
    return { env: { ...env, API_URL: s.API_URL, YOUTUBE_CLIENT_ID: s.YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET: s.YOUTUBE_CLIENT_SECRET } };
  }
  // The comments job reads the channels with the OAuth client: off until it is set. It files issues in the
  // database with the service role it has already (server/issues.ts).
  if (key === 'tutorial-comments') {
    if (!s.YOUTUBE_CLIENT_ID || !s.YOUTUBE_CLIENT_SECRET) return { skip: 'disabled' };
    return { env: { ...env, YOUTUBE_CLIENT_ID: s.YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET: s.YOUTUBE_CLIENT_SECRET } };
  }
  // The export reads files and puts its zip in R2 through the Worker.
  if (key === 'org-export') return s.API_URL ? { env: { ...env, API_URL: s.API_URL } } : { refuse: 'org export: API_URL not set on the Worker' };
  // The intake reads the public release itself and puts the films through the Worker.
  if (key === 'tutorial-intake') return s.API_URL ? { env: { ...env, API_URL: s.API_URL } } : { refuse: 'tutorial intake: API_URL not set on the Worker' };
  // Opening a backup needs the server's backup key, which a person applies (decision 51): until then uploads wait
  // as queued. It reads each file and delivers its work through the Worker.
  if (key === 'backup-open') {
    if (!s.BACKUP_SERVER_KEYS) return { skip: 'disabled' };
    if (!s.API_URL) return { refuse: 'backup open: API_URL not set on the Worker' };
    return { env: { ...env, API_URL: s.API_URL, BACKUP_SERVER_KEYS: s.BACKUP_SERVER_KEYS } };
  }
  // The second copy reads R2 through the Worker and writes to Backblaze: off until a person applies the key.
  if (key === 'second-copy') {
    if (!s.SECOND_COPY_B2_KEY) return { skip: 'disabled' };
    if (!s.API_URL) return { refuse: 'second copy: API_URL not set on the Worker' };
    return { env: { ...env, API_URL: s.API_URL, SECOND_COPY_B2_KEY: s.SECOND_COPY_B2_KEY } };
  }
  if (s.V2_IMPORT_ENABLED !== 'true') return { skip: 'disabled' };
  const missing = (['API_URL', 'V2_SUPABASE_ANON_KEY'] as const).filter((k) => !s[k]);
  if (missing.length) return { refuse: `v2 import: ${missing.join(', ')} not set on the Worker (npm run secrets)` };
  return {
    env: {
      ...env, API_URL: s.API_URL!, V2_SUPABASE_ANON_KEY: s.V2_SUPABASE_ANON_KEY!,
      ...(s.V2_DATABASE_URL ? { V2_DATABASE_URL: s.V2_DATABASE_URL } : {}),
      // Logs carry ids only, as on CI; the run is the schedule's, not a person's.
      CI: 'true', V2_IMPORT_BY: 'the scheduled sync', V2_IMPORT_CONCURRENCY: s.V2_IMPORT_CONCURRENCY || '8'
    }
  };
}
