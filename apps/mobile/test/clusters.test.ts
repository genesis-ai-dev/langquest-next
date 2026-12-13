import { encodeHlc, foldOrg, type AnyEvent } from '@langquest-next/core';
import { clusterEvents, clusterNamed, filterByCluster, inCluster, languageGroups, languagesOutsideClusters, liveClusterLanguages, newClusterId, ungroupEvents } from '../src/clusters/model';

// Clusters (decision 108, demo ADR-045): a name on some of an organization's
// languages. The screens append what these return; nothing else changes.

let seq = 0;
const ev = (type: string, payload: unknown): AnyEvent => {
  seq += 1;
  return { id: `e${seq}`, type, orgId: 'org1', streamId: '_org', actorId: 'lead', deviceId: 'dA', hlc: encodeHlc(1_700_000_000_000 + seq, 0, 'dA'), payload } as AnyEvent;
};
const base = [
  ev('v1.LanguageAdded', { languageId: 'dip', name: 'Northeastern Dinka', code: 'dip', sourceCode: 'eng' }),
  ev('v1.LanguageAdded', { languageId: 'diw', name: 'Northwestern Dinka', code: 'diw', sourceCode: 'eng' }),
  ev('v1.LanguageAdded', { languageId: 'nus', name: 'Nuer', code: 'nus', sourceCode: 'eng' }),
  ev('v1.ClusterNamed', { clusterId: 'dinka', name: 'Dinka cluster' }),
  ev('v1.LanguageClusterSet', { languageId: 'dip', clusterId: 'dinka', inCluster: true })
];
const org = foldOrg(base);

describe('clusters', () => {
  it('names a new cluster once and tags only what changes', () => {
    // Why: every tap appends events everyone pulls; re-saving the same choice must add nothing.
    expect(clusterEvents(org, { clusterId: 'dinka', name: 'Dinka cluster', add: ['dip'] })).toEqual([]);
    expect(clusterEvents(org, { clusterId: 'dinka', add: ['dip', 'diw', 'diw'], remove: ['nus'] })).toEqual([
      { type: 'v1.LanguageClusterSet', payload: { languageId: 'diw', clusterId: 'dinka', inCluster: true } }
    ]);
    expect(clusterEvents(org, { clusterId: 'dinka', name: ' Jieng ', remove: ['dip'] })).toEqual([
      { type: 'v1.ClusterNamed', payload: { clusterId: 'dinka', name: 'Jieng' } },
      { type: 'v1.LanguageClusterSet', payload: { languageId: 'dip', clusterId: 'dinka', inCluster: false } }
    ]);
  });

  it('ungrouping takes every language out, and the languages stay', () => {
    const after = foldOrg([...base, ...ungroupEvents(org, 'dinka').map((e) => ev(e.type, e.payload))]);
    expect(inCluster(after, 'dinka', 'dip')).toBe(false);
    expect(languagesOutsideClusters(after, ['dip', 'diw', 'nus'])).toEqual(['dip', 'diw', 'nus']);
    expect(Object.keys(after.languages).sort()).toEqual(['dip', 'diw', 'nus']);
  });

  it('a cluster\'s page leaves out a removed language, and a restore brings it back', () => {
    // Why: Manage and Map leave a removed language out (docs/decisions/2026-12-03-an-admin-removes-a-language.md); its cluster's page must too.
    const both = [...base, ev('v1.LanguageClusterSet', { languageId: 'diw', clusterId: 'dinka', inCluster: true })];
    const removed = foldOrg([...both, ev('v1.LanguageRemoved', { languageId: 'diw', removed: true })]);
    expect(liveClusterLanguages(foldOrg(both), 'dinka')).toEqual(['dip', 'diw']);
    expect(liveClusterLanguages(removed, 'dinka')).toEqual(['dip']);
    // Removing takes it out of no cluster: a restore lists it under its cluster again.
    expect(inCluster(removed, 'dinka', 'diw')).toBe(true);
    const restored = foldOrg([...both, ev('v1.LanguageRemoved', { languageId: 'diw', removed: true }), ev('v1.LanguageRemoved', { languageId: 'diw', removed: false })]);
    expect(liveClusterLanguages(restored, 'dinka')).toEqual(['dip', 'diw']);
    expect(liveClusterLanguages(removed, 'gone')).toEqual([]);
  });

  it('lists the languages in no cluster, and filters progress by cluster', () => {
    const ids = ['dip', 'diw', 'nus'];
    expect(languagesOutsideClusters(org, ids)).toEqual(['diw', 'nus']);
    expect(filterByCluster(org, ids, { kind: 'all' })).toEqual(ids);
    expect(filterByCluster(org, ids, { kind: 'cluster', clusterId: 'dinka' })).toEqual(['dip']);
    expect(filterByCluster(org, ids, { kind: 'none' })).toEqual(['diw', 'nus']);
  });

  it('groups the home\'s languages under their clusters, then those in none', () => {
    // Why: under "Languages" every row is a language; a cluster is a heading over its own (decision 108, amended 2026-10-20).
    const ids = ['dip', 'diw', 'nus'];
    expect(languageGroups(org, ids)).toEqual([
      { kind: 'cluster', key: 'dinka', clusterId: 'dinka', name: 'Dinka cluster', languageIds: ['dip'] },
      { kind: 'none', key: 'none', languageIds: ['diw', 'nus'] }
    ]);
    // A language in two clusters is under both; one in every cluster leaves no "none" group.
    const two = foldOrg([...base, ev('v1.ClusterNamed', { clusterId: 'nilotic', name: 'Nilotic' }),
      ...['dip', 'diw', 'nus'].map((languageId) => ev('v1.LanguageClusterSet', { languageId, clusterId: 'nilotic', inCluster: true }))]);
    expect(languageGroups(two, ids).map((g) => [g.key, g.languageIds])).toEqual([['dinka', ['dip']], ['nilotic', ['dip', 'diw', 'nus']]]);
    // Only the languages listed here; a cluster with none of them has no group.
    expect(languageGroups(two, ['nus']).map((g) => g.key)).toEqual(['nilotic']);
    // No clusters, no groups: the list stays one list.
    expect(languageGroups(foldOrg(base.slice(0, 3)), ids)).toEqual([]);
  });

  it('a name already used joins that cluster, and new ids are valid and distinct', () => {
    // Why: two admins typing the same cluster name should not make two clusters of it.
    expect(clusterNamed(org, '  dinka CLUSTER ')?.clusterId).toBe('dinka');
    expect(clusterNamed(org, 'Nilotic')).toBeNull();
    expect(clusterNamed(org, ' ')).toBeNull();
    const a = newClusterId('Dar Khamsa (Ḥ)', '0f8e3c2a-1111-4000-8000-000000000001');
    expect(a).toBe('cl-dar-khamsa-h-0f8e3c2a');
    expect(a).toMatch(/^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/);
    expect(newClusterId('ⵜⴰⵎⴰⵣⵉⵖⵜ', 'abcdef12-0000')).toBe('cl-cluster-abcdef12');
    expect(newClusterId('x'.repeat(200), 'abcdef12-0000').length).toBeLessThanOrEqual(81);
  });
});
