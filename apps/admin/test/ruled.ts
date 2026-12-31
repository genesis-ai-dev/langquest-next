import { FLOW_LIMITS } from '../../../server/flow';
import { issueWay, type FactPull, type IssueFacts, type IssueWay } from '../../../server/issueWay';
import { WAY_LOGIC, WAY_WORDS, WHO } from '../src/wayWords';

/**
 * The page's tests run its script on rows as the server sends them: each open issue with the one rule's answer
 * (server/issueWay.ts). This turns a test's row, pull requests, messages and record into the facts that
 * diag.ops_issue_facts() has of such an issue, and asks the real rule. So these tests hold the way from the facts to
 * the page's words, and not only the words.
 */
export type Row = Record<string, unknown>;

/** The words of each answer as the page's script has them (pageParts.ts). */
export const WAY_JS = `const WAY_WORDS = ${JSON.stringify(WAY_WORDS)}, WHO = ${JSON.stringify(WHO)}; ${WAY_LOGIC}`;

const secs = (at: unknown) => { const t = Date.parse(String(at ?? '')); return Number.isFinite(t) ? Math.floor(t / 1000) : undefined; };
const set = <K extends string, V>(key: K, value: V | undefined) => (value === undefined ? {} : { [key]: value }) as Partial<Record<K, V>>;

function factPull(p: Row): FactPull {
  return { n: Number(p.number), state: (p.state as FactPull['state'] | undefined) ?? 'open', ...(p.draft ? { draft: true } : {}), ...(p.team ? { team: true } : {}), ...(p.autoMerge ? { auto: true } : {}), ...(p.conflict ? { conflict: true } : {}),
    ...set('checks', p.checks as FactPull['checks'] | undefined), ...set('mergesAt', secs(p.mergesAt)), ...(p.rewriting ? { again: Math.floor(Date.now() / 1000) - 60 } : {}), ...set('ended', secs(p.mergedAt)) };
}

/** A message that waits for Claude, or that a run has. */
const open = (n: Row) => n.state === 'waiting' || n.state === 'working';

export function factsFor(r: Row, prs: readonly Row[] | null, notes?: readonly Row[] | null, fix?: Row | null, more: Partial<IssueFacts> = {}): IssueFacts {
  const state = String(r.state ?? 'Backlog'), dropped = /^(cancell?ed|duplicate)$/i.test(state), plan = fix?.plan as Row | undefined;
  const at = secs(fix?.at) ?? Math.floor(Date.now() / 1000) - 86_400;
  const type = r.closedAt ? (dropped ? 'canceled' : 'completed') : /^(deploying|verifying|in progress|in review)$/i.test(state) ? 'started' : 'backlog';
  return {
    n: Number(String(r.issue).slice(4)), state, type, made: secs(r.firstAt) ?? 0,
    kinds: ((r.keys as string[] | undefined) ?? []).map((k) => k.split(':')[0]!),
    ...((notes ?? []).some(open) ? { asked: (notes ?? []).some((n) => open(n) && !n.claude) ? 'person' as const : 'claude' as const, ...((notes ?? []).some((n) => n.state === 'working') ? { taken: true } : {}) } : {}),
    ...(fix ? { fix: { decision: String(fix.decision), at, ...(fix.reason ? { reason: String(fix.reason) } : {}), ...(fix.pr ? { pr: Number(fix.pr) } : {}) } } : {}),
    ...(plan?.next ? { next: Number(plan.tries || 1) >= FLOW_LIMITS.tries || plan.nextAt === 'infinity' ? 'never' as const : secs(plan.nextAt) ?? Math.floor(Date.now() / 1000) + 7200 } : {}),
    pulls: (prs ?? []).filter((p) => ((p.issues as string[] | undefined) ?? []).includes(String(r.issue))).map(factPull),
    ...more
  };
}

/** The rule's answer for a row; null for one with no issue. `more`: facts that no row of the page has (the agents' order, a try). */
export const ruleFor = (r: Row, prs: readonly Row[] | null, notes?: readonly Row[] | null, fix?: Row | null, more: Partial<IssueFacts> = {}): IssueWay | null =>
  r.issue ? issueWay(factsFor(r, prs, notes, fix, more), Date.now() / 1000) : null;

/** The row with the rule's answer, as the page has it: only an open issue has one (server/issueWay.ts waysOf). */
export function ruled<T extends Row>(r: T, prs: readonly Row[] | null, notes?: readonly Row[] | null, fix?: Row | null, more: Partial<IssueFacts> = {}): T {
  const way = 'way' in r ? null : ruleFor(r, prs, notes, fix, more);
  return way && way.who !== 'done' ? { ...r, way } : r;
}

/** An answer of the User issues or the Research part, with the rule's answer on each of its rows. */
export function ruledData(d: Row, prs: readonly Row[] | null, more: Record<string, Partial<IssueFacts>> = {}): Row {
  const notes = (d.notes ?? {}) as Record<string, Row[]>, fixes = (d.fixes ?? {}) as Record<string, Row>;
  const rows = (list: unknown) => (list as Row[]).map((r) => ruled(r, prs, notes[String(r.issue)], fixes[String(r.issue)], more[String(r.issue)]));
  return { ...d, ...(d.issues ? { issues: rows(d.issues) } : {}), ...(d.items ? { items: rows(d.items) } : {}) };
}
