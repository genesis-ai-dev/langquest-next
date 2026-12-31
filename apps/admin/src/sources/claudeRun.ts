import { githubApi, type GitHubEnv } from './githubApi';

/**
 * Where Claude is with an admin's instruction on a user issue, live
 * (docs/decisions/2026-12-08-a-card-shows-claudes-run-live.md): the run of
 * user-issues.yml that the instruction started (apps/web/worker/startRun.ts),
 * or the one that took it, read from GitHub's API while the card waits, and
 * told as the stages of the agent team's work on that one issue. A stage is a
 * job of the run: `watch` reads the instruction and hands it on; `fix (LAN-1)`
 * and the jobs after it are the issue's own. Each stage says whether it waits,
 * runs (with the step it is at), is done, was not needed, or failed. A question on a card or a page is told the same
 * way, from the steps of the one job of card-questions.yml that answers it.
 */

/** One stage of the work on the issue, in the order the run does them. */
interface RunStage {
  key: StageKey | QuestionKey;
  state: 'waiting' | 'running' | 'done' | 'skipped' | 'failed';
  startedAt: string | null;
  endedAt: string | null;
  /** The step the job is at while it runs: the workflow's own plain name for it. */
  now: string | null;
}

/**
 * What Claude read the admin's message as and the steps it chose for it
 * (docs/decisions/2026-12-14-claude-chooses-the-steps-for-each-message.md): Claude's own words, kept by the
 * Worker while the fix job runs (scripts/user-issues-steps.mjs). Null before Claude wrote them.
 */
export interface NotePlan {
  kind: string | null;
  steps: { words: string; state: 'waiting' | 'running' | 'done' | 'skipped' }[];
  at: string | null;
}

interface ClaudeRun {
  /** The run, or null when none started yet for the instruction. */
  run: { id: number; url: string; status: string; conclusion: string | null; createdAt: string } | null;
  stages: RunStage[];
  /** Claude's own steps for the message or the question, when it wrote them (index.ts adds them from the database). */
  plan?: NotePlan | null;
  /** When GitHub was read. */
  readAt: string;
}

/** The note's steps, from the database (migration 20261214180000_user_issue_note_steps.sql). */
export const NOTE_STEPS_SQL = `select diag.ops_user_issue_note_steps($1::text, $2::timestamptz) as v`;

/** The same for a question on a card or a page (migration 20261226211500_claudes_own_steps.sql). */
export const QUESTION_STEPS_SQL = `select diag.ops_card_question_steps($1::text, $2::timestamptz) as v`;

/** The steps as the page may show them: only what has the shape the Worker kept; null for anything else. */
export function planOf(raw: unknown): NotePlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const steps = (Array.isArray(o['steps']) ? o['steps'] : [])
    .filter((x): x is { words: string; state: NotePlan['steps'][number]['state'] } =>
      !!x && typeof x === 'object' && typeof (x as Record<string, unknown>)['words'] === 'string' && ['waiting', 'running', 'done', 'skipped'].includes(String((x as Record<string, unknown>)['state'])))
    .map((x) => ({ words: x.words.slice(0, 120), state: x.state }))
    .slice(0, 12);
  if (!steps.length) return null;
  return { kind: typeof o['kind'] === 'string' ? o['kind'].slice(0, 80) : null, steps, at: typeof o['at'] === 'string' ? o['at'] : null };
}

/** The jobs of user-issues.yml that work on one issue, in order: their names before " (LAN-1)". */
const STAGE_KEYS = ['watch', 'fix', 'check', 'picture', 'vet', 'open'] as const;
type StageKey = (typeof STAGE_KEYS)[number];

interface GhStep { name: string; status: string; conclusion: string | null; started_at: string | null; completed_at: string | null }
interface GhJob { name: string; status: string; conclusion: string | null; started_at: string | null; completed_at: string | null; steps?: GhStep[] }
interface GhRun { id: number; html_url: string; status: string; conclusion: string | null; created_at: string; event: string }

/** Steps every job has, which say nothing about the work: they never show as the step a job is at. */
const PLUMBING = /^(Set up job|Complete job|Post |Run actions\/)/;

/**
 * The step of each stage after the manager's that does the stage's work, by its name in user-issues.yml
 * (apps/admin/test/claudeRun.test.ts reads the workflow for them). A job whose work step was skipped did
 * nothing for the message: Claude wrote no change (a question, a choice), so the stage was not needed.
 * `open` opens a pull request only for a change: it is not needed when `check` had no change to test.
 */
