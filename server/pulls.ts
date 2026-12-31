/**
 * The team's pull requests as the ops dashboard keeps them (table ops.pull_requests, docs/dashboard-truth.md "Pull
 * requests in the database"): what GitHub says about each one, as facts, and the issues it is for. One reader of
 * GitHub for every page and every agent: before, each page asked GitHub on its own, each at another time.
 *
 * Pure but for `sweepPulls` and `readPulls`, which take GitHub and the database as functions. The app's Worker runs
 * them (apps/web/worker/pulls.ts): at once when GitHub says that something changed, and on a timer for a message that
 * got lost.
 */

// ---- what GitHub answers ----------------------------------------------------------------------------

export interface Pull {
  number: number; title: string; html_url: string; state: string; draft?: boolean; body: string | null;
  created_at: string; updated_at: string; merged_at: string | null; closed_at: string | null;
  base: { ref: string }; head: { ref: string; sha: string }; auto_merge?: unknown;
  /** Only in the answer for one pull request, never in a list: null while GitHub works it out. */
  mergeable?: boolean | null; mergeable_state?: string;
}
export interface CheckRun { name?: string; status?: string; conclusion?: string | null; started_at?: string | null; completed_at?: string | null; app?: { slug?: string } | null }
export interface PullEvent { event?: string; created_at?: string }

// ---- what the database keeps ------------------------------------------------------------------------

/**
 * How a pull request is tied to an issue. `branch`, `title` and `fixes` ("Fixes LAN-12") say that it is the issue's
 * fix; `part` ("Part of LAN-12") that the issue needs more; `named` only that its text speaks of the issue.
 */
export type LinkHow = 'branch' | 'title' | 'fixes' | 'part' | 'named';
export interface PullLink { issue: number; how: LinkHow }
export type Checks = 'running' | 'failed' | 'passed';

/** One pull request to keep. A key that is not there says that this read did not ask for it: the kept value stays. */
export interface PullRow {
  number: number; title: string; url: string; state: 'open' | 'merged' | 'closed'; draft: boolean; base: string; branch: string; head: string;
  createdAt: string; updatedAt: string; mergedAt: string | null; closedAt: string | null; autoMerge: boolean;
  /** When it merges by itself if no person stops it, from the line that the fix team writes in its text (mergesAfter). */
  mergesAt: string | null;
  /** The daily check for which Claude writes it again now, from the two lines in its text (rewriteFrom). */
  rewriteFrom: string | null;
  links: PullLink[];
  conflict?: boolean; conflictMain?: string;
  autoMergeAt?: string | null; checks?: Checks; checksAt?: string | null;
}

/** What the database already has of an open pull request (public.ops_pulls_known). */
export interface KnownPull { number: number; updatedAt: string; head: string; conflictMain: string | null; autoMerge?: boolean }
export interface Known { sweptAt: string | null; pulls: KnownPull[] }

/** A change that the database saw when it kept a row (public.ops_pulls_keep). */
export interface PullChange { number: number; what: 'opened' | 'reopened' | 'merged' | 'closed' | 'ready' | 'conflict' | 'no_conflict' | 'merge_started' | 'checks_failed' | 'checks_passed'; issues: number[] }

// ---- a pull request's text --------------------------------------------------------------------------

