import { errorClassOf, type JobRun } from '../../../server/jobRuns';
import { serviceClient, type Env } from './env';
import { startRun, type RunStart, type RunWorkflow } from './startRun';
import { userIssuesDeps, watchRun } from './userIssues';

/**
 * A change starts the agent that has the next step (docs/dashboard-truth.md "What starts an agent"). Each minute the
 * Worker asks the database what waits for one (public.ops_agents_take): a person's message, a report, a failure of a new
 * kind, a fix whose checks failed, an accepted change of a video, a question. What came since the workflow's last start
 * starts it now; what only takes its turn starts it at the quarter of an hour.
 *
 * At the quarter the Worker also takes the watch's own look at the problems of the phones, the server and the
 * dashboard's lines, which cost a machine on GitHub each 15 minutes before and found something new in 1 of 36
 * (2026-12-31). Only when it finds one does that machine start.
 *
 * The workflows keep a slow clock of their own, for the day that this stops; then the job run `agent_starts` is late,
 * and the dashboard says so.
 */
interface AgentStart { id: number; workflow: RunWorkflow; why: string[] }

/** The jobs of a workflow that a start is for, where it has others: tutorial-review.yml also has the nightly look. */
const INPUTS: Partial<Record<RunWorkflow, Record<string, string>>> = { 'tutorial-review.yml': { changes: 'true' } };

export interface AgentDeps {
  /** How many problems wait for Claude's look at them. */
  look(): Promise<number>;
  /** What to start now; null while the database does not have the function yet. */
  take(quarter: boolean, look: number): Promise<AgentStart[] | null>;
  start(workflow: RunWorkflow, inputs?: Record<string, string>): Promise<RunStart>;
  said(id: number, result: RunStart): Promise<void>;
  now(): number;
}

/** One minute's question. The job run when something started or failed, and at each quarter, so that diag.jobs sees when these stop. */
export async function startAgents(deps: AgentDeps, quarter: boolean): Promise<JobRun | null> {
  const startedAt = deps.now();
  const run = (outcome: JobRun['outcome'], n: Record<string, number>, error?: unknown): JobRun => ({ job: 'agent_starts', startedAt, ms: deps.now() - startedAt, outcome, n, ...(error === undefined ? {} : { errorClass: errorClassOf(error) }) });
  // The look failed: its own job run says so, and what waits for another reason starts all the same.
  const look = quarter ? await deps.look().catch(() => 0) : 0;
  try {
    const starts = await deps.take(quarter, look);
    if (!starts) return null;
    let refused = 0;
    for (const s of starts) {
      const result = await deps.start(s.workflow, INPUTS[s.workflow]);
      if (result !== 'started') { refused += 1; console.error(`agent start ${s.workflow}: ${result}`); }
      await deps.said(s.id, result);
    }
    return quarter || starts.length ? run(refused ? 'partial' : 'ok', { look, started: starts.length - refused, refused }) : null;
  } catch (e) {
    console.error('agent starts', e);
    return run('error', { look }, e);
  }
}

/** The start of a workflow by a person's tap, kept as the others are, so that the next minute does not start it a second time. */
export async function startByTap(env: Env, workflow: RunWorkflow, inputs?: Record<string, string>): Promise<RunStart> {
  const result = await startRun(env.OPS_RUN_GITHUB_TOKEN, workflow, fetch, inputs);
  const kept = JSON.stringify(inputs ?? {}) === JSON.stringify(INPUTS[workflow] ?? {}) && KEPT.has(workflow);
  if (result === 'started' && kept) {
    const { error } = await serviceClient(env).rpc('ops_agent_started', { p_id: null, p_workflow: workflow, p_result: result });
    if (error) console.error(`ops_agent_started: ${error.code}`);
  }
  return result;
}
/** The workflows that ops.agent_starts has. */
const KEPT: ReadonlySet<RunWorkflow> = new Set<RunWorkflow>(['user-issues.yml', 'tutorial-review.yml', 'card-questions.yml']);

/** PostgREST's word for a function that is not there: the Worker of a merge is live before its migration. */
const NOT_THERE = 'PGRST202';

/** The cron of each minute (index.ts). A local Worker has no token, and starts nothing on GitHub. */
export async function agentsTick(env: Env, scheduledTime: number, record: (run: JobRun) => Promise<void>): Promise<void> {
  if (!env.OPS_RUN_GITHUB_TOKEN) return;
  const deps: AgentDeps = {
    look: async () => {
      const { watch, run } = await watchRun(userIssuesDeps(env, () => Promise.resolve(null)));
      await record(run);
      return watch ? watch.look.length + (watch.back?.length ?? 0) : 0;
    },
    take: async (quarter, look) => {
      const { data, error } = await serviceClient(env).rpc('ops_agents_take', { p_quarter: quarter, p_look: look });
      if (error?.code === NOT_THERE) return null;
      if (error) throw Object.assign(new Error(`ops_agents_take: ${error.message}`), { code: error.code });
      return data as AgentStart[];
    },
    start: (workflow, inputs) => startRun(env.OPS_RUN_GITHUB_TOKEN, workflow, fetch, inputs),
    said: async (id, result) => {
      const { error } = await serviceClient(env).rpc('ops_agent_started', { p_id: id, p_workflow: null, p_result: result });
      if (error) throw Object.assign(new Error(`ops_agent_started: ${error.message}`), { code: error.code });
    },
    now: () => Date.now()
  };
  const run = await startAgents(deps, new Date(scheduledTime).getUTCMinutes() % 15 === 0);
  if (run) await record(run);
}
