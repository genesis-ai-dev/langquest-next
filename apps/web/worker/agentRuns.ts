import { REPOSITORY } from '../../../server/tutorialFeedback';
import { serviceClient, type Env } from './env';
import type { GithubRun, OidcRule } from './githubOidc';

/**
 * The door that keeps a brief record of each session of the agents that use the app
 * (.github/workflows/app-agents.yml, scripts/app-agents/sessions.mjs, docs/app-agents.md "Each session on the
 * dashboard"):
 *
 *   POST /api/agent-runs   { group, situation, findings, sessions }   one group of one run (ops.agent_runs,
 *                                                                     ops.agent_run_sessions)
 *
 * Only that workflow, run from main, gets in, with the OpenID Connect token GitHub gives the job (githubOidc.ts), as
 * the other doors of GitHub Actions do (claudeSessions.ts). Which run it is comes from that token, never from what is
 * sent. Claude wrote every word: here they are held to their lengths, with no email and no link, and the dashboard
 * shows them as text only.
 */
export const AGENT_RUNS_PATH = '/api/agent-runs';
export const AGENT_RUNS_RULE: OidcRule = {
  audience: 'https://next.langquest.org/api/agent-runs',
  workflowRef: `${REPOSITORY}/.github/workflows/app-agents.yml@refs/heads/main`
};
/** 60 sessions of about 1.5 KB, and as much again for letters that take three bytes. */
const MAX_BYTES = 256 * 1024;
export const AGENT_SESSIONS_MAX = 60;
/** The groups of scripts/app-agents/groups.mjs, as the database holds them. */
export const AGENT_GROUPS = ['new-people', 'full-team', 'team-followers', 'problem-makers'] as const;
/** done: it reached its goal. stopped: the person gave up or had no more time. failed: the session itself broke. */
export const AGENT_ENDS = ['done', 'stopped', 'failed'] as const;
/** The longest each text may be; scripts/app-agents/sessions.mjs cuts to these. */
export const AGENT_LENGTHS = { situation: 600, title: 200, who: 120, goal: 160, did: 300, feature: 60 } as const;
const FEATURES_MAX = 40, FINDINGS_MAX = 10;

export interface AgentSession {
  who: string; goal: string; ended: (typeof AGENT_ENDS)[number]; steps: number | null; minutes: number | null; did: string | null;
  /** What of the app it used, in short words. */
  features: string[];
  /** The finding it led to: its place in the run's findings, from 0. */
  finding: number | null;
  /** A picture's path in ops.issue_files, and a team's own page on the dashboard. */
  picture: string | null; look: string | null;
}
/** What a group found: its title, and the issue it became or that had it already; null when it was not filed. */
export interface AgentFinding { title: string; issue: string | null }
export interface AgentRun { group: (typeof AGENT_GROUPS)[number]; situation: string | null; findings: AgentFinding[]; sessions: AgentSession[] }

export interface AgentRunsDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  put(run: AgentRun & { run: number; attempt: number }): Promise<number>;
}

export class AgentRunRefused extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A line break or another control letter, or half a letter, which the database refuses. */
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}\p{Cs}]/u;
const LINK = /https?:|www\.|\/\//i;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;

/** One line of words: no line break, no email and no link. */
function words(v: unknown, what: string, max: number): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max || CONTROL.test(v)) throw new AgentRunRefused(`${what}: one line of at most ${max} characters`);
  if (EMAIL.test(v)) throw new AgentRunRefused(`${what}: no email address`);
  if (LINK.test(v)) throw new AgentRunRefused(`${what}: no link`);
  return v.trim();
}
const wordsOrNull = (v: unknown, what: string, max: number) => (v == null ? null : words(v, what, max));
function count(v: unknown, what: string, max: number, whole = true): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max || (whole && !Number.isInteger(v))) throw new AgentRunRefused(`${what}: a ${whole ? 'whole ' : ''}number from 0 to ${max}`);
  return v;
}
function oneOf<T extends string>(v: unknown, what: string, list: readonly T[]): T {
  if (!list.includes(v as T)) throw new AgentRunRefused(`${what}: one of ${list.join(', ')}`);
  return v as T;
}
function shaped(v: unknown, what: string, shape: RegExp, max: number, say: string): string | null {
  if (v == null) return null;
  if (typeof v !== 'string' || v.length > max || !shape.test(v) || v.includes('..')) throw new AgentRunRefused(`${what}: ${say}`);
  return v;
}

