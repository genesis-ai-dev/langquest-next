import { ok, type Section } from '../section';
import { githubApi, type GitHubEnv } from './githubApi';

/**
 * The pull requests that name a Linear issue (LAN-284) in their title or
 * body, as every commit from an issue already does (AGENTS.md): open ones
 * and those merged in the last 14 days, newest updated first. Each line of
 * the dashboard has a Linear issue (alertKinds.ts), so a pull request that
 * names it is that line's fix, seen at once, before the watch next reads
 * Linear (docs/decisions/2026-11-17-each-ops-line-has-a-linear-issue.md).
 * Only numbers, titles, times and issue ids are kept, never a login.
 */

export interface FixPr {
  number: number;
  title: string;
  url: string;
  state: 'open' | 'merged';
  mergedAt: string | null;
  /** Linear issues its title or body names. */
  issues: string[];
  /** An open pull request that is a draft. */
  draft?: boolean;
  /** An open pull request that the fix team made (TEAM_BRANCH). */
  team?: boolean;
  /**
   * An open pull request that cannot merge because it conflicts with main (GitHub's mergeable_state "dirty"). A card
   * then says so, never that it merges when its checks pass (LAN-295's card, 2026-12-16).
   */
  conflict?: boolean;
  /** An open pull request that merges by itself when its checks pass: auto-merge is on (the merge started). */
  autoMerge?: boolean;
  /**
   * The checks of an open pull request whose merge started, on its newest commit: running, failed (one failed, so the
   * merge waits), or passed (the merge queue has it). The card shows it as a dot (pageTrack.ts).
   */
  checks?: 'running' | 'failed' | 'passed';
  /** When auto-merge was turned on: from then the issue waits on the checks, not on a person (pageIssueLine.ts). */
  mergeStartedAt?: string;
  /** When that state of the checks began: the first check started, one failed, or the merge queue took it. */
  checksAt?: string;
  /** An open pull request that merges by itself after this time, when no person stops it (MERGES_AFTER). */
  mergesAt?: string;
  /** The daily check found a fault or a simpler way in it, and Claude writes it again now (beingRewritten). */
  rewriting?: boolean;
}

interface Fixes {
  repo: string; since: string; prs: FixPr[];
  /** The number of every open pull request, also one that changed longer ago than prs goes back or that names no issue. */
  open: number[];
}

interface Pull { number: number; title: string; html_url: string; state: string; merged_at: string | null; updated_at: string; body: string | null; base?: { ref: string }; draft?: boolean; auto_merge?: unknown; head?: { sha?: string; ref?: string } }

/** How far back a merged fix counts: a line fixed longer ago that still shows is a new problem. */
export const FIX_DAYS = 14;
/** Pages of 100 pull requests, newest updated first: three hold about 14 days at this repository's pace. */
const PAGES = 3;
const MAX_ISSUES = 40;
/** The branch of a fix that the fix team wrote (scripts/user-issues-fix.mjs FIX_BRANCH). */
const TEAM_BRANCH = /^user-issue\/lan-[0-9]{1,7}$/i;
/** A Linear issue id; the team's key is LAN (scripts/linear-sync.mjs TEAM_KEY). */
const ISSUE = /\bLAN-\d{1,7}\b/g;

/** The line the fix team writes at the top of a pull request that merges by itself after a time (docs/admin.md, "Your questions"). */
const MERGES_AFTER = /<!--\s*agent-team: merges after (\d{4}-\d{2}-\d{2}T[0-9:.]+Z)\s*-->/;
/** That time, read only from the first three lines of a body: a quote of the line further down promises nothing. '' for none. */
export function mergesAfter(body: string | null | undefined): string {
  const at = Date.parse(MERGES_AFTER.exec(String(body ?? '').split('\n', 3).join('\n'))?.[1] ?? '');
  return Number.isFinite(at) ? new Date(at).toISOString() : '';
}