/** The line the fix team writes at the top of a pull request that merges by itself after a time (docs/admin.md, "Your questions"). */
const MERGES_AFTER = /<!--\s*agent-team: merges after (\d{4}-\d{2}-\d{2}T[0-9:.]+Z)\s*-->/;
/** That time, read only from the first three lines of a body: a quote of the line further down promises nothing. */
export function mergesAfter(body: string | null | undefined): string | null {
  const at = Date.parse(MERGES_AFTER.exec(String(body ?? '').split('\n', 3).join('\n'))?.[1] ?? '');
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

/** The two lines of the daily check (scripts/waiting-fixes.mjs): what it found, and for which check the fix went back to Claude. */
const CHECKED = /<!-- agent-team: checked (\S+) [0-9a-f]{7,40} (?:repair|simpler) -->/;
const AGAIN = /<!-- agent-team: again \d+ (\S+) -->/;
/** The time of the check for which Claude writes this fix again, while no word came yet of what came of it; else null. */
export function rewriteFrom(body: string | null | undefined): string | null {
  const text = String(body ?? ''), at = CHECKED.exec(text)?.[1];
  if (!at || AGAIN.exec(text)?.[1] !== at || text.includes(' **Then:** ')) return null;
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

const ID = /\bLAN-(\d{1,7})\b/g;
const idsIn = (text: string): number[] => [...text.matchAll(ID)].map((m) => Number(m[1])).filter((n) => n > 0);
/** "Fixes LAN-1, LAN-2 and LAN-3": the word, and the rest of its sentence. A link in Markdown keeps its words alone. */
const FIXES = /\b(?:fix(?:es|ed)?|finish(?:es|ed)?|close[sd]?|resolve[sd]?|does the work of)\b:?\s+((?:(?:and\s+|,\s*|&\s*)*\bLAN-\d{1,7}\b[\s,]*)+)/gi;
const PART = /\bpart of\b:?\s+((?:(?:and\s+|,\s*|&\s*)*\bLAN-\d{1,7}\b[\s,]*)+)/gi;
const ORDER: readonly LinkHow[] = ['branch', 'title', 'fixes', 'part', 'named'];
/** The most issues of one pull request. */
const MAX_LINKS = 40;

/** The issues a pull request is for, each once, with the strongest thing that says so. */
export function linksOf(p: Pick<Pull, 'title' | 'body' | 'head'>): PullLink[] {
  const body = String(p.body ?? '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/\[([^\]]*)\]\([^)\s]*\)/g, '$1').replace(/[*_`]/g, '');
  const found: Record<LinkHow, number[]> = {
    branch: [...p.head.ref.matchAll(/(?:^|[/_-])lan-(\d{1,7})(?![0-9])/gi)].map((m) => Number(m[1])),
    title: idsIn(p.title),
    fixes: [...body.matchAll(FIXES)].flatMap((m) => idsIn(m[1]!)),
    part: [...body.matchAll(PART)].flatMap((m) => idsIn(m[1]!)),
    named: idsIn(body)
  };
  const links = new Map<number, LinkHow>();
  for (const how of ORDER) for (const issue of found[how]) if (!links.has(issue)) links.set(issue, how);
  return [...links].slice(0, MAX_LINKS).map(([issue, how]) => ({ issue, how }));
}

// ---- GitHub's answers as rows -----------------------------------------------------------------------

/** What a list of pull requests says of one: everything but the conflict and the checks. */
export function rowOf(p: Pull): PullRow {
  const open = p.state === 'open';
  return {
    number: p.number, title: p.title.slice(0, 300), url: p.html_url, state: open ? 'open' : p.merged_at ? 'merged' : 'closed', draft: p.draft === true,
    base: p.base.ref, branch: p.head.ref, head: p.head.sha, createdAt: p.created_at, updatedAt: p.updated_at, mergedAt: p.merged_at, closedAt: p.closed_at,
    autoMerge: open && !!p.auto_merge, mergesAt: open ? mergesAfter(p.body) : null, rewriteFrom: open ? rewriteFrom(p.body) : null, links: linksOf(p)
  };
}

/** Whether it conflicts with main, or null while GitHub works that out, as after each merge into main. */
export function conflictOf(p: Pull): boolean | null {
  if (p.mergeable === false || p.mergeable_state === 'dirty') return true;
  return p.mergeable === true ? false : null;
}

/** The times that can be read, the oldest first. */
const timesOf = (times: (string | null | undefined)[]): string[] =>
  times.filter((t): t is string => Number.isFinite(Date.parse(t ?? ''))).sort((a, b) => Date.parse(a) - Date.parse(b));
/** Conclusions that stop a merge: the queue waits until a new commit passes. */
const FAILED_CHECK = new Set(['failure', 'timed_out', 'action_required', 'startup_failure']);

/**
 * The checks of a pull request whose merge started, on its newest commit. Failed when one of GitHub Actions failed;
 * passed when `gate`, the one check main requires (.github/rulesets/main.json), passed and none runs; else running.
 * Also when that began: the first check started, one failed, or the merge queue took it.
 */
export function checksOf(runs: CheckRun[], events: PullEvent[]): Required<Pick<PullRow, 'checks' | 'checksAt' | 'autoMergeAt'>> {
  const newest = (event: string) => timesOf(events.filter((e) => e.event === event).map((e) => e.created_at)).at(-1);
  // A check of another app (Supabase's preview) does not stop the merge; a job of the workflows does, through gate.
  const ours = runs.filter((r) => r.name === 'gate' || r.app?.slug === 'github-actions');
  const failed = ours.filter((r) => FAILED_CHECK.has(String(r.conclusion)));
  const checks: Checks = failed.length ? 'failed'
    : ours.some((r) => r.name === 'gate' && r.conclusion === 'success') && ours.every((r) => r.status === 'completed') ? 'passed' : 'running';
  const checksAt = checks === 'running' ? timesOf(ours.map((r) => r.started_at))[0]
    : checks === 'failed' ? timesOf(failed.map((r) => r.completed_at))[0]
    // The queue takes it after its checks passed; an older entry is from before this commit.
    : timesOf([timesOf(ours.map((r) => r.completed_at)).at(-1), newest('added_to_merge_queue')]).at(-1);
  return { checks, checksAt: checksAt ?? null, autoMergeAt: newest('auto_merge_enabled') ?? null };
}

/**
 * Whether GitHub's merge queue has it now. From the moment the queue takes a pull request, GitHub says that its
 * auto-merge is off, though it merges by itself some minutes later; and its `updated_at` stays the same.
 */
export function inQueue(events: PullEvent[]): boolean {
  const [last] = events.filter((e) => e.event === 'added_to_merge_queue' || e.event === 'removed_from_merge_queue').slice(-1);
  return last?.event === 'added_to_merge_queue';
}

// ---- reading GitHub ---------------------------------------------------------------------------------

export interface PullDeps {
  /** GitHub's answer to a path under the repository; throws when it does not answer. */
  github<T>(path: string): Promise<T>;
  known(): Promise<Known>;
  /** `readAt`: when the read began, so an older read never writes over a newer one. */
  keep(p: { readAt: string; main?: string; swept?: boolean; told?: boolean; pulls: PullRow[] }): Promise<PullChange[]>;
  wait(ms: number): Promise<void>;
  now(): number;
}
export interface PullsRead { read: number; changes: PullChange[]; failed: number }

/** How far back the first sweep goes, as the pages did: a fix that merged before is an old story. */
const FIRST_DAYS = 30;
/** A sweep looks at what changed since this long before the last one began: GitHub's list can be some seconds late. */
const OVERLAP_MS = 10 * 60_000;
/** The most pages of closed pull requests in one sweep, 30 each. */
const CLOSED_PAGES = 20;
/** How many pull requests are read at once: a Worker has six connections. */
const AT_ONCE = 5;
/** GitHub answers "I work it out" for a conflict after each change of main: it is asked again after this time. */
const CONFLICT_WAIT_MS = 5000;

async function each<T>(items: readonly T[], run: (item: T) => Promise<void>): Promise<void> {
  const left = [...items];
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, left.length) }, async () => {
    for (let item = left.shift(); item !== undefined; item = left.shift()) await run(item);
  }));
}

