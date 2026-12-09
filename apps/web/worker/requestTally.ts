import { isOpsPath } from './ops';
import { statusClass, type JobRun } from '../../../server/jobRuns';

/**
 * The Worker's requests, counted by kind and status class, so support can
 * see from `diag.jobs()` (job `worker_requests`) that uploads or reports are
 * failing, without Cloudflare's logs. Counts only: no path, no organization,
 * no person. `r2_put` and `record_blob` are the two steps of an upload
 * (blobs.ts `tally`), so a 502 on `blobs_put` says which one failed.
 *
 * Keys are `<route>_<status class>` (`reports_2xx`), plus `<route>_429` for
 * a refusal by a rate limit (also counted in `_4xx`), and one duration
 * bucket per request: `<route>_lt100ms`, `_lt1s`, `_lt10s`, `_over10s`. The
 * ops dashboard reads these (docs/ops-dashboard-plan.md 5.5).
 */
export type RouteClass =
  | 'blobs_put' | 'blobs_get' | 'blob_access' | 'r2_put' | 'record_blob'
  | 'reports' | 'agent_api' | 'agent_list' | 'mcp' | 'webhook' | 'device' | 'links' | 'nearby' | 'tutorials' | 'jobs' | 'bible' | 'ops' | 'other';

/**
 * The doors only the team's own GitHub workflows use, each with the job's OIDC token: the watch for user
 * issues, questions from the ops dashboard's cards, the tutorial review and the filming. The watch's read and
 * the cards' check of resolved lines wait for the whole ops dashboard (apps/admin/src/lines.ts), 7 to 20 s
 * since 2026-11-17; timed with people's requests in `other`, they made it look slow (LAN-328).
 */
const JOB_DOORS = ['/api/user-issues', '/api/card-questions', '/api/tutorial-review', '/api/tutorial-filmed'];

/** Which kind of request this is; null for what is not counted (the web app and its files). */
export function routeClass(method: string, path: string): RouteClass | null {
  if (path === '/api/blobs' || path.startsWith('/api/blobs/')) {
    if (method === 'PUT') return 'blobs_put';
    if (method === 'GET' || method === 'HEAD') return 'blobs_get';
    return 'other';
  }
  if (isOpsPath(path)) return 'ops';
  if (path.startsWith('/api/blob-urls/')) return 'blob_access';
  if (/^\/api\/orgs\/[^/]+\/reports$/.test(path)) return 'reports';
  if (path === '/api/v1/mcp') return 'mcp';
  // The two sets of public endpoints behind DEVICE_RATE_LIMIT and LINK_RATE_LIMIT.
  if (path.startsWith('/api/v1/device/')) return 'device';
  if (path.startsWith('/api/v1/links/')) return 'links';
  // A page of a language's passages: the read a partner pages through a whole language with, apart from the API's quick calls.
  if (/^\/api\/v1\/languages\/[^/]+\/passages$/.test(path)) return 'agent_list';
  if (path === '/api/v1' || path.startsWith('/api/v1/')) return 'agent_api';
  if (path === '/api/internal/poke') return 'webhook';
  if (path.startsWith('/api/nearby/') || path === '/api/relay') return 'nearby';
  // The tutorial videos: people play them, and the intake job asks for each film whether it is stored.
  if (path.startsWith('/api/tutorials/')) return 'tutorials';
  if (JOB_DOORS.some((door) => path === door || path.startsWith(door + '/'))) return 'jobs';
  // Bible Brain through our server (bible.ts): an answer not yet in the cache waits on Faith Comes By Hearing,
  // 0.4 to 8 s a call, and a Bible's details or the list of languages take several calls. Timed in `other`, a
  // person keeping a book's audio offline or looking through Bibles made people's pages look slow (LAN-328).
  if (path.startsWith('/api/bible/')) return 'bible';
  if (path.startsWith('/api/') || path === '/connect' || path.startsWith('/r/') || path.startsWith('/v/') || path.startsWith('/apk/') || path === '/videos' || path === '/roadmap' || path.startsWith('/roadmap/')) return 'other';
  return null;
}

/**
 * Requests counted but not timed: those of the accounts the watch for user issues leaves out
 * (ops.watch_ignored). Google Play's pre-launch robot signs in as the store review account on every
 * Android build and looks at every screen; on 2026-12-09 its one look at the reference language page asked
 * about 150 languages' Bible lists at once, each a first ask of the day that waits on Bible Brain, and that
 * minute alone made the Bible routes look slow to the ops dashboard (LAN-382). Their status still counts.
 */
export const untimed = new WeakSet<Request>();

/**
 * Whether a profile is one of the accounts the watch leaves out, from `load` (the ids), kept in the isolate
 * for `keepMs`. A failed load counts nobody out, and is asked again after a minute.
 */
export function watchIgnored(load: () => Promise<readonly string[]>, now: () => number = Date.now, keepMs = 10 * 60_000): (profileId: string) => Promise<boolean> {
  let ids: { set: ReadonlySet<string>; until: number } | null = null;
  let loading: Promise<ReadonlySet<string>> | null = null;
  return async (profileId) => {
    if (!ids || ids.until <= now()) {
      loading ??= load().then(
        (list) => { ids = { set: new Set(list), until: now() + keepMs }; return ids.set; },
        () => { ids = { set: new Set(), until: now() + 60_000 }; return ids.set; }
      ).finally(() => { loading = null; });
      return (await loading).has(profileId);
    }
    return ids.set.has(profileId);
  };
}

/**
 * One per isolate. Each request adds to it; at most once a minute the
 * counts so far become a job run (`take`) and counting starts again. An
 * isolate that goes away with counts not taken loses them, which a tally
 * can afford.
 */
export class RequestTally {
  private counts = new Map<string, number>();
  /**
   * When the counts so far began: the first request counted, never the
   * moment the tally was made. It is made at module scope, where the
   * Workers runtime does not give the real time (in production it read
   * 1970-01-01 04:00), and a run dated from then has a duration too big for
   * diag_job_ingest's integer: Postgres refused every isolate's first write
   * (about 35 an hour until 2026-10-26).
   */
  private since: number | null = null;

  constructor(private readonly now: () => number = Date.now, private readonly everyMs = 60_000) {}

  /** `ms` is left out for a step inside a request (`r2_put`), which has no time of its own, and for a request in `untimed`. */
  add(route: RouteClass, status: number, ms?: number): void {
    this.since ??= this.now();
    this.bump(`${route}_${statusClass(status)}`);
    if (status === 429) this.bump(`${route}_429`);
    if (ms !== undefined) this.bump(`${route}_${ms < 100 ? 'lt100ms' : ms < 1_000 ? 'lt1s' : ms < 10_000 ? 'lt10s' : 'over10s'}`);
  }

  private bump(key: string): void {
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
  }

  /** The counts as a job run, once `everyMs` has passed since the last; null before that or with nothing counted. */
  take(): JobRun | null {
    const since = this.since;
    if (since === null) return null;
    const now = this.now();
    if (now - since < this.everyMs) return null;
    const n = Object.fromEntries(this.counts);
    const failing = Object.keys(n).some((k) => k.endsWith('_5xx'));
    const run: JobRun = { job: 'worker_requests', startedAt: since, ms: now - since, outcome: failing ? 'partial' : 'ok', n };
    this.counts = new Map();
    this.since = null;
    return run;
  }
}
