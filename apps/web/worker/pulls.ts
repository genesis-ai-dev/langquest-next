import { errorClassOf, type JobRun } from '../../../server/jobRuns';
import { comparePulls, type KeptPull } from '../../../server/pullsCompare';
import { readPulls, sweepPulls, type Known, type PullChange, type PullDeps, type PullsRead } from '../../../server/pulls';
import { serviceClient, type Env } from './env';
import { RUN_REPO } from './startRun';

/**
 * The pull requests of the repository, kept in the database for the ops dashboard (server/pulls.ts, docs/dashboard-truth.md
 * "Pull requests in the database"). Two ways lead here:
 *
 *   POST /api/github-events   GitHub's webhook: something changed, so the pull request is read again at once
 *   the cron of each minute   reads all of them again, for a message that got lost (public.ops_pulls_due says when),
 *                             and each night compares them with the database (public.ops_github_compare_due)
 *
 * The webhook has no secret, on purpose (docs/decisions/2026-12-31-one-list-and-one-rule-for-the-dashboard.md). A message
 * is only a hint: nothing in it is kept, and it only says which pull request the Worker reads from GitHub itself, which
 * anyone may read. It must come from GitHub's own addresses and be about this repository, so that nobody else can make
 * the Worker ask GitHub.
 */
export const GITHUB_EVENTS_PATH = '/api/github-events';
/** GitHub sends at most 25 MB; an event this door acts on is far under this. */
const MAX_BYTES = 5 * 1024 * 1024;
/** The workflow whose checks a merge waits for (.github/workflows/guardrails.yml). */
const GATE_WORKFLOW = 'guardrails';

// ---- who sent it ------------------------------------------------------------------------------------

/** Where GitHub's webhooks come from: `hooks` of https://api.github.com/meta, read on 2026-12-31. */
export const HOOK_RANGES = ['192.30.252.0/22', '185.199.108.0/22', '140.82.112.0/20', '143.55.64.0/20', '2a0a:a440::/29', '2606:50c0::/32'] as const;

/** An address as its bits, or null: four bytes for IPv4, sixteen for IPv6. */
function bitsOf(address: string): { bits: bigint; size: 32 | 128 } | null {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) {
    const bytes = address.split('.').map(Number);
    return bytes.some((b) => b > 255) ? null : { bits: bytes.reduce((n, b) => (n << 8n) | BigInt(b), 0n), size: 32 };
  }
  if (!/^[0-9a-f:]+$/i.test(address) || !address.includes(':')) return null;
  const [before, after, more] = address.split('::');
  if (more !== undefined) return null;
  const words = (part: string | undefined) => (part ? part.split(':') : []);
  const head = words(before), tail = words(after), gap = 8 - head.length - tail.length;
  if (after === undefined ? gap !== 0 : gap < 1) return null;
  const all = [...head, ...Array<string>(after === undefined ? 0 : gap).fill('0'), ...tail];
  if (all.some((w) => !/^[0-9a-f]{1,4}$/i.test(w))) return null;
  return { bits: all.reduce((n, w) => (n << 16n) | BigInt(parseInt(w, 16)), 0n), size: 128 };
}

export function inRanges(address: string, ranges: readonly string[]): boolean {
  const at = bitsOf(address);
  return !!at && ranges.some((range) => {
    const [base, length] = range.split('/'), of = bitsOf(base ?? '');
    if (!of || of.size !== at.size) return false;
    const shift = BigInt(of.size - Number(length));
    return at.bits >> shift === of.bits >> shift;
  });
}

// ---- what it says -----------------------------------------------------------------------------------

/** What a message asks for: these pull requests, those of a commit, all of them, or nothing. */
export type Hint = { pulls: number[]; atLeast?: string } | { head: string } | 'all' | null;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? v as Json : {});
const numberIn = (v: unknown): number[] => (Number.isInteger(v) && Number(v) > 0 ? [Number(v)] : []);

