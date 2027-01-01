import { REPOSITORY } from '../../../server/tutorialFeedback';
import { serviceClient, type Env } from './env';
import { claimedWorkflow } from './githubOidc';
import type { GithubRun, OidcRule } from './githubOidc';

/**
 * The door to the team's issues for the jobs on GitHub Actions (docs/issues-plan.md,
 * migration 20261221235500_issue_doors.sql): the watch for user issues, the after-merge checks, the nightly
 * tests and the rest file, change, comment on and read issues here, as they did in Linear.
 *
 *   POST /api/issues   { op, ... }
 *     get      { issue }                                   one issue, or null
 *     list     { filter }                                  issues by number, state, label, title or change time
 *     new      { issue: { title, description?, state?, priority?, assignee?, labels?, parent? } }   → { issue, number }
 *     update   { issue, change: { state?, title?, top?, priority?, assignee?, labelsAdd?, labelsRemove?, parent? } }
 *     comment  { issue, body }
 *     link     { issue, url, title? }
 *     relate   { from, to, type }
 *     file     { name, type, base64 }                      a picture for an issue's text, at most 6 MB → its path (issue-file:<path>)
 *   Each write may name who did it (`as`), or it is the workflow's.
 *
 * Claude works in these jobs, so what `get`, `list` and `update` answer holds no personal data: a name, an email
 * address and a phone number are [hidden], and so is each word we do not know in what a person wrote
 * (public.ops_claude_issue and the two beside it, migration 20261231051700_claude_gets_no_personal_data.sql). So a job
 * cannot send a whole text back: it sends the `top` alone, what stands above "What the watch saw", and the rest stays.
 *
 * Only a run of one of ISSUE_WORKFLOWS from main gets in, with the OpenID Connect token GitHub gives the job
 * (githubOidc.ts), as at the other doors of GitHub Actions. GitHub holds no key to production. The store deploys on
 * EAS, which have no GitHub token, report with the deploy key instead (`Authorization: Deploy <ISSUES_DEPLOY_KEY>`).
 * That key does only what the report needs (scripts/linear-sync.mjs, deployReport below): it reads the state
 * and the release lines of the issues in Deploying, adds a report to one, and moves one to Live or Outage.
 */
export const ISSUES_PATH = '/api/issues';
export const ISSUES_AUDIENCE = 'https://next.langquest.org/api/issues';

/** The workflows that file and change issues, and who their writes are by when they name nobody. */
export const ISSUE_WORKFLOWS: Record<string, string> = {
  'linear-sync.yml': 'Merges',
  'user-issues.yml': 'Claude (user issues)',
  'guardrails.yml': 'Nightly tests',
  'card-questions.yml': 'Claude (card questions)',
  'phone-tests.yml': 'Nightly phone tests',
  'tutorials.yml': 'Tutorial films',
  'app-agents.yml': 'Claude (agents that use the app)'
};

const ruleFor = (file: string): OidcRule => ({ audience: ISSUES_AUDIENCE, workflowRef: `${REPOSITORY}/.github/workflows/${file}@refs/heads/main` });

/** A picture of 6 MB as base64, and some room. */
const MAX_BYTES = 8.5 * 1024 * 1024;

export interface IssuesDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  /** The key EAS's store deploys report with (ISSUES_DEPLOY_KEY), or undefined where there is none. */
  deployKey?: string | undefined;
  rpc(name: string, args: Record<string, unknown>): Promise<unknown>;
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

/** A refusal the doors make on purpose (SQLSTATE 22023), or data they cannot read: its words go back to the job. */
export class IssuesRefused extends Error {}

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v : null);
const issueOf = (v: unknown) => (typeof v === 'string' && /^(LAN-)?[1-9][0-9]{0,8}$/i.test(v.trim()) ? v.trim().toUpperCase() : null);

