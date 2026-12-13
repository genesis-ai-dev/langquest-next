import { encodeHlc } from '../src/hlc';
import type { AnyEvent } from '../src/events';
import {
  adminScopeOf, clusterName, clustersOf, effectiveRole, emptyOrgState, foldOrg, languageInfo, mayManageClusters, orgClusters, languageName, languageOfOrgEvent, languagePeople, languageRemoval, liveLanguages, mayRemoveLanguage, removedLanguages, mayRemoveOrg, mayRenameLanguage, mayRenameOrg, orgLanguages, orgName, orgRemoval,
  mayReadLanguage, mayWriteFiles, privilegeFor, privilegesFor, privilegesOfFixedRole, scopeCovers, SEED_ROLES, EVENT_PRIVILEGE
} from '../src/org';
import { mayViewLanguage } from '../src/reports';
import { buildFixture, shuffle } from './fixtures';

function orgFixture(): AnyEvent[] {
  const out: AnyEvent[] = [];
  let seq = 0;
  const emit = (type: string, payload: unknown, deviceId = 'dA', actorId = 'lead') => {
    seq += 1;
    out.push({ id: `o${seq}`, type, orgId: 'org1', streamId: '_org', actorId, deviceId, hlc: encodeHlc(1_700_000_000_000 + seq, 0, deviceId), payload, serverSeq: seq } as AnyEvent);
  };
  emit('v1.OrgCreated', { name: 'Wycliffe Associates' });
  for (const r of SEED_ROLES) emit('v1.RoleDefined', { roleId: r.roleId, name: r.name, privileges: r.privileges });
  emit('v1.RoleDefined', { roleId: 'lang_lead', name: 'Translation Team Leader', privileges: ['assign_work', 'manage_teams', 'translate', 'review', 'view_status'] });
  emit('v1.LanguageAdded', { languageId: 'din', name: 'Dinka', code: 'din', sourceCode: 'eng' });
  emit('v1.LanguageAdded', { languageId: 'nus', name: 'Nuer', code: 'nus', sourceCode: 'eng' });
  // Added again from another device, later: the first one stands.
  emit('v1.LanguageAdded', { languageId: 'din', name: 'Added later', code: 'dik', sourceCode: 'fra' }, 'dB');
  emit('v1.MemberAdded', { profileId: 'lead', roleId: 'org_admin', scope: { level: 'org' } });
  emit('v1.MemberAdded', { profileId: 'coord', roleId: 'coordinator', scope: { level: 'org' } });
  emit('v1.MemberAdded', { profileId: 'akol', roleId: 'lang_lead', scope: { level: 'language', languageId: 'din' } });
  emit('v1.MemberAdded', { profileId: 'akol', roleId: 'translator', scope: { level: 'language', languageId: 'nus' } });
  emit('v1.MemberAdded', { profileId: 'viewer', roleId: 'viewer', scope: { level: 'org' } });
  emit('v1.MemberAdded', { profileId: 'gone', roleId: 'translator', scope: { level: 'language', languageId: 'din' } });
  emit('v1.MemberRemoved', { profileId: 'gone', scope: { level: 'language', languageId: 'din' } }, 'dB');
  // Role edited later from another device: privileges register wins by clock.
  emit('v1.RoleDefined', { roleId: 'lang_lead', name: 'Translation Team Leader', privileges: ['assign_work', 'manage_teams', 'manage_reference', 'translate', 'review', 'view_status'] }, 'dC');
  emit('v1.RoleRetired', { roleId: 'unused' });
  // A language renamed from two devices: the later clock names it in the org's list.
  emit('v1.LanguageRenamed', { languageId: 'din', name: 'Dinka (old name)' });
  emit('v1.LanguageRenamed', { languageId: 'din', name: 'Thuɔŋjäŋ' }, 'dB');
  // A rename for a language this device has not seen added yet.
  emit('v1.LanguageRenamed', { languageId: 'later', name: 'Not yet' });
  return out;
}