export function hintOf(event: string, body: Json): Hint {
  if (event === 'pull_request') {
    const pull = obj(body['pull_request']), at = pull['updated_at'];
    const pulls = numberIn(pull['number']);
    return pulls.length ? { pulls, ...(typeof at === 'string' && Number.isFinite(Date.parse(at)) ? { atLeast: at } : {}) } : null;
  }
  // Main moved: every open pull request can conflict now, and one that merged is closed.
  if (event === 'push') return body['ref'] === 'refs/heads/main' ? 'all' : null;
  if (event === 'workflow_run') {
    const run = obj(body['workflow_run']);
    if (body['action'] !== 'completed' || run['name'] !== GATE_WORKFLOW) return null;
    // In the merge queue the branch says the pull request; else the run says it, or only its commit.
    const queued = /^gh-readonly-queue\/main\/pr-(\d{1,9})-/.exec(String(run['head_branch'] ?? ''))?.[1];
    const pulls = queued ? [Number(queued)] : Array.isArray(run['pull_requests']) ? run['pull_requests'].flatMap((p) => numberIn(obj(p)['number'])).slice(0, 10) : [];
    if (pulls.length) return { pulls };
    const head = String(run['head_sha'] ?? '');
    return run['event'] === 'pull_request' && /^[0-9a-f]{40}$/.test(head) ? { head } : null;
  }
  return null;
}

// ---- the door ---------------------------------------------------------------------------------------

export interface GithubEventsDeps {
  /** GitHub's webhook addresses as GitHub says them now, for one that HOOK_RANGES does not have. */
  ranges(): Promise<readonly string[]>;
  /** Does what the message asks for, after the answer. */
  act(hint: Exclude<Hint, null>): void;
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

export async function handleGithubEvents(request: Request, deps: GithubEventsDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'Only POST is supported.' });
  const from = request.headers.get('cf-connecting-ip') ?? '';
  if (!inRanges(from, HOOK_RANGES) && !inRanges(from, await deps.ranges().catch(() => []))) return json(403, { error: 'Only GitHub\'s webhooks get in.' });
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (Number.isFinite(length) && length > MAX_BYTES) return json(413, { error: 'Too large' });
  let body: Json;
  try {
    body = obj(JSON.parse(await request.text()));
  } catch {
    return json(400, { error: 'Not JSON: choose application/json as the content type of the webhook.' });
  }
  if (obj(body['repository'])['full_name'] !== RUN_REPO) return json(403, { error: `Only messages of ${RUN_REPO}.` });
  const hint = hintOf(request.headers.get('x-github-event') ?? '', body);
  if (hint) deps.act(hint);
  return json(202, { reads: hint !== null });
}

// ---- GitHub, the database and the clock --------------------------------------------------------------

/**
 * Reads the repository on GitHub. It is public, so any token may read it and the token only lifts the limit on calls;
 * one that GitHub refuses is left out.
 */
export function githubReader(token: string | undefined, fetcher: (input: string, init: RequestInit) => Promise<Response>): PullDeps['github'] {
  return async <T>(path: string): Promise<T> => {
    const ask = (auth: boolean) => fetcher(`https://api.github.com/repos/${RUN_REPO}${path}`, {
      headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'langquest-next-ops', ...(auth ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(20_000)
    });
    let res = await ask(!!token);
    if (token && (res.status === 401 || res.status === 403)) {
      await res.body?.cancel();
      res = await ask(false);
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw Object.assign(new Error(`GitHub ${path.split('?')[0]}: HTTP ${res.status}`), { name: `github_${res.status}` });
    }
    return await res.json() as T;
  };
}

const rpcOf = (env: Env) => async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await serviceClient(env).rpc(name, args);
  if (error) throw Object.assign(new Error(`${name}: ${error.message}`), { code: error.code });
  return data as T;
};

export function pullDeps(env: Env): PullDeps {
  const rpc = rpcOf(env);
  return {
    github: githubReader(env.OPS_RUN_GITHUB_TOKEN, (input, init) => fetch(input, init)),
    known: () => rpc<Known>('ops_pulls_known'),
    keep: async (p) => (await rpc<PullChange[] | null>('ops_pulls_keep', { p })) ?? [],
    wait: (ms) => new Promise((done) => { setTimeout(done, ms); }),
    now: () => Date.now()
  };
}

/** The pull requests that this Worker keeps are those of the hosted repository: a local Worker, with no token, reads none. */
export const keepsPulls = (env: Pick<Env, 'OPS_RUN_GITHUB_TOKEN'>): boolean => !!env.OPS_RUN_GITHUB_TOKEN;

/** What one read did, as a job run; null when nobody needs to know: nothing changed, and it is no fifth minute. */
export function pullsRun(startedAt: number, now: number, read: PullsRead | null, error: unknown, always: boolean): JobRun | null {
  if (!error && !always && !read?.changes.length && !read?.failed) return null;
  return {
    job: 'github_pulls', startedAt, ms: now - startedAt, outcome: error ? 'error' : read?.failed ? 'partial' : 'ok',
    n: { read: read?.read ?? 0, changed: read?.changes.length ?? 0, unread: read?.failed ?? 0 }, ...(error ? { errorClass: errorClassOf(error) } : {})
  };
}