/** The two lines of the daily check (scripts/waiting-fixes.mjs): what it found, and for which check the fix went back to Claude. */
const CHECKED = /<!-- agent-team: checked (\S+) [0-9a-f]{7,40} (?:repair|simpler) -->/;
const AGAIN = /<!-- agent-team: again \d+ (\S+) -->/;
/** A try of Claude's that takes longer than this ended without a word: a person sees the question again. */
const REWRITE_HOURS = 12;
/** Whether Claude writes this waiting fix again now: given back for its last check, and no word yet of what came of it. */
export function beingRewritten(body: string | null | undefined, now = Date.now()): boolean {
  const text = String(body ?? ''), at = CHECKED.exec(text)?.[1];
  return !!at && AGAIN.exec(text)?.[1] === at && !text.includes(' **Then:** ') && now - Date.parse(at) < REWRITE_HOURS * 3600_000;
}

/** The Linear issues a title and body name, each once. */
export function namedIssues(...texts: (string | null | undefined)[]): string[] {
  return [...new Set(texts.flatMap((t) => String(t ?? '').match(ISSUE) ?? []))].slice(0, MAX_ISSUES);
}

export function fixPrs(pulls: Pull[], now = Date.now()): FixPr[] {
  const since = now - FIX_DAYS * 86_400_000;
  return pulls.flatMap((p): FixPr[] => {
    const merged = p.merged_at !== null;
    if (p.state !== 'open' && !merged) return [];
    // A copy onto a release branch (decisions.md 155) is not the fix: the merge into main is.
    if (p.base && p.base.ref !== 'main') return [];
    if (merged && Date.parse(p.merged_at!) < since) return [];
    const issues = namedIssues(p.title, p.body);
    if (!issues.length) return [];
    const mergesAt = merged ? '' : mergesAfter(p.body);
    return [{ number: p.number, title: p.title.slice(0, 200), url: p.html_url, state: merged ? 'merged' : 'open', mergedAt: p.merged_at, issues, ...(!merged && p.draft ? { draft: true } : {}), ...(!merged && TEAM_BRANCH.test(p.head?.ref ?? '') ? { team: true } : {}),
      ...(!merged && p.auto_merge ? { autoMerge: true } : {}), ...(mergesAt ? { mergesAt } : {}), ...(!merged && beingRewritten(p.body, now) ? { rewriting: true } : {}) }];
  });
}

export async function fixesSection(env: GitHubEnv, fetcher: typeof fetch = fetch, now = Date.now()): Promise<Section<Fixes>> {
  const gh = githubApi(env, fetcher);
  const since = now - FIX_DAYS * 86_400_000;
  const pulls: Pull[] = [];
  for (let page = 1; page <= PAGES; page++) {
    const got = await gh<Pull[]>(`/pulls?state=all&sort=updated&direction=desc&per_page=100&page=${page}`, 'GitHub pull requests');
    pulls.push(...got);
    if (got.length < 100 || Date.parse(got[got.length - 1]!.updated_at) < since) break;
  }
  // An open pull request that nobody touched for 14 days still waits: the list above does not reach it.
  const open = await gh<Pull[]>('/pulls?state=open&per_page=100', 'GitHub open pull requests');
  const have = new Set(pulls.map((p) => p.number));
  pulls.push(...open.filter((p) => !have.has(p.number)));
  const prs = fixPrs(pulls, now);
  await withConflicts(prs, (n) => gh<{ mergeable_state?: string }>(`/pulls/${n}`, 'GitHub pull request'));
  const heads = new Map(pulls.map((p) => [p.number, p.head?.sha ?? '']));
  await withChecks(prs, (n) => (heads.get(n) ? gh<{ check_runs?: CheckRun[] }>(`/commits/${heads.get(n)}/check-runs?per_page=100`, 'GitHub checks') : Promise.resolve({})),
    (n) => gh<PrEvent[]>(`/issues/${n}/events?per_page=100`, 'GitHub pull request events'));
  return ok({ repo: env.GITHUB_REPO, since: new Date(since).toISOString(), prs, open: open.map((p) => p.number) });
}

/** The most requests to GitHub for merge states: each open pull request is one more request. */
export const CONFLICT_READS = 40;
/** Of the pull requests that the fix team did not write, the newest this many: a person seldom answers for one of these here. */
const OTHER_READS = 12;
/**
 * Marks each open pull request that conflicts with main (mergeable_state "dirty"). Every one of the fix team first
 * (team), because the dashboard offers a Yes for each (pageQuestions.ts), then the newest others, at most
 * CONFLICT_READS requests in all. The list of pull requests does not hold that state, so each is read on its own; one
 * that fails to read stays unmarked. GitHub answers "unknown" while it works the state out, as after each merge into
 * main: such a one is read a second time.
 */
