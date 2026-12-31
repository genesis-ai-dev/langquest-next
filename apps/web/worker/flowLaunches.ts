/**
 * "Apply" on the ops dashboard's "Videos and issues map" (docs/stage-map.md, "Make a draft the real process"): the
 * Durable Object that holds the draft on its way to be the approved flow (flowLaunch.ts), and what the dashboard asks of
 * it (OpsActions, opsActions.ts). The GitHub machine comes in by flowDoor.ts.
 */
import { DurableObject } from 'cloudflare:workers';
import approved from '../../../scripts/flow.json';
import { SETTING_DEFAULTS, type SettingKey } from '../../../server/tutorialStages';
import { claudeWords } from './claudeWords';
import type { Env } from './env';
import type { FlowDoorDeps } from './flowDoor';
import { FlowRun, flowQuestionOf, launchFor, questionForClaude, type FlowMove, type FlowQuestion, type FlowWorld } from './flowLaunch';
import { actionDeps, type ActionDeps } from './opsActions';
import { tutorialSettings } from './tutorialFilmedDeps';
import { RUN_REPO, startRun, type RunStart } from './startRun';

export type FlowAnswer = { ok: true; launch: ReturnType<typeof launchFor> } | { ok: false; status: number; error: string };

/** One move, with the same call as the button on the issue's card, and in the log of actions under the same name. */
export async function moveIssue(deps: Pick<ActionDeps, 'instructIssue' | 'closeIssue' | 'keepIssueStates' | 'record' | 'now'>, move: FlowMove, by: string): Promise<{ ok: boolean; said: string }> {
  const note = (action: string, ok: boolean, detail: string) => deps.record({ profileId: by, action, target: move.issue, result: ok ? 'ok' : 'refused', detail: `flow:${detail}`.slice(0, 80) });
  if (move.does === 'closes') {
    const state = await deps.closeIssue(move.issue, 'canceled');
    if (state) await deps.keepIssueStates([{ issue: move.issue, state, closed: true, closedAt: new Date(deps.now()).toISOString(), fixedBy: null }]);
    await note('issue_close', !!state, state ?? 'not_set_up');
    return state ? { ok: true, said: 'closed' } : { ok: false, said: 'It is still open. Close it on its card.' };
  }
  const answer = await deps.instructIssue(move.issue, move.tell!, by);
  const ok = answer !== 'not_found' && answer !== 'full';
  await note('user_issue_note', ok, ok ? 'note' : answer);
  return ok ? { ok, said: 'Claude has it' } : { ok, said: answer === 'full' ? 'Three messages wait for Claude on it already.' : 'Claude cannot take this issue. Write to it on its card.' };
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;
/** The pull request and its tests, from GitHub. The repository is public, so the token that starts the runs can read it. */
export async function pullNow(token: string | undefined, pr: number, sha: string, fetcher: Fetch = fetch): ReturnType<FlowWorld['pull']> {
  const read = async (path: string): Promise<Record<string, unknown> | null> => {
    const res = await fetcher(`https://api.github.com/repos/${RUN_REPO}${path}`, {
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'langquest-next-ops' }, signal: AbortSignal.timeout(5000)
    });
    return res.ok ? await res.json() as Record<string, unknown> : null;
  };
  const [pull, checks] = await Promise.all([read(`/pulls/${pr}`), read(`/commits/${sha}/check-runs?check_name=gate&per_page=20`)]);
  if (!pull) return null;
  const runs = (checks?.['check_runs'] as { started_at?: string; conclusion?: string | null }[] | undefined) ?? [];
  const last = [...runs].sort((a, b) => String(b.started_at ?? '').localeCompare(String(a.started_at ?? '')))[0]?.conclusion;
  return { merged: pull['merged'] === true, open: pull['state'] === 'open', conflict: pull['mergeable_state'] === 'dirty', tests: last === 'success' ? 'passed' : last ? 'failed' : 'run' };
}