/** The conflict and the checks of open pull requests, each read on its own. One that cannot be read keeps what it had. */
async function details(deps: PullDeps, rows: Map<number, PullRow>, wantConflict: ReadonlySet<number>, wantQueue: ReadonlySet<number>, main: string | undefined, answers: Map<number, Pull> = new Map()): Promise<number> {
  let failed = 0;
  const unknown: number[] = [];
  const conflict = async (n: number, answer?: Pull) => {
    const p = answer ?? await deps.github<Pull>(`/pulls/${n}`);
    const known = conflictOf(p);
    if (known === null) unknown.push(n);
    else Object.assign(rows.get(n)!, { conflict: known, ...(main ? { conflictMain: main } : {}) });
  };
  const quiet = (run: () => Promise<void>) => run().catch(() => { failed++; });
  const open = [...rows.values()].filter((r) => r.state === 'open');
  await each(open.filter((r) => wantConflict.has(r.number)), (r) => quiet(() => conflict(r.number, answers.get(r.number))));
  await each(open.filter((r) => r.autoMerge || (wantQueue.has(r.number) && !r.draft)), (r) => quiet(async () => {
    const events = await deps.github<PullEvent[]>(`/issues/${r.number}/events?per_page=100`);
    if (!r.autoMerge && !inQueue(events)) return;
    const runs = await deps.github<{ check_runs?: CheckRun[] }>(`/commits/${r.head}/check-runs?per_page=100`);
    Object.assign(r, { autoMerge: true }, checksOf(runs.check_runs ?? [], events));
  }));
  if (unknown.length) {
    await deps.wait(CONFLICT_WAIT_MS);
    // Still unknown after that: the row says nothing of main, so the next sweep asks again.
    await each(unknown.splice(0), (n) => quiet(() => conflict(n)));
  }
  return failed;
}