/** The call an op makes, or why it is refused. */
export function opCall(body: unknown, by: string): { name: string; args: Record<string, unknown> } | { refuse: string } {
  if (!body || typeof body !== 'object') return { refuse: 'send { op, ... }' };
  const b = body as Record<string, unknown>;
  const as = text(b['as'], 200) ?? by;
  const issue = issueOf(b['issue']);
  switch (b['op']) {
    case 'get':
      return issue ? { name: 'ops_claude_issue', args: { p_issue: issue } } : { refuse: 'get: issue, as LAN-123' };
    case 'list':
      return { name: 'ops_claude_issues', args: { p: b['filter'] && typeof b['filter'] === 'object' ? b['filter'] : {} } };
    case 'new': {
      const fields = b['issue'];
      if (!fields || typeof fields !== 'object') return { refuse: 'new: issue { title, ... }' };
      return { name: 'ops_issue_new', args: { p: { ...(fields as object), creator: as } } };
    }
    case 'update':
      if (!issue || !b['change'] || typeof b['change'] !== 'object') return { refuse: 'update: issue and change' };
      return { name: 'ops_claude_issue_update', args: { p_issue: issue, p: b['change'], p_actor: as } };
    case 'comment': {
      const words = text(b['body'], 200_000);
      return issue && words ? { name: 'ops_issue_comment_add', args: { p_issue: issue, p_author: as, p_body: words } } : { refuse: 'comment: issue and body' };
    }
    case 'link': {
      const url = typeof b['url'] === 'string' && /^https:\/\/\S+$/.test(b['url']) && b['url'].length <= 4000 ? b['url'] : null;
      return issue && url ? { name: 'ops_issue_link_add', args: { p_issue: issue, p_url: url, p_title: text(b['title'], 2000), p_author: as } } : { refuse: 'link: issue and an https url' };
    }
    case 'file': {
      const base64 = typeof b['base64'] === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(b['base64']) ? b['base64'] : null;
      return base64 ? { name: 'ops_issue_file_add', args: { p_name: text(b['name'], 200) ?? 'file', p_type: text(b['type'], 200), p_base64: base64 } } : { refuse: 'file: name, type and base64' };
    }
    case 'relate':
      return { name: 'ops_issue_relate', args: { p_from: issueOf(b['from']) ?? b['from'], p_to: issueOf(b['to']) ?? b['to'], p_type: b['type'] } };
    default:
      return { refuse: 'op: get, list, new, update, comment, link, relate or file' };
  }
}

/** The ops the store deploys may call with the deploy key, each narrowed by deployReport. */
const DEPLOY_OPS = ['get', 'list', 'comment', 'update'];
/** The issues the deploy key reaches: those that wait for a release, whatever filter the call sends. */
const WAITING = 'Deploying';
const WAITING_LIST = { states: [WAITING], comments: true, limit: 50 };
/**
 * The two lines scripts/linear-sync.mjs keeps in an issue's comments, by their shape: what the issue waits for
 * ("Deploying <commit> · ...: ios, android") and how a store's release went ("... ios ok · <commit>").
 * REPORT is the one comment the deploy key may write; of a comment it reads, only what RELEASE_LINES finds goes out.
 */
const REPORT = /^[A-Z][a-z]{3} (ios|android) (ok|failed) · [0-9a-f]{7}( · in [0-9a-f]{7})?$/;
const RELEASE_LINES = /^(?:Deploying [0-9a-f]{7} · [a-z]+: \w+(?:, \w+)*$|[A-Z][a-z]{3} \w+ (?:ok|failed) · [0-9a-f]{7}\b)/gm;

/** Whether two keys are the same, in a time that does not say how much of them is. */
function sameKey(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i % (x.length || 1)] ?? 0) ^ (y[i % (y.length || 1)] ?? 0);
  return diff === 0 && x.length > 0;
}

interface IssueRow { issue: string; state: string; comments?: { body?: string | null }[] }

/** An issue as the deploy key sees it: no title, text, person or words, only its state and its release lines. */
const releaseOf = (i: IssueRow) => ({
  issue: i.issue, state: i.state, comments: (i.comments ?? []).flatMap((c) => c.body?.match(RELEASE_LINES) ?? []).map((body) => ({ body }))
});