/** One group's record as the workflow sends it, checked field by field, or why it is refused. */
export function parseAgentRun(body: unknown): AgentRun {
  if (!isObj(body)) throw new AgentRunRefused('an object: group, situation, findings, sessions');
  const group = oneOf(body['group'], 'group', AGENT_GROUPS);
  const found = body['findings'] ?? [];
  if (!Array.isArray(found) || found.length > FINDINGS_MAX) throw new AgentRunRefused(`findings: at most ${FINDINGS_MAX}`);
  const findings = found.map((f, i): AgentFinding => {
    if (!isObj(f)) throw new AgentRunRefused(`findings[${i}]: an object`);
    return { title: words(f['title'], `findings[${i}].title`, AGENT_LENGTHS.title), issue: shaped(f['issue'], `findings[${i}].issue`, /^LAN-[0-9]{1,9}$/, 20, 'an issue such as LAN-12') };
  });
  const list = body['sessions'];
  if (!Array.isArray(list) || list.length > AGENT_SESSIONS_MAX) throw new AgentRunRefused(`sessions: at most ${AGENT_SESSIONS_MAX}`);
  const sessions = list.map((s, i): AgentSession => {
    const at = `sessions[${i}]`;
    if (!isObj(s)) throw new AgentRunRefused(`${at}: an object`);
    const features = s['features'] ?? [];
    if (!Array.isArray(features) || features.length > FEATURES_MAX) throw new AgentRunRefused(`${at}.features: at most ${FEATURES_MAX}`);
    const finding = s['finding'] == null ? null : count(s['finding'], `${at}.finding`, FINDINGS_MAX - 1);
    if (finding !== null && !findings[finding]) throw new AgentRunRefused(`${at}.finding: the place of one of the findings`);
    return {
      who: words(s['who'], `${at}.who`, AGENT_LENGTHS.who), goal: words(s['goal'], `${at}.goal`, AGENT_LENGTHS.goal), ended: oneOf(s['ended'], `${at}.ended`, AGENT_ENDS),
      steps: s['steps'] == null ? null : count(s['steps'], `${at}.steps`, 10_000), minutes: s['minutes'] == null ? null : count(s['minutes'], `${at}.minutes`, 10_000, false),
      did: wordsOrNull(s['did'], `${at}.did`, AGENT_LENGTHS.did), features: features.map((f) => words(f, `${at}.features`, AGENT_LENGTHS.feature)),
      finding,
      picture: shaped(s['picture'], `${at}.picture`, /^lan\/[A-Za-z0-9._/-]+$/, 300, 'the path of a picture the issues door kept'),
      look: shaped(s['look'], `${at}.look`, /^https:\/\/app\.langquest\.org\/ops-dashboard\/org\/[A-Za-z0-9-]+$/, 200, 'a team\'s page on the ops dashboard')
    };
  });
  return { group, situation: wordsOrNull(body['situation'], 'situation', AGENT_LENGTHS.situation), findings, sessions };
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

export async function handleAgentRuns(request: Request, deps: AgentRunsDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'Only POST is supported.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const run = token ? await deps.verify(token, AGENT_RUNS_RULE).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${AGENT_RUNS_RULE.workflowRef} gets in, with its GitHub OIDC token.` });
  const length = Number(request.headers.get('content-length') ?? NaN);
  const tooBig = `One group's record is at most ${MAX_BYTES / 1024} KB.`;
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
    return json(200, { kept: await deps.put({ run: Number(run.runId), attempt: Number(run.runAttempt) || 1, ...parseAgentRun(body) }) });
  } catch (e) {
    if (e instanceof AgentRunRefused) return json(400, { error: e.message });
    throw e;
  }
}

/** The door's database call with the service role (index.ts). */
export function agentRunsDeps(env: Env, verify: AgentRunsDeps['verify']): AgentRunsDeps {
  return {
    verify,
    put: async (run) => {
      const { data, error } = await serviceClient(env).rpc('ops_agent_run_put', { p: run });
      if (error) throw new Error(`ops_agent_run_put: ${error.message}`);
      return Number(data) || 0;
    }
  };
}
