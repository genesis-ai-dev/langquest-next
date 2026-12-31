import { rowOf, type Pull, type PullDeps, type PullLink, type PullRow } from './pulls';

/**
 * The comparison of each night (docs/dashboard-truth.md "The comparison with GitHub each night"): every pull request that
 * changed on GitHub in the last 14 days, and every open one, against its row in the database. The reads of the day look
 * only at what is new, so a row that one of them kept wrong stays wrong; this one looks at all of them again. A wrong row
 * is corrected, and the difference goes to the dashboard, where the watch files an issue for its cause.
 */

/** A pull request as the database has it (public.ops_github_compare_rows). */
export interface KeptPull { number: number; state: PullRow['state']; draft: boolean; base: string; mergedAt: string | null; readAt: string; links: PullLink[] }
/** What the dashboard said (`ours`) and what GitHub says (`theirs`) about one pull request. */
export interface Difference { what: 'pull-missing' | 'pull-state' | 'pull-draft' | 'pull-issues'; pull: number; ours: string; theirs: string }

export interface CompareDeps extends Pick<PullDeps, 'github' | 'keep' | 'now'> {
  rows(since: string): Promise<KeptPull[]>;
  /** Keeps the differences, with those between the issues and their pull requests; answers how many there are in all. */
  compared(p: { at: string; differences: Difference[] }): Promise<number>;
}

const DAYS = 14;
/** What changed on GitHub this shortly before is on its way: the reads of the day take it. */
const SETTLED_MS = 15 * 60_000;
/** The most pages of 100 in one comparison. */
const MAX_PAGES = 30;

const stateOf = (p: Pick<KeptPull, 'state' | 'mergedAt' | 'base'>) => `${p.state}${p.mergedAt ? ` ${new Date(p.mergedAt).toISOString()}` : ''}${p.base === 'main' ? '' : `, into ${p.base}`}`;
/** The issues it is for, as `how` says; a mention in its text is no fact about an issue. */
const issuesOf = (links: readonly PullLink[]) => links.filter((l) => l.how !== 'named').map((l) => `LAN-${l.issue} (${l.how})`).sort().join(', ') || 'none';

/** What is not the same, the first that says the most: a missing row, its state, whether it is a draft, its issues. */
export function differenceOf(row: PullRow, kept: KeptPull | undefined): Difference | null {
  const say = (what: Difference['what'], ours: string, theirs: string): Difference => ({ what, pull: row.number, ours, theirs });
  if (!kept) return say('pull-missing', 'not in the records', row.state);
  const [ours, theirs] = [stateOf(kept), stateOf(row)];
  if (ours !== theirs) return say('pull-state', ours, theirs);
  if (row.state === 'open' && kept.draft !== row.draft) return say('pull-draft', kept.draft ? 'a draft' : 'ready', row.draft ? 'a draft' : 'ready');
  const [had, has] = [issuesOf(kept.links), issuesOf(row.links)];
  return had === has ? null : say('pull-issues', had, has);
}

export interface Compared { read: number; corrected: number; differences: number }

export async function comparePulls(deps: CompareDeps): Promise<Compared> {
  const began = deps.now(), at = new Date(began).toISOString(), since = began - DAYS * 86_400_000;
  const rows = new Map<number, PullRow>();
  // The rows alone are kept of each page: a page with its texts is 2 MB.
  for (let page = 1; page <= MAX_PAGES; page++) {
    const got = await deps.github<Pull[]>(`/pulls?state=all&sort=updated&direction=desc&per_page=100&page=${page}`);
    for (const p of got) if (Date.parse(p.updated_at) >= since) rows.set(p.number, rowOf(p));
    if (got.length < 100 || Date.parse(got[got.length - 1]!.updated_at) < since) break;
  }
  // The open ones that nobody touched for longer.
  for (let page = 1; page <= MAX_PAGES; page++) {
    const got = await deps.github<Pull[]>(`/pulls?state=open&sort=created&direction=desc&per_page=100&page=${page}`);
    for (const p of got) if (!rows.has(p.number)) rows.set(p.number, rowOf(p));
    if (got.length < 100) break;
  }
  const kept = new Map((await deps.rows(new Date(since).toISOString())).map((k) => [k.number, k]));
  // Open here, and in no list of GitHub: it ended longer ago than the comparison looks back.
  for (const k of kept.values()) if (k.state === 'open' && !rows.has(k.number)) rows.set(k.number, rowOf(await deps.github<Pull>(`/pulls/${k.number}`)));

  const differences: Difference[] = [], wrong: PullRow[] = [];
  for (const row of rows.values()) {
    const have = kept.get(row.number);
    // It changes now: the row here is from after this read began, or GitHub's change is minutes old.
    if ((have && Date.parse(have.readAt) >= began) || Date.parse(row.updatedAt) > began - SETTLED_MS) continue;
    const d = differenceOf(row, have);
    if (d) { differences.push(d); wrong.push(row); }
  }
  if (wrong.length) await deps.keep({ readAt: at, pulls: wrong });
  differences.sort((a, b) => a.pull - b.pull);
  return { read: rows.size, corrected: wrong.length, differences: await deps.compared({ at, differences }) };
}
