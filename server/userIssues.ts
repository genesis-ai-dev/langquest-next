import { DIAGRAM, EMAIL, FAMILIES, ISSUE_LABEL, ISSUE_PREFIX, KEY, LESSON_MAX, maskLogLine, PLAN_TEXT } from '../scripts/watch-model.mjs';
import { FLOW_LIMITS } from './flow';
import { REPOSITORY } from './tutorialFeedback';

/**
 * The watch for problems people hit in the app (docs/diagnostics.md "The
 * watch for user issues", decisions.md 202, migration *_user_issues.sql).
 * Every 15 minutes `.github/workflows/user-issues.yml` asks the app's Worker
 * what is new (`GET /api/user-issues`): kinds of failure the phones and
 * browsers reported, server jobs in trouble, and problems people sent from
 * help mode. Claude looks at the new ones, the workflow files each real one
 * in Linear, and it sends back what it did (`POST`), checked here and again
 * by the database (`ops_user_issues_looked`). Pure: no database, no network.
 */

/**
 * Where a kind comes from (FAMILIES), and a kind's key (KEY): its family, then
 * the record's code-like tags. Both, with the other rules the watch's scripts
 * share with this file (an issue's label and title, DIAGRAM, LESSON_MAX,
 * PLAN_TEXT, EMAIL, maskLogLine), are scripts/watch-model.mjs's, so the script
 * and the Worker read one copy.
 */
export { DIAGRAM, EMAIL, FAMILIES, ISSUE_LABEL, ISSUE_PREFIX, KEY, LESSON_MAX, maskLogLine, PLAN_TEXT };
export type Family = (typeof FAMILIES)[number];

/**
 * What the look decided about a kind. `filed`: a new Linear issue. `known`:
 * an issue the team already had (a comment was added to it). `noise`: nothing
 * to fix (one person's wrong password, a phone of the store's review); the
 * watch asks again only when twice as many people hit it. `fixed`: every hit
 * came before a change merged into main that fixes it (its pull request);
 * nothing is filed, and it comes back only when people hit it after the fix.
 */
