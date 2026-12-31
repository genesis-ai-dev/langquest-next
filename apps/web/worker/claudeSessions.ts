import { REPOSITORY } from '../../../server/tutorialFeedback';
import { serviceClient, type Env } from './env';
import type { GithubRun, OidcRule } from './githubOidc';

/**
 * The door that keeps the tokens of each Claude session of the agents (.github/workflows/claude-sessions.yml,
 * scripts/claude-sessions.mjs, docs/decisions/2026-12-17-each-issue-card-shows-its-agents-and-tokens.md):
 *
 *   POST /api/claude-sessions   { sessions, readings? }   the "Claude usage" notes of the agents' jobs (ops.claude_sessions),
 *                                                         and claude-plan.yml's "Claude plan" readings (ops.claude_plan_readings,
 *                                                         docs/decisions/2026-12-21-every-dashboard-page-shows-the-claude-plan-line.md)
 *
 * Only that workflow, run from main, gets in, with the OpenID Connect token GitHub gives the job (githubOidc.ts), as
 * the other doors of GitHub Actions do (mergeChecks.ts). A session is names and numbers only: the agent, its task
 * (LAN ids, the items a proof took, a pull request), its job and the tokens; never what Claude or a person wrote.
 */
export const CLAUDE_SESSIONS_PATH = '/api/claude-sessions';
export const CLAUDE_SESSIONS_RULE: OidcRule = {
  audience: 'https://next.langquest.org/api/claude-sessions',
  workflowRef: `${REPOSITORY}/.github/workflows/claude-sessions.yml@refs/heads/main`
};
/** 1,000 sessions of about 700 bytes fit under this. */
const MAX_BYTES = 1024 * 1024;
export const SESSIONS_MAX = 1000;

export interface ClaudeSessionsDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  put(sessions: ClaudeSession[]): Promise<number>;
  putReadings(readings: PlanReading[]): Promise<number>;
}

/** One hourly reading of the Frontier plan: shares used (0 to 1) and when each window starts again; none = no reading. */
export interface PlanReading {
  run: number; readAt: string; fiveUsed: number | null; fiveResets: string | null; weekUsed: number | null; weekResets: string | null;
  status: string | null; none: boolean;
}

export interface ClaudeSession {
  job: number; n: number; run: number; attempt: number; workflow: string; jobName: string; agent: string; task: string | null;
  startedAt: string; completedAt: string | null; tokens: number; input: number | null; output: number | null;
  cacheRead: number | null; cacheWrite: number | null; usd: number | null; turns: number | null; minutes: number | null;
  exact: boolean; models: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number; usd: number }>;
}

