/**
 * The one rule that says where an issue is and who acts next (docs/dashboard-truth.md "One rule"): every page of the
 * ops dashboard, its map and its counts read this answer, so no two of them can say another thing about one issue.
 * Before, each page had a rule of its own over a copy of its own (docs/decisions/2026-12-31-one-list-and-one-rule-for-the-dashboard.md).
 *
 * Pure. The facts come from one read of the database (diag.ops_issue_facts), all of the same moment. Nothing here is
 * stored: a state that is worked out again each time cannot be old.
 */
/** Who does the next thing. `itself`: it goes on alone (checks run, a day ends, a deploy). `done`: nobody. */
export type Who = 'claude' | 'person' | 'itself' | 'done';

/**
 * Why it is where it is. Each page has words for these, and no rule. The person's ones ask for something else each:
 * `outage` its deploy failed, `read` a fix to read, `stuck` one that cannot merge, `choice` a question of Claude's, `noBug` Claude found no bug,
 * `stopped` Claude has no fix, `noAnswer` Claude's run ended without a word, `over` the pull request ended and the
 * issue is open, `video` a video's problem, `developer` a person has it, `new` nobody took it.
 */
export type Why =
  | 'closed' | 'canceled'
  | 'told' | 'again' | 'repairs' | 'working' | 'plan' | 'writesAgain' | 'queued' | 'video-change'
  | 'merges' | 'day' | 'deploys'
  | 'outage' | 'read' | 'stuck' | 'choice' | 'noBug' | 'stopped' | 'noAnswer' | 'over' | 'video' | 'developer' | 'new';

/** A stage of the approved flow (scripts/flow.json), which the map draws. */
export type Stage = 'fix' | 'merge' | 'day' | 'yes' | 'live' | 'answer' | 'start' | 'vperson' | 'change' | 'closed' | 'canceled';

export interface IssueWay {
  stage: Stage; who: Who; why: Why;
  /** The pull request that it is about: the open one, or for `over` and `deploys` the one that ended. */
  pr?: number;
  /** When it goes on by itself: a fix's merge after its day (`day`), or the next try to prove the cause (`plan`, `writesAgain`). Seconds. */
  at?: number;
  /** With `queued`: why the agents' own order has it (public.ops_user_issue_order), or `film`: Claude's look at the films handed it over. */
  queue?: string;
}

/** A pull request that is an issue's fix (ops.issue_pulls: branch, title or "Fixes", or the team's own record). Times in seconds. */
export interface FactPull {
  n: number; state: 'open' | 'merged' | 'closed';
  draft?: boolean;
  /** The fix team made it: its branch is user-issue/lan-n. */
  team?: boolean;
  auto?: boolean; conflict?: boolean; checks?: 'running' | 'failed' | 'passed';
  /** When it merges by itself if nobody stops it. */
  mergesAt?: number;
  /** Since when Claude writes it again for the daily check. */
  again?: number;
  /** When it merged or closed. */
  ended?: number;
}

/** What is known of one issue (diag.ops_issue_facts). A key that is not there: nothing is known of it. Times in seconds. */
export interface IssueFacts {
  n: number; state: string; type: string;
  /** When it was made. */
  made: number;
  /** The start of its title, when an agent wrote it. */
  title?: string;
  /** The kinds of the watch's keys that belong to it: `feedback` and `email` are words a person sent. */
  kinds?: string[];
  /** An instruction for Claude that has no answer yet: a person's, or only one of Claude's own look at the tutorial films. */
  asked?: 'person' | 'claude';
  /** A run took that instruction in the last hours, and works on it. */
  taken?: boolean;
  /** When a run last handed it to the fix team. */
  tried?: number;
  /** Claude's research asks a person for a choice about it. */
  ask?: boolean;
  /** The next try that Claude planned: when, or `never` after its last one. */
  next?: number | 'never';
  /** The fix team's newest record. */
  fix?: { decision: string; reason?: string; pr?: number; at: number };
  /** The newest problem of a video that it holds. `app`: the app must change, not the video, so it goes as each other issue does. */
  film?: { decision?: string; fix?: string; waits?: boolean; app?: boolean };
  /** When it last opened again after it was closed. */
  reopened?: number;
  /** The agents' own order has it, and why. */
  queue?: string;
  pulls?: FactPull[];
}