describe('organization stream fold', () => {
  const events = orgFixture();
  const canonical = foldOrg(events);

  it('is order-independent and idempotent (invariants 2 and 3)', () => {
    for (let seed = 1; seed <= 100; seed++) expect(foldOrg(shuffle(events, seed))).toEqual(canonical);
    expect(foldOrg([...events, ...shuffle(events, 3)])).toEqual(canonical);
  });

  it('ignores language-stream events', () => {
    const mixed = foldOrg([...buildFixture(), ...events]);
    const strip = (s: typeof mixed) => ({ ...s, appliedEventIds: {}, invalidEvents: {}, redactions: {} });
    expect(strip(mixed)).toEqual(strip(canonical));
  });

  it('a language added twice keeps the earliest addition, whatever the arrival order', () => {
    // Why: two admins adding the same language offline must agree on its
    // code and source language, which nothing later can change.
    expect(canonical.languages['din']?.added).toMatchObject({ name: 'Dinka', code: 'din', sourceCode: 'eng' });
    for (let seed = 1; seed <= 20; seed++) expect(foldOrg(shuffle(events, seed)).languages['din']?.added?.eventId).toBe(canonical.languages['din']?.added?.eventId);
  });

  it('lists each language, named by the latest rename, and only languages that were added (decision 63)', () => {
    // Why: a phone pulls only the languages it opens, so the organization
    // stream is where everyone learns which languages exist and what they are called.
    expect(orgLanguages(canonical).map((l) => [l.languageId, l.name])).toEqual([['nus', 'Nuer'], ['din', 'Thuɔŋjäŋ']]);
    expect(languageInfo(canonical, 'din')).toEqual({ languageId: 'din', name: 'Thuɔŋjäŋ', code: 'din', languoidId: null, sourceCode: 'eng', country: null, target: null });
    expect(languageInfo(canonical, 'later')).toBeNull();
    expect(languageName(canonical, 'din')).toBe('Thuɔŋjäŋ');
    expect(languageName(canonical, 'unknown')).toBe('unknown');
    expect(languageName(null, 'din')).toBe('din');
    expect(orgLanguages(null)).toEqual([]);
  });

  it('a language takes the latest code and link to the language list, by clock, whatever the arrival order', () => {
    // Why: an admin who added a language offline links it to the language
    // list later (docs/languoids.md); every phone must agree which languoid it is.
    const at = (ms: number, deviceId: string) => encodeHlc(1_700_000_000_000 + ms, 0, deviceId);
    const linked = [
      ...events,
      { id: 'c1', type: 'v1.LanguageCodeSet', orgId: 'org1', streamId: '_org', actorId: 'lead', deviceId: 'dB', hlc: at(600, 'dB'), payload: { languageId: 'din', code: 'dip', languoidId: '0a1b2c3d-0000-4000-8000-000000000003' } },
      { id: 'c2', type: 'v1.LanguageCodeSet', orgId: 'org1', streamId: '_org', actorId: 'lead', deviceId: 'dC', hlc: at(300, 'dC'), payload: { languageId: 'din', code: 'xxx', languoidId: null } }
    ] as AnyEvent[];
    for (let seed = 1; seed <= 10; seed++) {
      expect(languageInfo(foldOrg(shuffle(linked, seed)), 'din')).toMatchObject({ code: 'dip', languoidId: '0a1b2c3d-0000-4000-8000-000000000003' });
    }
    expect(EVENT_PRIVILEGE['v1.LanguageCodeSet']).toBe('manage_structure');
    expect(languageOfOrgEvent(linked[linked.length - 1]!)).toBe('din');
  });

  it('clusters group languages as tags, and nothing about a language depends on them (decision 108)', () => {
    // Why: Spoken made a second organization for one cluster's five
    // languages because nothing grouped them. A cluster is a name on some
    // languages: a language may be in several or none, two admins tagging
    // offline both land, and a cluster nobody is in any more is gone.
    const at = (ms: number, deviceId: string) => encodeHlc(1_700_000_000_000 + ms, 0, deviceId);
    const ev = (id: string, type: string, payload: unknown, ms: number, deviceId = 'dA') =>
      ({ id, type, orgId: 'org1', streamId: '_org', actorId: 'lead', deviceId, hlc: at(ms, deviceId), payload }) as AnyEvent;
    const grouped = [
      ...events,
      ev('k1', 'v1.ClusterNamed', { clusterId: 'nilotic', name: 'Nilotic' }, 500),
      ev('k2', 'v1.LanguageClusterSet', { languageId: 'din', clusterId: 'nilotic', inCluster: true }, 501),
      ev('k3', 'v1.LanguageClusterSet', { languageId: 'nus', clusterId: 'nilotic', inCluster: true }, 502, 'dB'),
      ev('k4', 'v1.ClusterNamed', { clusterId: 'dinka', name: 'Dinka cluster' }, 503, 'dC'),
      ev('k5', 'v1.LanguageClusterSet', { languageId: 'din', clusterId: 'dinka', inCluster: true }, 504, 'dC'),
      // Renamed later; taken out of a cluster, then put back by an admin with a later clock.
      ev('k6', 'v1.ClusterNamed', { clusterId: 'nilotic', name: 'Nilotic, South Sudan' }, 600, 'dB'),
      ev('k7', 'v1.LanguageClusterSet', { languageId: 'nus', clusterId: 'nilotic', inCluster: false }, 610),
      ev('k8', 'v1.LanguageClusterSet', { languageId: 'nus', clusterId: 'nilotic', inCluster: true }, 620, 'dC'),
      // Every language taken out of a cluster: it is gone, though its name stays known.
      ev('k9', 'v1.ClusterNamed', { clusterId: 'empty', name: 'Emptied' }, 630),
      ev('k10', 'v1.LanguageClusterSet', { languageId: 'din', clusterId: 'empty', inCluster: true }, 631),
      ev('k11', 'v1.LanguageClusterSet', { languageId: 'din', clusterId: 'empty', inCluster: false }, 632),
      // A tag for a language never added, and one for a cluster never named.
      ev('k12', 'v1.LanguageClusterSet', { languageId: 'later', clusterId: 'dinka', inCluster: true }, 640),
      ev('k13', 'v1.LanguageClusterSet', { languageId: 'nus', clusterId: 'unnamed', inCluster: true }, 641)
    ];
    const folded = foldOrg(grouped);
    for (let seed = 1; seed <= 20; seed++) expect(foldOrg(shuffle(grouped, seed))).toEqual(folded);
    expect(orgClusters(folded)).toEqual([
      { clusterId: 'dinka', name: 'Dinka cluster', languageIds: ['din'] },
      { clusterId: 'nilotic', name: 'Nilotic, South Sudan', languageIds: ['nus', 'din'] }
    ]);
    expect(clustersOf(folded, 'din').map((c) => c.clusterId)).toEqual(['dinka', 'nilotic']);
    expect(clustersOf(folded, 'nus').map((c) => c.clusterId)).toEqual(['nilotic']);
    expect(clusterName(folded, 'empty')).toBe('Emptied');
    expect(clusterName(folded, 'unnamed')).toBeUndefined();
    // Languages are untouched by it: the same list, names and codes as without clusters.
    expect(orgLanguages(folded)).toEqual(orgLanguages(canonical));
    expect(orgClusters(canonical)).toEqual([]);
    expect(orgClusters(null)).toEqual([]);
    // A state folded before clusters existed has none.
    const { clusters: _, ...before } = canonical;
    expect(orgClusters(before)).toEqual([]);
    // Grouping is the organization's to do: org-scope Manage structure, never a language admin's.
    expect(EVENT_PRIVILEGE['v1.ClusterNamed']).toBe('manage_structure');
    expect(EVENT_PRIVILEGE['v1.LanguageClusterSet']).toBe('manage_structure');
    expect(languageOfOrgEvent(grouped[grouped.length - 1]!)).toBeUndefined();
    expect(mayManageClusters(folded, 'lead')).toBe(true);
    expect(mayManageClusters(folded, 'coord')).toBe(true);
    expect(mayManageClusters(folded, 'akol')).toBe(false);
    expect(mayManageClusters(null, 'lead')).toBe(false);
  });

  it('the organization takes its latest name, by clock, whatever the arrival order (decision 76)', () => {
    // Why: names are labels, and two organizations can be created offline
    // under one name; an admin renames theirs, and every phone must agree.
    expect(orgName(canonical)).toBe('Wycliffe Associates');
    const at = (ms: number, deviceId: string) => encodeHlc(1_700_000_000_000 + ms, 0, deviceId);
    const renames = [
      { id: 'r1', type: 'v1.OrgRenamed', orgId: 'org1', streamId: '_org', actorId: 'lead', deviceId: 'dB', hlc: at(500, 'dB'), payload: { name: 'Wycliffe Kenya' } },
      // Stamped before the rename above, by an admin who was offline: it does not stand.
      { id: 'r2', type: 'v1.OrgRenamed', orgId: 'org1', streamId: '_org', actorId: 'lead', deviceId: 'dC', hlc: at(400, 'dC'), payload: { name: 'Older' } }
    ] as AnyEvent[];
    for (let seed = 1; seed <= 20; seed++) expect(orgName(foldOrg(shuffle([...events, ...renames], seed)))).toBe('Wycliffe Kenya');
    expect(orgName(null)).toBeUndefined();
  });

  it('only an Organization Admin renames the organization', () => {
    expect(mayRenameOrg(canonical, 'lead')).toBe(true);
    expect(mayRenameOrg(canonical, 'coord')).toBe(false);
    expect(mayRenameOrg(canonical, 'akol')).toBe(false);
    expect(mayRenameOrg(null, 'lead')).toBe(false);
    expect(EVENT_PRIVILEGE['v1.OrgRenamed']).toBe('manage_roles');
    expect(languageOfOrgEvent({ ...events[0]!, type: 'v1.OrgRenamed', payload: { name: 'x' } } as AnyEvent)).toBeUndefined();
  });

  it('an admin removes the organization and restores it; the later clock stands, in any order', () => {
    // Why: Caleb (2026-12-03) wants an admin to remove a demo organization and
    // bring it back; every phone must agree who removed it, and a restore
    // from another phone must win over the removal it follows.
    const at = (ms: number, deviceId: string) => encodeHlc(1_700_000_000_000 + ms, 0, deviceId);
    const ev = (id: string, ms: number, deviceId: string, removed: unknown) =>
      ({ id, type: 'v1.OrgRemoved', orgId: 'org1', streamId: '_org', actorId: 'lead', deviceId, hlc: at(ms, deviceId), payload: { removed } }) as AnyEvent;
    expect(orgRemoval(canonical)).toBeNull();
    const removed = [ev('x1', 600, 'dB', true)];
    for (let seed = 1; seed <= 10; seed++) {
      expect(orgRemoval(foldOrg(shuffle([...events, ...removed], seed)))).toEqual({ by: 'lead', atMs: 1_700_000_000_600 });
    }
    // Restored from another phone, and a removal stamped before both by an admin who was offline.
    const restored = [...removed, ev('x2', 700, 'dC', false), ev('x3', 550, 'dD', true)];
    for (let seed = 1; seed <= 10; seed++) expect(orgRemoval(foldOrg(shuffle([...events, ...restored], seed)))).toBeNull();
    // Nothing else changes: its name, languages and people stay.
    const folded = foldOrg([...events, ...removed]);
    expect(orgName(folded)).toBe(orgName(canonical));
    expect(orgLanguages(folded)).toEqual(orgLanguages(canonical));
    // A payload that is not a yes or no is refused.
    expect(foldOrg([...events, ev('x4', 800, 'dB', 'yes')]).invalidEvents['x4']).toBe('removed must be a boolean');
  });

  it('only an Organization Admin removes or restores the organization', () => {
    expect(mayRemoveOrg(canonical, 'lead')).toBe(true);
    expect(mayRemoveOrg(canonical, 'coord')).toBe(false);
    expect(mayRemoveOrg(canonical, 'viewer')).toBe(false);
    expect(EVENT_PRIVILEGE['v1.OrgRemoved']).toBe('manage_roles');
  });

  it('an admin removes a language and restores it; the later clock stands, in any order', () => {
    // Why: Caleb (2026-12-03) wants a language removed like an organization:
    // reversible, nothing deleted, and every phone agrees who removed it.
    const at = (ms: number, deviceId: string) => encodeHlc(1_700_000_000_000 + ms, 0, deviceId);
    const ev = (id: string, ms: number, deviceId: string, removed: unknown, languageId = 'din') =>
      ({ id, type: 'v1.LanguageRemoved', orgId: 'org1', streamId: '_org', actorId: 'lead', deviceId, hlc: at(ms, deviceId), payload: { languageId, removed } }) as AnyEvent;
    expect(languageRemoval(canonical, 'din')).toBeNull();
    const removed = [ev('y1', 600, 'dB', true)];
    for (let seed = 1; seed <= 10; seed++) {
      expect(languageRemoval(foldOrg(shuffle([...events, ...removed], seed)), 'din')).toEqual({ by: 'lead', atMs: 1_700_000_000_600 });
    }
    const folded = foldOrg([...events, ...removed]);
    // It leaves the lists people pick from, and stays in the organization's own list with its name.
    expect(liveLanguages(folded).map((l) => l.languageId)).not.toContain('din');
    expect(orgLanguages(folded).map((l) => l.languageId)).toEqual(orgLanguages(canonical).map((l) => l.languageId));
    expect(removedLanguages(folded).map((l) => [l.languageId, l.removal.by])).toEqual([['din', 'lead']]);
    expect(languageName(folded, 'din')).toBe(languageName(canonical, 'din'));
    // Restored from another phone, and a removal stamped before both by an admin who was offline.
    const restored = [...removed, ev('y2', 700, 'dC', false), ev('y3', 550, 'dD', true)];
    for (let seed = 1; seed <= 10; seed++) expect(languageRemoval(foldOrg(shuffle([...events, ...restored], seed)), 'din')).toBeNull();
    expect(liveLanguages(foldOrg([...events, ...restored])).map((l) => l.languageId)).toContain('din');
    // A payload that is not a yes or no is refused.
    expect(foldOrg([...events, ev('y4', 800, 'dB', 'yes')]).invalidEvents['y4']).toBe('removed must be a boolean');
  });

  it('whoever may add a language removes or restores one; a language-scope role does not', () => {
    expect(mayRemoveLanguage(canonical, 'lead')).toBe(true);
    expect(mayRemoveLanguage(canonical, 'coord')).toBe(true);
    expect(mayRemoveLanguage(canonical, 'viewer')).toBe(false);
    expect(EVENT_PRIVILEGE['v1.LanguageRemoved']).toBe('manage_structure');
    expect(languageOfOrgEvent({ ...events[0]!, type: 'v1.LanguageRemoved', payload: { languageId: 'din', removed: true } } as AnyEvent)).toBeUndefined();
  });

  it('whoever manages a language\'s structure renames it, at org scope or its own', () => {
    expect(mayRenameLanguage(canonical, 'lead', 'din')).toBe(true);
    expect(mayRenameLanguage(canonical, 'coord', 'din')).toBe(true);
    expect(mayRenameLanguage(canonical, 'akol', 'din')).toBe(false);
    expect(mayRenameLanguage(canonical, 'viewer', 'din')).toBe(false);
    expect(mayRenameLanguage(null, 'lead', 'din')).toBe(false);
    const langAdmin = foldOrg([...events,
      { ...events[0]!, id: 'la1', type: 'v1.RoleDefined', payload: { roleId: 'lang_admin', name: 'Language Admin', privileges: ['manage_structure', 'view_status'] } },
      { ...events[0]!, id: 'la2', type: 'v1.MemberAdded', payload: { profileId: 'ana', roleId: 'lang_admin', scope: { level: 'language', languageId: 'nus' } } }
    ] as AnyEvent[]);
    expect(mayRenameLanguage(langAdmin, 'ana', 'nus')).toBe(true);
    expect(mayRenameLanguage(langAdmin, 'ana', 'din')).toBe(false);
  });

  it('privileges are the union over covering scopes through live roles', () => {
    // Why: this is the spec's model (A38): scope is on the membership, the
    // role is only a privilege set, and a person may hold several.
    expect(privilegesFor(canonical, 'lead', 'nus').has('manage_roles')).toBe(true);
    expect(privilegesFor(canonical, 'coord', 'din').has('assign_work')).toBe(true);
    expect(privilegesFor(canonical, 'coord', 'din').has('manage_roles')).toBe(false);
    const din = privilegesFor(canonical, 'akol', 'din');
    expect(din.has('assign_work')).toBe(true);
    expect(din.has('manage_reference')).toBe(true); // the later role edit won
    const nus = privilegesFor(canonical, 'akol', 'nus');
    expect(nus.has('assign_work')).toBe(false);
    expect(nus.has('translate')).toBe(true);
    expect(privilegesFor(canonical, 'gone', 'din').size).toBe(0);
  });

  it('with no language, only org-scope roles count', () => {
    // Why: org-wide acts (adding a language, the license, roles) must never
    // be granted by a role someone holds in one language.
    expect(privilegesFor(canonical, 'akol').size).toBe(0);
    expect(privilegesFor(canonical, 'coord').has('assign_work')).toBe(true);
    expect(privilegesFor(canonical, 'lead').has('manage_roles')).toBe(true);
    expect(scopeCovers({ level: 'org' })).toBe(true);
    expect(scopeCovers({ level: 'org' }, 'din')).toBe(true);
    expect(scopeCovers({ level: 'language', languageId: 'din' }, 'din')).toBe(true);
    expect(scopeCovers({ level: 'language', languageId: 'din' }, 'nus')).toBe(false);
    expect(scopeCovers({ level: 'language', languageId: 'din' })).toBe(false);
  });

  it('a language\'s people are everyone whose role covers it, org scope included', () => {
    // Why: a language stream has no member list of its own (rule 4); who
    // may work there, and as what, comes from the organization's memberships.
    const din = languagePeople(canonical, 'din');
    expect([...din.keys()].sort()).toEqual(['akol', 'coord', 'lead', 'viewer']);
    expect(din.get('akol')?.role).toBe('coordinator');
    expect(din.get('lead')?.role).toBe('owner');
    expect(din.get('viewer')?.role).toBe('viewer');
    const nus = languagePeople(canonical, 'nus');
    expect(nus.get('akol')?.role).toBe('translator');
    expect(nus.get('akol')?.privileges.has('assign_work')).toBe(false);
    expect(nus.has('gone')).toBe(false);
    expect(languagePeople(null, 'din').size).toBe(0);
  });

  it('home follows the highest scope with a manage privilege (A34), so a language admin exists', () => {
    expect(adminScopeOf(canonical, 'lead')).toEqual({ level: 'org' });
    expect(adminScopeOf(canonical, 'coord')).toEqual({ level: 'org' });
    expect(adminScopeOf(canonical, 'akol')).toEqual({ level: 'language', languageId: 'din' });
    expect(adminScopeOf(canonical, 'viewer')).toBeNull();
    expect(adminScopeOf(canonical, 'gone')).toBeNull();
  });

  it('seed roles reproduce the fixed roles exactly, in both directions', () => {
    // Why: an org created today must authorize exactly what the fixed
    // role set did, or existing languages change behaviour on upgrade.
    for (const r of SEED_ROLES) expect(effectiveRole(new Set(r.privileges))).toBe(r.fixed);
    expect(privilegesOfFixedRole('reviewer')).toEqual(new Set(['review', 'view_status']));
    expect(effectiveRole(privilegesFor(canonical, 'akol', 'din'))).toBe('coordinator');
    expect(effectiveRole(new Set())).toBeNull();
  });

  it('every event type has a privilege rule and library events resolve by kind', () => {
    for (const t of Object.keys(EVENT_PRIVILEGE)) expect(EVENT_PRIVILEGE[t as keyof typeof EVENT_PRIVILEGE], t).not.toBeUndefined();
    const lib = (kind: string) => ({ ...events[0]!, type: 'v1.LibraryItemDefined', payload: { itemId: 'x', kind, name: 'X', description: '' } }) as AnyEvent;
    expect(privilegeFor(lib('flow'))).toBe('manage_flows');
    expect(privilegeFor(lib('template'))).toBe('manage_templates');
    expect(privilegeFor(lib('material'))).toBe('manage_reference');
    expect(privilegeFor(events[0]!)).toBe('bootstrap');
  });

  it('authorizes a language\'s own acts against that language, and everything else at org scope', () => {
    // Why: a language admin may rename their language or grant roles in it
    // (rule 6), but adding a language or granting org-wide needs org scope.
    // The SQL may_emit mirrors this.
    const ev = (type: string, payload: unknown) => ({ ...events[0]!, type, payload }) as AnyEvent;
    expect(languageOfOrgEvent(ev('v1.LanguageRenamed', { languageId: 'din', name: 'x' }))).toBe('din');
    expect(languageOfOrgEvent(ev('v1.LanguageCountrySet', { languageId: 'din', country: 'SS' }))).toBe('din');
    expect(languageOfOrgEvent(ev('v1.LanguageTargetSet', { languageId: 'din', scope: 'nt', startDate: '2026-01-01', targetDate: '2027-01-01' }))).toBe('din');
    expect(languageOfOrgEvent(ev('v1.MemberAdded', { profileId: 'p', roleId: 'translator', scope: { level: 'language', languageId: 'din' } }))).toBe('din');
    expect(languageOfOrgEvent(ev('v1.MemberRemoved', { profileId: 'p', scope: { level: 'language', languageId: 'nus' } }))).toBe('nus');
    expect(languageOfOrgEvent(ev('v1.InviteIssued', { inviteId: 'i', roleId: 'translator', scope: { level: 'language', languageId: 'din' }, expiresAt: 'x' }))).toBe('din');
    expect(languageOfOrgEvent(ev('v1.MemberAdded', { profileId: 'p', roleId: 'translator', scope: { level: 'org' } }))).toBeUndefined();
    expect(languageOfOrgEvent(ev('v1.LanguageAdded', { languageId: 'din', name: 'x', code: 'din', sourceCode: 'eng' }))).toBeUndefined();
    expect(languageOfOrgEvent(ev('v1.LicenseSet', { license: 'CC0-1.0' }))).toBeUndefined();
  });

  it('starts empty', () => {
    expect(foldOrg([]).org).toBeNull();
    expect(emptyOrgState().roles).toEqual({});
  });
});

