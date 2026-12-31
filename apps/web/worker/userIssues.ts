import { evidenceAsked, groupOf, LookedError, parseLooked, parseNoteSteps, parseStrategy, type StrategySent, parseThreadNote, type ThreadNote, PLAN_TRIES, parseSavedLogs, type NoteSteps, type EvidenceAsk, type SavedLog, type SavedLogs, type IssueNotes, type Looked, type Media, type Phone, type ResearchContext, type Watch } from '../../../server/userIssues';
import { FLOW_LIMITS } from '../../../server/flow';
import { REPOSITORY } from '../../../server/tutorialFeedback';
import { errorClassOf, jobRunSink, type JobRun } from '../../../server/jobRuns';
import { DbError } from '../../../server/dbError';
import { serviceClient, type Env } from './env';
import type { GithubRun, OidcRule } from './githubOidc';

/**
 * The door the watch for user issues uses (.github/workflows/user-issues.yml,
 * docs/diagnostics.md "The watch for user issues", decisions.md 202):
 * `GET /api/user-issues` is what is new (`ops_user_issue_watch`), `POST` what
 * the workflow did about it (server/userIssues.ts `Looked`, checked, then
 * `ops_user_issues_looked`), including the issues closed or reopened in Linear.
 *
 * Only that workflow, run from main, gets in, with the OpenID Connect token
 * GitHub gives the job (githubOidc.ts), as the tutorial review's door does
 * (decision 186). GitHub holds no key to production. Each GET is recorded as
 * a `user_issue_watch` run, so a watch that stops shows on the ops dashboard,
 * and each POST as a `user_issue_look` run.
 *
 * `GET ?media=<feedback id>` and `GET ?phone=<install>&at=<time>` are what
 * Claude looks at besides the counts: a problem's screenshot and picture, and
 * that phone's build and records around the time (server/userIssues.ts
 * `evidenceAsked`, decisions.md 202 amended 2026-11-04). Not recorded as runs:
 * one look asks for several.
 *
 * `GET ?notes=<issue>` is what an admin told Claude to do with that issue from
 * its card on the ops dashboard, for the run that writes its fix, and a POST's
 * `notes` what the run did with each
 * (docs/decisions/2026-11-18-an-admin-tells-claude-what-to-do-with-a-user-issue.md).
 *
 * `POST ?note=1` is a note from a developer's Claude thread
 * (docs/decisions/2026-12-14-a-claude-thread-steers-the-fix-team.md): only
 * fix-team-note.yml, run by hand (`workflow_dispatch`) from main, sends one, and
 * it is kept as a note of the login that started the run, which the fix team
 * takes as an admin's.
 *
 * `GET ?research=1` is what the research team's lead reads one time each day
 * (docs/agent-team.md "The research team"): the watch's issues and the record
 * of each fix in Claude's own words, and the items of earlier runs. A POST's
 * `research` is what it found, and `handed` the issues of it that the watch
 * gave to the fix team.
 *
 * `POST ?logs=1` is what the watch read in the logs at the moment it saw a
 * failure, and `GET ?logs=<issue>` hands those of an issue's kinds to the run
 * that writes its fix (docs/agent-team.md "The logs of the moment"): the Worker
 * logs keep 24 hours, and the fix team can come days later.
 */
export const USER_ISSUES_PATH = '/api/user-issues';
export const USER_ISSUES_RULE: OidcRule = {
  audience: 'https://next.langquest.org/api/user-issues',
  workflowRef: `${REPOSITORY}/.github/workflows/user-issues.yml@refs/heads/main`
};
/**
 * The workflow a developer's Claude thread dispatches to send a note (scripts/fix-team.mjs note): it may only
 * `POST ?note=1`. A workflow of its own, so the note never waits behind a long fix run of user-issues.yml, nor is
 * cancelled by the next scheduled watch in the same concurrency group.
 */
export const FIX_NOTE_RULE: OidcRule = {
  audience: USER_ISSUES_RULE.audience,
  workflowRef: `${REPOSITORY}/.github/workflows/fix-team-note.yml@refs/heads/main`
};
/** What one run sends back is a few kilobytes; 200 kinds with notes fit well under this. */
const USER_ISSUES_MAX_BYTES = 512 * 1024;