/** The one object of all launches: a draft waits until the one before it is done. */
export class FlowLaunches extends DurableObject<Env> {
  private readonly run: FlowRun;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const start = (workflow: 'user-issues.yml' | 'tutorial-review.yml', inputs?: Record<string, string>) => startRun(env.OPS_RUN_GITHUB_TOKEN, workflow, fetch, inputs);
    this.run = new FlowRun({ get: (key) => ctx.storage.get(key), put: (entries) => ctx.storage.put(entries), setAlarm: (at) => ctx.storage.setAlarm(at) }, {
      running: (approved as { launch?: string }).launch,
      pull: (pr, sha) => pullNow(env.OPS_RUN_GITHUB_TOKEN, pr, sha),
      move: (move, by) => moveIssue(actionDeps(env), move, by),
      takeNumbers: async (by) => {
        const now = await tutorialSettings(env);
        const deps = actionDeps(env);
        for (const key of Object.keys(SETTING_DEFAULTS) as SettingKey[]) if (now[key] !== SETTING_DEFAULTS[key]) await deps.setSetting(key, SETTING_DEFAULTS[key], by);
      },
      startAgents: async () => { await Promise.all([start('user-issues.yml'), start('tutorial-review.yml', { changes: 'true' })]); }
    });
    void ctx.blockConcurrencyWhile(() => this.run.load());
  }

  async see(me: string) { await this.run.look(); return launchFor(this.run.launch, me); }
  async start(by: string, question: FlowQuestion): Promise<string | null> {
    const id = crypto.randomUUID();
    const fault = await this.run.start(id, by, question);
    if (fault) return fault;
    const words = await this.machine(id, 'check');
    if (words) await this.run.fail(words);
    return null;
  }
  approve(id: string, sha: string, by: string) { return this.run.approve(id, sha, by, () => this.machine(id, 'approve')); }
  async stop(id: string): Promise<string | null> {
    const pr = this.run.launch?.pr;
    const fault = await this.run.stop(id);
    if (!fault && pr) await this.machine(id, 'close');
    return fault;
  }
  take(id: string) { return this.run.take(id); }
  async hear(id: string, news: unknown) {
    // The page shows the title of each issue; the machine never gets a way to write one.
    const taken = typeof news === 'object' && news !== null && 'light' in news ? await this.take(id) : null;
    return this.run.hear(id, news, taken ? await withTitles(this.env, taken.question.issues) : undefined);
  }
  override alarm() { return this.run.alarm(); }

  /** Starts the machine for one step; why not, in words, or null. */
  private async machine(id: string, step: 'check' | 'approve' | 'close'): Promise<string | null> {
    const run: RunStart = await startRun(this.env.OPS_RUN_GITHUB_TOKEN, 'flow.yml', fetch, { id, step });
    if (run === 'started') return null;
    console.error(`flow ${step}: ${run}`);
    return run === 'no_token' ? 'This dashboard cannot start a GitHub machine. An admin must set OPS_RUN_GITHUB_TOKEN.' : 'GitHub did not start a machine. Try it again in some minutes.';
  }
}

/** Each issue with its title and state, for Claude's list and for the page. Without them the list still works. */
async function withTitles(env: Env, issues: FlowQuestion['issues']): Promise<(FlowQuestion['issues'][number] & { title?: string; state?: string })[]> {
  const infos = issues.length ? await actionDeps(env).issueInfo(issues.map((i) => i.issue)).catch(() => null) : null;
  const known = new Map((infos ?? []).map((i) => [i.issue, i]));
  return issues.map((i) => { const info = known.get(i.issue); return info ? { ...i, title: info.title.slice(0, 200), state: info.state } : i; });
}

const launches = (env: Env) => env.FLOW_LAUNCHES.get(env.FLOW_LAUNCHES.idFromName('launch'));

/** What the page asks: nothing (where the launch is), or `do`: check a draft, approve the change, or stop. */
export async function askFlow(env: Env, me: string, input: unknown): Promise<FlowAnswer> {
  const all = launches(env);
  if (input !== null) {
    const p = (typeof input === 'object' ? input : {}) as { do?: unknown; id?: unknown; sha?: unknown; question?: unknown };
    const question = p.do === 'check' ? flowQuestionOf(p.question) : null;
    const id = typeof p.id === 'string' ? p.id : '';
    const fault = question ? await all.start(me, question) : p.do === 'approve' && typeof p.sha === 'string' ? await all.approve(id, p.sha, me) : p.do === 'stop' ? await all.stop(id) : undefined;
    if (fault === undefined) return { ok: false, status: 400, error: 'Not something the map asks.' };
    if (fault) return { ok: false, status: 409, error: fault };
  }
  return { ok: true, launch: await all.see(me) };
}

export function flowDoorDeps(env: Env, verify: FlowDoorDeps['verify']): FlowDoorDeps {
  return {
    verify,
    take: async (id) => {
      const taken = await launches(env).take(id);
      return taken ? { launch: { step: taken.launch.step, ...(taken.launch.pr ? { pr: taken.launch.pr, sha: taken.launch.sha } : {}) }, question: await questionForClaude({ ...taken.question, issues: await withTitles(env, taken.question.issues) }, claudeWords(env)) } : null;
    },
    hear: async (id, news) => await launches(env).hear(id, news)
  };
}