/** Reads all pull requests, when it is time (public.ops_pulls_due). */
export async function pullsTick(env: Env, scheduledTime: number): Promise<JobRun | null> {
  if (!keepsPulls(env)) return null;
  const startedAt = Date.now();
  try {
    const { data: every, error } = await serviceClient(env).rpc('ops_pulls_due');
    if (error) throw Object.assign(new Error(`ops_pulls_due: ${error.message}`), { code: error.code });
    if (typeof every !== 'number') return null;
    // One job run each five minutes at the least, so that diag.jobs sees when these reads stop.
    const always = every >= 300 || new Date(scheduledTime).getUTCMinutes() % 5 === 0;
    return pullsRun(startedAt, Date.now(), await sweepPulls(pullDeps(env)), null, always);
  } catch (e) {
    console.error('pull requests', e);
    return pullsRun(startedAt, Date.now(), null, e, true);
  }
}

/** PostgREST's word for a function that is not there: the Worker of a merge is live before its migration. */
const NOT_THERE = 'PGRST202';

/** The comparison of each night, when it is time. Its job run counts what it read, corrected and found. */
export async function compareTick(env: Env): Promise<JobRun | null> {
  if (!keepsPulls(env)) return null;
  const startedAt = Date.now(), rpc = rpcOf(env);
  const run = (outcome: JobRun['outcome'], n: Record<string, number>, error?: unknown): JobRun =>
    ({ job: 'github_compare', startedAt, ms: Date.now() - startedAt, outcome, n, ...(error === undefined ? {} : { errorClass: errorClassOf(error) }) });
  try {
    if (!await rpc<boolean>('ops_github_compare_due')) return null;
    const { github, keep, now } = pullDeps(env);
    const done = await comparePulls({
      github, keep, now,
      rows: (since) => rpc<KeptPull[]>('ops_github_compare_rows', { p_since: since }),
      compared: (p) => rpc<number>('ops_github_compared', { p })
    });
    return run('ok', { ...done });
  } catch (e) {
    if ((e as { code?: string }).code === NOT_THERE) return null;
    console.error('the comparison with GitHub', e);
    return run('error', {}, e);
  }
}

/** Does what a message of GitHub asks for. */
export async function actOnHint(deps: PullDeps, hint: Exclude<Hint, null>, byHead: (head: string) => Promise<number[]>): Promise<PullsRead> {
  if (hint === 'all') return sweepPulls(deps, true);
  if ('head' in hint) return readPulls(deps, await byHead(hint.head));
  return readPulls(deps, hint.pulls, hint.atLeast);
}

/** GitHub's own list of its webhook addresses, kept in the isolate for an hour. */
let rangesKept: { until: number; ranges: readonly string[] } | null = null;
async function rangesNow(): Promise<readonly string[]> {
  if (rangesKept && rangesKept.until > Date.now()) return rangesKept.ranges;
  const res = await fetch('https://api.github.com/meta', { headers: { accept: 'application/vnd.github+json', 'user-agent': 'langquest-next-ops' }, signal: AbortSignal.timeout(5000) });
  const hooks = res.ok ? obj(await res.json())['hooks'] : null;
  rangesKept = { until: Date.now() + 3_600_000, ranges: Array.isArray(hooks) ? hooks.filter((h): h is string => typeof h === 'string') : [] };
  return rangesKept.ranges;
}

export function githubEventsDeps(env: Env, waitUntil: (p: Promise<unknown>) => void, record: (run: JobRun) => Promise<void>): GithubEventsDeps {
  return {
    ranges: rangesNow,
    act: (hint) => {
      if (!keepsPulls(env)) return;
      const startedAt = Date.now(), deps = pullDeps(env);
      const byHead = async (head: string) => {
        const { data, error } = await serviceClient(env).rpc('ops_pulls_known', { p_head: head });
        if (error) throw Object.assign(new Error(`ops_pulls_known: ${error.message}`), { code: error.code });
        return (data as Known).pulls.map((p) => p.number);
      };
      waitUntil(actOnHint(deps, hint, byHead).then(
        (read) => pullsRun(startedAt, Date.now(), read, null, false),
        (e: unknown) => { console.error('github event', e); return pullsRun(startedAt, Date.now(), null, e, false); }
      ).then((run) => (run ? record(run) : undefined)));
    }
  };
}