export interface UserIssuesDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  watch(): Promise<Watch>;
  /** null: not there, an idea, or older than the watch hands over. */
  media(id: string): Promise<Media | null>;
  /** null: no such install. */
  phone(install: string, at: string | null): Promise<Phone | null>;
  /** One issue's instructions from the dashboard: those that wait, and the last answered ones. */
  notes(issue: string): Promise<IssueNotes>;
  /** What the research team's lead reads. */
  research(): Promise<ResearchContext>;
  /** The logs the watch saved for an issue's kinds, the newest first. */
  logs(issue: string): Promise<(SavedLog & { at: string; runUrl: string | null })[]>;
  /** Keeps the logs a run read; returns how many kinds were kept. */
  logsSaved(saved: SavedLogs): Promise<number>;
  /** Keeps the steps Claude chose for an issue's notes in this run; returns how many notes got them. */
  noteSteps(steps: NoteSteps): Promise<number>;
  /** Keeps the strategist's plan (ops_user_issue_strategy_add); false before its migration. */
  strategy(sent: StrategySent): Promise<boolean>;
  /** Keeps a developer's Claude thread's note on an issue; returns its id, `not_found` or `full`. */
  threadNote(note: ThreadNote, login: string): Promise<string>;
  looked(looked: Looked): Promise<{ looked: number; grew: number; closed?: number; reopened?: number; taken?: number; answered?: number; fixes?: number; research?: number; handed?: number; tried?: number }>;
  record(run: JobRun): Promise<void>;
  now(): number;
}

/** A GitHub login, as GitHub allows it. */
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

