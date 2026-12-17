import { describe, expect, it } from 'vitest';
import { callFor, handleTimingJobs, TIMING_JOBS_RULE, type TimingJobsDeps } from '../worker/timingJobs';

/**
 * The batch run of verse timings' door onto the timing job queue
 * (docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md): only timings.yml on main gets
 * in, and each action is one database call with what it may send.
 */

const JOB = '0e000000-0000-4000-8000-000000000001';
const RUN = { runId: '77', runAttempt: '2', workflowRef: TIMING_JOBS_RULE.workflowRef, repository: 'genesis-ai-dev/langquest-next', eventName: 'schedule' };

function deps(answer: (name: string) => unknown = () => null) {
  const calls: { name: string; args: Record<string, unknown> | undefined }[] = [];
  const d: TimingJobsDeps = {
    verify: async (token, rule) => (token === 'good' && rule === TIMING_JOBS_RULE ? RUN : null),
    rpc: async (name, args) => { calls.push({ name, args }); return answer(name); }
  };
  return { d, calls };
}
const req = (method: string, query: string, auth: string | null, body?: unknown) =>
  new Request(`https://next.langquest.org/api/timing-jobs${query}`, { method, headers: auth ? { authorization: `Bearer ${auth}` } : {}, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

describe('the timing jobs door', () => {
  it('is for timings.yml run from main, and nothing else', async () => {
    expect(TIMING_JOBS_RULE).toEqual({
      audience: 'https://next.langquest.org/api/timing-jobs',
      workflowRef: 'genesis-ai-dev/langquest-next/.github/workflows/timings.yml@refs/heads/main'
    });
    const { d, calls } = deps();
    expect((await handleTimingJobs(req('GET', '', null), d)).status).toBe(401);
    expect((await handleTimingJobs(req('POST', '?claim=1', 'bad', {}), d)).status).toBe(401);
    expect((await handleTimingJobs(req('PUT', '', 'good'), d)).status).toBe(405);
    expect(calls).toEqual([]);
  });

  it('says how far the queue is, and gives a job with the run named as its worker', async () => {
    const { d, calls } = deps((name) => (name === 'timing_batch_status' ? { waiting: 3 } : { job_id: JOB, saved: ['MRK 1'] }));
    expect(await (await handleTimingJobs(req('GET', '', 'good'), d)).json()).toEqual({ waiting: 3 });
    expect(await (await handleTimingJobs(req('POST', '?claim=1', 'good', { worker: '4' }), d)).json()).toEqual({ claim: { job_id: JOB, saved: ['MRK 1'] } });
    expect(calls[1]).toEqual({ name: 'timing_job_claim', args: { p_worker: 'github 77/2 4' } });
  });

  it('maps each action to its call, and refuses what does not fit', () => {
    expect(callFor('save', { job: JOB, results: [{ format: 'timing@1' }] }, RUN)).toEqual({ name: 'timing_job_save', args: { p_job: JOB, p_results: [{ format: 'timing@1' }] } });
    expect(callFor('finish', { job: JOB, error: null }, RUN)).toEqual({ name: 'timing_job_finish', args: { p_job: JOB, p_results: [], p_error: null } });
    expect(callFor('release', { job: JOB }, RUN)).toEqual({ name: 'timing_job_release', args: { p_job: JOB } });
    expect(callFor('progress', { job: JOB, done: 3, total: 9, note: 'x'.repeat(900) }, RUN).args['p_note']).toHaveLength(500);
    expect(callFor('plan', { jobs: [] }, RUN)).toEqual({ name: 'timing_jobs_add_batch', args: { p: [] } });
    expect(() => callFor('save', { job: 'not-a-job', results: [] }, RUN)).toThrow();
    expect(() => callFor('save', { job: JOB, results: new Array(201).fill({}) }, RUN)).toThrow();
    expect(() => callFor('progress', { job: JOB, done: -1, total: 2 }, RUN)).toThrow();
    expect(() => callFor('drop', {}, RUN)).toThrow();
  });

  it('answers a refusal as 400, with the database\'s reason', async () => {
    const { d } = deps();
    expect((await handleTimingJobs(req('POST', '?save=1', 'good', { job: 'x', results: [] }), d)).status).toBe(400);
    expect((await handleTimingJobs(req('POST', '', 'good', {}), d)).status).toBe(400);
    expect((await handleTimingJobs(req('POST', '?claim=1', 'good', [1]), d)).status).toBe(400);
    const refusing: TimingJobsDeps = { ...d, rpc: async () => { throw new Error('timing_job_save: 22023 each result must be a timing@1 document'); } };
    const res = await handleTimingJobs(req('POST', '?save=1', 'good', { job: JOB, results: [{}] }), refusing);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/timing@1/);
  });
});