export const VERDICTS = ['filed', 'known', 'noise', 'fixed'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** A kind as `ops_user_issue_watch` hands it over. */
export interface WatchKind {
  key: string;
  family: Family;
  /** People (accounts) who hit it in the last 7 days, and in the last day. */
  people: number;
  peopleDay: number;
  installs: number;
  /** Records or failures counted, in 7 days. */
  count: number;
  orgs: number;
  firstAt: string | null;
  lastAt: string | null;
  /** People by platform (`web`, `ios`, `android`). */
  platforms: Record<string, number>;
  /**
   * The builds that hit it, by installs (`ops.user_issue_build`): `web <commit>`
   * for a browser, `<os> update <id>` for a phone's over-the-air update,
   * `<os> store build <runtime>` for a store build's own code.
   */
  apps: { app: string; installs: number }[];
  /** A few installs that hit it, for `npm run diag -- timeline <id>`. */
  installIds: string[];
  /** The newest stack seen for an error: frames only, no message (diagnostics.md). */
  stack: string | null;
  /**
   * The top line of each of its stacks, by records, at most 5. Two lines can be two bugs under one
   * error name and place: the key stays one kind, and the look says so. Absent before migration
   * 20261121031500_user_issue_watch_gaps.sql, and on help mode's problems and the server's.
   */
  tops?: { frame: string; records: number }[];
  /**
   * What an earlier look decided, when it is looked at again: noise that grew,
   * or a kind fixed (`fixedBy`, the pull request, merged at `fixedAt`) or whose
   * issue closed (`closedAt`, its Linear `state`) that people hit after the fix.
   */
  before: {
    verdict: Verdict; issue: string | null; issueUrl: string | null; people: number; lookedAt: string;
    fixedBy: number | null; fixedAt: string | null; closedAt: string | null; state: string | null;
  } | null;
  /** For a kind fixed or closed: people who hit it more than a day after the fix (its `platforms`, `apps`, `installIds` and `stack` are theirs only). */
  peopleAfterFix: number | null;
  /** A server job in trouble, the Worker's 5xx answers, or an ops dashboard line (`line`: its level, text, title, part and link). */
  server: Record<string, unknown> | null;
  /** A problem sent from help mode: never who sent it (no name or email). */
  feedback: {
    id: string; at: string; body: string; screen: string | null; os: string | null; app: string | null;
    uiLanguage: string | null; screenshot: boolean; picture: boolean; voiceMs: number | null; installId: string;
    /** The kinds that phone hit in the same 7 days, to tie the words to the records. */
    installKeys: string[];
  } | null;
  /**
   * An email to the contact address (migration 20261221170000_report_marks.sql): its subject and text with addresses
   * and phone numbers taken out, whether the text was cut, and how many files came with it. Never who sent it.
   * Absent before that migration, and on every other kind.
   */
  email?: { id: number; at: string; subject: string; body: string; cut: boolean; files: number } | null;
}

/** A filed kind that more people hit since: the workflow adds the new counts to its Linear issue, no look needed. */
export interface GrownKind {
  key: string; issue: string; issueUrl: string; people: number; peopleBefore: number; installs: number; count: number;
  platforms: Record<string, number>; lastAt: string | null;
}

/** What `GET /api/user-issues` answers. */
export interface Watch {
  asOf: string;
  /** Kinds seen in the last 7 days, before choosing what to look at. */
  active: number;
  look: WatchKind[];
  /** Kinds to look at past the 20 a run: they wait for the next runs. Absent before migration 20261121031500_user_issue_watch_gaps.sql. */
  waiting?: number;
  grew: GrownKind[];
  /** Every Linear issue the watch filed or commented on in 180 days, with the state last read (the workflow reads them again each run). */
  issues: { issue: string; state: string | null; closed: boolean }[];
  /**
   * The open issues an admin left an instruction on from the ops dashboard, the oldest first, with the notes'
   * ids (docs/decisions/2026-11-18-an-admin-tells-claude-what-to-do-with-a-user-issue.md). Absent before
   * migration 20261118073000_user_issue_notes.sql.
   */
  notes?: { issue: string; ids: string[] }[];
  /** The issues the research recommends a fix for, which the fix team did not get yet, the oldest first. */
  research?: string[];
  /**
   * The open issues Claude never tried (no fix record, never handed to the fix jobs), the oldest first
   * (docs/agent-team.md "Issues Claude never tried"). Absent before migration 20261121221500_user_issue_tries.sql.
   */
  untried?: string[];
  /**
   * The open issues whose plan's time has come: the manager did not prove the cause yet and said what it does
   * next and when (docs/agent-team.md "When the cause is not proven yet"), the oldest first. Absent before
   * migration 20261121235200_user_issue_plans.sql.
   */
  due?: string[];
  /**
   * Every issue that waits for the fix team (due, research, untried), the most important first
   * (docs/agent-team.md "Which issue Claude takes first", `ops_user_issue_order`). Absent before
   * migration 20261122044500_user_issue_order.sql.
   */
  order?: OrderedIssue[];
  /**
   * The open issues whose server job or ops line fails now, which the watch does not hand to Claude (looked at
   * in the last 7 days), with no logs saved for that kind in 12 hours (docs/agent-team.md "The logs of the
   * moment", `ops_user_issue_back`). The workflow saves their logs at once. Absent before migration
   * 20261125171500_user_issue_logs.sql.
   */
  back?: BackKind[];
  /** The strategist's newest plan (`ops_user_issue_strategy`), or null. Absent before migration 20261216020500_issue_strategy.sql. */
  strategy?: Strategy | null;
}

/**
 * The strategist's plan of the issues that wait for the fix team (docs/agent-team.md "The strategist's plan",
 * docs/decisions/2026-12-16-a-strategist-plans-the-fix-teams-issues.md): groups in the order of work, each with the
 * issues one fix would probably take away, its lead, the part of the app its fix changes, and two plain lines.
 */
export const STRATEGY_MAX = { groups: 300, issues: 40, line: 240, area: 40 } as const;
export interface StrategyGroup { issues: string[]; lead: string; area: string | null; cause: string | null; why: string | null }
export interface Strategy { headline: string | null; groups: StrategyGroup[]; count?: number; model?: string; at?: string; run?: string }
export interface StrategySent { runUrl: string; plan: Strategy }

/** How long the strategist's plan counts (ops_user_issue_order reads only a younger one). */
export const STRATEGY_HOURS = 36;

/** An issue's group in the strategist's plan, for the fix team: its lead, the others, and what the strategist guessed. */
export interface IssueGroup { lead: string; others: string[]; area: string | null; cause: string | null; at: string }

/**
 * The group of `issue` in the plan, when the plan is younger than STRATEGY_HOURS and the group has another issue;
 * else null. The fix team proves whether its change takes the others away too (docs/agent-team.md "The strategist's plan").
 */
export function groupOf(plan: unknown, issue: string, now: number): IssueGroup | null {
  if (!isObj(plan) || !Array.isArray(plan['groups'])) return null;
  const at = typeof plan['at'] === 'string' ? plan['at'] : '';
  const when = Date.parse(at);
  if (!Number.isFinite(when) || now - when > STRATEGY_HOURS * 3_600_000) return null;
  const g = plan['groups'].find((x): x is Record<string, unknown> => isObj(x) && Array.isArray(x['issues']) && x['issues'].includes(issue));
  if (!g) return null;
  const others = (g['issues'] as unknown[]).filter((i): i is string => typeof i === 'string' && i !== issue);
  if (!others.length || typeof g['lead'] !== 'string') return null;
  const line = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return { lead: g['lead'], others, area: line(g['area']), cause: line(g['cause']), at };
}

/** A run's plan, checked as the table checks it (ops_user_issue_strategy_add). Throws a LookedError for what is wrong. */
export function parseStrategy(input: unknown): StrategySent {
  if (!isObj(input)) throw new LookedError('an object');
  const runUrl = input['runUrl'];
  if (typeof runUrl !== 'string' || !RUN.test(runUrl)) throw new LookedError('runUrl: a run of this repository\'s workflow');
  const plan = input['plan'];
  if (!isObj(plan)) throw new LookedError('plan: an object');
  const line = (v: unknown, where: string, max: number = STRATEGY_MAX.line): string | null => {
    if (absent(v)) return null;
    if (typeof v !== 'string' || !v.trim() || v.length > max || /[\n`]/.test(v) || EMAIL.test(v)) throw new LookedError(`${where}: one plain line of at most ${max} characters, no address`);
    return v.trim();
  };
  const raw = plan['groups'];
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > STRATEGY_MAX.groups) throw new LookedError(`plan.groups: a list of 1 to ${STRATEGY_MAX.groups}`);
  const seen = new Set<string>();
  const groups = raw.map((g, n): StrategyGroup => {
    if (!isObj(g)) throw new LookedError(`plan.groups[${n}]: an object`);
    const issues = g['issues'];
    if (!Array.isArray(issues) || issues.length < 1 || issues.length > STRATEGY_MAX.issues || issues.some((i) => typeof i !== 'string' || !ISSUE.test(i) || seen.has(i)) || new Set(issues).size !== issues.length) {
      throw new LookedError(`plan.groups[${n}].issues: 1 to ${STRATEGY_MAX.issues} Linear issues, each in one group`);
    }
    for (const i of issues as string[]) seen.add(i);
    const lead = g['lead'];
    if (typeof lead !== 'string' || !(issues as string[]).includes(lead)) throw new LookedError(`plan.groups[${n}].lead: one of its issues`);
    return { issues: issues as string[], lead, area: line(g['area'], `plan.groups[${n}].area`, STRATEGY_MAX.area), cause: line(g['cause'], `plan.groups[${n}].cause`), why: line(g['why'], `plan.groups[${n}].why`) };
  });
  const count = plan['count'];
  const model = plan['model'];
  return {
    runUrl,
    plan: {
      headline: line(plan['headline'], 'plan.headline'), groups,
      ...(Number.isInteger(count) && (count as number) >= 0 ? { count: count as number } : {}),
      ...(typeof model === 'string' && /^[a-z0-9.-]{1,60}$/.test(model) ? { model } : {})
    }
  };
}

/** The kind of an open issue whose failure is there again now: its key, its issue, and the job's or the line's facts. */
export interface BackKind { key: string; issue: string; server: Record<string, unknown> | null }

/**
 * Where an issue that waits for the fix team comes from: its failure came back and the watch saved its logs
 * (back), a plan whose time came, the research, never tried, or a choice Claude asked for before it could
 * read production, tried once more (again).
 */
export const ORDER_FROM = ['back', 'plan', 'research', 'untried', 'again'] as const;

/** One issue in the order the fix team takes them, with the facts the order used. */
export interface OrderedIssue {
  issue: string;
  from: (typeof ORDER_FROM)[number];
  /** A person sent it from help mode: it goes before every issue that nobody sent (migration 20261124061500_user_reports.sql). Absent before it. */
  sent?: boolean;
  /**
   * Its failure came back and the watch saved its logs after the fix team last had it: it goes after the issues a
   * person sent and before every other issue (migration 20261125171500_user_issue_logs.sql). Absent before it.
   */
  back?: boolean;
  /** Linear's number: 0 none, 1 Urgent, 2 High, 3 Medium, 4 Low. */
  priority: number;
  /** The most people of one of its kinds, in 7 days. */
  people: number;
  /** How many kinds of failure point to it. */
  kinds: number;
  /** How many places the research found with the same mistake. */
  places: number;
  /** How many times its kinds happened. */
  times: number;
  firstAt: string | null;
  /** Where its kinds came from (KEY's families), for the flow's check "Who takes it?". Absent before migration 20261224224500_flow_limits.sql. */
  families?: string[];
  /**
   * The strategist's plan (migration 20261216020500_issue_strategy.sql): the place of its group in the order of
   * work (0 first), whether it is its group's lead, the part of the app its fix changes, and the group's other
   * issues. Null for an issue the plan does not have; absent before the migration.
   */
  group?: number | null;
  lead?: boolean | null;
  area?: string | null;
  with?: string[] | null;
  /** Another issue of its group is in work now: the fix team waits for that fix. */
  held?: boolean | null;
}

/** One issue's instructions for the run that writes its fix (`GET /api/user-issues?notes=LAN-12`). */
/**
 * What a developer's Claude thread tells the fix team about an issue
 * (docs/decisions/2026-12-14-a-claude-thread-steers-the-fix-team.md): it dispatches user-issues.yml with the
 * issue and its words, and the watch job sends them here. Who wrote it is the run's `actor`, from its token.
 */
export const THREAD_NOTE_MAX = 2000;
export interface ThreadNote { runUrl: string; issue: string; text: string }

/** A thread's note, checked. Throws a LookedError for what is wrong. */
export function parseThreadNote(input: unknown): ThreadNote {
  if (!isObj(input)) throw new LookedError('an object');
  const runUrl = input['runUrl'];
  if (typeof runUrl !== 'string' || !RUN.test(runUrl)) throw new LookedError('runUrl: a run of this repository\'s workflow');
  const issue = input['issue'];
  if (typeof issue !== 'string' || !ISSUE.test(issue)) throw new LookedError('issue: a Linear issue (LAN-12)');
  const text = input['text'];
  if (typeof text !== 'string' || !text.trim() || text.length > THREAD_NOTE_MAX) throw new LookedError(`text: 1 to ${THREAD_NOTE_MAX} characters`);
  return { runUrl, issue, text: text.trim() };
}

export interface IssueNotes {
  /**
   * Not answered yet, the oldest first: an admin's words, or a developer's Claude thread's (`thread`: the GitHub
   * login that dispatched it; migration 20261214223000_thread_notes.sql), or Claude's own hand-over of a fault that a
   * tutorial film shows (`claude`; migration 20261223010000_film_faults_to_the_app_team.sql).
   */
  waiting: { id: string; at: string; text: string; thread?: string | null; claude?: boolean }[];
  /** The last answered ones, the oldest first: what was said before. */
  before: { at: string; text: string; result: NoteResult; answer: string | null; thread?: string | null; claude?: boolean }[];
  /** The manager's last plan for the issue, with what its probe printed, or null. Absent before migration 20261121235200_user_issue_plans.sql. */
  plan?: { next: string; steps: string | null; nextAt: string; probe: string | null; tries: number; at: string; reads?: string[] | null } | null;
  /**
   * A developer claimed the issue on the ops dashboard (ops.issue_claims): the fix team assists and never merges
   * (docs/decisions/2026-11-24-claim-issues-and-see-claudes-replies.md). Absent before migration 20261124023000.
   */
  claimed?: boolean;
  /**
   * How the admins decide, for every run of the manager: the newest rules the manager learned from their answers,
   * and the newest instructions on any issue with Claude's answers
   * (docs/decisions/2026-12-04-the-agent-team-learns-from-the-admins-answers.md). Absent before migration 20261204180000.
   */
  choices?: AgentChoices;
  /** The issue's group in the strategist's plan (groupOf), or absent. Absent before migration 20261216020500. */
  group?: IssueGroup;
}

export interface AgentChoices {
  lessons: { at: string; issue: string | null; text: string }[];
  answers: { at: string; issue: string; text: string; result: NoteResult; answer: string | null }[];
  /** Issues an admin closed on the dashboard (`closed`: `state:<status>` as Linear set it), with what the team had said of each. */
  handled?: { at: string; issue: string; closed: string | null; decision: string | null; reason: string | null; verdict: string | null }[];
}

/** What a run did with an instruction: changed the draft fix (or wrote one), answered in words only, or neither. */
export const NOTE_RESULTS = ['changed', 'answered', 'none'] as const;
export type NoteResult = (typeof NOTE_RESULTS)[number];
/** The longest answer a run sends back for an instruction. */
export const ANSWER_MAX = 1000;
/** The longest change an answer offers to make (`offer`: the card's "Make this change"). */
export const OFFER_MAX = 300;


// ---- what the workflow sends back (POST /api/user-issues) ----------------------------------------

const SHA = /^[0-9a-f]{40}$/;
const ISSUE = /^[A-Z]{1,10}-[0-9]{1,7}$/;
// An issue's page on the ops dashboard (server/issues.ts issuePage); Linear's address too, from a run that started
// before the issues left Linear (docs/issues-plan.md).
const ISSUE_URL = /^https:\/\/(app\.langquest\.org\/ops-dashboard#g\/issues\/LAN-[1-9][0-9]{0,8}|linear\.app\/[A-Za-z0-9/_.-]{1,300})$/;
const RUN = new RegExp(`^https://github\\.com/${REPOSITORY.replace('/', '\\/')}/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$`);
export const LOOKED_MAX = { looked: 200, grew: 200, states: 100, notes: 60, fixes: 20, research: 70, handed: 10, tried: 10, diagrams: 20, plans: 20, priorities: 100 } as const;

// ---- what the agent team did with an issue (docs/agent-team.md, scripts/agent-team.mjs) -----------

/** `merge`: its pull request merges without a person. `waits`: a draft pull request waits for a developer. `none`: no change; a developer decides. */
export const FIX_DECISIONS = ['merge', 'waits', 'none'] as const;
export type FixDecision = (typeof FIX_DECISIONS)[number];
/** Why a fix waits, as the gate says it (scripts/agent-team.mjs REASONS; scripts/agentTeam.test.ts holds them equal). */
export const FIX_REASONS = ['mode', 'review', 'decision', 'not_a_bug', 'unconfirmed', 'cause', 'paths', 'checks', 'reviewer', 'instruction', 'app', 'stalled', 'claimed'] as const;
export type FixReason = (typeof FIX_REASONS)[number];
/** The manager's verdict (scripts/agent-team.mjs VERDICTS). */
export const FIX_VERDICTS = ['fix', 'review', 'decision', 'not_a_bug', 'unconfirmed', 'approved'] as const;
export const FIX_MODELS = ['sonnet', 'opus'] as const;
export const FIX_EFFORTS = ['low', 'medium', 'high'] as const;
/** The longest of each of the record's words. */
export const FIX_TEXT = { why: 600, summary: 1000, cause: 600, proof: 400, review: 1000, twins: 1000 } as const;

/**
 * The record of one issue's fix for the ops dashboard: what was decided and
 * why, and the reasoning in the team's own words (what changed, the cause, the
 * test that proves it, what the reviewer said, the same mistake in other
 * places). Claude's words only, never what a person wrote, and no address.
 * A later record of the same issue replaces the words it sends and keeps the rest.
 */
export interface FixRecord {
  issue: string; decision: FixDecision; reason: FixReason | null; why: string | null; pr: number | null;
  verdict: (typeof FIX_VERDICTS)[number] | null; model: (typeof FIX_MODELS)[number] | null; effort: (typeof FIX_EFFORTS)[number] | null;
  summary: string | null; cause: string | null; proof: string | null; review: string | null; twins: string | null;
  /**
   * The screen where the problem shows, without the change (`before`) and with it (`after`), each a JPEG in
   * base64. Both are a display fix's proof; `before` alone shows the problem of an issue with no fix. Never `after` alone.
   */
  before: string | null; after: string | null;
  /**
   * The issue's card, as the manager writes it once it knows the cause (2026-12-04, LAN-381): a title and the
   * four lines. They replace the lines the watch wrote when it filed the issue, before anyone looked, on the
   * dashboard and in Linear. The writer that read the code wins. Null keeps the card as it is.
   */
  card: IssueCard | null;
}
/** An issue's title and its four lines (`context`, `problem`, `known`, `solution`), each at most LINE_MAX characters. */
export interface IssueCard {
  title: string | null; context: string | null; problem: string | null; known: string | null; solution: string | null;
  /** What else stands between the person and what they expected, found on the whole path (docs/card-words.md). */
  also?: string | null;
  /**
   * How Claude knows the fix works, in plain words: what the test or the pictures show (Caleb Koster, 2026-12-15, on
   * LAN-378: the card said only "Claude wrote the fix"). docs/decisions/2026-12-15-every-fix-card-says-what-changes-and-can-merge.md.
   */
  proven?: string | null;
  /**
   * How Claude proved the cause, in plain words with numbers: what it read or ran that shows the cause, and how many of
   * the reported cases it explains. Absent when the cause is not proven: the card then never says it is (Caleb Koster,
   * 2026-12-15, on LAN-322). docs/decisions/2026-12-15-a-cause-is-proven-only-with-its-proof.md.
   */
  causeProof?: string | null;
  /** What the fix's test does not prove, when it does not do what the person did (LAN-378): the card then says "Fix · not proven". */
  notProven?: string | null;
  /**
   * What the picture before and the picture after show, one sentence each, under each picture on the card (Caleb
   * Koster, 2026-12-21, on LAN-295: "This is what users see in the videos now... this is what they should see since the
   * UI was changed on ___"). docs/decisions/2026-12-21-each-card-face-is-one-chain-from-cause-to-effect.md.
   */
  beforeSays?: string | null;
  afterSays?: string | null;
}
/**
 * What the manager does next on an issue whose cause it did not prove yet (docs/agent-team.md "When the cause
 * is not proven yet"): `next` in a sentence, all the `steps`, in how many hours the watch hands the issue
 * back, and what its probe printed on main. `next: null` removes the plan (the issue has a cause now, or a
 * developer decides). Claude's words only, and the probe ran in the local test world, never on production.
 */
export interface PlanRecord { issue: string; next: string | null; steps: string | null; inHours: number | null; probe: string | null; reads?: string[] | null }
/** The reads of production a plan may name, run before the next try's Claude starts (scripts/agent-team.mjs READS_LIMITS). */
export const PLAN_READS = { count: 6, sql: 1500 } as const;
/** A log a plan reads, as prod-read.mjs takes it: `--logs <source> name=value ...` (scripts/agent-team.mjs READS_LOGS). */
export const PLAN_READS_LOGS = /^--logs [a-z][a-z-]{1,40}( [a-z_]{1,20}=[^\s;]{1,200}){0,8}$/;
/** A plan's hours (scripts/agent-team.mjs NEXT_HOURS); the longest of its words is PLAN_TEXT (agent-team.mjs NEXT_LIMITS). */
export const PLAN_HOURS = { min: 0.25, max: 168 } as const;
/** After this many tries to prove the cause (hand-backs, ops_user_issue_tried counts them) the watch stops handing an issue back on a timer; a new fact starts the next try (scripts/agent-team.mjs PLAN_TRIES). */
export const PLAN_TRIES = FLOW_LIMITS.tries;

/** A JPEG in base64, of at most 150 000 bytes (scripts/agent-team.mjs PICTURES). */
export const FIX_PICTURE = /^\/9j\/[A-Za-z0-9+/]{100,200000}={0,2}$/;

// ---- a small diagram on an issue's card (docs/agent-team.md "An image on each card") ----------------

/**
 * One step of an issue's diagram: where it happens (Phone, Server), what
 * happens, and whether this is the step that goes wrong. Claude's words about
 * the app, never what a person wrote; the dashboard draws them as text.
 */
export interface DiagramStep { where: string | null; text: string; wrong: boolean }

/** A diagram's steps, checked: 2 to 6, at least one that goes wrong, no address. */
export function parseSteps(v: unknown, at: string): DiagramStep[] {
  if (!Array.isArray(v) || v.length < DIAGRAM.min || v.length > DIAGRAM.max) throw new LookedError(`${at}: ${DIAGRAM.min} to ${DIAGRAM.max} steps`);
  const steps = v.map((s, n): DiagramStep => {
    if (!isObj(s)) throw new LookedError(`${at}[${n}]: an object`);
    const text = s['text'], where = absent(s['where']) || s['where'] === '' ? null : s['where'];
    if (typeof text !== 'string' || !text.trim() || text.length > DIAGRAM.text || EMAIL.test(text)) throw new LookedError(`${at}[${n}].text: 1 to ${DIAGRAM.text} characters, no address`);
    if (where !== null && (typeof where !== 'string' || where.length > DIAGRAM.where || EMAIL.test(where))) throw new LookedError(`${at}[${n}].where: at most ${DIAGRAM.where} characters`);
    return { where: where as string | null, text, wrong: s['wrong'] === true };
  });
  if (!steps.some((s) => s.wrong)) throw new LookedError(`${at}: one step that goes wrong`);
  return steps;
}

// ---- what the research team found (docs/agent-team.md "The research team", scripts/agent-research.mjs) ----

/** `recommend`: do something about it. `watch`: not sure yet. `reject`: looked at, nothing to do. */
export const RESEARCH_DECISIONS = ['recommend', 'watch', 'reject'] as const;
/** `fix`: the fix team can write the change. `ask`: a developer must decide first. `none`: nothing to do. */
export const RESEARCH_ACTIONS = ['fix', 'ask', 'none'] as const;
export const RESEARCH_TAG = /^[a-z0-9][a-z0-9-]{2,59}$/;
/** Where in the code: a path in this repository, with or without a line. */
export const RESEARCH_PLACE = /^[A-Za-z0-9_@.()[\]/-]{1,200}(:[0-9]{1,6})?$/;
export const RESEARCH_TEXT = { title: 200, found: 600, why: 600, places: 8, links: 6, link: 300 } as const;

/**
 * The research team that looks ahead (docs/research-team.md, scripts/research-team.mjs BEATS): the subject of
 * each scout, what kind of thing it found and how bad. scripts/agentResearch.test.ts holds these to the script's.
 */
/** The research team's topics (scripts/research-topics.mjs; the database checks only a name's shape). */
export const RESEARCH_BEATS = [
  'security', 'versions', 'packages', 'offline', 'code-security', 'speed', 'platform', 'alternatives', 'supply-chain',
  'tests', 'cleanup', 'react', 'pen-auth', 'pen-server', 'pen-web', 'data-safety', 'privacy', 'plain-words'
] as const;
export const RESEARCH_KINDS = ['vulnerability', 'upgrade', 'replace', 'bug', 'risk', 'cost', 'deadline', 'other'] as const;
export const RESEARCH_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export const RESEARCH_RESULTS = ['clear', 'found', 'failed', 'skipped'] as const;
export const RESEARCH_MODELS = ['opus', 'sonnet', 'haiku'] as const;
/** A public page that backs an item: an advisory, release notes, a store's rule. */
export const RESEARCH_LINK = /^https:\/\/[^\s<>"'`]{4,295}$/;
export const RESEARCH_PACKAGE = /^(@[a-z0-9._-]{1,100}\/)?[a-z0-9._-]{1,100}$/;
export const RESEARCH_VERSION = /^[0-9A-Za-z.+-]{1,40}$/;
export const RESEARCH_ASK = { why: 300, label: 80, then: 200, min: 2, max: 4 } as const;
export const RESEARCH_REPORT = { headline: 200, summary: 5, line: 300, beats: 12, title: 60, checked: 400 } as const;

/** A choice the team asks of a developer: why it is theirs, and 2 to 4 choices, the team's pick first. */
export interface ResearchAsk { why: string; choices: { label: string; then: string | null }[] }

/**
 * One thing the research found. The same mistake as an issue the team fixed, in another place (`like`), or what a
 * scout of the day found looking ahead (`beat` and the fields after it). Claude's words only: the research reads
 * the team's own words, the code and public pages, never what a person wrote.
 */
export interface ResearchItem {
  tag: string; title: string; like: string | null; found: string; why: string; places: string[];
  /** The mistake as a small diagram for its card, when the lead drew one. */
  steps: DiagramStep[] | null;
  decision: (typeof RESEARCH_DECISIONS)[number]; action: (typeof RESEARCH_ACTIONS)[number];
  /** The Linear issue filed for a recommended item. */
  issue: string | null; issueUrl: string | null;
  beat: (typeof RESEARCH_BEATS)[number] | null; kind: (typeof RESEARCH_KINDS)[number] | null; severity: (typeof RESEARCH_SEVERITIES)[number] | null;
  links: string[]; package: string | null; from: string | null; to: string | null; deadline: string | null; ask: ResearchAsk | null;
}

/** The report of one run of the research team: what the ops dashboard's Research page shows on top. */
export interface ResearchReport {
  day: string; headline: string; summary: string[];
  beats: { id: string; title: string; model: (typeof RESEARCH_MODELS)[number]; checked: string; result: (typeof RESEARCH_RESULTS)[number]; note: string | null }[];
  lead: 'ok' | 'failed'; minutes: number | null; turns: number | null;
  counts: { found: number; recommended: number; rejected: number; watching: number; toFix: number; toAsk: number };
  facts: { packages: number; advisories: number; outdated: number; actions: number } | null;
}
/** What the lead reads before it starts (`GET /api/user-issues?research=1`, `ops_research_context`). */
export interface ResearchContext { issues: unknown[]; items: unknown[] }

/** A Linear state's name (Backlog, In Progress, Live). */
const STATE = /^[A-Za-z][A-Za-z0-9 ._()-]{0,59}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

export interface Looked {
  sha: string;
  runUrl: string;
  looked: {
    key: string; verdict: Verdict; issue: string | null; issueUrl: string | null; people: number; count: number; note: string | null;
    /** What a person sees go wrong (filed or fixed), for the ops dashboard. */
    title: string | null;
    /**
     * The issue in three lines for its card on the ops dashboard (decisions.md 202, amended 2026-11-18): what the
     * person was doing and where, what goes wrong, and what would fix it or what a person must decide. Claude's
     * words, never what someone wrote. A look that sends none keeps the lines the kind has. `known` (2026-11-21):
     * what the records show and what they do not.
     */
    context: string | null; problem: string | null; known: string | null; solution: string | null;
    /** `fixed` only: the pull request on main that fixed it (when known), and when it merged or its issue closed. */
    fixedBy: number | null; fixedAt: string | null;
  }[];
  grew: { key: string; people: number; count: number }[];
  /** Issues whose state in Linear changed since the watch last read it: closed (with the pull request that fixed it, when named) or open again. */
  states: { issue: string; state: string; closed: boolean; closedAt: string | null; fixedBy: number | null; fixedAt: string | null; title: string | null }[];
  /**
   * An admin's instructions this run has: `taken` when the run starts on one, then what it did (`result`),
   * Claude's answer (never an address) and the draft fix's pull request.
   */
  notes: ({ id: string; taken: true } | { id: string; taken: false; result: NoteResult; answer: string | null; pr: number | null; lesson: string | null; offer: string | null })[];
  /** What the agent team did with each issue this run wrote a fix for. Absent from a run before the team. */
  fixes: FixRecord[];
  /** What the research team found this run. Absent from every other run. */
  research: ResearchItem[];
  /** The research team's report of this run. Absent from every other run. */
  report: ResearchReport | null;
  /** The research's issues this run hands to the fix team. */
  handed: string[];
  /** Every issue this run hands to the fix jobs, so the dashboard knows when Claude started on it. */
  tried: string[];
  /** The diagram of each issue this run filed, for its card. */
  diagrams: { issue: string; steps: DiagramStep[] }[];
  /** What the manager does next on each issue whose cause it did not prove yet, or `next: null` to remove the plan. */
  plans: PlanRecord[];
  /** Each open issue's priority in Linear (0 none, 1 Urgent, 2 High, 3 Medium, 4 Low), for the order the fix team takes them. */
  priorities: { issue: string; priority: number }[];
}

export class LookedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LookedError';
  }
}

// ---- what Claude may look at besides the counts (GET /api/user-issues?media= | ?phone=) ---------

/**
 * A problem sent from help mode can come with a screenshot of the app and a
 * picture the person chose, and every phone records how long its downloads,
 * opens and syncs took. Claude looks at both before it judges a problem or
 * writes a fix (decisions.md 202, amended 2026-11-04): `?media=<feedback id>`
 * is the screenshot and picture (`ops_user_issue_media`, base64 JPEGs),
 * `?phone=<install>&at=<time>` that phone's build and records from three days
 * before the time to an hour after (`ops_user_issue_phone`). The workflow keeps
 * them on its runner, never in a log, artifact or pull request.
 */
export interface Media { screenshot: string | null; picture: string | null }

export interface PhoneRecord {
  at: string; receivedAt: string; kind: string; update?: string; about?: 'organization' | 'language';
  n: Record<string, number>; t: Record<string, string>; stack?: string;
}

export interface Phone {
  installId: string;
  /** As `apps` names it: `android update 01a1a398`, `ios store build 2026.103`, `web <commit>`. */
  build: string;
  phone: Partial<Record<'os' | 'osVersion' | 'model' | 'appVersion' | 'runtimeVersion' | 'updateId' | 'channel' | 'embedded', string>>;
  firstSeen: string; lastSeen: string; from: string; to: string;
  /** Newest first, at most 400. */
  records: PhoneRecord[];
}

/** A problem sent from help mode is named by its id; an install by the app's random id (a UUID, or a token). */
export const FEEDBACK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const INSTALL_ID = /^[A-Za-z0-9_.-]{1,64}$/;

export type EvidenceAsk = { media: string } | { phone: string; at: string | null } | { notes: string } | { research: true } | { logs: string };

/** What a GET asks for besides what is new: null for the watch itself, or a LookedError for what is wrong. */
export function evidenceAsked(params: URLSearchParams): EvidenceAsk | null {
  const media = params.get('media');
  const phone = params.get('phone');
  const notes = params.get('notes');
  const research = params.get('research');
  const logs = params.get('logs');
  if (media === null && phone === null && notes === null && research === null && logs === null) return null;
  if ([media, phone, notes, research, logs].filter((v) => v !== null).length > 1) throw new LookedError('media, phone, notes, research or logs: one of them');
  if (logs !== null) {
    if (!ISSUE.test(logs)) throw new LookedError('logs: a Linear issue (LAN-12)');
    return { logs };
  }
  if (research !== null) {
    if (research !== '1') throw new LookedError('research: 1');
    return { research: true };
  }
  if (notes !== null) {
    if (!ISSUE.test(notes)) throw new LookedError('notes: a Linear issue (LAN-12)');
    return { notes };
  }
  if (media !== null) {
    if (!FEEDBACK_ID.test(media)) throw new LookedError('media: the id of a problem sent from help mode');
    return { media };
  }
  if (!INSTALL_ID.test(phone ?? '')) throw new LookedError("phone: an install's id");
  const at = params.get('at');
  if (at !== null && (!ISO.test(at) || Number.isNaN(Date.parse(at)))) throw new LookedError('at: a time (ISO 8601)');
  return { phone: phone as string, at };
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function list(o: Obj, field: string, max: number): unknown[] {
  const v = o[field] ?? [];
  if (!Array.isArray(v) || v.length > max) throw new LookedError(`${field}: a list of at most ${max}`);
  return v;
}

function key(o: Obj, where: string): string {
  const k = o['key'];
  if (typeof k !== 'string' || !KEY.test(k)) throw new LookedError(`${where}.key: a kind's key`);
  return k;
}

function count(o: Obj, field: string, where: string): number {
  const v = o[field];
  if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 1_000_000_000) throw new LookedError(`${where}.${field}: a whole number`);
  return v as number;
}

const absent = (v: unknown) => v === null || v === undefined;

function pr(o: Obj, field: string, where: string): number | null {
  const v = o[field];
  if (absent(v)) return null;
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 100_000_000) throw new LookedError(`${where}.${field}: a pull request's number`);
  return v as number;
}

function time(o: Obj, field: string, where: string): string | null {
  const v = o[field];
  if (absent(v)) return null;
  if (typeof v !== 'string' || !ISO.test(v) || Number.isNaN(Date.parse(v))) throw new LookedError(`${where}.${field}: a time (ISO 8601)`);
  return v;
}

/** What a person sees go wrong, as a title: at most 200 characters and never an address. */
function titleOf(o: Obj, where: string): string | null {
  const v = o['title'];
  if (absent(v) || v === '') return null;
  if (typeof v !== 'string' || v.length > 200 || EMAIL.test(v)) throw new LookedError(`${where}.title: at most 200 characters, no address`);
  return v;
}

/** The most characters of a card as JSON (ops.user_issue_fixes.card, migration 20261204170000_user_issue_fix_card.sql). */
export const CARD_MAX = 2000;

/** The longest line of an issue's card. */
export const LINE_MAX = 300;

/** One of an issue's three lines for its card: at most LINE_MAX characters and never an address. */
function lineOf(o: Obj, field: 'context' | 'problem' | 'known' | 'solution' | 'also' | 'proven' | 'causeProof' | 'notProven' | 'beforeSays' | 'afterSays', where: string): string | null {
  const v = o[field];
  if (absent(v) || v === '') return null;
  if (typeof v !== 'string' || v.length > LINE_MAX || EMAIL.test(v)) throw new LookedError(`${where}.${field}: at most ${LINE_MAX} characters, no address`);
  return v;
}

/** The manager's card for an issue: a title and the four lines, or null when it sent none. A card needs `problem` and `solution`. */
function cardOf(v: unknown, where: string): IssueCard | null {
  if (absent(v)) return null;
  if (!isObj(v)) throw new LookedError(`${where}: an object`);
  const base = { title: titleOf(v, where), context: lineOf(v, 'context', where), problem: lineOf(v, 'problem', where), known: lineOf(v, 'known', where), solution: lineOf(v, 'solution', where) };
  // The database keeps a card of at most CARD_MAX characters: "Also found", then how the fix is proven, then how the cause
  // is proven, go first when all lines are long. A proof that does not fit leaves the cause not proven on the card.
  const causeProof = lineOf(v, 'causeProof', where);
  const withCause = causeProof && JSON.stringify({ ...base, causeProof }).length <= CARD_MAX ? { ...base, causeProof } : base;
  const proven = lineOf(v, 'proven', where), notProven = lineOf(v, 'notProven', where);
  const fixSaid = { ...(proven ? { proven } : {}), ...(notProven ? { notProven } : {}) };
  const withProof = JSON.stringify({ ...withCause, ...fixSaid }).length <= CARD_MAX ? { ...withCause, ...fixSaid } : withCause;
  const also = lineOf(v, 'also', where);
  const withAlso = also && JSON.stringify({ ...withProof, also }).length <= CARD_MAX ? { ...withProof, also } : withProof;
  // What each picture shows: both or neither, and last to go in, as the pictures themselves can show it.
  const beforeSays = lineOf(v, 'beforeSays', where), afterSays = lineOf(v, 'afterSays', where);
  const says = beforeSays && afterSays ? { beforeSays, afterSays } : {};
  const card = JSON.stringify({ ...withAlso, ...says }).length <= CARD_MAX ? { ...withAlso, ...says } : withAlso;
  if (!card.problem || !card.solution) throw new LookedError(`${where}: at least what is wrong (problem) and what fixes it (solution)`);
  return card;
}

function oneOf<T extends string>(o: Obj, field: string, values: readonly T[], where: string): T | null {
  const v = o[field];
  if (absent(v)) return null;
  if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) throw new LookedError(`${where}.${field}: one of ${values.join(', ')}`);
  return v as T;
}

function words(o: Obj, field: keyof typeof FIX_TEXT, where: string): string | null {
  const v = o[field];
  if (absent(v) || v === '') return null;
  if (typeof v !== 'string' || v.length > FIX_TEXT[field] || EMAIL.test(v)) throw new LookedError(`${where}.${field}: at most ${FIX_TEXT[field]} characters, no address`);
  return v;
}

/** Words of the research team: a string of 1 to max characters with no address, or null when it may be absent. */
function researchWords(v: unknown, max: number, where: string, mayBeAbsent = false): string | null {
  if (mayBeAbsent && (absent(v) || v === '')) return null;
  if (typeof v !== 'string' || !v.trim() || v.length > max || EMAIL.test(v)) throw new LookedError(`${where}: 1 to ${max} characters, no address`);
  return v;
}

function researchAsk(v: unknown, where: string): ResearchAsk {
  if (!isObj(v)) throw new LookedError(`${where}: an object`);
  const choices = v['choices'];
  if (!Array.isArray(choices) || choices.length < RESEARCH_ASK.min || choices.length > RESEARCH_ASK.max) throw new LookedError(`${where}.choices: ${RESEARCH_ASK.min} to ${RESEARCH_ASK.max}`);
  return {
    why: researchWords(v['why'], RESEARCH_ASK.why, `${where}.why`) as string,
    choices: choices.map((c, n) => {
      if (!isObj(c)) throw new LookedError(`${where}.choices[${n}]: an object`);
      return { label: researchWords(c['label'], RESEARCH_ASK.label, `${where}.choices[${n}].label`) as string, then: researchWords(c['then'], RESEARCH_ASK.then, `${where}.choices[${n}].then`, true) };
    })
  };
}

function researchReport(v: unknown): ResearchReport {
  const where = 'report';
  if (!isObj(v)) throw new LookedError(`${where}: an object`);
  const day = v['day'];
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new LookedError(`${where}.day: a date`);
  const summary = list(v, 'summary', RESEARCH_REPORT.summary).map((x, n) => researchWords(x, RESEARCH_REPORT.line, `${where}.summary[${n}]`) as string);
  const ids = new Set<string>([...RESEARCH_BEATS, 'twins']);
  const beats = list(v, 'beats', RESEARCH_REPORT.beats).map((b, n) => {
    const at = `${where}.beats[${n}]`;
    if (!isObj(b) || typeof b['id'] !== 'string' || !ids.has(b['id'])) throw new LookedError(`${at}.id: a beat of the team`);
    const model = oneOf(b, 'model', RESEARCH_MODELS, at), result = oneOf(b, 'result', RESEARCH_RESULTS, at);
    if (!model || !result) throw new LookedError(`${at}: a model and a result`);
    return {
      id: b['id'], title: researchWords(b['title'], RESEARCH_REPORT.title, `${at}.title`) as string, model,
      checked: absent(b['checked']) || b['checked'] === '' ? '' : (researchWords(b['checked'], RESEARCH_REPORT.checked, `${at}.checked`) as string),
      result, note: researchWords(b['note'], RESEARCH_REPORT.line, `${at}.note`, true)
    };
  });
  const lead = v['lead'];
  if (lead !== 'ok' && lead !== 'failed') throw new LookedError(`${where}.lead: ok or failed`);
  const counts = v['counts'];
  if (!isObj(counts)) throw new LookedError(`${where}.counts: an object`);
  const facts = v['facts'];
  if (!absent(facts) && !isObj(facts)) throw new LookedError(`${where}.facts: an object`);
  const minutes = v['minutes'];
  if (!absent(minutes) && (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0 || minutes > 600)) throw new LookedError(`${where}.minutes: 0 to 600`);
  return {
    day, headline: researchWords(v['headline'], RESEARCH_REPORT.headline, `${where}.headline`) as string, summary, beats, lead,
    minutes: absent(minutes) ? null : Math.round((minutes as number) * 10) / 10,
    turns: absent(v['turns']) ? null : count(v, 'turns', where),
    counts: {
      found: count(counts, 'found', `${where}.counts`), recommended: count(counts, 'recommended', `${where}.counts`), rejected: count(counts, 'rejected', `${where}.counts`),
      watching: count(counts, 'watching', `${where}.counts`), toFix: count(counts, 'toFix', `${where}.counts`), toAsk: count(counts, 'toAsk', `${where}.counts`)
    },
    facts: isObj(facts) ? {
      packages: count(facts, 'packages', `${where}.facts`), advisories: count(facts, 'advisories', `${where}.facts`),
      outdated: count(facts, 'outdated', `${where}.facts`), actions: count(facts, 'actions', `${where}.facts`)
    } : null
  };
}

/** What the workflow sent, checked; a LookedError says the first thing wrong. */
export function parseLooked(input: unknown): Looked {
  if (!isObj(input)) throw new LookedError('not an object');
  if (typeof input['sha'] !== 'string' || !SHA.test(input['sha'])) throw new LookedError('sha: a commit on main');
  if (typeof input['runUrl'] !== 'string' || !RUN.test(input['runUrl'])) throw new LookedError(`runUrl: a run of ${REPOSITORY}`);
  const seen = new Set<string>();
  const looked = list(input, 'looked', LOOKED_MAX.looked).map((l, n) => {
    const where = `looked[${n}]`;
    if (!isObj(l)) throw new LookedError(`${where}: an object`);
    const k = key(l, where);
    if (seen.has(k)) throw new LookedError(`${where}.key: named twice`);
    seen.add(k);
    const verdict = l['verdict'];
    if (typeof verdict !== 'string' || !(VERDICTS as readonly string[]).includes(verdict)) throw new LookedError(`${where}.verdict: one of ${VERDICTS.join(', ')}`);
    const issue = l['issue'] ?? null;
    const issueUrl = l['issueUrl'] ?? null;
    // Filed and known name their issue; noise none; fixed names one when it is a closed issue's kind.
    const named = typeof issue === 'string' && ISSUE.test(issue) && typeof issueUrl === 'string' && ISSUE_URL.test(issueUrl);
    const none = issue === null && issueUrl === null;
    if (verdict === 'noise' ? !none : verdict === 'fixed' ? !named && !none : !named) {
      throw new LookedError(`${where}.issue: ${verdict === 'noise' ? 'none for noise' : verdict === 'fixed' ? 'its closed issue (LAN-12) and address, or none' : 'its issue (LAN-12) and address'}`);
    }
    const note = l['note'] === null || l['note'] === undefined || l['note'] === '' ? null : l['note'];
    if (note !== null && (typeof note !== 'string' || note.length > 500 || EMAIL.test(note))) throw new LookedError(`${where}.note: at most 500 characters, no address`);
    const title = titleOf(l, where);
    const fixedBy = pr(l, 'fixedBy', where);
    const fixedAt = time(l, 'fixedAt', where);
    if (verdict === 'fixed' ? fixedAt === null : fixedBy !== null || fixedAt !== null) {
      throw new LookedError(`${where}.fixedAt: ${verdict === 'fixed' ? 'when the fix merged, for fixed' : 'only for fixed'}`);
    }
    return {
      key: k, verdict: verdict as Verdict, issue: issue as string | null, issueUrl: issueUrl as string | null, people: count(l, 'people', where), count: count(l, 'count', where),
      note: note as string | null, title, context: lineOf(l, 'context', where), problem: lineOf(l, 'problem', where), known: lineOf(l, 'known', where), solution: lineOf(l, 'solution', where), fixedBy, fixedAt
    };
  });
  const grew = list(input, 'grew', LOOKED_MAX.grew).map((g, n) => {
    const where = `grew[${n}]`;
    if (!isObj(g)) throw new LookedError(`${where}: an object`);
    return { key: key(g, where), people: count(g, 'people', where), count: count(g, 'count', where) };
  });
  const issues = new Set<string>();
  const states = list(input, 'states', LOOKED_MAX.states).map((s, n) => {
    const where = `states[${n}]`;
    if (!isObj(s)) throw new LookedError(`${where}: an object`);
    const issue = s['issue'];
    if (typeof issue !== 'string' || !ISSUE.test(issue) || issues.has(issue)) throw new LookedError(`${where}.issue: a Linear issue (LAN-12), once`);
    issues.add(issue);
    const state = s['state'];
    if (typeof state !== 'string' || !STATE.test(state)) throw new LookedError(`${where}.state: a Linear state's name`);
    if (typeof s['closed'] !== 'boolean') throw new LookedError(`${where}.closed: true or false`);
    const closed = s['closed'];
    const closedAt = time(s, 'closedAt', where);
    const fixedBy = pr(s, 'fixedBy', where);
    const fixedAt = time(s, 'fixedAt', where);
    if (!closed && (closedAt !== null || fixedBy !== null || fixedAt !== null)) throw new LookedError(`${where}: an open issue has no closedAt or fix`);
    return { issue, state, closed, closedAt, fixedBy, fixedAt, title: titleOf(s, where) };
  });
  const noted = new Set<string>();
  const notes = list(input, 'notes', LOOKED_MAX.notes).map((x, n): Looked['notes'][number] => {
    const where = `notes[${n}]`;
    if (!isObj(x)) throw new LookedError(`${where}: an object`);
    const id = x['id'];
    if (typeof id !== 'string' || !FEEDBACK_ID.test(id) || noted.has(id)) throw new LookedError(`${where}.id: an instruction's id, once`);
    noted.add(id);
    if (x['taken'] === true) return { id, taken: true };
    const result = x['result'];
    if (typeof result !== 'string' || !(NOTE_RESULTS as readonly string[]).includes(result)) throw new LookedError(`${where}.result: one of ${NOTE_RESULTS.join(', ')}, or taken: true`);
    const answer = absent(x['answer']) || x['answer'] === '' ? null : x['answer'];
    if (answer !== null && (typeof answer !== 'string' || answer.length > ANSWER_MAX || EMAIL.test(answer))) throw new LookedError(`${where}.answer: at most ${ANSWER_MAX} characters, no address`);
    // One general rule the manager learned from the admin's words, for later runs (ops.agent_lessons).
    const lesson = absent(x['lesson']) || x['lesson'] === '' ? null : x['lesson'];
    if (lesson !== null && (typeof lesson !== 'string' || lesson.length > LESSON_MAX || EMAIL.test(lesson))) throw new LookedError(`${where}.lesson: at most ${LESSON_MAX} characters, no address`);
    // A change the answer found and did not make, in one sentence: the card offers to make it.
    const offer = absent(x['offer']) || x['offer'] === '' ? null : x['offer'];
    if (offer !== null && (typeof offer !== 'string' || offer.length > OFFER_MAX || EMAIL.test(offer))) throw new LookedError(`${where}.offer: at most ${OFFER_MAX} characters, no address`);
    return { id, taken: false, result: result as NoteResult, answer: answer as string | null, pr: pr(x, 'pr', where), lesson: lesson as string | null, offer: offer as string | null };
  });
  const fixed = new Set<string>();
  const fixes = list(input, 'fixes', LOOKED_MAX.fixes).map((f, n): FixRecord => {
    const where = `fixes[${n}]`;
    if (!isObj(f)) throw new LookedError(`${where}: an object`);
    const issue = f['issue'];
    if (typeof issue !== 'string' || !ISSUE.test(issue) || fixed.has(issue)) throw new LookedError(`${where}.issue: a Linear issue (LAN-12), once`);
    fixed.add(issue);
    const decision = oneOf(f, 'decision', FIX_DECISIONS, where);
    if (!decision) throw new LookedError(`${where}.decision: one of ${FIX_DECISIONS.join(', ')}`);
    const reason = oneOf(f, 'reason', FIX_REASONS, where);
    // A fix that merges without a person has no reason to wait; any other has one.
    if ((decision === 'merge') !== (reason === null)) throw new LookedError(`${where}.reason: ${decision === 'merge' ? 'none for merge' : `one of ${FIX_REASONS.join(', ')}`}`);
    const number = pr(f, 'pr', where);
    if ((decision === 'none') !== (number === null)) throw new LookedError(`${where}.pr: ${decision === 'none' ? 'none for none' : 'its pull request'}`);
    const picture = (field: 'before' | 'after'): string | null => {
      const v = f[field];
      if (v === undefined || v === null) return null;
      if (typeof v !== 'string' || !FIX_PICTURE.test(v)) throw new LookedError(`${where}.${field}: a JPEG in base64`);
      return v;
    };
    const before = picture('before'), after = picture('after');
    if (before === null && after !== null) throw new LookedError(`${where}: no picture after the fix without the one before it`);
    return {
      before, after,
      issue, decision, reason, why: words(f, 'why', where), pr: number, verdict: oneOf(f, 'verdict', FIX_VERDICTS, where),
      model: oneOf(f, 'model', FIX_MODELS, where), effort: oneOf(f, 'effort', FIX_EFFORTS, where),
      summary: words(f, 'summary', where), cause: words(f, 'cause', where), proof: words(f, 'proof', where), review: words(f, 'review', where), twins: words(f, 'twins', where),
      card: cardOf(f['card'], `${where}.card`)
    };
  });
  const tags = new Set<string>();
  const research = list(input, 'research', LOOKED_MAX.research).map((r, n): ResearchItem => {
    const where = `research[${n}]`;
    if (!isObj(r)) throw new LookedError(`${where}: an object`);
    const tag = r['tag'];
    if (typeof tag !== 'string' || !RESEARCH_TAG.test(tag) || tags.has(tag)) throw new LookedError(`${where}.tag: a short name in small letters, once`);
    tags.add(tag);
    const said = (field: 'title' | 'found' | 'why'): string => {
      const v = r[field];
      if (typeof v !== 'string' || !v.trim() || v.length > RESEARCH_TEXT[field] || EMAIL.test(v)) throw new LookedError(`${where}.${field}: 1 to ${RESEARCH_TEXT[field]} characters, no address`);
      return v;
    };
    const issueOf = (field: 'like' | 'issue'): string | null => {
      const v = r[field];
      if (absent(v) || v === '') return null;
      if (typeof v !== 'string' || !ISSUE.test(v)) throw new LookedError(`${where}.${field}: a Linear issue (LAN-12)`);
      return v;
    };
    const places = list(r, 'places', RESEARCH_TEXT.places).map((x) => {
      if (typeof x !== 'string' || !RESEARCH_PLACE.test(x) || x.includes('..')) throw new LookedError(`${where}.places: each a path in the repository, with or without :line`);
      return x;
    });
    const decision = oneOf(r, 'decision', RESEARCH_DECISIONS, where);
    const action = oneOf(r, 'action', RESEARCH_ACTIONS, where);
    if (!decision || !action) throw new LookedError(`${where}: decision (${RESEARCH_DECISIONS.join(', ')}) and action (${RESEARCH_ACTIONS.join(', ')})`);
    // Only something recommended has work to do, and something to do is somewhere in the code.
    if (decision !== 'recommend' && action !== 'none') throw new LookedError(`${where}.action: none unless recommended`);
    const issue = issueOf('issue');
    const issueUrl = absent(r['issueUrl']) || r['issueUrl'] === '' ? null : r['issueUrl'];
    if (issueUrl !== null && (typeof issueUrl !== 'string' || !ISSUE_URL.test(issueUrl))) throw new LookedError(`${where}.issueUrl: the issue's page`);
    if ((issue === null) !== (issueUrl === null)) throw new LookedError(`${where}: an issue with its address, or neither`);
    const steps = absent(r['steps']) ? null : parseSteps(r['steps'], `${where}.steps`);
    const links = list(r, 'links', RESEARCH_TEXT.links).map((x) => {
      if (typeof x !== 'string' || !RESEARCH_LINK.test(x) || EMAIL.test(x)) throw new LookedError(`${where}.links: each a public https address`);
      return x;
    });
    const plain = (field: 'package' | 'from' | 'to' | 'deadline', re: RegExp): string | null => {
      const v = r[field];
      if (absent(v) || v === '') return null;
      if (typeof v !== 'string' || !re.test(v)) throw new LookedError(`${where}.${field}: not one`);
      return v;
    };
    const ask = absent(r['ask']) ? null : researchAsk(r['ask'], `${where}.ask`);
    if (ask && action !== 'ask') throw new LookedError(`${where}.ask: only with the action ask`);
    // Only something recommended has work to do, and something to do is somewhere: in the code or on a public page.
    if (decision === 'recommend' && (action === 'none' || (!places.length && !links.length))) throw new LookedError(`${where}: a recommended item has an action and a place or a link`);
    return {
      tag, title: said('title'), like: issueOf('like'), found: said('found'), why: said('why'), places, steps, decision, action, issue, issueUrl: issueUrl as string | null,
      beat: oneOf(r, 'beat', RESEARCH_BEATS, where), kind: oneOf(r, 'kind', RESEARCH_KINDS, where), severity: oneOf(r, 'severity', RESEARCH_SEVERITIES, where),
      links, package: plain('package', RESEARCH_PACKAGE), from: plain('from', RESEARCH_VERSION), to: plain('to', RESEARCH_VERSION),
      deadline: plain('deadline', /^\d{4}-\d{2}-\d{2}$/), ask
    };
  });
  const report = absent(input['report']) ? null : researchReport(input['report']);
  const handed = list(input, 'handed', LOOKED_MAX.handed).map((x, n) => {
    if (typeof x !== 'string' || !ISSUE.test(x)) throw new LookedError(`handed[${n}]: a Linear issue (LAN-12)`);
    return x;
  });
  const tried = list(input, 'tried', LOOKED_MAX.tried).map((x, n) => {
    if (typeof x !== 'string' || !ISSUE.test(x)) throw new LookedError(`tried[${n}]: a Linear issue (LAN-12)`);
    return x;
  });
  const drawn = new Set<string>();
  const diagrams = list(input, 'diagrams', LOOKED_MAX.diagrams).map((d, n) => {
    const where = `diagrams[${n}]`;
    if (!isObj(d)) throw new LookedError(`${where}: an object`);
    const issue = d['issue'];
    if (typeof issue !== 'string' || !ISSUE.test(issue) || drawn.has(issue)) throw new LookedError(`${where}.issue: a Linear issue (LAN-12), once`);
    drawn.add(issue);
    return { issue, steps: parseSteps(d['steps'], `${where}.steps`) };
  });
  const planned = new Set<string>();
  const plans = list(input, 'plans', LOOKED_MAX.plans).map((x, n): PlanRecord => {
    const where = `plans[${n}]`;
    if (!isObj(x)) throw new LookedError(`${where}: an object`);
    const issue = x['issue'];
    if (typeof issue !== 'string' || !ISSUE.test(issue) || planned.has(issue)) throw new LookedError(`${where}.issue: a Linear issue (LAN-12), once`);
    planned.add(issue);
    const said = (field: keyof typeof PLAN_TEXT): string | null => {
      const v = x[field];
      if (absent(v) || v === '') return null;
      if (typeof v !== 'string' || v.length > PLAN_TEXT[field] || EMAIL.test(v)) throw new LookedError(`${where}.${field}: at most ${PLAN_TEXT[field]} characters, no address`);
      return v;
    };
    const next = said('next');
    if (next === null) return { issue, next: null, steps: null, inHours: null, probe: null };
    const hours = x['inHours'];
    if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < PLAN_HOURS.min || hours > PLAN_HOURS.max) throw new LookedError(`${where}.inHours: ${PLAN_HOURS.min} to ${PLAN_HOURS.max}`);
    const r = x['reads'];
    let reads: string[] | null = null;
    if (!absent(r)) {
      if (!Array.isArray(r) || r.length > PLAN_READS.count || r.some((s) => typeof s !== 'string' || !s || s.length > PLAN_READS.sql || EMAIL.test(s) || !(/^\s*(select|with)\b/i.test(s) || PLAN_READS_LOGS.test(s.trim()))))
        throw new LookedError(`${where}.reads: at most ${PLAN_READS.count} statements that start with select or with, or logs (--logs <source> name=value), each at most ${PLAN_READS.sql} characters, no address`);
      reads = r.length ? (r as string[]) : null;
    }
    return { issue, next, steps: said('steps'), inHours: hours, probe: said('probe'), reads };
  });
  const ranked = new Set<string>();
  const priorities = list(input, 'priorities', LOOKED_MAX.priorities).map((x, n) => {
    const where = `priorities[${n}]`;
    if (!isObj(x)) throw new LookedError(`${where}: an object`);
    const issue = x['issue'];
    if (typeof issue !== 'string' || !ISSUE.test(issue) || ranked.has(issue)) throw new LookedError(`${where}.issue: a Linear issue (LAN-12), once`);
    ranked.add(issue);
    const priority = x['priority'];
    if (!Number.isInteger(priority) || (priority as number) < 0 || (priority as number) > 4) throw new LookedError(`${where}.priority: 0 to 4, as Linear numbers it`);
    return { issue, priority: priority as number };
  });
  return { sha: input['sha'], runUrl: input['runUrl'], looked, grew, states, notes, fixes, research, report, handed, tried, diagrams, plans, priorities };
}

// ---- the logs of the moment (POST /api/user-issues?logs=1) ---------------------------------------

/**
 * What the watch read when it saw a failure (docs/agent-team.md "The logs of the moment",
 * migration 20261125171500_user_issue_logs.sql): for each kind, the answers of the log gate as
 * agent_reader, which took personal data out. `new`: a kind the watch handed to Claude; `back`: the
 * failure of an open issue came back while the watch did not hand it over.
 */
export const LOG_WHYS = ['new', 'back'] as const;
export interface SavedLog {
  key: string;
  why: (typeof LOG_WHYS)[number];
  logs: { source: string; ask: string; note: string | null; lines: string[] }[];
}
export interface SavedLogs { runUrl: string; logs: SavedLog[] }

/** How much one run saves: kinds, reads for each kind, lines for each read, characters for each line, and bytes for each kind. */
export const SAVED_LOGS_MAX = { kinds: 20, reads: 8, lines: 200, line: 600, bytes: 50_000 } as const;

// Each saved line is masked once more (maskLogLine, scripts/watch-model.mjs): the log gate already did it for
// agent_reader (apps/admin/src/logsShared.ts redact), and the watch before it sent them; this is the last lock,
// as the lines stay 30 days.

/** The logs a run saves, checked, each line masked and cut. Throws a LookedError for what is wrong. */
export function parseSavedLogs(input: unknown): SavedLogs {
  if (!isObj(input)) throw new LookedError('an object');
  const runUrl = input['runUrl'];
  if (typeof runUrl !== 'string' || !RUN.test(runUrl)) throw new LookedError('runUrl: a run of this repository\'s workflow');
  const logs = list(input, 'logs', SAVED_LOGS_MAX.kinds).map((x, n) => {
    const where = `logs[${n}]`;
    if (!isObj(x)) throw new LookedError(`${where}: an object`);
    const key = x['key'];
    if (typeof key !== 'string' || !KEY.test(key)) throw new LookedError(`${where}.key: a kind's key`);
    const why = x['why'];
    if (!LOG_WHYS.includes(why as SavedLog['why'])) throw new LookedError(`${where}.why: ${LOG_WHYS.join(' or ')}`);
    const reads = x['logs'];
    if (!Array.isArray(reads) || reads.length > SAVED_LOGS_MAX.reads) throw new LookedError(`${where}.logs: a list of at most ${SAVED_LOGS_MAX.reads}`);
    let bytes = 0;
    const kept = reads.map((r, m) => {
      if (!isObj(r)) throw new LookedError(`${where}.logs[${m}]: an object`);
      const source = r['source'];
      const ask = r['ask'];
      const note = r['note'];
      const lines = r['lines'];
      if (typeof source !== 'string' || !/^[a-z0-9-]{1,40}$/.test(source)) throw new LookedError(`${where}.logs[${m}].source: a log source`);
      if (typeof ask !== 'string' || ask.length > 300) throw new LookedError(`${where}.logs[${m}].ask: at most 300 characters`);
      if (note !== null && note !== undefined && (typeof note !== 'string' || note.length > 300)) throw new LookedError(`${where}.logs[${m}].note: at most 300 characters`);
      if (!Array.isArray(lines) || lines.some((l) => typeof l !== 'string')) throw new LookedError(`${where}.logs[${m}].lines: a list of lines`);
      const cutLines: string[] = [];
      // The newest lines are at the end (the log gate's `tail`): keep the last ones that fit.
      for (const l of (lines as string[]).slice(-SAVED_LOGS_MAX.lines).reverse()) {
        const one = maskLogLine(l.length > SAVED_LOGS_MAX.line ? `${l.slice(0, SAVED_LOGS_MAX.line - 1)}…` : l);
        // As the database counts it: the line in JSON, in UTF-8 (ops.user_issue_logs holds at most 64 KB a kind).
        const size = new TextEncoder().encode(JSON.stringify(one)).length + 2;
        if (bytes + size > SAVED_LOGS_MAX.bytes) break;
        bytes += size;
        cutLines.unshift(one);
      }
      return { source, ask: maskLogLine(ask), note: typeof note === 'string' ? maskLogLine(note) : null, lines: cutLines };
    });
    return { key, why: why as SavedLog['why'], logs: kept };
  });
  return { runUrl, logs };
}

/**
 * The steps Claude chose for an admin's message, while it works
 * (docs/decisions/2026-12-14-claude-chooses-the-steps-for-each-message.md, migration
 * 20261214180000_user_issue_note_steps.sql): what Claude read the message as (`kind`, its own words) and
 * each step with its state. scripts/user-issues-steps.mjs sends them each time Claude changes them.
 */
export const STEP_STATES = ['waiting', 'running', 'done', 'skipped'] as const;
export const NOTE_STEPS_MAX = { steps: 12, words: 120, kind: 80 } as const;
export interface NoteSteps {
  runUrl: string;
  issue: string;
  kind: string | null;
  steps: { words: string; state: (typeof STEP_STATES)[number] }[];
}

/** Claude's steps for an issue's notes, checked. Throws a LookedError for what is wrong. */
export function parseNoteSteps(input: unknown): NoteSteps {
  if (!isObj(input)) throw new LookedError('an object');
  const runUrl = input['runUrl'];
  if (typeof runUrl !== 'string' || !RUN.test(runUrl)) throw new LookedError('runUrl: a run of this repository\'s workflow');
  const issue = input['issue'];
  if (typeof issue !== 'string' || !ISSUE.test(issue)) throw new LookedError('issue: a Linear issue (LAN-12)');
  const kind = absent(input['kind']) || input['kind'] === '' ? null : input['kind'];
  if (kind !== null && (typeof kind !== 'string' || kind.length > NOTE_STEPS_MAX.kind || EMAIL.test(kind))) throw new LookedError(`kind: at most ${NOTE_STEPS_MAX.kind} characters, no address`);
  const raw = input['steps'];
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > NOTE_STEPS_MAX.steps) throw new LookedError(`steps: a list of 1 to ${NOTE_STEPS_MAX.steps}`);
  const steps = raw.map((x, n) => {
    if (!isObj(x)) throw new LookedError(`steps[${n}]: an object`);
    const words = x['words'];
    if (typeof words !== 'string' || !words.trim() || words.length > NOTE_STEPS_MAX.words || EMAIL.test(words)) throw new LookedError(`steps[${n}].words: 1 to ${NOTE_STEPS_MAX.words} characters, no address`);
    const state = x['state'];
    if (!(STEP_STATES as readonly unknown[]).includes(state)) throw new LookedError(`steps[${n}].state: one of ${STEP_STATES.join(', ')}`);
    return { words: words.trim(), state: state as NoteSteps['steps'][number]['state'] };
  });
  return { runUrl, issue, kind: kind as string | null, steps };
}