export async function handleUserIssues(request: Request, deps: UserIssuesDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return json(405, { error: 'Only GET and POST are supported.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  // A thread's note comes from fix-team-note.yml, and that workflow may send nothing else.
  const noting = request.method === 'POST' && new URL(request.url).searchParams.get('note') === '1';
  const rule = noting ? FIX_NOTE_RULE : USER_ISSUES_RULE;
  const run = token ? await deps.verify(token, rule).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${rule.workflowRef} gets in, with its GitHub OIDC token.` });
  const started = deps.now();

  if (request.method === 'GET') {
    let ask: EvidenceAsk | null;
    try {
      ask = evidenceAsked(new URL(request.url).searchParams);
    } catch (e) {
      return json(400, { error: e instanceof LookedError ? e.message : 'bad request' });
    }
    if (ask) {
      if ('notes' in ask) return json(200, await deps.notes(ask.notes));
      if ('research' in ask) return json(200, await deps.research());
      if ('logs' in ask) return json(200, await deps.logs(ask.logs));
      const found = 'media' in ask ? await deps.media(ask.media) : await deps.phone(ask.phone, ask.at);
      return found ? json(200, found) : json(404, { error: 'Not there, or not one the watch hands over.' });
    }
    let watch: Watch;
    try {
      watch = await deps.watch();
    } catch (e) {
      await deps.record({ job: 'user_issue_watch', startedAt: started, ms: deps.now() - started, outcome: 'error', errorClass: errorClassOf(e) });
      throw e;
    }
    await deps.record({
      job: 'user_issue_watch', startedAt: started, ms: deps.now() - started, outcome: 'ok',
      n: { active: watch.active, look: watch.look.length, grew: watch.grew.length, waiting: watch.waiting ?? 0 }
    });
    return json(200, watch);
  }

  const length = Number(request.headers.get('content-length') ?? NaN);
  const tooBig = `What a run sends back is at most ${USER_ISSUES_MAX_BYTES / 1024} KB.`;
  if (Number.isFinite(length) && length > USER_ISSUES_MAX_BYTES) return json(413, { error: tooBig });
  const text = await request.text();
  if (text.length > USER_ISSUES_MAX_BYTES) return json(413, { error: tooBig });
  if (new URL(request.url).searchParams.get('logs') === '1') {
    let saved: SavedLogs;
    try {
      saved = parseSavedLogs(JSON.parse(text));
    } catch (e) {
      return json(400, { error: e instanceof LookedError ? e.message : 'not JSON' });
    }
    if (!saved.runUrl.includes(`/actions/runs/${run.runId}`)) return json(400, { error: 'runUrl: this run\'s address' });
    return json(200, { saved: saved.logs.length ? await deps.logsSaved(saved) : 0 });
  }
  // The strategist's plan of the issues that wait for the fix team (scripts/user-issues-plan.mjs).
  if (new URL(request.url).searchParams.get('strategy') === '1') {
    let sent: StrategySent;
    try {
      sent = parseStrategy(JSON.parse(text));
    } catch (e) {
      return json(400, { error: e instanceof LookedError ? e.message : 'not JSON' });
    }
    if (!sent.runUrl.includes(`/actions/runs/${run.runId}`)) return json(400, { error: 'runUrl: this run\'s address' });
    return json(200, { kept: await deps.strategy(sent) });
  }
  // The steps Claude chose for an admin's message, while it works (scripts/user-issues-steps.mjs).
  if (new URL(request.url).searchParams.get('steps') === '1') {
    let steps: NoteSteps;
    try {
      steps = parseNoteSteps(JSON.parse(text));
    } catch (e) {
      return json(400, { error: e instanceof LookedError ? e.message : 'not JSON' });
    }
    if (!steps.runUrl.includes(`/actions/runs/${run.runId}`)) return json(400, { error: 'runUrl: this run\'s address' });
    return json(200, { kept: await deps.noteSteps(steps) });
  }
  // A developer's Claude thread tells the fix team what to do (docs/decisions/2026-12-14-a-claude-thread-steers-the-fix-team.md):
  // only a run started by hand, and the note is of the login that started it.
  if (noting) {
    if (run.eventName !== 'workflow_dispatch' || !LOGIN.test(run.actor ?? '')) return json(403, { error: 'Only a run started by hand sends a note.' });
    let note: ThreadNote;
    try {
      note = parseThreadNote(JSON.parse(text));
    } catch (e) {
      return json(400, { error: e instanceof LookedError ? e.message : 'not JSON' });
    }
    if (!note.runUrl.includes(`/actions/runs/${run.runId}`)) return json(400, { error: 'runUrl: this run\'s address' });
    const id = await deps.threadNote(note, run.actor as string);
    if (id === 'not_found') return json(404, { error: 'The watch does not know this issue.' });
    if (id === 'full') return json(409, { error: 'Three notes on this issue wait already.' });
    return json(200, { id });
  }
  let looked: Looked;
  try {
    looked = parseLooked(JSON.parse(text));
  } catch (e) {
    const error = e instanceof LookedError ? e.message : 'not JSON';
    await deps.record({ job: 'user_issue_look', startedAt: started, ms: deps.now() - started, outcome: 'error', errorClass: 'bad_looked' });
    return json(400, { error });
  }
  // The run the token names is the run the workflow says it is.
  if (!looked.runUrl.includes(`/actions/runs/${run.runId}`)) return json(400, { error: 'runUrl: this run\'s address' });
  let done: Awaited<ReturnType<UserIssuesDeps['looked']>>;
  try {
    done = await deps.looked(looked);
  } catch (e) {
    // What the workflow did was not kept: a look that failed, said as one (the 500 tells the workflow).
    await deps.record({ job: 'user_issue_look', startedAt: started, ms: deps.now() - started, outcome: 'error', errorClass: errorClassOf(e) });
    throw e;
  }
  const verdicts = { filed: 0, known: 0, noise: 0, fixed: 0 };
  for (const l of looked.looked) verdicts[l.verdict] += 1;
  await deps.record({
    job: 'user_issue_look', startedAt: started, ms: deps.now() - started, outcome: 'ok',
    n: { looked: done.looked, ...verdicts, grew: done.grew, closed: done.closed ?? 0, reopened: done.reopened ?? 0, notesTaken: done.taken ?? 0, notesAnswered: done.answered ?? 0, fixes: done.fixes ?? 0, research: done.research ?? 0, handed: done.handed ?? 0, tried: done.tried ?? 0 }
  });
  return json(200, done);
}

/** The watch's database calls with the service role, and the admin Worker's lines where it shows them (index.ts). */
export function userIssuesDeps(env: Env, verify: UserIssuesDeps['verify']): UserIssuesDeps {
  return {
    verify,
    watch: async () => {
      // The dashboard's lines that need a Linear issue; without them the watch still reads the records.
      // Before the admin Worker has OpsLines, the call fails: the watch goes on without them.
      const lines = await Promise.resolve().then(() => env.OPS_LINES?.lines() ?? []).catch((e: unknown) => {
        console.error(`ops lines: ${e instanceof Error ? e.name : 'unknown'}`);
        return [];
      });
      const { data, error } = await serviceClient(env).rpc('ops_user_issue_watch', { p_lines: lines });
      if (error) throw new DbError('ops_user_issue_watch', error.code, `ops_user_issue_watch: ${error.message}`);
      // A resolved line whose problem went from the page ends, so it shows when the problem comes back
      // (docs/decisions/2026-11-24-a-resolved-line-comes-back-with-its-problem.md). A failure here never stops the watch.
      await Promise.resolve().then(async () => {
        const seen = await env.OPS_LINES?.present?.();
        if (!seen) return;
        const ended = await serviceClient(env).rpc('ops_line_resolves_seen', { p_lines: seen.lines, p_parts: seen.parts });
        if (ended.error) console.error(`ops_line_resolves_seen: ${ended.error.code ?? 'unknown'}`);
      }).catch((e: unknown) => console.error(`ops lines present: ${e instanceof Error ? e.name : 'unknown'}`));
      // Each dashboard page's count of lines now, kept as the day's value for the menu's small lines
      // (docs/decisions/2026-11-18-ops-dashboard-menu-and-overview.md). A failure here never stops the watch.
      await Promise.resolve().then(async () => {
        const counts = await env.OPS_LINES?.counts?.();
        if (!counts) return;
        const kept = await serviceClient(env).rpc('ops_nav_counts_seen', { p: counts });
        if (kept.error) console.error(`ops_nav_counts_seen: ${kept.error.code ?? 'unknown'}`);
      }).catch((e: unknown) => console.error(`ops nav counts: ${e instanceof Error ? e.name : 'unknown'}`));
      // The limits of the approved flow the database counts to (server/flow.ts). Before its migration is there, the
      // database counts to its own.
      const limits = await serviceClient(env).rpc('ops_flow_limits_set', { p: { tries: FLOW_LIMITS.tries, checks: FLOW_LIMITS.checks, changes: FLOW_LIMITS.changes } });
      if (limits.error) console.error(`ops_flow_limits_set: ${limits.error.code ?? 'unknown'}`);
      // The issues an admin left an instruction on. Before its migration is there, the watch goes on without them.
      const notes = await serviceClient(env).rpc('ops_user_issue_notes_waiting');
      if (notes.error) console.error(`ops_user_issue_notes_waiting: ${notes.error.code ?? 'unknown'}`);
      // The research's issues that wait for the fix team (docs/agent-team.md). Before its migration is there, none.
      const research = await serviceClient(env).rpc('ops_research_waiting');
      if (research.error) console.error(`ops_research_waiting: ${research.error.code ?? 'unknown'}`);
      // The open issues Claude never tried (docs/agent-team.md). Before its migration is there, none.
      const untried = await serviceClient(env).rpc('ops_user_issue_untried');
      if (untried.error) console.error(`ops_user_issue_untried: ${untried.error.code ?? 'unknown'}`);
      // The issues whose plan's time has come (docs/agent-team.md "When the cause is not proven yet"). Before its migration is there, none.
      const due = await serviceClient(env).rpc('ops_user_issue_plans_due', { p_tries: PLAN_TRIES });
      if (due.error) console.error(`ops_user_issue_plans_due: ${due.error.code ?? 'unknown'}`);
      // Every issue that waits for the fix team, the most important first (docs/agent-team.md "Which issue Claude takes first"). Before its migration is there, none: the watch uses the lists above.
      const order = await serviceClient(env).rpc('ops_user_issue_order', { p_tries: PLAN_TRIES });
      if (order.error) console.error(`ops_user_issue_order: ${order.error.code ?? 'unknown'}`);
      // Where each open issue came from, for the flow's check "Who takes it?" (scripts/user-issues-text.mjs whoFacts).
      const families = await serviceClient(env).rpc('ops_user_issue_families');
      if (families.error) console.error(`ops_user_issue_families: ${families.error.code ?? 'unknown'}`);
      const rows = Array.isArray(order.data) ? order.data.map((o: { issue: string }) => ({ ...o, ...(families.data?.[o.issue] ? { families: families.data[o.issue] } : {}) })) : order.data;
      // The open issues whose failure is there again now, for the watch to save their logs (docs/agent-team.md
      // "The logs of the moment"). Before its migration is there, none.
      const back = await serviceClient(env).rpc('ops_user_issue_back', { p_lines: lines });
      if (back.error) console.error(`ops_user_issue_back: ${back.error.code ?? 'unknown'}`);
      // The strategist's newest plan, for the watch to know whether it needs a new one. Before its migration is there, none.
      const strategy = await serviceClient(env).rpc('ops_user_issue_strategy');
      if (strategy.error) console.error(`ops_user_issue_strategy: ${strategy.error.code ?? 'unknown'}`);
      return { ...(strategy.error ? {} : { strategy: strategy.data ?? null }), ...data, notes: notes.error ? [] : notes.data, research: research.error ? [] : research.data, untried: untried.error ? [] : untried.data, due: due.error ? [] : due.data, ...(order.error ? {} : { order: rows }), ...(back.error ? {} : { back: back.data ?? [] }) };
    },
    logs: async (issue) => {
      const { data, error } = await serviceClient(env).rpc('ops_user_issue_logs_of', { p_issue: issue });
      if (error) throw new Error(`ops_user_issue_logs_of: ${error.message}`);
      return Array.isArray(data) ? data : [];
    },
    logsSaved: async (saved) => {
      const { data, error } = await serviceClient(env).rpc('ops_user_issue_logs_saved', { p: saved });
      if (error) throw new Error(`ops_user_issue_logs_saved: ${error.message}`);
      return Number(data) || 0;
    },
    noteSteps: async (steps) => {
      // Before its migration is there, the steps are not kept: the card shows the run's stages, as before.
      const { data, error } = await serviceClient(env).rpc('ops_user_issue_note_steps', { p: steps });
      if (error) {
        console.error(`ops_user_issue_note_steps: ${error.code ?? 'unknown'}`);
        return 0;
      }
      return Number(data) || 0;
    },
    strategy: async (sent) => {
      const { error } = await serviceClient(env).rpc('ops_user_issue_strategy_add', { p: sent });
      if (error) {
        // Before its migration is there, the plan is not kept: the order stays as before.
        if (error.code === 'PGRST202' || error.code === '42883') return false;
        throw new DbError('ops_user_issue_strategy_add', error.code, `ops_user_issue_strategy_add: ${error.message}`);
      }
      return true;
    },
    threadNote: async (note, login) => {
      const { data, error } = await serviceClient(env).rpc('ops_user_issue_instruct_thread', { p_issue: note.issue, p_text: note.text, p_login: login });
      if (error) throw new Error(`ops_user_issue_instruct_thread: ${error.message}`);
      return String(data);
    },
    research: async () => {
      const { data, error } = await serviceClient(env).rpc('ops_research_context');
      if (error) throw new Error(`ops_research_context: ${error.message}`);
      return data;
    },
    notes: async (issue) => {
      const { data, error } = await serviceClient(env).rpc('ops_user_issue_notes', { p_issue: issue });
      if (error) throw new Error(`ops_user_issue_notes: ${error.message}`);
      // The manager's last plan, to go on from. Before its migration is there, none.
      const plan = await serviceClient(env).rpc('ops_user_issue_plan', { p_issue: issue });
      if (plan.error) console.error(`ops_user_issue_plan: ${plan.error.code ?? 'unknown'}`);
      // A developer's claim on it: the fix team assists and never merges. Before its migration is there, none.
      const claim = await serviceClient(env).rpc('ops_issue_claimed', { p_issue: issue });
      if (claim.error) console.error(`ops_issue_claimed: ${claim.error.code ?? 'unknown'}`);
      // How the admins decide: the rules learned from their answers, and their last instructions. Before its migration is there, none.
      const choices = await serviceClient(env).rpc('ops_agent_choices');
      if (choices.error) console.error(`ops_agent_choices: ${choices.error.code ?? 'unknown'}`);
      // The issue's group in the strategist's plan: the manager proves whether its fix takes the others away too.
      const strategy = await serviceClient(env).rpc('ops_user_issue_strategy');
      if (strategy.error) console.error(`ops_user_issue_strategy: ${strategy.error.code ?? 'unknown'}`);
      const group = strategy.error ? null : groupOf(strategy.data, issue, Date.now());
      return { ...data, plan: plan.error ? null : plan.data ?? null, claimed: claim.error ? false : claim.data === true, ...(choices.error || !choices.data ? {} : { choices: choices.data }), ...(group ? { group } : {}) };
    },
    media: async (id) => {
      const { data, error } = await serviceClient(env).rpc('ops_user_issue_media', { p_id: id });
      if (error) throw new Error(`ops_user_issue_media: ${error.message}`);
      return data;
    },
    phone: async (install, at) => {
      const { data, error } = await serviceClient(env).rpc('ops_user_issue_phone', { p_install: install, p_at: at });
      if (error) throw new Error(`ops_user_issue_phone: ${error.message}`);
      return data;
    },
    looked: async (looked) => {
      const { notes, fixes, research, report, handed, tried, diagrams, plans, priorities, ...rest } = looked;
      const { data, error } = await serviceClient(env).rpc('ops_user_issues_looked', { p: rest });
      if (error) throw new DbError('ops_user_issues_looked', error.code, `ops_user_issues_looked: ${error.message}`);
      // The agent team's record of each fix (docs/agent-team.md). Before its migration is there, the run goes on without it.
      const kept = fixes.length ? await serviceClient(env).rpc('ops_user_issue_fixes_done', { p: { runUrl: looked.runUrl, fixes } }) : null;
      if (kept?.error) console.error(`ops_user_issue_fixes_done: ${kept.error.code ?? 'unknown'}`);
      // Each new issue's diagram for its card. Before its migration is there, the run goes on without it.
      const drawn = diagrams.length ? await serviceClient(env).rpc('ops_user_issue_diagrams_done', { p: { runUrl: looked.runUrl, diagrams } }) : null;
      if (drawn?.error) console.error(`ops_user_issue_diagrams_done: ${drawn.error.code ?? 'unknown'}`);
      // What the manager does next on each issue whose cause it did not prove yet. Before its migration is there, none.
      const planned = plans.length ? await serviceClient(env).rpc('ops_user_issue_plans_done', { p: { runUrl: looked.runUrl, plans } }) : null;
      if (planned?.error) console.error(`ops_user_issue_plans_done: ${planned.error.code ?? 'unknown'}`);
      // What the research team found, its report of the day, and its issues handed to the fix team.
      const found = research.length || handed.length || report ? await serviceClient(env).rpc('ops_research_done', { p: { runUrl: looked.runUrl, research, handed, report } }) : null;
      if (found?.error) throw new Error(`ops_research_done: ${found.error.message}`);
      // When Claude started on each issue, for the dashboard. Before its migration is there, the run goes on without it.
      const started = tried.length ? await serviceClient(env).rpc('ops_user_issue_tried', { p: { runUrl: looked.runUrl, tried } }) : null;
      if (started?.error) console.error(`ops_user_issue_tried: ${started.error.code ?? 'unknown'}`);
      // Each open issue's priority in Linear, for the order the fix team takes them. Before its migration is there, the run goes on without it.
      const ranked = priorities.length ? await serviceClient(env).rpc('ops_user_issue_priorities_done', { p: { runUrl: looked.runUrl, priorities } }) : null;
      if (ranked?.error) console.error(`ops_user_issue_priorities_done: ${ranked.error.code ?? 'unknown'}`);
      const recorded = { tried: started && !started.error ? Number(started.data) || 0 : 0, fixes: kept && !kept.error ? Number(kept.data) || 0 : 0, ...(found?.data ?? {}) };
      if (!notes.length) return { ...data, ...recorded };
      const done = await serviceClient(env).rpc('ops_user_issue_notes_done', { p: { runUrl: looked.runUrl, notes } });
      if (done.error) throw new Error(`ops_user_issue_notes_done: ${done.error.message}`);
      // The rule the manager learned from each answered instruction. Before its migration is there, the run goes on without it.
      const lessons = notes.flatMap((n) => (!n.taken && n.lesson ? [{ text: n.lesson, note: n.id }] : []));
      const learned = lessons.length ? await serviceClient(env).rpc('ops_agent_lessons_done', { p: { runUrl: looked.runUrl, lessons } }) : null;
      if (learned?.error) console.error(`ops_agent_lessons_done: ${learned.error.code ?? 'unknown'}`);
      return { ...data, ...done.data, ...recorded };
    },
    record: jobRunSink(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY),
    now: () => Date.now()
  };
}
