import { GROUPS } from './pageOps';

/**
 * How many issues each page of the ops dashboard lists now, as the watch for
 * user issues stores it once each 15 minutes (ops_nav_counts_seen): every line
 * of the page's parts (Needs you, On its way and Watching) as the issues it
 * names (a line "20 user issues open in Linear" is 20: lineCount), a part that
 * could not be read as one, and no line an admin resolved while it stays
 * resolved. The User reports page counts its open problems a person sent,
 * when it has any. This is a record of how much each page listed over time;
 * the menu no longer shows it. The menu's number is the rows that wait on a
 * person (pageShell.ts navState, pageSummary.ts pageActs), which the page
 * works out from each line's fix, and it draws no line of the last 7 days
 * (docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md).
 * Its resolves and its open reports follow the page's rules:
 * test/navCounts.test.ts runs the page's resolveBack (pageResolve.ts) and
 * reportsOpen (pageReports.ts) beside these.
 */

/** The open resolves of lines (migration 20261124013000_ops_line_resolves.sql); before it, the page hides no line. */
export const RESOLVES_SQL = 'select diag.ops_line_resolves() as v';

/** As pageResolve.ts RESOLVE_UNCHECKED_MS. */
const RESOLVE_UNCHECKED_MS = 27 * 3_600_000;
const RESOLVE_RANK: Readonly<Record<string, number>> = { urgent: 0, problem: 1, watch: 2 };

/** An open resolve, as diag.ops_line_resolves() gives it. */
export interface OpenResolve { line: string; level?: string | null; at?: string | null; checkedAt?: string | null; verdict?: string | null }

/** As pageResolve.ts resolveBack: whether a resolved line shows again now. */
export function resolveShows(level: string, r: OpenResolve, now: number): boolean {
  const at = Date.parse(r.at ?? '');
  if (!Number.isFinite(at)) return true;
  if ((RESOLVE_RANK[level] ?? 2) < (RESOLVE_RANK[r.level ?? ''] ?? 2)) return true;
  if (r.verdict === 'back') return true;
  const checked = Date.parse(r.checkedAt ?? '');
  return now >= Math.max(at, Number.isFinite(checked) ? checked : at) + RESOLVE_UNCHECKED_MS;
}

/** A user report, as sources/ops.ts UserReport, with only what its tab needs. */
interface ReportTabOf { kind: string; issue?: string | null; closedAt?: string | null; verdict?: string | null }

/** As pageReports.ts reportsOpen: a problem whose issue is open, or that the watch has not put in Linear yet. */
export function reportOpen(r: ReportTabOf): boolean {
  if (r.kind === 'idea') return false;
  if (r.issue) return !r.closedAt;
  return r.verdict !== 'fixed' && r.verdict !== 'noise';
}

/** The issues a line names (section.ts Alert count), else 1. */
export function lineCount(a: { count?: number | null }): number {
  const n = a.count;
  return typeof n === 'number' && Number.isFinite(n) && n > 1 ? Math.floor(n) : 1;
}

/** Each page's count now. items: attention's lines (a part's id in `section`, 'unreadable' for a part not read). */
export function navCounts(
  items: readonly { section: string; key: string; id: string; level: string; count?: number }[],
  resolves: readonly OpenResolve[],
  reportsOpen: number | null,
  now: number
): Record<string, number> {
  const byLine = new Map(resolves.filter((r) => r && typeof r.line === 'string').map((r) => [r.line, r] as const));
  const perPart = new Map<string, number>();
  for (const i of items) {
    const r = i.key === 'unreadable' ? undefined : byLine.get(i.id);
    if (r && !resolveShows(i.level, r, now)) continue;
    perPart.set(i.section, (perPart.get(i.section) ?? 0) + lineCount(i));
  }
  const out: Record<string, number> = {};
  for (const g of GROUPS) {
    if (!g.parts.length) continue;
    out[g.id] = (g.parts as readonly string[]).reduce((n, p) => n + (perPart.get(p) ?? 0), 0);
  }
  if (reportsOpen && 'userreports' in out) out.userreports = reportsOpen;
  return out;
}