export class SessionRefused extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const id = (v: unknown, what: string): number => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0) throw new SessionRefused(`${what}: a GitHub id`);
  return v;
};
const count = (v: unknown, what: string, nullable = true): number | null => {
  if (v == null && nullable) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e13) throw new SessionRefused(`${what}: a count`);
  return v;
};
const time = (v: unknown, what: string, nullable = false): string | null => {
  if (v == null && nullable) return null;
  if (typeof v !== 'string' || v.length > 40 || Number.isNaN(Date.parse(v))) throw new SessionRefused(`${what}: a time`);
  return new Date(v).toISOString();
};
/** A name: letters, digits and the few marks the workflows use; no link, no address, no line break. */
const NAME = /^[\p{L}\p{N} ._:()[\]\-,/#]+$/u;
const name = (v: unknown, what: string, max: number, nullable = false): string | null => {
  if ((v == null || v === '') && nullable) return null;
  if (typeof v !== 'string' || !v.trim() || v.length > max || !NAME.test(v) || /https?:|@|\/\//i.test(v)) throw new SessionRefused(`${what}: a name of at most ${max} characters`);
  return v.trim();
};

/** The sessions a run sends, checked one by one, or why they are refused. */
export function parseSessions(body: unknown): ClaudeSession[] {
  if (!isObj(body) || !Array.isArray(body['sessions']) || body['sessions'].length > SESSIONS_MAX) throw new SessionRefused(`sessions: at most ${SESSIONS_MAX}`);
  const seen = new Set<string>();
  return body['sessions'].map((s, i) => {
    if (!isObj(s)) throw new SessionRefused(`sessions[${i}]: an object`);
    const job = id(s['job'], 'job'), n = count(s['n'] ?? 0, 'n', false)!;
    if (!Number.isInteger(n) || n > 99) throw new SessionRefused('n: 0 to 99');
    if (seen.has(`${job}/${n}`)) throw new SessionRefused(`job ${job} session ${n}: twice`);
    seen.add(`${job}/${n}`);
    const attempt = count(s['attempt'] ?? 1, 'attempt', false)!;
    if (!Number.isInteger(attempt) || attempt < 1 || attempt > 100) throw new SessionRefused('attempt: 1 to 100');
    const models: ClaudeSession['models'] = {};
    const m = s['models'] ?? {};
    if (!isObj(m) || Object.keys(m).length > 12) throw new SessionRefused('models: at most 12');
    for (const [k, t] of Object.entries(m)) {
      if (!isObj(t)) throw new SessionRefused('models: an object for each model');
      models[name(k, 'model', 80)!] = { input: count(t['input'] ?? 0, 'input', false)!, output: count(t['output'] ?? 0, 'output', false)!,
        cacheRead: count(t['cacheRead'] ?? 0, 'cacheRead', false)!, cacheWrite: count(t['cacheWrite'] ?? 0, 'cacheWrite', false)!, usd: count(t['usd'] ?? 0, 'usd', false)! };
    }
    if (typeof (s['exact'] ?? true) !== 'boolean') throw new SessionRefused('exact: true or false');
    return {
      job, n, run: id(s['run'], 'run'), attempt, workflow: name(s['workflow'], 'workflow', 60)!, jobName: name(s['jobName'], 'jobName', 120)!,
      agent: name(s['agent'], 'agent', 60)!, task: name(s['task'], 'task', 200, true), startedAt: time(s['startedAt'], 'startedAt')!,
      completedAt: time(s['completedAt'], 'completedAt', true), tokens: count(s['tokens'], 'tokens', false)!, input: count(s['input'], 'input'),
      output: count(s['output'], 'output'), cacheRead: count(s['cacheRead'], 'cacheRead'), cacheWrite: count(s['cacheWrite'], 'cacheWrite'),
      usd: count(s['usd'], 'usd'), turns: count(s['turns'], 'turns'), minutes: count(s['minutes'], 'minutes'), exact: (s['exact'] ?? true) as boolean, models
    };
  });
}

const share = (v: unknown, what: string): number | null => {
  if (v == null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 2) throw new SessionRefused(`${what}: a share from 0 to 2`);
  return v;
};

/** The plan readings a run sends, checked one by one, or why they are refused. None is fine: an hour with no plan run. */
export function parseReadings(body: unknown): PlanReading[] {
  if (!isObj(body) || body['readings'] == null) return [];
  if (!Array.isArray(body['readings']) || body['readings'].length > SESSIONS_MAX) throw new SessionRefused(`readings: at most ${SESSIONS_MAX}`);
  const seen = new Set<number>();
  return body['readings'].map((r, i) => {
    if (!isObj(r)) throw new SessionRefused(`readings[${i}]: an object`);
    const run = id(r['run'], 'run');
    if (seen.has(run)) throw new SessionRefused(`run ${run}: twice`);
    seen.add(run);
    const status = r['status'] ?? null;
    if (status !== null && (typeof status !== 'string' || !/^[a-z_]{1,30}$/.test(status))) throw new SessionRefused('status: a word such as allowed');
    if (typeof (r['none'] ?? false) !== 'boolean') throw new SessionRefused('none: true or false');
    return {
      run, readAt: time(r['readAt'], 'readAt')!, fiveUsed: share(r['fiveUsed'], 'fiveUsed'), fiveResets: time(r['fiveResets'], 'fiveResets', true),
      weekUsed: share(r['weekUsed'], 'weekUsed'), weekResets: time(r['weekResets'], 'weekResets', true), status, none: (r['none'] ?? false) as boolean
    };
  });
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

export async function handleClaudeSessions(request: Request, deps: ClaudeSessionsDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'Only POST is supported.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const run = token ? await deps.verify(token, CLAUDE_SESSIONS_RULE).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${CLAUDE_SESSIONS_RULE.workflowRef} gets in, with its GitHub OIDC token.` });
  const length = Number(request.headers.get('content-length') ?? NaN);
  const tooBig = `What a run sends is at most ${MAX_BYTES / 1024} KB.`;
  if (Number.isFinite(length) && length > MAX_BYTES) return json(413, { error: tooBig });
  const text = await request.text();
  if (text.length > MAX_BYTES) return json(413, { error: tooBig });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: 'not JSON' });
  }
  try {
    const sessions = parseSessions(body), readings = parseReadings(body);
    const kept = sessions.length ? await deps.put(sessions) : 0;
    return json(200, { kept, readings: readings.length ? await deps.putReadings(readings) : 0 });
  } catch (e) {
    if (e instanceof SessionRefused) return json(400, { error: e.message });
    throw e;
  }
}

/** The door's database call with the service role (index.ts). */
export function claudeSessionsDeps(env: Env, verify: ClaudeSessionsDeps['verify']): ClaudeSessionsDeps {
  return {
    verify,
    put: async (sessions) => {
      const { data, error } = await serviceClient(env).rpc('ops_claude_sessions_put', { p: { sessions } });
      if (error) throw new Error(`ops_claude_sessions_put: ${error.message}`);
      return Number(data) || 0;
    },
    putReadings: async (readings) => {
      const { data, error } = await serviceClient(env).rpc('ops_claude_plan_put', { p: { readings } });
      if (error) throw new Error(`ops_claude_plan_put: ${error.message}`);
      return Number(data) || 0;
    }
  };
}
