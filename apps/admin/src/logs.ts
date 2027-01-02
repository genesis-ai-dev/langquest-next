import { list } from './env';
import { whoReads, type ReadDeps } from './read';
import { httpErrorsSql, pgErrorsSql } from './sources/supabase';
import { API_READERS, API_SOURCES, type ApiSource, type ApisEnv } from './logsApis';
import { githubHeaders, githubRepoUrl } from './sources/githubApi';
import { getJson, hideLinkCodes, ISO, LOGS_MAX_MINUTES, need, num, PERSONAL_KEYS, redact, Refused, str, tail, upstreamStatus, type LogAnswer } from './logsShared';

export { LOGS_MAX_LINES, LOGS_MAX_MINUTES, head, hideLinkCodes, maskPersonal, redact, tail, type LogAnswer } from './logsShared';

/**
 * The log gate (docs/production-reads.md, "Logs";
 * docs/decisions/2026-11-22-claude-reads-logs-through-the-read-gate.md):
 * `POST /ops/api/read/logs` hands Claude the logs it needs to find why
 * something failed, with the read-only provider tokens this Worker already
 * holds for the ops dashboard. No provider key goes to a cloud thread or to
 * GitHub: the same bearer tokens as the read gate get in, as the same two
 * logins.
 *
 * Both logins read every source, at every level, with any query
 * (docs/decisions/2026-11-24-agents-read-everything-but-personal-data.md),
 * and neither gets personal data
 * (docs/decisions/2026-12-31-claude-gets-no-personal-data.md):
 * - every Worker and Supabase log line has names of people, emails, IP
 *   addresses, phone numbers, the values of a query, tokens and long values
 *   taken out (`redact`). Build logs stay whole: they print only code and
 *   the build's own output.
 * - the provider APIs (logsApis.ts): personal data taken out too.
 * No answer holds a review link's code, which alone opens a translator's
 * recording (`hideLinkCodes`, in `handleLogs`).
 */

export const LOGS_PATH = '/ops/api/read/logs';
type LogSource = 'worker-builds' | 'worker-build-log' | 'worker-logs' | 'supabase-logs' | 'eas-builds' | 'eas-build-log' | 'github-job-log' | ApiSource;
const LOG_SOURCES: Record<LogSource, string> = {
  ...API_SOURCES,
  'worker-builds': 'The latest Workers Builds (how a merge to main deploys a Worker): {worker?, limit?}',
  'worker-build-log': 'One Workers Build\'s log: {build}',
  'worker-logs': 'Our Workers\' and server jobs\' own logs (Workers Logs), or one Worker\'s: {worker?, minutes?, level?, search?, limit?}',
  'supabase-logs': 'Supabase\'s logs (Postgres, sign-in, edge functions, API, storage, realtime): {sql, minutes?} (Logs Explorer SQL on table logs; source names the log, e.g. function_logs, postgres_logs, auth_logs, edge_logs), or {query: postgres-errors | http-errors, minutes?}',
  'eas-builds': 'The latest EAS builds of the phone app: {limit?}',
  'eas-build-log': 'One EAS build\'s log: {build}',
  'github-job-log': 'One GitHub Actions job\'s log in this repository: {job}'
};

interface LogsEnv extends ApisEnv {
  CLOUDFLARE_ACCOUNT_ID: string;
  CLOUDFLARE_WORKERS: string;
  SUPABASE_PROJECTS: string;
  EXPO_PROJECT_ID: string;
  GITHUB_REPO: string;
  /** Workers CI Read: builds and their logs. */
  ADMIN_CLOUDFLARE_TOKEN?: string;
  /** Workers Logs: a user token whose only grant is the Workers role Metadata Read-Only (reads logs, not code or secrets). */
  ADMIN_CLOUDFLARE_LOGS_TOKEN?: string;
  ADMIN_SUPABASE_TOKEN?: string;
  ADMIN_EXPO_TOKEN?: string;
  ADMIN_GITHUB_TOKEN?: string;
}