const mainNow = async (deps: PullDeps) => (await deps.github<{ object?: { sha?: string } }>('/git/ref/heads/main')).object?.sha;

/**
 * Compares every pull request with the database: all the open ones, and the closed ones that changed since the last
 * sweep. An open one in the database that GitHub's list of open ones does not have was closed or merged, or is newer
 * than the list: it is read on its own. `told`: GitHub's message about a new commit on main asked for it.
 */
export async function sweepPulls(deps: PullDeps, told = false): Promise<PullsRead> {
  const began = deps.now(), readAt = new Date(began).toISOString();
  const [known, main] = await Promise.all([deps.known(), mainNow(deps)]);
  const since = known.sweptAt ? Date.parse(known.sweptAt) - OVERLAP_MS : began - FIRST_DAYS * 86_400_000;
  const pulls = new Map<number, Pull>();
  for (let page = 1; ; page++) {
    const got = await deps.github<Pull[]>(`/pulls?state=open&sort=created&direction=desc&per_page=100&page=${page}`);
    for (const p of got) pulls.set(p.number, p);
    if (got.length < 100) break;
  }
  for (let page = 1; page <= CLOSED_PAGES; page++) {
    const got = await deps.github<Pull[]>(`/pulls?state=closed&sort=updated&direction=desc&per_page=30&page=${page}`);
    for (const p of got) if (Date.parse(p.updated_at) >= since) pulls.set(p.number, p);
    if (got.length < 30 || Date.parse(got[got.length - 1]!.updated_at) < since) break;
  }
  const had = new Map(known.pulls.map((p) => [p.number, p]));
  await each([...had.keys()].filter((n) => !pulls.has(n)), async (n) => { pulls.set(n, await deps.github<Pull>(`/pulls/${n}`)); });

  const rows = new Map([...pulls.values()].map((p) => [p.number, rowOf(p)]));
  const moved = (r: PullRow) => {
    const was = had.get(r.number);
    return !was || Date.parse(was.updatedAt) !== Date.parse(r.updatedAt) || was.head !== r.head;
  };
  const changed = new Set([...rows.values()].filter(moved).map((r) => r.number));
  const wantConflict = new Set([...rows.keys()].filter((n) => changed.has(n) || had.get(n)!.conflictMain !== main));
  // One whose merge had started, and GitHub says that it did not: the queue has it, or it stopped.
  const stopped = new Set([...rows.values()].filter((r) => !r.autoMerge && had.get(r.number)?.autoMerge).map((r) => r.number));
  const failed = await details(deps, rows, wantConflict, new Set([...changed, ...stopped]), main);
  // An open one with nothing new is not written again.
  const news = [...rows.values()].filter((r) => changed.has(r.number) || stopped.has(r.number) || r.conflict !== undefined || r.checks !== undefined);
  const changes = await deps.keep({ readAt, ...(main ? { main } : {}), swept: true, ...(told ? { told } : {}), pulls: news });
  return { read: news.length, changes, failed };
}

/** Reads these pull requests now, because GitHub said that they changed (`told`). `atLeast`: the time of that change. */
export async function readPulls(deps: PullDeps, numbers: readonly number[], atLeast?: string): Promise<PullsRead> {
  const readAt = new Date(deps.now()).toISOString();
  const answers = new Map<number, Pull>();
  const main = await mainNow(deps);
  await each([...new Set(numbers)], async (n) => {
    let p = await deps.github<Pull>(`/pulls/${n}`);
    // The answer can be from just before the change that the message is about.
    if (atLeast && Date.parse(p.updated_at) < Date.parse(atLeast)) {
      await deps.wait(2000);
      p = await deps.github<Pull>(`/pulls/${n}`);
    }
    answers.set(n, p);
  });
  const rows = new Map([...answers.values()].map((p) => [p.number, rowOf(p)]));
  const failed = await details(deps, rows, new Set(rows.keys()), new Set(rows.keys()), main, answers);
  const changes = await deps.keep({ readAt, ...(main ? { main } : {}), told: true, pulls: [...rows.values()] });
  return { read: rows.size, changes, failed };
}