/** As ops.issue_closed in the database: a deploy that failed (Outage) is open, though its kind is canceled. */
export const isOpen = (i: Pick<IssueFacts, 'type' | 'state'>): boolean => i.type !== 'completed' && (!['canceled', 'duplicate'].includes(i.type) || i.state === 'Outage');

const HOUR = 3600;
/** A try that began this long ago, with no record of its end, still runs. */
export const WORKS_S = 3 * HOUR;
/** A rewrite of a waiting fix that takes longer ended without a word: a person sees the question again. */
export const REWRITE_S = 12 * HOUR;
/** The state of an issue follows a merge at the next commit's run (linear-sync.yml); so long the merge itself says it. */
export const MERGED_S = HOUR;
/** The reasons for which Claude writes a fix again, not proves its cause (scripts/agent-team.mjs RETRY_REASONS). */
const WRITES_AGAIN = ['checks', 'cause', 'reviewer'];
const MERGED_STATE = /^(deploying|verifying)$/i;
const IN_HAND = /^in (progress|review)$/i;

/** Its open pull request: the one the team's record names, else the newest. */
function openPull(i: IssueFacts): FactPull | undefined {
  const open = (i.pulls ?? []).filter((p) => p.state === 'open');
  const own = open.find((p) => p.n === i.fix?.pr);
  // The team's fix merged and waits on its deploy: another open one is not what the issue waits on (LAN-552, 2026-12-27).
  if (!own && MERGED_STATE.test(i.state) && i.fix?.pr) return undefined;
  return own ?? open.sort((a, b) => b.n - a.n)[0];
}

/** Where an open pull request stands. */
function ofPull(p: FactPull, i: IssueFacts, now: number): IssueWay {
  if (p.again !== undefined && now - p.again < REWRITE_S) return { stage: 'fix', who: 'claude', why: 'again', pr: p.n };
  const alone = !p.draft && (!!p.auto || p.mergesAt !== undefined);
  // A person stopped it: the record knows that before GitHub does.
  const stopped = !p.auto && i.fix?.pr === p.n && i.fix.decision === 'waits';
  if (alone && !stopped) {
    if (!p.conflict && p.checks !== 'failed') return p.auto ? { stage: 'merge', who: 'itself', why: 'merges', pr: p.n } : { stage: 'day', who: 'itself', why: 'day', pr: p.n, ...(p.mergesAt === undefined ? {} : { at: p.mergesAt }) };
    // The job `follow` (scripts/agent-team.mjs) repairs the team's own; any other waits for the one who made it.
    if (p.team) return { stage: p.auto ? 'merge' : 'day', who: 'claude', why: 'repairs', pr: p.n };
    return { stage: 'yes', who: 'person', why: 'stuck', pr: p.n };
  }
  // The team decided that it merges, and GitHub took it out of the merge queue: the same job puts it back.
  if (p.team && !p.draft && i.fix?.pr === p.n && i.fix.decision === 'merge') return { stage: 'merge', who: 'claude', why: 'repairs', pr: p.n };
  return { stage: 'yes', who: 'person', why: 'read', pr: p.n };
}