describe('invites and join requests (audit 5.B)', () => {
  const ev = (seq: number, type: string, payload: unknown, actorId = 'lead'): AnyEvent =>
    ({ id: `i${seq}`, type, orgId: 'org1', streamId: '_org', actorId, deviceId: 'dA', hlc: encodeHlc(1_800_000_000_000 + seq, 0, 'dA'), payload, serverSeq: seq }) as AnyEvent;

  const scope = { level: 'org' as const };

  it('records an issued invite without ever carrying the token', () => {
    // Why: the QR carries the secret; the log carries only the fact. A token
    // in the log would be readable by every member who pulls the organization stream.
    const e = ev(1, 'v1.InviteIssued', { inviteId: 'inv1', roleId: 'translator', scope, expiresAt: '2026-10-01T00:00:00Z' });
    const s = foldOrg([e]);
    expect(Object.keys(s.invalidEvents)).toHaveLength(0);
    expect(s.invites['inv1']).toMatchObject({ roleId: 'translator', issuedBy: 'lead', redeemedBy: null });
    expect(JSON.stringify(e.payload)).not.toContain('token');
  });

  it('marks an invite redeemed and is order-independent', () => {
    const issued = ev(1, 'v1.InviteIssued', { inviteId: 'inv1', roleId: 'translator', scope, expiresAt: '2026-10-01T00:00:00Z' });
    const redeemed = ev(2, 'v1.InviteRedeemed', { inviteId: 'inv1', profileId: 'newbie' }, 'service');
    const forward = foldOrg([issued, redeemed]);
    const reverse = foldOrg([redeemed, issued]);
    expect(forward.invites['inv1']?.redeemedBy).toBe('newbie');
    expect(reverse.invites['inv1']?.redeemedBy).toBe('newbie');
    // Redemption arriving first must not invent an invite it cannot describe.
    expect(reverse.invites['inv1']?.roleId).toBe('translator');
  });

  it('applying a redemption twice equals applying it once', () => {
    const issued = ev(1, 'v1.InviteIssued', { inviteId: 'inv1', roleId: 'translator', scope, expiresAt: '2026-10-01T00:00:00Z' });
    const redeemed = ev(2, 'v1.InviteRedeemed', { inviteId: 'inv1', profileId: 'newbie' }, 'service');
    expect(foldOrg([issued, redeemed, redeemed])).toEqual(foldOrg([issued, redeemed]));
  });

  it('records a join decision either way', () => {
    const yes = ev(1, 'v1.JoinDecided', { requestId: 'r1', profileId: 'asker', accepted: true });
    const no = ev(2, 'v1.JoinDecided', { requestId: 'r2', profileId: 'other', accepted: false });
    const s = foldOrg([yes, no]);
    expect(s.joinDecisions['r1']).toMatchObject({ profileId: 'asker', accepted: true, decidedBy: 'lead' });
    expect(s.joinDecisions['r2']?.accepted).toBe(false);
  });

  it('issuing, deciding and redeeming are server-only', () => {
    // Why: no client may forge how someone joined. The RPCs append these
    // after their own invite_members checks, and may_help_sign_in believes
    // an accepted JoinDecided as the person's consent.
    expect(EVENT_PRIVILEGE['v1.InviteIssued']).toBeNull();
    expect(EVENT_PRIVILEGE['v1.JoinDecided']).toBeNull();
    expect(EVENT_PRIVILEGE['v1.InviteRedeemed']).toBeNull();
  });

  it('refuses a malformed invite rather than folding it', () => {
    const bad = ev(1, 'v1.InviteIssued', { inviteId: 'inv1', roleId: '', scope, expiresAt: 'x' });
    const s = foldOrg([bad]);
    expect(Object.keys(s.invalidEvents)).toHaveLength(1);
    expect(s.invites['inv1']).toBeUndefined();
  });
});

