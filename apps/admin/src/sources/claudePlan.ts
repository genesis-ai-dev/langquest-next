import { ok, type Section } from '../section';
import { githubApi, type GitHubEnv } from './githubApi';

/**
 * How much of this week's Frontier Claude plan is used, for the small
 * monitor on the Overview
 * (docs/decisions/2026-11-21-the-overview-shows-the-frontier-claude-plan.md).
 * claude-plan.yml reads it every hour with the agent team's token
 * (scripts/claude-plan.mjs) and leaves it as an annotation titled
 * "Claude plan" on its run; this reads the latest run's. The Worker holds no
 * Claude token. A reading that could not be made says why; nothing is ever
 * shown as zero. `status` is what Claude Code said of the plan when it was
 * read: `rejected` while a window is full, so the page can say the plan is
 * used up and hold what would be lost
 * (docs/decisions/2026-12-21-the-dashboard-says-when-claudes-plan-is-used-up.md).
 */
const PLAN_WORKFLOW = 'claude-plan.yml';
const PLAN_JOB = 'read';
const TITLE = 'Claude plan';

interface PlanWindow { used: number; resetsAt: string }
interface PlanReading { week: PlanWindow | null; fiveHour: PlanWindow | null; status: string | null; readAt: string | null; said: string | null }
interface ClaudePlan extends PlanReading {
  repo: string;
  run: { url: string; at: string; conclusion: string | null } | null;
}

interface Runs { workflow_runs: { id: number; created_at: string; html_url: string; status: string; conclusion: string | null }[] }
/**
 * How many of the newest runs to read for the latest finished one. GitHub's
 * `status=completed` filter can leave out a finished run for a day or more
 * (LAN-402), so the page asks without it and skips the runs still going.
 */
const NEWEST = 5;
interface Jobs { jobs: { id: number; name: string }[] }
interface Annotation { title: string | null; message: string }

const windowOf = (w: unknown): PlanWindow | null => {
  const x = w as { used?: unknown; resetsAt?: unknown } | null;
  return x && typeof x.used === 'number' && Number.isFinite(x.used) && typeof x.resetsAt === 'string' && !Number.isNaN(Date.parse(x.resetsAt))
    ? { used: x.used, resetsAt: x.resetsAt } : null;
};

/** One annotation as scripts/claude-plan.mjs `annotation` writes it, or null when it is not one. */
export function parsePlan(title: string | null, message: string): PlanReading | null {
  if (title !== TITLE) return null;
  const none = /^No reading:\s*(.*)$/s.exec(message.trim());
  if (none) return { week: null, fiveHour: null, status: null, readAt: null, said: none[1]!.trim() || 'no reading' };
  try {
    const r = JSON.parse(message) as { week?: unknown; fiveHour?: unknown; status?: unknown; readAt?: unknown };
    // One of Claude Code's few words (allowed, allowed_warning, rejected), never free text.
    const status = typeof r.status === 'string' && /^[a-z_]{1,40}$/.test(r.status) ? r.status : null;
    return { week: windowOf(r.week), fiveHour: windowOf(r.fiveHour), status, readAt: typeof r.readAt === 'string' ? r.readAt : null, said: null };
  } catch {
    return null;
  }
}

const NONE: PlanReading = { week: null, fiveHour: null, status: null, readAt: null, said: null };

export async function claudePlanSection(env: GitHubEnv, fetcher: typeof fetch = fetch): Promise<Section<ClaudePlan>> {
  const gh = githubApi(env, fetcher);
  let latest: Runs['workflow_runs'][number] | undefined;
  try {
    latest = (await gh<Runs>(`/actions/workflows/${PLAN_WORKFLOW}/runs?branch=main&per_page=${NEWEST}`, 'GitHub plan runs')).workflow_runs
      .find((r) => r.status === 'completed');
  } catch (e) {
    // Before the workflow is on main, GitHub does not know it.
    if (!/HTTP 404/.test((e as Error).message)) throw e;
  }
  if (!latest) return ok({ repo: env.GITHUB_REPO, run: null, ...NONE, said: 'The plan has not been read yet.' });
  const run = { url: latest.html_url, at: latest.created_at, conclusion: latest.conclusion };
  const job = (await gh<Jobs>(`/actions/runs/${latest.id}/jobs?filter=latest&per_page=20`, 'GitHub jobs')).jobs.find((j) => j.name === PLAN_JOB);
  const reading = job
    ? (await gh<Annotation[]>(`/check-runs/${job.id}/annotations`, 'GitHub annotations')).map((a) => parsePlan(a.title, a.message)).find((r) => r !== null) ?? null
    : null;
  return ok({ repo: env.GITHUB_REPO, run, ...(reading ?? { ...NONE, said: `The latest run left no reading (it ended ${latest.conclusion ?? 'without a result'}).` }) });
}