export interface LogsDeps extends Pick<ReadDeps, 'tokenSha256' | 'verify' | 'allowed' | 'log' | 'now'> {
  env: LogsEnv;
  fetcher: typeof fetch;
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

// ---- Cloudflare ----

interface CfBuild {
  build_uuid?: string; created_on?: string; status?: string | null; build_outcome?: string | null;
  build_trigger_metadata?: { branch?: string | null; commit_hash?: string | null; commit_message?: string | null } | null;
}

async function cfScripts(d: LogsDeps, token: string): Promise<Map<string, string>> {
  const api = `https://api.cloudflare.com/client/v4/accounts/${d.env.CLOUDFLARE_ACCOUNT_ID}`;
  const scripts = await getJson<{ result?: { id: string; tag: string }[] }>(d.fetcher, `${api}/workers/scripts`, { headers: { authorization: `Bearer ${token}` } }, 'Worker list');
  const names = list(d.env.CLOUDFLARE_WORKERS);
  return new Map((scripts.result ?? []).filter((s) => names.includes(s.id)).map((s) => [s.id, s.tag]));
}

function workerName(d: LogsDeps, v: unknown): string | null {
  if (v === undefined) return null;
  const names = list(d.env.CLOUDFLARE_WORKERS);
  if (typeof v !== 'string' || !names.includes(v)) throw new Refused(`worker is one of ${names.join(', ')}`);
  return v;
}

async function workerBuilds(d: LogsDeps, body: Record<string, unknown>): Promise<LogAnswer> {
  const token = need(d.env.ADMIN_CLOUDFLARE_TOKEN, 'ADMIN_CLOUDFLARE_TOKEN', 'Workers Builds');
  const only = workerName(d, body.worker);
  const limit = num(body.limit, 5, 25);
  const api = `https://api.cloudflare.com/client/v4/accounts/${d.env.CLOUDFLARE_ACCOUNT_ID}`;
  const lines: string[] = [];
  for (const [name, tag] of await cfScripts(d, token)) {
    if (only && name !== only) continue;
    const answer = await getJson<{ result?: CfBuild[] }>(d.fetcher, `${api}/builds/workers/${encodeURIComponent(tag)}/builds?per_page=${limit}`, { headers: { authorization: `Bearer ${token}` } }, `${name} builds`);
    for (const b of (Array.isArray(answer.result) ? answer.result : []).slice(0, limit)) {
      const m = b.build_trigger_metadata ?? {};
      lines.push([name, b.created_on ?? '', b.build_outcome ?? b.status ?? '', m.branch ?? '', (m.commit_hash ?? '').slice(0, 12), b.build_uuid ?? '', (m.commit_message ?? '').split('\n')[0]!.slice(0, 120)].join('\t'));
    }
  }
  return tail(['worker\tcreated\toutcome\tbranch\tcommit\tbuild\tcommit message', ...lines], 'Read one build\'s log with source worker-build-log and its build id.');
}

async function workerBuildLog(d: LogsDeps, body: Record<string, unknown>): Promise<LogAnswer> {
  const token = need(d.env.ADMIN_CLOUDFLARE_TOKEN, 'ADMIN_CLOUDFLARE_TOKEN', 'Workers Build logs');
  const build = str(body.build, 'build', /^[0-9a-f-]{36}$/i);
  const api = `https://api.cloudflare.com/client/v4/accounts/${d.env.CLOUDFLARE_ACCOUNT_ID}/builds/builds/${build}/logs`;
  const lines: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 40; page++) {
    const answer = await getJson<{ result?: { lines?: unknown[][]; cursor?: string; truncated?: boolean } }>(d.fetcher, cursor ? `${api}?cursor=${encodeURIComponent(cursor)}` : api, { headers: { authorization: `Bearer ${token}` } }, 'Workers Build log');
    for (const l of answer.result?.lines ?? []) {
      const at = l.find((x) => typeof x === 'number');
      const text = l.filter((x) => typeof x === 'string').join(' ');
      lines.push(`${typeof at === 'number' ? ISO(at > 1e12 ? at : at * 1000) : ''}\t${text}`);
    }
    const next = answer.result?.cursor;
    if (!next || next === cursor || !answer.result?.truncated) break;
    cursor = next;
  }
  return tail(lines);
}

interface CfEvent {
  timestamp?: number; source?: unknown;
  $metadata?: { level?: string; message?: string; error?: string; service?: string; trigger?: string; statusCode?: number; url?: string };
  $workers?: { scriptName?: string; outcome?: string; eventType?: string; scriptVersion?: { id?: string } };
}

/**
 * The containers of our own Workers, by the name their log lines carry: the application's id, with dashes.
 * Wrangler names an application `<worker>-<class>` (langquest-next-jobrunner, the server jobs).
 */