describe('reading and writing files', () => {
  const ev = (id: string, type: string, payload: unknown): AnyEvent =>
    ({ id, type, orgId: 'o', streamId: '_org', actorId: 'lead', deviceId: 'd', hlc: encodeHlc(1, Number(id.slice(1)), 'd'), payload }) as AnyEvent;
  const scoped = (id: string, profileId: string, roleId: string, languageId?: string) =>
    ev(id, 'v1.MemberAdded', { profileId, roleId, scope: languageId ? { level: 'language', languageId } : { level: 'org' } });
  const org = foldOrg([
    ev('e1', 'v1.OrgCreated', { name: 'O' }),
    ev('e2', 'v1.LanguageAdded', { languageId: 'L', name: 'L', code: 'l', sourceCode: 'eng' }),
    ev('e3', 'v1.RoleDefined', { roleId: 'noview', name: 'No view', privileges: ['translate'] }),
    ev('e4', 'v1.RoleDefined', { roleId: 'viewonly', name: 'View', privileges: ['view_status'] }),
    ev('e5', 'v1.RoleDefined', { roleId: 'tmpl', name: 'Tmpl', privileges: ['manage_templates'] }),
    scoped('e6', 'translator', 'noview', 'L'), scoped('e7', 'viewer', 'viewonly', 'L'), scoped('e8', 'tmpl', 'tmpl')
  ], emptyOrgState());

  it('lets a custom role without view_status read a language but not see its report', () => {
    expect(mayReadLanguage(org, 'translator', 'L')).toBe(true);
    expect(mayViewLanguage(org, 'translator', 'L')).toBe(false);
    expect(mayReadLanguage(org, 'viewer', 'L')).toBe(true);
    expect(mayViewLanguage(org, 'viewer', 'L')).toBe(true);
    expect(mayReadLanguage(org, 'translator', 'M')).toBe(false);
    expect(mayReadLanguage(org, 'nobody', 'L')).toBe(false);
  });

  it('lets any member read the organization stream', () => {
    expect(mayReadLanguage(org, 'translator', '_org')).toBe(true);
    expect(mayReadLanguage(org, 'nobody', '_org')).toBe(false);
  });

  it('writes files for a listed language with any privilege but view_status, and for the organization stream with a manage privilege', () => {
    expect(mayWriteFiles(org, 'translator', 'L')).toBe(true);
    expect(mayWriteFiles(org, 'viewer', 'L')).toBe(false);
    expect(mayWriteFiles(org, 'translator', 'M')).toBe(false);
    expect(mayWriteFiles(org, 'tmpl', '_org')).toBe(true);
    expect(mayWriteFiles(org, 'translator', '_org')).toBe(false);
  });
});
