import { WORKFLOW_RECHECK } from '../alertKinds';
import { hoursAgo, ok, type Alert, type Section } from '../section';
import { githubApi, type GitHubEnv } from './githubApi';
import { NIGHTLIES, parseLine } from './nightly';

export { githubApi, type GitHubEnv };

/**
 * The code and what runs it: which commit the web app serves (its
 * /version.json) against `main` on GitHub, and the latest run of each
 * GitHub Actions workflow on `main`, read workflow by workflow so one that
 * runs every few minutes cannot push the others out of a list of runs. Merging to `main` deploys, so a web app
 * left behind `main` is a deploy that failed (every Workers Build failed
 * from 2026-10-16 to 10-19; docs/cloudflare.md). A failed run that says what
 * only a person can fix (Gemini's credit, a key or token refused) is a
 * problem with the page that fixes it, read from its annotations.
 * No logins or emails are kept from GitHub's answers.
 */

interface Commit { sha: string; commit: { message: string; committer: { date: string } | null } }
interface Compare { status: string; ahead_by: number; behind_by: number; files?: { filename: string }[] }
interface Runs { workflow_runs: { id: number; name: string | null; display_title?: string; path?: string; status: string | null; conclusion: string | null; head_sha: string; created_at: string; html_url: string; event: string; run_number: number }[] }
interface Workflows { workflows: { id: number; name: string; path: string; state: string }[] }
interface Jobs { jobs: { id: number; name: string; conclusion: string | null }[] }
interface Annotation { title: string | null; message: string; annotation_level: string }

interface Run {
  id: number; workflow: string; path?: string | undefined; status: string; conclusion: string | null; sha: string; at: string; url: string; event: string; number: number;
  /** A failed scheduled run of a nightly test workflow whose failed jobs the Nightly tests part says (sources/nightly.ts): no alert here. */
  nightly?: boolean;
  /** A failed filming of the tutorial videos that got to its end in every language (saidByFilms): Tutorial videos says each video that failed or was held, no alert here. */
  films?: boolean;
}

/**
 * What only a person can fix, as a failed run says it: an annotation titled
 * "Needs you: <what>" (e2e/tutorials/needs-you.mjs, tutorial-review.yml),
 * whose message ends with the page that fixes it.
 */
interface NeedsYou { workflow: string; what: string; text: string; link: string }

export interface Code {
  repo: string;
  /** The newest commit on main; title and pr come from its pull request (commitTitle). */
  main: { sha: string; at: string | null; title: string; pr?: number | null };
  /** What the web app serves: its commit, and that commit's title, pull request and time when it is not main's. */
  live: { url: string; build: string | null; error?: string; title?: string; pr?: number | null; at?: string | null };
  /** Commits on main the web app does not have yet; null when unknown. */
  behind: number | null;
  /** Whether those commits change a file the web app is built from (APP_BUILD_PATHS); null when unknown. */
  appChanged: boolean | null;
  runs: Run[];
  /** From the latest failed run of each workflow; empty when none failed or none said. */
  needsYou: NeedsYou[];
}

/**
 * What the app Worker's Workers Build watches (docs/cloudflare.md): a merge
 * that changes none of these, such as one for the ops dashboard alone,
 * builds nothing, so the web app rightly stays on an older commit. A path
 * ending in `/` stands for everything under it.
 */
export const APP_BUILD_PATHS = ['apps/web/', 'apps/mobile/', 'packages/core/', 'packages/sync/', 'server/',
  'package.json', 'package-lock.json', 'scripts/cloudflare-deploy.mjs', 'scripts/build-jobs.mjs',
  'scripts/watch-model.mjs', 'scripts/linear-client.mjs'];

/**
 * A commit's title as people know it, the title of its pull request: a merge
 * commit says "Merge pull request #n from …" and puts the title on the next
 * line; a squash ends its first line with "(#n)".
 */