export const WORK_STEPS: Partial<Record<StageKey, RegExp>> = {
  check: /^(Typecheck|The manager's probe)$/,
  picture: /^The screen without the change$/,
  vet: /^The reviewer reads the change$/
};
const CHANGE_STEP = /^Typecheck$/;
const ran = (s: GhStep) => s.status === 'completed' && s.conclusion !== 'skipped';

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
  const checkJob = jobs.find((j) => stageOf(j, issue) === 'check');
  return STAGE_KEYS.map((key) => {
    const job = jobs.find((j) => stageOf(j, issue) === key);
    if (!job) return { key, state: runDone ? 'skipped' : 'waiting', startedAt: null, endedAt: null, now: null };
    const work = WORK_STEPS[key];
    // A job that ended well without its work step, or the pull request's job when there was no change to test.
    const idle = job.status === 'completed' && job.conclusion === 'success' && (work
      ? !(job.steps || []).some((s) => work.test(s.name) && ran(s))
      : key === 'open' && !!checkJob && checkJob.status === 'completed' && !(checkJob.steps || []).some((s) => CHANGE_STEP.test(s.name) && ran(s)));
    const state: RunStage['state'] = job.status !== 'completed' ? (job.status === 'in_progress' ? 'running' : 'waiting')
      : idle ? 'skipped' : job.conclusion === 'success' ? 'done' : job.conclusion === 'skipped' ? 'skipped' : 'failed';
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
/** The steps of card-questions.yml's job that a person waits for, by their names in the workflow; the first one ends when Claude can start. */
export const QUESTION_STEPS = {
  machine: /^The questions that wait$/,
  answer: /^Claude answers from the code/,
  web: /^Claude looks them up on the web$/,
  words: /^Claude mends the answers' words$/,
  send: /^Make the changes to issues/
} as const;
type QuestionKey = keyof typeof QUESTION_STEPS;

/** The stages of a question's run, from the steps of its job; before GitHub gives the job a machine, all of them wait but the first. */
export function questionStages(run: Pick<GhRun, 'created_at' | 'status'>, job: GhJob | undefined): RunStage[] {
  return (Object.keys(QUESTION_STEPS) as QuestionKey[]).map((key) => {
    const step = (job?.steps ?? []).find((s) => QUESTION_STEPS[key].test(s.name));
    const state: RunStage['state'] = step?.status === 'completed' ? (step.conclusion === 'skipped' ? 'skipped' : step.conclusion === 'failure' ? 'failed' : 'done')
      : key === 'machine' ? (run.status === 'completed' ? 'failed' : 'running') : step?.status === 'in_progress' ? 'running' : run.status === 'completed' ? 'skipped' : 'waiting';
    return { key, state, startedAt: key === 'machine' ? run.created_at : step?.started_at ?? null, endedAt: step?.completed_at ?? null, now: null };
  });
}

/** `issue` null: a question on a card or a page, `card`. */
interface RunAsk { issue: string | null; card: string | null; since: number; run: number | null }
const CARD = /^(line|page):[^\u0000-\u001f\u007f]{1,200}$/;
/** What the page may ask: the issue (or a question on a card), when the instruction was sent, and the run that took it when the page knows it. */
export function runAsk(params: URLSearchParams): RunAsk | { error: string } {
  const issue = params.get('question') === '1' ? null : params.get('issue') ?? '';
  const since = Date.parse(params.get('since') ?? '');
  const run = params.get('run');
  if (issue !== null && !ISSUE.test(issue)) return { error: 'issue is an issue such as LAN-12' };
  if (!Number.isFinite(since) || since < Date.now() - 6 * 3_600_000) return { error: 'since is a time in the last 6 hours' };
  if (run !== null && !/^[0-9]{1,15}$/.test(run)) return { error: 'run is the number of a run' };
  // A page loaded before the questions had steps names no card: its question shows none.
  const card = issue === null ? params.get('card') : null;
  if (card !== null && !CARD.test(card)) return { error: 'card is a card or a page of the dashboard' };
  return { issue, card, since, run: run === null ? null : Number(run) };
}

/** Reads the run and its jobs on GitHub. */
export async function claudeRun(env: GitHubEnv, ask: RunAsk, fetcher: typeof fetch = fetch): Promise<ClaudeRun> {
  const gh = githubApi(env, fetcher);
  const readAt = new Date().toISOString();
  let run: GhRun | null;
  if (ask.run) run = await gh<GhRun>(`/actions/runs/${ask.run}`, 'GitHub run');
  else {
    const from = new Date(ask.since - 60_000).toISOString().replace(/\.\d+Z$/, 'Z');
    const list = await gh<{ workflow_runs: GhRun[] }>(`/actions/workflows/${ask.issue === null ? 'card-questions' : 'user-issues'}.yml/runs?per_page=10&created=${encodeURIComponent('>=' + from)}`, 'GitHub runs');
    run = pickRun(list.workflow_runs || [], ask.since);
  }
  if (!run) return { run: null, stages: ask.issue === null ? [] : runStages([], ask.issue, false), readAt };
  const jobs = await gh<{ jobs: GhJob[] }>(`/actions/runs/${run.id}/jobs?per_page=100`, 'GitHub jobs');
  return {
    run: { id: run.id, url: run.html_url, status: run.status, conclusion: run.conclusion, createdAt: run.created_at },
    stages: ask.issue === null ? questionStages(run, (jobs.jobs || [])[0]) : runStages(jobs.jobs || [], ask.issue, run.status === 'completed'),
    readAt
  };
}
