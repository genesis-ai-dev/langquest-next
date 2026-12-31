import {
  AFTER, deadRun, entrypointFor, exitCodeOf, goingState, HEAP_LIMIT_MB, heartbeat, HEARTBEAT_MS, isJobKey, JOB_TICK, jobEnv, JOBS, jobsDue, NOT_CONFIGURED,
  refusedStart, retryAt, START_RETRY_MS, START_TRIES, startFailureClass, startsRun, stillOwesWholeRead, STOPPED_EARLY
} from '../worker/jobsModel';
import { CRASHED, CRASHED_RECORDED } from '../../../server/jobRuns';

/**
 * The job runner's pure part (decision 141): which jobs a tick starts, what
 * each container is handed, and what a container's stop leaves in
 * diag.job_runs. The Durable Object itself (worker/jobs.ts) is driven by
 * wrangler dev, not here.
 */

describe('job runner', () => {
  const mark = { startedAt: 1_000 };
  const db = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service' };
  const v2 = {
    ...db, API_URL: 'https://next.langquest.org', V2_IMPORT_ENABLED: 'true', V2_SUPABASE_ANON_KEY: 'anon', V2_DATABASE_URL: 'postgres://ro',
    YOUTUBE_CLIENT_ID: 'client.apps.googleusercontent.com', YOUTUBE_CLIENT_SECRET: 'shh', BACKUP_SERVER_KEYS: 'b1:secret', SECOND_COPY_B2_KEY: 'id:b2'
  };

  it('starts the pass every tick, the import every 15 minutes, and a whole read at 03:15 UTC', () => {
    // Why: the workflows ran the pass every 10 minutes (now 5, as the Edge pass did),
    // the import every 15 and its whole read at 03:17 (decisions.md 94).
    expect(JOB_TICK).toBe('*/5 * * * *');
    expect(jobsDue(Date.UTC(2026, 9, 19, 10, 5))).toEqual([{ key: 'projection' }]);
    expect(jobsDue(Date.UTC(2026, 9, 19, 10, 45))).toEqual([{ key: 'projection' }, { key: 'v2-import' }]);
    expect(jobsDue(Date.UTC(2026, 9, 19, 3, 15))).toEqual([{ key: 'projection' }, { key: 'v2-import', all: true }]);
    expect(jobsDue(Date.UTC(2026, 9, 19, 3, 30))).toEqual([{ key: 'projection' }, { key: 'v2-import' }]);
    expect(entrypointFor('v2-import', true)).toEqual(['node', 'v2.mjs', 'sync', '--all']);
    expect(entrypointFor('v2-import', false)).toEqual(['node', 'v2.mjs', 'sync']);
    expect(entrypointFor('projection', true)).toEqual(['node', 'projections.mjs']);
  });

  it('starts the fold canary at 04:05 UTC and the R2 reconciliation at 04:35, each once a day', () => {
    expect(jobsDue(Date.UTC(2026, 9, 19, 4, 5))).toEqual([{ key: 'projection' }, { key: 'fold-canary' }]);
    expect(jobsDue(Date.UTC(2026, 9, 19, 4, 35))).toEqual([{ key: 'projection' }, { key: 'blob-reconcile' }]);
    expect(jobsDue(Date.UTC(2026, 9, 19, 5, 5))).toEqual([{ key: 'projection' }]);
    expect(jobsDue(Date.UTC(2026, 9, 19, 16, 35))).toEqual([{ key: 'projection' }]);
    // The filming starts the intake when its films are in, and each intake's end starts the publish (decision 192).
    expect(AFTER).toEqual({ 'tutorial-intake': 'tutorial-publish' });
    // One more intake as YouTube's day begins at midnight in California, for films the filming could not say
    // were in, and the publish after it for what the day before had no room for: 07:05 UTC in summer time,
    // 08:05 UTC in winter time, never both.
    expect(jobsDue(Date.UTC(2026, 9, 19, 7, 5))).toEqual([{ key: 'projection' }, { key: 'tutorial-intake' }]);
    expect(jobsDue(Date.UTC(2026, 9, 19, 8, 5))).toEqual([{ key: 'projection' }]);
    expect(jobsDue(Date.UTC(2026, 10, 2, 8, 5))).toEqual([{ key: 'projection' }, { key: 'tutorial-intake' }]);
    expect(jobsDue(Date.UTC(2026, 10, 2, 7, 5))).toEqual([{ key: 'projection' }]);
    expect(jobsDue(Date.UTC(2026, 9, 19, 23, 10))).toEqual([{ key: 'projection' }]);
    expect(jobsDue(Date.UTC(2026, 9, 19, 23, 40))).toEqual([{ key: 'projection' }]);
    expect(JOBS['tutorial-publish']).toMatchObject({ job: 'tutorial_publish', entrypoint: ['node', 'publish.mjs'], timeLimitMs: 240 * 60_000 });
    expect(JOBS['tutorial-intake']).toMatchObject({ job: 'tutorial_intake', entrypoint: ['node', 'intake.mjs'], timeLimitMs: 120 * 60_000 });
    // The day's comments on the videos, first as YouTube's day begins, before the intake and the uploads after it use
    // up the day's units (decision 186, amended 2026-11-13: read at 23:50 UTC, 4 to 9 November found none left).
    expect(jobsDue(Date.UTC(2026, 9, 19, 7, 0))).toEqual([{ key: 'projection' }, { key: 'v2-import' }, { key: 'tutorial-comments' }]);
    expect(jobsDue(Date.UTC(2026, 10, 2, 8, 0))).toEqual([{ key: 'projection' }, { key: 'v2-import' }, { key: 'tutorial-comments' }]);
    expect(jobsDue(Date.UTC(2026, 10, 2, 7, 0))).toEqual([{ key: 'projection' }, { key: 'v2-import' }]);
    expect(jobsDue(Date.UTC(2026, 9, 19, 23, 50))).toEqual([{ key: 'projection' }]);
    expect(JOBS['tutorial-comments']).toMatchObject({ job: 'tutorial_comments', entrypoint: ['node', 'comments.mjs'], timeLimitMs: 60 * 60_000 });
    expect(JOBS['fold-canary']).toMatchObject({ job: 'fold_canary', entrypoint: ['node', 'canary.mjs'], timeLimitMs: 60 * 60_000 });
    expect(JOBS['blob-reconcile']).toMatchObject({ job: 'blob_reconcile', entrypoint: ['node', 'reconcile.mjs'], timeLimitMs: 120 * 60_000 });
  });

  it('hands the canary the database alone and the reconciliation the Worker\'s address and Backblaze\'s key too, refusing without the address', () => {
    expect(jobEnv('fold-canary', v2)).toEqual({ env: { ...db, LANGQUEST_JOB: 'fold-canary', NODE_OPTIONS: '--max-old-space-size=3072' } });
    const check = { ...db, LANGQUEST_JOB: 'blob-reconcile', NODE_OPTIONS: '--max-old-space-size=3072', API_URL: 'https://next.langquest.org' };
    expect(jobEnv('blob-reconcile', v2)).toEqual({ env: { ...check, SECOND_COPY_B2_KEY: 'id:b2' } });
    // Why: the nightly check of R2 must not wait for the second copy's key. Without it the job runs, and asks Backblaze for nothing.
    expect(jobEnv('blob-reconcile', { ...v2, SECOND_COPY_B2_KEY: undefined })).toEqual({ env: check });
    expect(jobEnv('blob-reconcile', { ...v2, API_URL: undefined })).toEqual({ refuse: expect.stringContaining('API_URL') });
  });

  it('hands the backup job the Worker\'s address and the server\'s backup key, and leaves it off until the key is set', () => {
    // Why: without the key every backup would fail as one the server cannot open; queued, it waits for the key.
    expect(JOBS['backup-open']).toMatchObject({ job: 'backup_open', entrypoint: ['node', 'backupopen.mjs'], timeLimitMs: 120 * 60_000 });
    expect(jobEnv('backup-open', v2)).toEqual({
      env: { ...db, LANGQUEST_JOB: 'backup-open', NODE_OPTIONS: '--max-old-space-size=3072', API_URL: 'https://next.langquest.org', BACKUP_SERVER_KEYS: 'b1:secret' }
    });
    expect(jobEnv('backup-open', { ...v2, BACKUP_SERVER_KEYS: undefined })).toEqual({ skip: 'disabled' });
    expect(jobEnv('backup-open', { ...v2, API_URL: undefined })).toEqual({ refuse: expect.stringContaining('API_URL') });
    // Nothing of v2's or YouTube's goes with it.
    const got = jobEnv('backup-open', v2);
    expect('env' in got && Object.keys(got.env).filter((k) => /V2_|YOUTUBE_/.test(k))).toEqual([]);
  });

  it('starts the second copy every six hours, hands it the Worker\'s address and Backblaze\'s key, and leaves it off until the key is set', () => {
    const at = (h: number) => jobsDue(Date.UTC(2026, 11, 29, h, 20)).some((d) => d.key === 'second-copy');
    expect(Array.from({ length: 24 }, (_, h) => h).filter(at)).toEqual([5, 11, 17, 23]);
    // Why: a run that passes the next one's time would never let it start.
    expect(JOBS['second-copy']).toMatchObject({ job: 'second_copy', entrypoint: ['node', 'secondcopy.mjs'] });
    expect(JOBS['second-copy'].timeLimitMs).toBeLessThan(6 * 3_600_000);
    expect(jobEnv('second-copy', v2)).toEqual({
      env: { ...db, LANGQUEST_JOB: 'second-copy', NODE_OPTIONS: '--max-old-space-size=3072', API_URL: 'https://next.langquest.org', SECOND_COPY_B2_KEY: 'id:b2' }
    });
    expect(jobEnv('second-copy', { ...v2, SECOND_COPY_B2_KEY: undefined })).toEqual({ skip: 'disabled' });
    expect(jobEnv('second-copy', { ...v2, API_URL: undefined })).toEqual({ refuse: expect.stringContaining('API_URL') });
    // Only the nightly check of R2 gets Backblaze's key beside it.
    for (const key of Object.keys(JOBS) as (keyof typeof JOBS)[]) {
      const got = jobEnv(key, v2);
      if (key !== 'second-copy' && key !== 'blob-reconcile') expect('env' in got && Object.keys(got.env)).not.toContain('SECOND_COPY_B2_KEY');
    }
  });

  it('hands the tutorial intake the database and the Worker\'s address, and nothing of YouTube\'s', () => {
    expect(jobEnv('tutorial-intake', v2)).toEqual({ env: { ...db, LANGQUEST_JOB: 'tutorial-intake', NODE_OPTIONS: '--max-old-space-size=3072', API_URL: 'https://next.langquest.org' } });
    expect(jobEnv('tutorial-intake', { ...v2, API_URL: undefined })).toEqual({ refuse: expect.stringContaining('API_URL') });
  });

  it('hands the comments job the YouTube client, and stays off without it', () => {
    const youtube = { YOUTUBE_CLIENT_ID: 'client.apps.googleusercontent.com', YOUTUBE_CLIENT_SECRET: 'shh' };
    const base = { ...db, LANGQUEST_JOB: 'tutorial-comments', NODE_OPTIONS: '--max-old-space-size=3072', ...youtube };
    expect(jobEnv('tutorial-comments', v2)).toEqual({ env: base });
    expect(jobEnv('tutorial-comments', { ...v2, YOUTUBE_CLIENT_SECRET: undefined })).toEqual({ skip: 'disabled' });
  });

  it('runs no copy of the Linear issues: the issues live in the database since the switch (docs/issues-plan.md)', () => {
    // Why: a copy after the switch would put Linear's old states over the changes made on the Issues page.
    expect(Object.keys(JOBS)).not.toContain('issues-copy');
    expect(jobsDue(Date.UTC(2026, 11, 21, 23, 25))).toEqual([{ key: 'projection' }]);
  });

  it('keeps each run inside its time limit, and every limit inside the platform\'s six hours', () => {
    expect(JOBS.projection.timeLimitMs).toBe(45 * 60_000);
    expect(JOBS['v2-import'].timeLimitMs).toBe(340 * 60_000);
    for (const spec of Object.values(JOBS)) expect(spec.timeLimitMs).toBeLessThanOrEqual(6 * 3_600_000);
  });

  it('hands the pass the database alone, and names the job so the process records its run', () => {
    expect(jobEnv('projection', v2)).toEqual({ env: { ...db, LANGQUEST_JOB: 'projection', NODE_OPTIONS: '--max-old-space-size=3072' } });
  });

  it('runs the import only while it is switched on, refuses it without v2\'s key, and names people only with the read-only login', () => {
    expect(jobEnv('v2-import', { ...v2, V2_IMPORT_ENABLED: 'false' })).toEqual({ skip: 'disabled' });
    expect(jobEnv('v2-import', { ...v2, V2_IMPORT_ENABLED: undefined })).toEqual({ skip: 'disabled' });
    expect(jobEnv('v2-import', { ...v2, V2_SUPABASE_ANON_KEY: undefined })).toEqual({ refuse: expect.stringContaining('V2_SUPABASE_ANON_KEY') });
    // As on GitHub, which never had it: without the login, people come over by id until they sign in.
    const unnamed = jobEnv('v2-import', { ...v2, V2_DATABASE_URL: undefined });
    expect('env' in unnamed && unnamed.env).not.toHaveProperty('V2_DATABASE_URL');
    const ok = jobEnv('v2-import', v2);
    expect(ok).toEqual({ env: expect.objectContaining({
      API_URL: 'https://next.langquest.org', V2_SUPABASE_ANON_KEY: 'anon', V2_DATABASE_URL: 'postgres://ro',
      CI: 'true', V2_IMPORT_BY: 'the scheduled sync', V2_IMPORT_CONCURRENCY: '8', LANGQUEST_JOB: 'v2-import',
      NODE_OPTIONS: '--max-old-space-size=3072'
    }) });
    expect(jobEnv('v2-import', { ...v2, V2_IMPORT_CONCURRENCY: '64' })).toEqual({ env: expect.objectContaining({ V2_IMPORT_CONCURRENCY: '64' }) });
  });

  it('wakes every minute while a run lasts: renews its keep-alive, stops it at the limit, records it once it ended', () => {
    // Why: in production the tick's call ended after 73 s and the object with
    // it; runs were cut off minutes in and their ends went unseen (2026-10-19).
    expect(HEARTBEAT_MS).toBe(60_000);
    const start = { startedAt: 1_000_000 };
    expect(heartbeat('projection', undefined, true, 2_000_000)).toEqual({ do: 'none' });
    expect(heartbeat('projection', start, false, 2_000_000)).toEqual({ do: 'record' });
    const tenMinutes = start.startedAt + 10 * 60_000;
    expect(heartbeat('projection', start, true, tenMinutes))
      .toEqual({ do: 'renew', keepAliveMs: 35 * 60_000, next: tenMinutes + 60_000 });
    // Near the limit the keep-alive never drops under two beats, so the stop comes from the alarm, not the platform.
    expect(heartbeat('projection', start, true, start.startedAt + 44.5 * 60_000)).toMatchObject({ do: 'renew', keepAliveMs: 120_000 });
    const pastLimit = start.startedAt + 45 * 60_000;
    expect(heartbeat('projection', start, true, pastLimit)).toEqual({ do: 'stop', next: pastLimit + 60_000 });
    expect(heartbeat('v2-import', start, true, pastLimit)).toMatchObject({ do: 'renew' });
  });

  it('gives every job the heap limit itself, since a container\'s environment replaces the image\'s', () => {
    // Why: production reported a 13,056 MB heap limit in a 4 GiB instance (2026-10-20);
    // a language too big would have the container killed instead of failing its fold.
    expect(HEAP_LIMIT_MB).toBe(3072);
    for (const key of Object.keys(JOBS) as (keyof typeof JOBS)[]) {
      const got = jobEnv(key, v2);
      expect('env' in got && got.env.NODE_OPTIONS, key).toBe('--max-old-space-size=3072');
    }
  });

  it('owes the whole read again when the run carrying it stops early, not when it finishes or fails', () => {
    // Why: on 2026-10-20 a merge's deploy cut off the 03:15 whole read
    // within two minutes, and it was not tried again until the next night.
    const whole = { startedAt: 1_000, all: true as const };
    expect(STOPPED_EARLY).toBe(75);
    for (const exit of [STOPPED_EARLY, 137, 143, null]) expect(stillOwesWholeRead(whole, exit), String(exit)).toBe(true);
    for (const exit of [0, 1, 2]) expect(stillOwesWholeRead(whole, exit), String(exit)).toBe(false);
    expect(stillOwesWholeRead({ startedAt: 1_000 }, STOPPED_EARLY)).toBe(false);
    expect(stillOwesWholeRead(undefined, null)).toBe(false);
    // A run stopped early wrote its own row, so the object writes none.
    expect(deadRun('v2-import', whole, STOPPED_EARLY, 5_000)).toBeNull();
  });

  it('leaves no row for a plain exit, which wrote its own', () => {
    expect(deadRun('projection', mark, 0, 5_000)).toBeNull();
    expect(deadRun('projection', mark, 1, 5_000)).toBeNull();
    expect(deadRun('v2-import', mark, 2, 5_000)).toBeNull();
  });

  it('records a killed or timed-out process as an error of its own job, with its duration', () => {
    expect(deadRun('projection', mark, 137, 5_000))
      .toEqual({ job: 'projection', startedAt: 1_000, ms: 4_000, outcome: 'error', errorClass: 'killed:137' });
    expect(deadRun('v2-import', mark, 143, 5_000)).toMatchObject({ job: 'v2_import', errorClass: 'exit:143' });
  });

  it('leaves no row after a crash the process recorded, and one after a crash it could not record or an exit no job means', () => {
    // server/jobCrash.ts: an error nobody caught wrote its run (70), or the database did not take it (71).
    expect(deadRun('fold-canary', mark, CRASHED_RECORDED, 5_000)).toBeNull();
    expect(deadRun('fold-canary', mark, CRASHED, 5_000))
      .toEqual({ job: 'fold_canary', startedAt: 1_000, ms: 4_000, outcome: 'error', errorClass: 'crashed' });
    for (const exit of [3, 9, 42, 127]) expect(deadRun('projection', mark, exit, 5_000)?.errorClass, String(exit)).toBe(`exit:${exit}`);
    // A crash failed on its own, as exit 1 does: a whole read it carried is the next night's.
    expect(stillOwesWholeRead({ startedAt: 1_000, all: true }, CRASHED)).toBe(false);
  });

  it('records a stop without an exit code, dated from the stop when the start was lost with the object', () => {
    expect(deadRun('projection', undefined, null, 5_000))
      .toEqual({ job: 'projection', startedAt: 5_000, ms: 0, outcome: 'error', errorClass: 'stopped' });
  });

  it('reads the exit code from the message of a failed monitor, as Cloudflare words it', () => {
    const exited = (n: number) => new Error(`Container exited with unexpected exit code: ${n}`);
    expect(exitCodeOf(exited(75))).toBe(STOPPED_EARLY);
    expect(exitCodeOf(exited(1))).toBe(1);
    expect(exitCodeOf(exited(137))).toBe(137);
    expect(exitCodeOf(exited(143))).toBe(143);
  });

  it('reads a runtime signal as 128 plus its number, and an exit code of 128 or more as it is', () => {
    const signalled = (n: number) => new Error(`Runtime signalled the container to exit: ${n}`);
    expect(exitCodeOf(signalled(9))).toBe(137);
    expect(exitCodeOf(signalled(15))).toBe(143);
    expect(exitCodeOf(signalled(137))).toBe(137);
  });

  it('reads nothing from any other failure', () => {
    expect(exitCodeOf(new Error('no instance'))).toBeNull();
    expect(exitCodeOf(new Error('Container exited with unexpected exit code: soon'))).toBeNull();
    expect(exitCodeOf('Container exited with unexpected exit code: 137')).toBeNull();
    expect(exitCodeOf('destroyed')).toBeNull();
    expect(exitCodeOf(undefined)).toBeNull();
  });

  it('still reads an exitCode property when the runtime sets one', () => {
    expect(exitCodeOf(Object.assign(new Error('container exited'), { exitCode: 137 }))).toBe(137);
  });

  it('turns each realistic failure into the row it should leave: none for 75 and 1, a killed or exit row for 137 and 143', () => {
    const rowFor = (message: string) => deadRun('projection', mark, exitCodeOf(new Error(message)), 5_000)?.errorClass ?? null;
    expect(rowFor('Container exited with unexpected exit code: 75')).toBeNull();
    expect(rowFor('Container exited with unexpected exit code: 1')).toBeNull();
    expect(rowFor('Container exited with unexpected exit code: 137')).toBe('killed:137');
    expect(rowFor('Container exited with unexpected exit code: 143')).toBe('exit:143');
    expect(rowFor('Runtime signalled the container to exit: 9')).toBe('killed:137');
    expect(rowFor('Runtime signalled the container to exit: 15')).toBe('exit:143');
    expect(rowFor('something else')).toBe('stopped');
  });

  it('writes an error class the database keeps (diag.is_code)', () => {
    for (const exit of [137, 143, 255, null]) {
      expect(deadRun('projection', mark, exit, 5_000)?.errorClass).toMatch(/^[A-Za-z0-9_.:#/-]{1,80}$/);
    }
  });

  it('tries a refused start again five minutes on, for an hour, and names the platform\'s limit in its row', () => {
    // Why: 2026-11-19 08:07 UTC, the Worker's log: "Maximum number of running container instances exceeded.
    // Try again later, or try configuring a higher value for max_instances". Nothing tried again.
    expect(START_RETRY_MS).toBe(5 * 60_000);
    expect(retryAt(1, 1_000)).toBe(1_000 + START_RETRY_MS);
    expect(retryAt(START_TRIES - 1, 1_000)).toBe(1_000 + START_RETRY_MS);
    expect(retryAt(START_TRIES, 1_000)).toBeNull();
    const refused = new Error('Maximum number of running container instances exceeded. Try again later, or try configuring a higher value for max_instances');
    expect(refusedStart('tutorial-publish', 1_000, 12_000, refused))
      .toEqual({ job: 'tutorial_publish', startedAt: 1_000, ms: 11_000, outcome: 'error', errorClass: 'start:max_instances' });
    expect(refusedStart('projection', 1_000, 1_500, new Error('something else')).errorClass).toBe('start:failed');
    expect(refusedStart('projection', 1_000, 1_500, 'not an error').errorClass).toBe('start:failed');
    for (const e of [refused, new Error('x'), null]) expect(refusedStart('projection', 1, 2, e).errorClass).toMatch(/^[A-Za-z0-9_.:#/-]{1,80}$/);
  });

  it('says, for each job a tick met, whether a run is going within its time limit, so diag.jobs does not call it stale', () => {
    const now = 10 * 3_600_000;
    expect(goingState('v2-import', { startedAt: now - 4 * 3_600_000 }, now)).toBe('running');
    expect(goingState('projection', { startedAt: now - JOBS.projection.timeLimitMs - 1 }, now)).toBe('overdue');
    expect(goingState('projection', undefined, now)).toBe('running');
    const run = startsRun([
      { key: 'projection', answer: 'started' },
      { key: 'v2-import', answer: 'running' },
      { key: 'fold-canary', answer: 'overdue' },
      { key: 'tutorial-publish', answer: 'disabled' }
    ], 1_000, 1_250);
    expect(run).toEqual({
      job: 'job_starts', startedAt: 1_000, ms: 250, outcome: 'ok',
      n: { started: 1, running: 2, overdue: 1, disabled: 1, failed: 0, started_projection: 1, running_v2_import: 1, overdue_fold_canary: 1 }
    });
    for (const k of Object.keys(run.n!)) expect(k).toMatch(/^[A-Za-z][A-Za-z0-9_]{0,39}$/);
  });

  it('names the job a tick could not start and why, the first in the order they were due', () => {
    const refusal = new Error(`${NOT_CONFIGURED}: v2 import: API_URL, V2_SUPABASE_ANON_KEY not set on the Worker (npm run secrets)`);
    const overloaded = Object.assign(new Error('Durable Object is overloaded'), { overloaded: true, retryable: false });
    const run = startsRun([
      { key: 'projection', error: overloaded },
      { key: 'v2-import', error: refusal },
      { key: 'blob-reconcile', answer: 'started' }
    ], 0, 10);
    expect(run).toMatchObject({ outcome: 'partial', errorClass: 'projection:overloaded', n: { failed: 2, failed_projection: 1, failed_v2_import: 1, started_blob_reconcile: 1 } });
    // The same failures finishing the other way round say the same.
    expect(startsRun([{ key: 'projection', error: overloaded }, { key: 'v2-import', error: refusal }], 0, 10).errorClass).toBe('projection:overloaded');
    expect(startsRun([{ key: 'v2-import', error: refusal }], 0, 10)).toMatchObject({ outcome: 'error', errorClass: 'v2_import:not_configured' });
    expect(startFailureClass('tutorial-publish', new Error('Maximum number of running container instances exceeded.'))).toBe('tutorial_publish:max_instances');
    expect(startFailureClass('projection', Object.assign(new Error('x'), { name: 'DbError', op: 'list', code: '57014' }))).toBe('projection:list:57014');
    expect(startFailureClass('projection', 'not an error')).toBe('projection:unknown');
    // Only the refusal's own words count, never the message itself.
    expect(startFailureClass('org-export', refusal)).toBe('org_export:not_configured');
  });

  it('names only the jobs the image has bundles for', () => {
    expect(isJobKey('projection')).toBe(true);
    expect(isJobKey('v2-import')).toBe(true);
    expect(isJobKey('v2_import')).toBe(false);
    expect(isJobKey(undefined)).toBe(false);
  });
});
