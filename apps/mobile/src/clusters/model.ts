// Clusters (decision 108, demo ADR-045): a name an organization puts on
// some of its languages. Nothing here touches a language's stream, people
// or setup; a cluster is two kinds of organization event, a name and a tag
// per (language, cluster). Pure: the screens append what this returns.
import { clusterEvents, clustersOf, inCluster, languageRemoval, orgClusters, type ClusterInfo, type OrgEventSpec, type OrgState } from '@langquest-next/core';

/** The events a cluster change writes; core builds them (`clusterEvents`), for the app and the admin API alike. */
export type ClusterEvent = OrgEventSpec<'v1.ClusterNamed' | 'v1.LanguageClusterSet'>;
export { clusterEvents, inCluster };

/** A new cluster's id: readable in logs, unique by its random tail. */
export function newClusterId(name: string, random: string): string {
  const slug = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'cluster';
  return `cl-${slug}-${random.replace(/-/g, '').slice(0, 8)}`;
}

/**
 * A cluster's languages as its page and its counts show them: a removed one
 * is left out, as Manage and Map leave it out
 * (docs/decisions/2026-12-03-an-admin-removes-a-language.md). It stays in
 * the cluster, so a restore lists it there again.
 */
export function liveClusterLanguages(org: OrgState | null, clusterId: string): string[] {
  const c = orgClusters(org).find((x) => x.clusterId === clusterId);
  return c ? c.languageIds.filter((id) => !languageRemoval(org, id)) : [];
}

/** Ungrouping a cluster: every language taken out of it. The languages stay as they are; the cluster is gone (`orgClusters`). */
export function ungroupEvents(org: OrgState | null, clusterId: string): ClusterEvent[] {
  const c = orgClusters(org).find((x) => x.clusterId === clusterId);
  return c ? clusterEvents(org, { clusterId, remove: c.languageIds }) : [];
}

/** The languages in no cluster, in the list's order. */
export function languagesOutsideClusters(org: OrgState | null, languageIds: readonly string[]): string[] {
  const grouped = new Set(orgClusters(org).flatMap((c) => c.languageIds));
  return languageIds.filter((id) => !grouped.has(id));
}

/**
 * The organization's languages under the heading each is grouped by on its
 * home: one group per cluster, in name order, then those in no cluster.
 * A language in two clusters is under both. Each group keeps the list's
 * order; a cluster with none of these languages has no group, nor does
 * "in no cluster" when every language is in one. No clusters, no groups:
 * the list stays one list.
 */
export type LanguageGroup =
  | { kind: 'cluster'; key: string; clusterId: string; name: string; languageIds: string[] }
  | { kind: 'none'; key: string; languageIds: string[] };

export function languageGroups(org: OrgState | null, languageIds: readonly string[]): LanguageGroup[] {
  const listed = new Set(languageIds);
  const clusters = orgClusters(org)
    .map((c) => ({ kind: 'cluster' as const, key: c.clusterId, clusterId: c.clusterId, name: c.name, languageIds: c.languageIds.filter((id) => listed.has(id)) }))
    .filter((g) => g.languageIds.length > 0);
  if (!clusters.length) return [];
  const loose = languagesOutsideClusters(org, languageIds);
  return loose.length ? [...clusters, { kind: 'none', key: 'none', languageIds: loose }] : clusters;
}

/** Groups start open while every language fits on one page of the list; past that they start closed, and each opens on its own. */
export const GROUPS_OPEN_UP_TO = 20;

/** A cluster with this name already, ignoring case and spaces at the ends: making it again joins that one. */
export function clusterNamed(org: OrgState | null, name: string): ClusterInfo | null {
  const key = name.trim().toLocaleLowerCase();
  return key ? orgClusters(org).find((c) => c.name.trim().toLocaleLowerCase() === key) ?? null : null;
}

/** The progress filter on All languages (Map): every language, one cluster's, or those in none. */
export type ClusterFilter = { kind: 'all' } | { kind: 'cluster'; clusterId: string } | { kind: 'none' };

export function filterByCluster(org: OrgState | null, languageIds: readonly string[], f: ClusterFilter): string[] {
  if (f.kind === 'all') return [...languageIds];
  if (f.kind === 'none') return languagesOutsideClusters(org, languageIds);
  return languageIds.filter((id) => clustersOf(org, id).some((c) => c.clusterId === f.clusterId));
}