async function ourContainers(d: LogsDeps): Promise<Map<string, string>> {
  const token = need(d.env.ADMIN_CLOUDFLARE_TOKEN, 'ADMIN_CLOUDFLARE_TOKEN', 'The container list');
  const answer = await getJson<{ result?: { id: string; name: string }[] }>(d.fetcher, `https://api.cloudflare.com/client/v4/accounts/${d.env.CLOUDFLARE_ACCOUNT_ID}/containers/applications`, { headers: { authorization: `Bearer ${token}` } }, 'Container list');
  const workers = list(d.env.CLOUDFLARE_WORKERS);
  const ours = (Array.isArray(answer.result) ? answer.result : []).filter((a) => workers.some((w) => a.name.startsWith(`${w}-`)));
  if (!ours.length) throw new Refused('Cloudflare lists no container of our Workers');
  return new Map(ours.map((a) => [a.id.replace(/^(\w{8})(\w{4})(\w{4})(\w{4})(\w{12})$/, '$1-$2-$3-$4-$5'), a.name]));
}

async function workerLogs(d: LogsDeps, body: Record<string, unknown>): Promise<LogAnswer> {
  const token = need(d.env.ADMIN_CLOUDFLARE_LOGS_TOKEN, 'ADMIN_CLOUDFLARE_LOGS_TOKEN', 'Workers Logs');
  const worker = workerName(d, body.worker);
  const minutes = num(body.minutes, 60, LOGS_MAX_MINUTES);
  const limit = num(body.limit, 100, 500);
  const asked = typeof body.level === 'string' ? body.level : undefined;
  if (asked && !['debug', 'info', 'log', 'warn', 'error'].includes(asked)) throw new Refused('level is one of debug, info, log, warn, error');
  const search = typeof body.search === 'string' ? body.search.slice(0, 200) : undefined;
  // Other projects share the account, and people type into them: only our own Workers and containers are asked for.
  const names = new Map((worker ? [worker] : list(d.env.CLOUDFLARE_WORKERS)).map((w) => [w, w]));
  const is = (key: string, value: string) => ({ key, operation: 'eq', type: 'string', value });
  const filters: unknown[] = [];
  let leftOut = '';
  if (worker) filters.push(is('$workers.scriptName', worker));
  else {
    const either = [...names.keys()].map((w) => is('$workers.scriptName', w));
    try {
      for (const [id, name] of await ourContainers(d)) {
        names.set(id, name);
        either.push(is('$metadata.service', id));
      }
    } catch (e) {
      leftOut = ` The server jobs' own lines are left out: ${e instanceof Error ? e.message : String(e)}.`;
    }
    filters.push({ kind: 'group', filterCombination: 'or', filters: either });
  }
  const levels = asked ? [asked] : null;
  if (levels) filters.push({ kind: 'group', filterCombination: 'or', filters: levels.map((value) => is('$metadata.level', value)) });
  const now = d.now();
  const answer = await getJson<{ result?: { events?: { events?: CfEvent[] } } }>(d.fetcher,
    `https://api.cloudflare.com/client/v4/accounts/${d.env.CLOUDFLARE_ACCOUNT_ID}/workers/observability/telemetry/query`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        // `view` sits beside `parameters`, not in it; without it Cloudflare answers calculations and no events.
        queryId: 'claude-logs', timeframe: { from: now - minutes * 60_000, to: now }, view: 'events', limit,
        parameters: { limit, filters, ...(search ? { needle: { value: search } } : {}) }
      })
    }, 'Workers Logs');
  const lines = (answer.result?.events?.events ?? []).flatMap((e) => {
    const m = e.$metadata ?? {};
    const name = names.get(e.$workers?.scriptName ?? m.service ?? '');
    if (!name) return [];
    const text = [m.message, m.error].filter(Boolean).join(' | ') || (typeof e.source === 'string' ? e.source : JSON.stringify(e.source ?? ''));
    // A question in an address (?q=...) is what a person typed.
    const url = m.url?.replace(/\?.*$/, '');
    const line = [e.timestamp ? ISO(e.timestamp) : '', name, m.level ?? '', e.$workers?.outcome ?? '', m.statusCode ?? '', url ?? m.trigger ?? '', text].join('\t');
    return redact(line);
  }).sort();
  return tail(['time\tworker\tlevel\toutcome\tstatus\turl or trigger\tmessage', ...lines], `The last ${minutes} minutes, at most ${limit} events${levels ? `, level ${levels.join(' or ')}` : ''}.${leftOut}`);
}

// ---- Supabase ----

/** Named queries on Supabase's logs: the ops dashboard's groups, codes and counts. */
const SUPABASE_QUERIES: Record<string, (column: 'source' | 'source_name') => string> = {
  'postgres-errors': pgErrorsSql,
  'http-errors': httpErrorsSql
};

