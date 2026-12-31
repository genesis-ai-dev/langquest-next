import { diagConnection, isMissing, withDiag } from '../db';
import type { Env } from '../env';
import type { Checks, LinkHow } from '../../../../server/pulls';
import { failed, off, ok, type Section } from '../section';

/**
 * The pull requests that are an issue's fix: open ones, and those merged in the last 14 days, newest updated first.
 * They come from the database (diag.ops_pull_requests, docs/dashboard-truth.md "Pull requests in the database"), where
 * GitHub's own message puts each change within seconds; no page asks GitHub on its own. Each line of the dashboard has
 * an issue (alertKinds.ts), so a pull request that fixes it is that line's fix, seen at once
 * (docs/decisions/2026-11-17-each-ops-line-has-a-linear-issue.md).
 */

export interface FixPr {
  number: number;
  title: string;
  url: string;
  state: 'open' | 'merged';
  mergedAt: string | null;
  /** The issues that it fixes: its branch, its title or "Fixes LAN-12" says so. One that its text only names is not here. */
  issues: string[];
  /** An open pull request that is a draft. */
  draft?: boolean;
  /** An open pull request that the fix team made (TEAM_BRANCH). */
  team?: boolean;
  /**
   * An open pull request that cannot merge because it conflicts with main. A card then says so, never that it merges
   * when its checks pass (LAN-295's card, 2026-12-16).
   */
  conflict?: boolean;
  /** An open pull request that merges by itself when its checks pass: auto-merge is on (the merge started). */
  autoMerge?: boolean;
  /**
   * The checks of an open pull request whose merge started, on its newest commit: running, failed (one failed, so the
   * merge waits), or passed (the merge queue has it). The card shows it as a dot (pageTrack.ts).
   */
  checks?: Checks;
  /** When auto-merge was turned on: from then the issue waits on the checks, not on a person (pageIssueLine.ts). */
  mergeStartedAt?: string;
  /** When that state of the checks began: the first check started, one failed, or the merge queue took it. */
  checksAt?: string;
  /** An open pull request that merges by itself after this time, when no person stops it. */
  mergesAt?: string;
}

interface Fixes {
  repo: string; since: string; prs: FixPr[];
  /** The number of every open pull request, also one that fixes no issue. */
  open: number[];
  /** When GitHub was last read whole. */
  readAt: string | null;
}

/** One pull request as diag.ops_pull_requests() gives it. */
export interface PullFact {
  number: number; title: string; url: string; state: 'open' | 'merged' | 'closed'; draft?: boolean; base: string; branch: string;
  mergedAt?: string; autoMerge?: boolean; autoMergeAt?: string; conflict?: boolean; checks?: Checks; checksAt?: string; mergesAt?: string; rewriteFrom?: string;
  issues: { issue: string; how: LinkHow }[];
}
interface PullsRead { sweptAt: string | null; toldAt: string | null; pulls: PullFact[] }

/** How far back a merged fix counts: a line fixed longer ago that still shows is a new problem. */
export const FIX_DAYS = 14;
/** The branch of a fix that the fix team wrote (scripts/user-issues-fix.mjs FIX_BRANCH). */
const TEAM_BRANCH = /^user-issue\/lan-[0-9]{1,7}$/i;
/** What ties a pull request to an issue as its fix (server/pulls.ts LinkHow). */
const IS_FIX: ReadonlySet<LinkHow> = new Set(['branch', 'title', 'fixes']);

const iso = (at: string) => new Date(at).toISOString();

export function fixPrs(pulls: readonly PullFact[], now = Date.now()): FixPr[] {
  return pulls.flatMap((p): FixPr[] => {
    const issues = p.issues.filter((l) => IS_FIX.has(l.how)).map((l) => l.issue);
    // A copy onto a release branch (decisions.md 155) is not the fix: the merge into main is.
    if (p.state === 'closed' || p.base !== 'main' || !issues.length) return [];
    const base = { number: p.number, title: p.title.slice(0, 200), url: p.url, mergedAt: p.mergedAt ? iso(p.mergedAt) : null, issues };
    if (p.state === 'merged') return [{ ...base, state: 'merged' }];
    return [{ ...base, state: 'open', ...(p.draft ? { draft: true } : {}), ...(TEAM_BRANCH.test(p.branch) ? { team: true } : {}), ...(p.conflict ? { conflict: true } : {}),
      ...(p.autoMerge ? { autoMerge: true, ...(p.checks ? { checks: p.checks } : {}), ...(p.checksAt ? { checksAt: iso(p.checksAt) } : {}), ...(p.autoMergeAt ? { mergeStartedAt: iso(p.autoMergeAt) } : {}) } : {}),
      ...(p.mergesAt ? { mergesAt: iso(p.mergesAt) } : {}) }];
  });
}

export async function fixesSection(env: Pick<Env, 'DIAG' | 'GITHUB_REPO'>, now = Date.now()): Promise<Section> {
  try {
    const { pulls, sweptAt } = await withDiag(diagConnection(env), (query) => query<PullsRead>('select diag.ops_pull_requests($1::int) as v', [FIX_DAYS]));
    if (!sweptAt) return failed('The pull requests are not read from GitHub yet.');
    return ok<Fixes>({ repo: env.GITHUB_REPO, since: new Date(now - FIX_DAYS * 86_400_000).toISOString(), prs: fixPrs(pulls, now), open: pulls.filter((p) => p.state === 'open').map((p) => p.number), readAt: iso(sweptAt) });
  } catch (e) {
    return isMissing(e) ? off('Needs migration 20261231210000_pull_requests.sql on this database.') : failed(e instanceof Error ? e.message : String(e));
  }
}