export async function withConflicts(prs: FixPr[], read: (n: number) => Promise<{ mergeable_state?: string }>): Promise<void> {
  const open = prs.filter((p) => p.state === 'open');
  const first = [...open.filter((p) => p.team), ...open.filter((p) => !p.team).slice(0, OTHER_READS)].slice(0, CONFLICT_READS);
  const unknown: FixPr[] = [];
  const mark = (list: FixPr[]) => Promise.all(list.map(async (p) => {
    try {
      const state = (await read(p.number)).mergeable_state;
      if (state === 'dirty') p.conflict = true;
      if (state === 'unknown') unknown.push(p);
    } catch { /* unread: the card says what it knows */ }
  }));
  await mark(first);
  await mark(unknown.slice(0, CONFLICT_READS - first.length));
}

/** The most pull requests whose checks the page reads: two requests each. */
const CHECK_READS = 12;
interface CheckRun { name?: string; status?: string; conclusion?: string | null; started_at?: string | null; completed_at?: string | null; app?: { slug?: string } | null }
interface PrEvent { event?: string; created_at?: string }
/** Conclusions that stop a merge: the queue waits until a new commit passes. */
const FAILED_CHECK = new Set(['failure', 'timed_out', 'action_required', 'startup_failure']);
/**
 * The checks of each open pull request whose merge started (autoMerge), at most CHECK_READS: one read each of its
 * newest commit's check runs. Failed when one of GitHub Actions failed; passed when `gate`, the one check main requires
 * (.github/rulesets/main.json), passed and none runs; else running. One that fails to read stays unmarked.
 * Also when each began, so a card says how long the step runs: the merge and the merge queue from the pull request's
 * events (one more read each), the checks from their own times.
 */
export async function withChecks(prs: FixPr[], read: (n: number) => Promise<{ check_runs?: CheckRun[] }>, readEvents?: (n: number) => Promise<PrEvent[]>): Promise<void> {
  const started = prs.filter((p) => p.state === 'open' && p.autoMerge).slice(0, CHECK_READS);
  await Promise.all(started.map(async (p) => {
    let events: PrEvent[] = [];
    try { events = readEvents ? await readEvents(p.number) : []; } catch { /* unread: the card says no time for the merge */ }
    const newest = (event: string) => timesOf(events.filter((e) => e.event === event).map((e) => e.created_at)).at(-1);
    const mergeStartedAt = newest('auto_merge_enabled');
    if (mergeStartedAt) p.mergeStartedAt = mergeStartedAt;
    try {
      const runs = (await read(p.number)).check_runs ?? [];
      // A check of another app (Supabase's preview) does not stop the merge; a job of the workflows does, through gate.
      const ours = runs.filter((r) => r.name === 'gate' || r.app?.slug === 'github-actions');
      p.checks = ours.some((r) => FAILED_CHECK.has(String(r.conclusion))) ? 'failed'
        : ours.some((r) => r.name === 'gate' && r.conclusion === 'success') && ours.every((r) => r.status === 'completed') ? 'passed' : 'running';
      const ended = timesOf(ours.map((r) => r.completed_at));
      const checksAt = p.checks === 'running' ? timesOf(ours.map((r) => r.started_at))[0]
        : p.checks === 'failed' ? timesOf(ours.filter((r) => FAILED_CHECK.has(String(r.conclusion))).map((r) => r.completed_at))[0]
        // The queue takes it after its checks passed; an older entry is from before this commit.
        : timesOf([ended.at(-1), newest('added_to_merge_queue')]).at(-1);
      if (checksAt) p.checksAt = checksAt;
    } catch { /* unread: the card says what it knows */ }
  }));
}
/** The times that can be read, the oldest first. */
const timesOf = (times: (string | null | undefined)[]): string[] =>
  times.filter((t): t is string => Number.isFinite(Date.parse(t ?? ''))).sort((a, b) => Date.parse(a) - Date.parse(b));