async function supabaseLogs(d: LogsDeps, body: Record<string, unknown>): Promise<LogAnswer> {
  const token = need(d.env.ADMIN_SUPABASE_TOKEN, 'ADMIN_SUPABASE_TOKEN', 'Supabase logs');
  const ref = list(d.env.SUPABASE_PROJECTS)[0]?.split(':')[0];
  if (!ref) throw new Refused('No Supabase project is set (SUPABASE_PROJECTS).', 503);
  const minutes = num(body.minutes, 60, LOGS_MAX_MINUTES);
  let sqlFor: (column: 'source' | 'source_name') => string;
  const named = typeof body.query === 'string' ? SUPABASE_QUERIES[body.query] : undefined;
  if (named) sqlFor = named;
  else {
    const sql = typeof body.sql === 'string' ? body.sql.trim() : '';
    if (!sql || sql.length > 10_000) throw new Refused(`Send {sql: "select ... from logs ..."} (Supabase Logs Explorer SQL; \`source\` names the log, e.g. function_logs, postgres_logs, auth_logs, edge_logs), or {query: ${Object.keys(SUPABASE_QUERIES).join(' | ')}}.`);
    sqlFor = () => sql;
  }
  const now = d.now();
  const range = `&iso_timestamp_start=${ISO(now - minutes * 60_000)}&iso_timestamp_end=${ISO(now)}`;
  let last = '';
  // The docs name the column `source`, the migration notes `source_name`; the dashboard tries both too.
  for (const column of named ? (['source', 'source_name'] as const) : (['source'] as const)) {
    const answer = await getJson<{ result?: Record<string, unknown>[]; error?: unknown }>(d.fetcher,
      `https://api.supabase.com/v1/projects/${ref}/analytics/endpoints/logs?sql=${encodeURIComponent(sqlFor(column))}${range}`,
      { headers: { authorization: `Bearer ${token}` } }, 'Supabase logs');
    if (answer.error) { last = typeof answer.error === 'string' ? answer.error : JSON.stringify(answer.error).slice(0, 500); continue; }
    const rows = answer.result ?? [];
    const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const cell = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/[\t\n]/g, ' ');
    const lines = [columns.join('\t'), ...rows.map((r) => columns.map((c) => (PERSONAL_KEYS.test(c) && r[c] !== null ? '[hidden]' : cell(r[c]))).join('\t'))];
    return tail(lines.map(redact), `The last ${minutes} minutes.`);
  }
  throw new Refused(`Supabase logs: ${last}`);
}

// ---- EAS ----

async function expo<T>(d: LogsDeps, query: string, variables: Record<string, unknown>): Promise<T> {
  const token = need(d.env.ADMIN_EXPO_TOKEN, 'ADMIN_EXPO_TOKEN', 'EAS builds');
  const answer = await getJson<{ data?: T; errors?: { message: string }[] }>(d.fetcher, 'https://api.expo.dev/graphql', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ query, variables })
  }, 'EAS');
  if (answer.errors?.length) throw new Refused(`EAS: ${answer.errors[0]!.message}`, 502);
  return answer.data as T;
}

async function easBuilds(d: LogsDeps, body: Record<string, unknown>): Promise<LogAnswer> {
  const limit = num(body.limit, 10, 30);
  const data = await expo<{ app?: { byId?: { builds?: { id: string; status: string; platform: string; createdAt: string; buildProfile?: string | null; appVersion?: string | null; gitCommitHash?: string | null; error?: { errorCode?: string | null; message?: string | null } | null }[] } } }>(d,
    `query ($id: String!, $limit: Int!) { app { byId(appId: $id) { builds(offset: 0, limit: $limit) { id status platform createdAt buildProfile appVersion gitCommitHash error { errorCode message } } } } }`,
    { id: d.env.EXPO_PROJECT_ID, limit });
  const lines = (data.app?.byId?.builds ?? []).map((b) => [b.createdAt, b.platform, b.buildProfile ?? '', b.appVersion ?? '', b.status, (b.gitCommitHash ?? '').slice(0, 12), b.id, [b.error?.errorCode, b.error?.message].filter(Boolean).join(': ')].join('\t'));
  return tail(['created\tplatform\tprofile\tversion\tstatus\tcommit\tbuild\terror', ...lines], 'Read one build\'s log with source eas-build-log and its build id.');
}

