import { githubApi, type GitHubEnv } from './githubApi';

/**
 * Where Claude is with an admin's instruction on a user issue, live
 * (docs/decisions/2026-12-08-a-card-shows-claudes-run-live.md): the run of
 * user-issues.yml that the instruction started (apps/web/worker/startRun.ts),
 * or the one that took it, read from GitHub's API while the card waits, and
 * told as the stages of the agent team's work on that one issue. A stage is a
 * job of the run: `watch` reads the instruction and hands it on; `fix (LAN-1)`
 * and the jobs after it are the issue's own. Each stage says whether it waits,
 * runs (with the step it is at), is done, was not needed, or failed.
 */

/** One stage of the work on the issue, in the order the run does them. */
export interface RunStage {
  key: StageKey;
  state: 'waiting' | 'running' | 'done' | 'skipped' | 'failed';
  startedAt: string | null;
  endedAt: string | null;
  /** The step the job is at while it runs: the workflow's own plain name for it. */
  now: string | null;
}

export interface ClaudeRun {
  /** The run, or null when none started yet for the instruction. */
  run: { id: number; url: string; status: string; conclusion: string | null; createdAt: string } | null;
  stages: RunStage[];
  /** When GitHub was read. */
  readAt: string;
}

/** The jobs of user-issues.yml that work on one issue, in order: their names before " (LAN-1)". */
export const STAGE_KEYS = ['watch', 'fix', 'check', 'picture', 'vet', 'open'] as const;
export type StageKey = (typeof STAGE_KEYS)[number];

interface GhStep { name: string; status: string; conclusion: string | null; started_at: string | null; completed_at: string | null }
interface GhJob { name: string; status: string; conclusion: string | null; started_at: string | null; completed_at: string | null; steps?: GhStep[] }
interface GhRun { id: number; html_url: string; status: string; conclusion: string | null; created_at: string; event: string }

/** Steps every job has, which say nothing about the work: they never show as the step a job is at. */
const PLUMBING = /^(Set up job|Complete job|Post |Run actions\/)/;

/** A job's stage, or null for a job that is not about this issue (follow, research, another issue's fix). */
export function stageOf(job: Pick<GhJob, 'name'>, issue: string): StageKey | null {
  if (job.name === 'watch') return 'watch';
  const m = /^([a-z]+) \(([A-Z]{1,10}-[0-9]{1,7})\)$/.exec(job.name);
  if (!m || m[2] !== issue) return null;
  return (STAGE_KEYS as readonly string[]).includes(m[1]!) ? (m[1] as StageKey) : null;
}

/**
 * The stages of a run for one issue. A stage whose job has not started yet waits; GitHub lists a matrix
 * job only once the job before it ended, so a stage with no job waits too, until the run ended, when it
 * was not needed. The step a running job is at: the last one that started, past the steps every job has.
 */
export function runStages(jobs: GhJob[], issue: string, runDone: boolean): RunStage[] {
  return STAGE_KEYS.map((key) => {
    const job = jobs.find((j) => stageOf(j, issue) === key);
    if (!job) return { key, state: runDone ? 'skipped' : 'waiting', startedAt: null, endedAt: null, now: null };
    const state: RunStage['state'] = job.status !== 'completed' ? (job.status === 'in_progress' ? 'running' : 'waiting')
      : job.conclusion === 'success' ? 'done' : job.conclusion === 'skipped' ? 'skipped' : 'failed';
    const at = (job.steps || []).filter((s) => !PLUMBING.test(s.name) && (s.status === 'in_progress' || s.status === 'completed') && s.conclusion !== 'skipped');
    const now = state === 'running' ? (at.find((s) => s.status === 'in_progress') || at[at.length - 1])?.name ?? null : null;
    return { key, state, startedAt: job.started_at, endedAt: state === 'running' || state === 'waiting' ? null : job.completed_at, now };
  });
}

/**
 * The run for an instruction sent at `since`: the given run (the one that took the instruction), or else
 * the first run of user-issues.yml that started at most a minute before it (the Worker starts it at once).
 */
export function pickRun(runs: GhRun[], since: number): GhRun | null {
  // A run the Worker started for the send comes first: a scheduled run that began just before the send did not read it.
  const late = runs.filter((r) => Date.parse(r.created_at) >= since - 60_000).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  return late.find((r) => r.event === 'workflow_dispatch') ?? late.find((r) => Date.parse(r.created_at) >= since) ?? null;
}

const ISSUE = /^[A-Z]{1,10}-[0-9]{1,7}$/;
/** What the page may ask: the issue, when the instruction was sent, and the run that took it when the page knows it. */
export function runAsk(params: URLSearchParams): { issue: string; since: number; run: number | null } | { error: string } {
  const issue = params.get('issue') ?? '';
  const since = Date.parse(params.get('since') ?? '');
  const run = params.get('run');
  if (!ISSUE.test(issue)) return { error: 'issue is a Linear id, such as LAN-12' };
  if (!Number.isFinite(since) || since < Date.now() - 6 * 3_600_000) return { error: 'since is a time in the last 6 hours' };
  if (run !== null && !/^[0-9]{1,15}$/.test(run)) return { error: 'run is the number of a run' };
  return { issue, since, run: run === null ? null : Number(run) };
}

/** Reads the run and its jobs on GitHub. */
export async function claudeRun(env: GitHubEnv, ask: { issue: string; since: number; run: number | null }, fetcher: typeof fetch = fetch): Promise<ClaudeRun> {
  const gh = githubApi(env, fetcher);
  const readAt = new Date().toISOString();
  let run: GhRun | null;
  if (ask.run) run = await gh<GhRun>(`/actions/runs/${ask.run}`, 'GitHub run');
  else {
    const from = new Date(ask.since - 60_000).toISOString().replace(/\.\d+Z$/, 'Z');
    const list = await gh<{ workflow_runs: GhRun[] }>(`/actions/workflows/user-issues.yml/runs?per_page=10&created=${encodeURIComponent('>=' + from)}`, 'GitHub runs');
    run = pickRun(list.workflow_runs || [], ask.since);
  }
  if (!run) return { run: null, stages: runStages([], ask.issue, false), readAt };
  const jobs = await gh<{ jobs: GhJob[] }>(`/actions/runs/${run.id}/jobs?per_page=100`, 'GitHub jobs');
  return {
    run: { id: run.id, url: run.html_url, status: run.status, conclusion: run.conclusion, createdAt: run.created_at },
    stages: runStages(jobs.jobs || [], ask.issue, run.status === 'completed'),
    readAt
  };
}