export function commitTitle(message: string): { title: string; pr: number | null } {
  const lines = message.split('\n').map((l) => l.trim());
  const first = lines[0] ?? '';
  const merge = /^Merge pull request #(\d+)/.exec(first);
  if (merge) return { title: (lines.slice(1).find(Boolean) ?? first).slice(0, 140), pr: Number(merge[1]) };
  const squash = /\s*\(#(\d+)\)$/.exec(first);
  return { title: (squash ? first.slice(0, squash.index) : first).slice(0, 140), pr: squash ? Number(squash[1]) : null };
}

/** GitHub lists at most this many files in a comparison; a full list may have left one out. */
const COMPARE_FILE_LIMIT = 300;

/** Whether a comparison's files include one the web app is built from; null when GitHub's list may be cut short. */
export function changesApp(files: readonly { filename: string }[] | undefined): boolean | null {
  if (!files) return null;
  if (files.some((f) => APP_BUILD_PATHS.some((p) => (p.endsWith('/') ? f.filename.startsWith(p) : f.filename === p)))) return true;
  return files.length >= COMPARE_FILE_LIMIT ? null : false;
}

/**
 * This repository's own workflows that GitHub still runs. Dependabot's and
 * CodeQL's (`dynamic/…`) are not ours. Each is read on its own: in one list
 * of main's latest runs, the watch for user issues (every 15 minutes,
 * decisions.md 202) and release-branches (hourly) left out every run older
 * than about 8 hours, the nightly tests among them.
 */
export const ownWorkflows = (w: Workflows['workflows']) => w.filter((x) => x.state === 'active' && x.path.startsWith('.github/workflows/'));

/**
 * How phone-tests.yml names a phone check (its run-name): the fix team tries
 * an unmerged change on the phones, in a run GitHub lists on main
 * (scripts/agent-phones.mjs). It says nothing of main's own code.
 */
export const PHONE_CHECK = 'Phone check ';
const phoneCheck = (r: Runs['workflow_runs'][number]) => r.event === 'workflow_dispatch' && (r.display_title ?? '').startsWith(PHONE_CHECK);
/** How many runs to read for the latest that is not a phone check: at most 7 checks came in a row by 2026-12-26. */
const PHONE_RUNS = 20;

/**
 * Whether the Nightly tests part already says why this run failed: a
 * scheduled run of a nightly test workflow whose every failed job is one its
 * lines cover. Any other job failing there (checks, the flake report) is
 * still said here.
 */
export function saidByNightly(run: Pick<Run, 'event' | 'path'>, failedJobs: readonly string[]): boolean {
  const n = NIGHTLIES.find((x) => run.path === `.github/workflows/${x.workflow}`);
  return run.event === 'schedule' && n !== undefined && failedJobs.length > 0 && failedJobs.every((j) => n.covers.test(j));
}

/** The filming of the tutorial videos (docs/tutorial-videos.md). */
const FILMING = '.github/workflows/tutorials.yml';

/**
 * Whether the Tutorial videos page already says why this filming failed. A video that failed or was held turns its
 * language's job red and has a card of its own there, and the job then leaves the line "Passed" (nightly-report.mjs
 * filmsStatus): the night got to its end and kept its films. Every failed job must have left that line. `lines` has
 * the annotations of each failed job; one that broke, or stopped before it left a line, is still said here.
 */
export function saidByFilms(run: Pick<Run, 'path'>, lines: readonly (readonly Pick<Annotation, 'title' | 'message'>[])[]): boolean {
  return run.path === FILMING && lines.length > 0 && lines.every((job) => {
    const said = job.map((a) => parseLine(a.title, a.message)).filter((l) => l !== null);
    return said.length > 0 && said.every((l) => !l.failed);
  });
}

/** How long a merge may take to reach the web app before it counts as stuck: the export alone takes a few minutes. */
export const DEPLOY_GRACE_H = 0.75;

export function codeAlerts(code: Code, now = Date.now()): Alert[] {
  const out: Alert[] = [];
  const host = new URL(code.live.url).host;
  if (code.live.build === null) {
    out.push({ level: 'urgent', key: 'version-json-down', text: `${host}/version.json did not answer${code.live.error ? ` (${code.live.error})` : ''}.` });
  } else if (!code.main.sha.startsWith(code.live.build) && code.behind !== 0 && code.appChanged !== false) {
    const age = hoursAgo(code.main.at, now);
    if (age === null || age > DEPLOY_GRACE_H) {
      const count = code.behind === null ? 'newer commits' : `${code.behind} newer commit${code.behind === 1 ? '' : 's'}`;
      out.push({ level: 'problem', key: 'deploy-behind', text: `${host} still serves ${code.live.build.slice(0, 8)}, but main has ${count} (latest ${age === null ? 'at an unknown time' : `${Math.round(age)} h ago`}). The deploy on merge may be failing: check Workers Builds.` });
    }
  }
  for (const n of code.needsYou) {
    out.push({ level: 'problem', key: 'needs-you', subject: n.what, text: `${n.what}: ${n.text} (GitHub workflow "${n.workflow}")`, link: n.link });
  }
  for (const r of code.runs) {
    if (failedRun(r) && !r.nightly && !r.films && !code.needsYou.some((n) => n.workflow === r.workflow)) {
      const recheck = WORKFLOW_RECHECK[(r.path ?? '').replace('.github/workflows/', '')];
      out.push({ level: 'watch', key: 'workflow-failed', subject: r.workflow, text: `GitHub workflow "${r.workflow}" failed on main (run ${r.number}, ${r.event}).`, link: r.url, ...(recheck ? { recheck } : {}) });
    }
  }
  return out;
}

const FAILED_JOB = new Set(['failure', 'timed_out', 'cancelled']);
const failedRun = (r: Run) => r.conclusion === 'failure' || r.conclusion === 'timed_out' || r.conclusion === 'startup_failure';

/** A run's "Needs you" annotations, once each, with the link its message ends with (or the run's own). */
export function needsYouOf(run: Run, annotations: readonly Annotation[]): NeedsYou[] {
  const out = new Map<string, NeedsYou>();
  for (const a of annotations) {
    const what = /^Needs you:\s*(.+)$/.exec(a.title ?? '')?.[1]?.trim();
    if (!what || out.has(what)) continue;
    const link = /\s(https:\/\/\S+)\s*$/.exec(a.message)?.[1];
    out.set(what, { workflow: run.workflow, what, text: (link ? a.message.slice(0, a.message.lastIndexOf(link)) : a.message).trim(), link: link ?? run.url });
  }
  return [...out.values()];
}

/** How many of a run's failed jobs are read for what needs a person: each tutorials job says the same account's problem. The filming's are all read, for saidByFilms. */
const JOBS_READ = 3;

/**
 * Runs of this repository's own code on main, whose words the page may show:
 * a pull request from a fork can name its branch main too, so its runs are
 * never read for what to tell staff.
 */
export const OWN_EVENTS = new Set(['push', 'schedule', 'workflow_dispatch']);

/** The latest run of each workflow, newest first. Dependabot's and CodeQL's own runs (`dynamic`) are left out: they are not ours. */
export function latestPerWorkflow(runs: Runs['workflow_runs']): Run[] {
  const seen = new Set<string>();
  const out: Run[] = [];
  for (const r of runs) {
    if (r.event === 'dynamic') continue;
    const name = r.name ?? 'workflow';
    if (seen.has(name)) continue;
    seen.add(name);
    out.push({ id: r.id, workflow: name, path: r.path, status: r.status ?? 'unknown', conclusion: r.conclusion, sha: r.head_sha.slice(0, 8), at: r.created_at, url: r.html_url, event: r.event, number: r.run_number });
  }
  return out;
}

export async function codeSection(env: GitHubEnv & { APP_URL: string }, fetcher: typeof fetch = fetch): Promise<Section<Code>> {
  const gh = githubApi(env, fetcher);

  const liveUrl = `${env.APP_URL.replace(/\/+$/, '')}/version.json`;
  const live = fetcher(liveUrl, { signal: AbortSignal.timeout(8000) })
    .then(async (r) => (r.ok ? { build: String(((await r.json()) as { build?: unknown }).build ?? '') || null } : { build: null, error: `HTTP ${r.status}` }))
    .catch((e: unknown) => ({ build: null, error: e instanceof Error ? e.name : 'no answer' }));
  // The latest run on main of each workflow, one call each, a phone check aside; a workflow that cannot be read is left out.
  const latestRuns = gh<Workflows>('/actions/workflows?per_page=100', 'GitHub workflows').then((w) => Promise.all(ownWorkflows(w.workflows)
    .map((f) => gh<Runs>(`/actions/workflows/${f.id}/runs?branch=main&per_page=${f.path.endsWith('/phone-tests.yml') ? PHONE_RUNS : 1}`, 'GitHub Actions')
      // The workflow's name, not the run's: one with a run-name gives each run a name of its own.
      .then((r) => r.workflow_runs.filter((x) => !phoneCheck(x)).map((x) => ({ ...x, name: f.name })), () => [])))).then((r) => r.flat());
  const [head, runs, liveBuild] = await Promise.all([gh<Commit>('/commits/main', 'GitHub main'), latestRuns, live]);
  let behind: number | null = null;
  let appChanged: boolean | null = null;
  let served: { title?: string; pr?: number | null; at?: string | null } = {};
  if (liveBuild.build && head.sha.startsWith(liveBuild.build)) { behind = 0; appChanged = false; }
  else if (liveBuild.build) {
    // The served commit's own title and time, so the page names the change it runs; a commit that cannot be read keeps its id alone.
    const [compare, commit] = await Promise.all([gh<Compare>(`/compare/${liveBuild.build}...${head.sha}`, 'GitHub compare').catch(() => null),
      gh<Commit>(`/commits/${liveBuild.build}`, 'GitHub commit').catch(() => null)]);
    behind = compare?.ahead_by ?? null;
    appChanged = compare ? changesApp(compare.files) : null;
    if (commit) served = { ...commitTitle(commit.commit.message), at: commit.commit.committer?.date ?? null };
  }
  const latest = latestPerWorkflow([...runs].sort((a, b) => b.created_at.localeCompare(a.created_at)));
  // A failed run's failed jobs: whether Nightly tests or Tutorial videos says them, and the first few read for what only a person can fix.
  // A source that cannot read them keeps the plain failure.
  const needsYou = (await Promise.all(latest.filter((r) => failedRun(r) && OWN_EVENTS.has(r.event)).map(async (run) => {
    const jobs = await gh<Jobs>(`/actions/runs/${run.id}/jobs?filter=latest&per_page=100`, 'GitHub jobs').catch(() => ({ jobs: [] }));
    const failed = jobs.jobs.filter((j) => j.conclusion !== null && FAILED_JOB.has(j.conclusion));
    run.nightly = saidByNightly(run, failed.map((j) => j.name));
    const read = run.path === FILMING ? failed : failed.filter((j) => j.conclusion === 'failure').slice(0, JOBS_READ);
    const annotations = await Promise.all(read.map((j) => gh<Annotation[]>(`/check-runs/${j.id}/annotations`, 'GitHub annotations').catch(() => [])));
    run.films = saidByFilms(run, annotations);
    return needsYouOf(run, annotations.flat());
  }))).flat();
  const code: Code = {
    repo: env.GITHUB_REPO,
    main: { sha: head.sha, at: head.commit.committer?.date ?? null, ...commitTitle(head.commit.message) },
    live: { url: env.APP_URL, ...liveBuild, ...served },
    behind,
    appChanged,
    runs: latest,
    needsYou
  };
  return ok(code, codeAlerts(code));
}