async function easBuildLog(d: LogsDeps, body: Record<string, unknown>): Promise<LogAnswer> {
  const build = str(body.build, 'build', /^[0-9a-f-]{36}$/i);
  const data = await expo<{ builds?: { byId?: { status: string; logFiles?: string[]; error?: { errorCode?: string | null; message?: string | null } | null } } }>(d,
    `query ($id: ID!) { builds { byId(buildId: $id) { status logFiles error { errorCode message } } } }`, { id: build });
  const b = data.builds?.byId;
  if (!b) throw new Refused('EAS has no such build', 404);
  const lines: string[] = [];
  for (const url of (b.logFiles ?? []).slice(0, 10)) {
    if (!/^https:\/\/[^/]*(expo\.dev|expo\.io|storage\.googleapis\.com)\//.test(url)) continue;
    const res = await d.fetcher(url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) { lines.push(`(a log file answered HTTP ${res.status})`); continue; }
    for (const raw of (await res.text()).split('\n')) {
      if (!raw.trim()) continue;
      try {
        const l = JSON.parse(raw) as { time?: string; phase?: string; msg?: string };
        lines.push(`${l.time ?? ''}\t${l.phase ?? ''}\t${l.msg ?? ''}`);
      } catch { lines.push(raw); }
    }
  }
  const error = [b.error?.errorCode, b.error?.message].filter(Boolean).join(': ');
  return tail(lines, `Status ${b.status}${error ? `; error ${error}` : ''}.`);
}

// ---- GitHub ----

async function githubJobLog(d: LogsDeps, body: Record<string, unknown>): Promise<LogAnswer> {
  const job = String(body.job ?? '');
  if (!/^\d{1,20}$/.test(job)) throw new Refused('job is a GitHub Actions job id (digits)');
  const res = await d.fetcher(`${githubRepoUrl(d.env)}/actions/jobs/${job}/logs`, {
    headers: githubHeaders(d.env),
    signal: AbortSignal.timeout(20_000)
  });
  if (!res.ok) throw new Refused(`GitHub job log: HTTP ${res.status}${res.status === 401 || res.status === 403 ? ' (needs ADMIN_GITHUB_TOKEN with Actions read)' : ''}`, upstreamStatus(res.status));
  return tail((await res.text()).split('\n'));
}

const READERS: Record<LogSource, (d: LogsDeps, body: Record<string, unknown>) => Promise<LogAnswer>> = {
  ...API_READERS,
  'worker-builds': workerBuilds,
  'worker-build-log': workerBuildLog,
  'worker-logs': workerLogs,
  'supabase-logs': supabaseLogs,
  'eas-builds': easBuilds,
  'eas-build-log': easBuildLog,
  'github-job-log': githubJobLog
};

export async function handleLogs(request: Request, deps: LogsDeps): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'POST {"source": "...", ...}', sources: LOG_SOURCES }, 405);
  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const reader = token ? await whoReads(token, deps) : null;
  if (!reader) return json({ error: 'Send CLAUDE_READ_TOKEN, or a GitHub OIDC token of an agent team workflow on main, as a bearer token (docs/production-reads.md).' }, 401);
  if (!(await deps.allowed(`${reader.login}:logs`))) return json({ error: 'Too many log reads; wait a minute.' }, 429);
  const text = await request.text();
  if (text.length > 20_000) return json({ error: 'Too large' }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(text) as Record<string, unknown>; } catch { return json({ error: 'Not JSON' }, 400); }
  const source = body?.source as LogSource;
  const reader_ = typeof source === 'string' && Object.prototype.hasOwnProperty.call(READERS, source) ? READERS[source] : undefined;
  if (!reader_) return json({ error: 'Name a source', sources: LOG_SOURCES }, 400);

  const started = deps.now();
  const logLine = (outcome: string, lines: number) => deps.log(JSON.stringify({ logs: source, read: reader.login, who: reader.who, outcome, lines, ms: deps.now() - started }));
  try {
    const answer = await reader_(deps, body);
    logLine('ok', answer.lines.length);
    return json({ login: reader.login, source, ...answer, lines: answer.lines.map(hideLinkCodes), ...(answer.note ? { note: hideLinkCodes(answer.note) } : {}), ms: deps.now() - started });
  } catch (e) {
    logLine('error', 0);
    if (e instanceof Refused) return json({ error: hideLinkCodes(e.message) }, e.status);
    return json({ error: hideLinkCodes(`${source}: ${e instanceof Error ? e.message : String(e)}`) }, 502);
  }
}