/** Where an issue is, and who acts next: the first rule that is true. `now` in seconds. */
export function issueWay(i: IssueFacts, now: number): IssueWay {
  if (!isOpen(i)) return i.type === 'completed' ? { stage: 'closed', who: 'done', why: 'closed' } : { stage: 'canceled', who: 'done', why: 'canceled' };

  const open = openPull(i), again = i.reopened ?? 0;
  // A person's words come before everything that waits on a person.
  if (i.asked === 'person') return { stage: 'fix', who: 'claude', why: 'told', ...(open ? { pr: open.n } : {}) };
  if (i.asked) return { stage: 'fix', who: 'claude', ...(i.taken ? { why: 'working' as const } : { why: 'queued' as const, queue: 'film' }), ...(open ? { pr: open.n } : {}) };
  if (open) return ofPull(open, i, now);

  const ended = (i.pulls ?? []).filter((p) => p.state !== 'open' && p.ended !== undefined).sort((a, b) => b.ended! - a.ended!);
  // One that merged before the issue opened again did not fix it.
  const merged = ended.find((p) => p.state === 'merged' && p.ended! > again);
  if (MERGED_STATE.test(i.state) || (merged && now - merged.ended! < MERGED_S)) return { stage: 'live', who: 'itself', why: 'deploys', ...(merged ? { pr: merged.n } : {}) };

  if (i.state === 'Outage') return { stage: 'live', who: 'person', why: 'outage', ...(merged ? { pr: merged.n } : {}) };

  if (!i.film?.app && (i.film || i.title === 'Tutorial feedback')) {
    const { decision, fix: change, waits } = i.film ?? {};
    if (decision === 'accepted' && change === 'merged') return { stage: 'live', who: 'itself', why: 'deploys' };
    return waits || !decision ? { stage: 'vperson', who: 'person', why: 'video' } : { stage: 'change', who: 'claude', why: 'video-change' };
  }

  // What the team wrote before the issue opened again is about the time before.
  const fix = i.fix && i.fix.at >= again ? i.fix : undefined;
  if (i.tried !== undefined && i.tried > (i.fix?.at ?? 0) && now - i.tried < WORKS_S) return { stage: 'fix', who: 'claude', why: 'working' };
  // A developer has it: the agents leave it alone (ops.issues_open in_work).
  if (IN_HAND.test(i.state)) return { stage: 'start', who: 'person', why: 'developer' };
  if (typeof i.next === 'number') return { stage: 'fix', who: 'claude', why: WRITES_AGAIN.includes(fix?.reason ?? '') ? 'writesAgain' : 'plan', at: i.next };
  if (i.queue) return { stage: 'fix', who: 'claude', why: 'queued', queue: i.queue };

  // From here on nothing in the background takes it: a person decides. What happened last says what they are asked.
  const last = ended[0];
  if (last && !(fix && fix.pr !== last.n && fix.at > last.ended!)) return { stage: 'answer', who: 'person', why: 'over', pr: last.n };
  if (i.next === 'never') return { stage: 'answer', who: 'person', why: 'stopped' };
  if (fix) return { stage: 'answer', who: 'person', why: fix.reason === 'decision' ? 'choice' : fix.reason === 'not_a_bug' ? 'noBug' : 'stopped' };
  if (i.ask) return { stage: 'answer', who: 'person', why: 'choice' };
  if (i.tried !== undefined && i.tried > again) return { stage: 'answer', who: 'person', why: 'noAnswer' };
  return { stage: 'start', who: 'person', why: 'new' };
}

/** The answer for each open issue, by its id. */
export type Ways = Record<string, IssueWay>;
/** The rule over all the facts of one moment: each open issue's answer. A closed issue is not in it. */
export function waysOf(facts: readonly IssueFacts[], now = Date.now() / 1000): Ways {
  return Object.fromEntries(facts.filter(isOpen).map((i) => [`LAN-${i.n}`, issueWay(i, now)]));
}

/**
 * The issues that the agents' own order has (public.ops_user_issue_order), though this rule says that a person, or nobody,
 * does the next thing: an agent would take what a page tells a person to do.
 */
export function orderAgainstRule(facts: readonly IssueFacts[], ways: Ways): string[] {
  return facts.filter((i) => i.queue !== undefined && isOpen(i) && ways[`LAN-${i.n}`]?.who !== 'claude').map((i) => `LAN-${i.n}`);
}

/**
 * How many answers of a person the issues need. One that nobody took asks nothing: a person can start it. One pull
 * request that fixes five issues is one answer (LAN-694 to LAN-698, 2026-12-31).
 */
export function answersOf(ways: readonly IssueWay[]): number {
  const pulls = new Set<number>();
  let n = 0;
  for (const w of ways) {
    if (w.who !== 'person' || w.stage === 'start') continue;
    if (w.why !== 'over' && w.pr !== undefined) pulls.add(w.pr); else n += 1;
  }
  return n + pulls.size;
}