/**
 * The deploy key's call: only what a release's report needs, since an outside service holds the key (docs/issues-plan.md).
 * An issue that waits no more is no error, as two stores that finish together both report and the second finds it Live:
 * its `get` answers null, and a `comment` or `update` of it changes nothing.
 */
async function deployReport({ name, args }: { name: string; args: Record<string, unknown> }, deps: IssuesDeps): Promise<Response> {
  if (name === 'ops_claude_issues') return json(200, { result: ((await deps.rpc(name, args)) as IssueRow[]).map(releaseOf) });
  if (name === 'ops_issue_comment_add' && !REPORT.test(String(args['p_body']))) return json(403, { error: 'The deploy key may only say how a release went, as scripts/linear-sync.mjs words it.' });
  if (name === 'ops_claude_issue_update') {
    const change = args['p'] as Record<string, unknown>;
    if (Object.keys(change).join() !== 'state' || (change['state'] !== 'Live' && change['state'] !== 'Outage')) return json(403, { error: 'The deploy key may only move an issue to Live or Outage.' });
  }
  const issue = (await deps.rpc('ops_claude_issue', { p_issue: args['p_issue'] })) as IssueRow | null;
  const waits = issue?.state === WAITING;
  if (name === 'ops_claude_issue') return json(200, { result: waits ? releaseOf(issue) : null });
  if (waits) await deps.rpc(name, args);
  return json(200, { result: { changed: waits } });
}

export async function handleIssues(request: Request, deps: IssuesDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'Only POST is supported.' });
  const auth = request.headers.get('authorization') ?? '';
  const sentKey = /^Deploy (.+)$/.exec(auth)?.[1];
  const deploy = Boolean(sentKey && deps.deployKey && deps.deployKey.length >= 32 && sameKey(sentKey, deps.deployKey));
  const token = /^Bearer (.+)$/.exec(auth)?.[1];
  const file = deploy ? 'store deploys' : token ? claimedWorkflow(token) : null;
  const run = deploy || (token && file && ISSUE_WORKFLOWS[file] ? await deps.verify(token, ruleFor(file)).catch(() => null) : null);
  if (!run || !file) return json(401, { error: `Only ${Object.keys(ISSUE_WORKFLOWS).join(', ')} run from main get in, with a GitHub OIDC token for ${ISSUES_AUDIENCE}.` });
  const length = Number(request.headers.get('content-length') ?? NaN);
  const tooBig = () => json(413, { error: `A call is at most ${Math.round(MAX_BYTES / 1024 / 1024)} MB.` });
  if (Number.isFinite(length) && length > MAX_BYTES) return tooBig();
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return tooBig();
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: 'not JSON' });
  }
  if (deploy && !DEPLOY_OPS.includes(String((body as { op?: unknown } | null)?.op))) return json(403, { error: `The deploy key may only ${DEPLOY_OPS.join(', ')}.` });
  const call = deploy ? opCall({ ...(body as object), as: undefined, filter: WAITING_LIST }, 'Deploys') : opCall(body, ISSUE_WORKFLOWS[file]!);
  if ('refuse' in call) return json(400, { error: call.refuse });
  try {
    if (deploy) return await deployReport(call, deps);
    return json(200, { result: (await deps.rpc(call.name, call.args)) ?? null });
  } catch (e) {
    if (e instanceof IssuesRefused) return json(400, { error: e.message });
    throw e;
  }
}

/** The door's database calls with the service role (index.ts). A refusal of the doors' own, or data they cannot read, goes back as 400. */
export function issuesDeps(env: Env, verify: IssuesDeps['verify']): IssuesDeps {
  return {
    verify,
    deployKey: env.ISSUES_DEPLOY_KEY,
    rpc: async (name, args) => {
      const { data, error } = await serviceClient(env).rpc(name, args);
      if (error) {
        // The doors' own refusals (22023), and what the database could not read as a number or a time (class 22).
        if (error.code?.startsWith('22')) throw new IssuesRefused(error.message);
        throw new Error(`${name}: ${error.message}`);
      }
      return data;
    }
  };
}
