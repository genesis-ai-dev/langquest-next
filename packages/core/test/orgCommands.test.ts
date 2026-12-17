import { describe, expect, it } from 'vitest';
import { CommandError } from '../src/commands';
import type { AnyEvent } from '../src/events';
import { languageInfo, foldOrg, orgClusters, orgLicense, orgName, orgRemoval, languageRemoval, type OrgState } from '../src/org';
import { libraryItemView } from '../src/library';
import { keyTermFieldsFor } from '../src/keyTermFields';
import { sharedKeyTerm } from '../src/sharedKeyTerms';
import { validateEvent } from '../src/validate';
import { externalValue, outsideReview, versionRelease } from '../src/outsideWrites';
import * as c from '../src/orgCommands';

const NUER = '6d0c6d4e-3f0a-4c3e-9a51-6f3e2b9d7a10';
const DINKA = '7e1d7e5f-4a1b-4d4f-8b62-7a4f3cae8b21';
const H1 = 'a'.repeat(64);
const H2 = 'b'.repeat(64);
let n = 0;
const envelope = (s: c.OrgEventSpec): AnyEvent =>
  ({ id: `e${++n}`, type: s.type, payload: s.payload, orgId: 'o', streamId: '_org', actorId: 'admin', deviceId: 'dA', hlc: `${900000000000000 + n}:000000:dA` }) as AnyEvent;

/** Fold what a command returned onto the organization, after checking each event as the server will. */
function apply(org: OrgState, specs: readonly c.OrgEventSpec[]): OrgState {
  const events = specs.map(envelope);
  for (const e of events) expect(validateEvent(e)).toBeNull();
  return foldOrg(events, org);
}

const start = () => apply(foldOrg([]), [
  { type: 'v1.OrgCreated', payload: { name: 'Bridge' } },
  ...c.addLanguage(null, { languageId: 'L1', name: ' Dinka ', code: ' DIP ' }),
  ...c.addLanguage(null, { languageId: 'L2', name: '', code: 'nus', sourceCode: 'fra', languoidId: NUER })
]);

describe('org commands', () => {
  it('list a language with its code in lower case, its name or its code, English unless said, and its languoid when picked', () => {
    const org = start();
    expect(languageInfo(org, 'L1')).toMatchObject({ name: 'Dinka', code: 'dip', sourceCode: 'eng', languoidId: null });
    expect(languageInfo(org, 'L2')).toMatchObject({ name: 'NUS', code: 'nus', sourceCode: 'fra', languoidId: NUER });
    // Listed already: its stream's id is taken, so asking again writes nothing.
    expect(c.addLanguage(org, { languageId: 'L1', name: 'Other', code: 'x' })).toEqual([]);
  });

  it('write a change once: asking again for what the fold says writes nothing', () => {
    let org = start();
    const steps: ((o: OrgState) => c.OrgEventSpec[])[] = [
      (o) => c.renameOrg(o, '  Bridge Two '),
      (o) => c.setOrgRemoved(o, true),
      (o) => c.setOrgRemoved(o, false),
      (o) => c.setOrgLicense(o, 'CC-BY-SA-4.0'),
      (o) => c.renameLanguage(o, 'L1', ' Thuɔŋjäŋ '),
      (o) => c.setLanguageCode(o, 'L1', 'dik', DINKA),
      (o) => c.setLanguageCode(o, 'L1', 'dik', null),
      (o) => c.setLanguageCountry(o, 'L1', 'SS'),
      (o) => c.setLanguageTarget(o, 'L1', { scope: 'nt', startDate: '2026-01-01', targetDate: '2027-06-30' }),
      (o) => c.setLanguageTarget(o, 'L1', { scope: 'nt', startDate: '2026-01-01', targetDate: '2027-12-31' }),
      (o) => c.setLanguageRemoved(o, 'L2', true),
      (o) => c.recommendReference(o, 'fia', true),
      (o) => c.recommendReference(o, 'fia', false)
    ];
    for (const [i, step] of steps.entries()) {
      const first = step(org);
      expect([i, first.length]).toEqual([i, 1]);
      org = apply(org, first);
      expect(step(org)).toEqual([]);
    }
    expect(orgName(org)).toBe('Bridge Two');
    expect(orgRemoval(org)).toBeNull();
    expect(orgLicense(org)).toBe('CC-BY-SA-4.0');
    expect(languageInfo(org, 'L1')).toMatchObject({ name: 'Thuɔŋjäŋ', code: 'dik', languoidId: null, country: 'SS', target: { targetDate: '2027-12-31' } });
    expect(languageRemoval(org, 'L2')).not.toBeNull();
    expect(org.recommendations['fia']?.value).toBe(false);
  });

  it('never write a license less open than the one there (decision 38)', () => {
    const org = apply(start(), c.setOrgLicense(start(), 'CC-BY-4.0'));
    expect(c.setOrgLicense(org, 'all-rights-reserved')).toEqual([]);
    expect(c.setOrgLicense(org, 'CC-BY-4.0')).toEqual([]);
  });

  it('bring a cluster to what was asked: its name, and a tag on or off only where it differs', () => {
    let org = start();
    const made = c.clusterEvents(org, { clusterId: 'cl', name: ' Nilotic ', add: ['L1', 'L2', 'L1'] });
    expect(made).toEqual([
      { type: 'v1.ClusterNamed', payload: { clusterId: 'cl', name: 'Nilotic' } },
      { type: 'v1.LanguageClusterSet', payload: { languageId: 'L1', clusterId: 'cl', inCluster: true } },
      { type: 'v1.LanguageClusterSet', payload: { languageId: 'L2', clusterId: 'cl', inCluster: true } }
    ]);
    org = apply(org, made);
    expect(c.inCluster(org, 'cl', 'L2')).toBe(true);
    expect(c.clusterEvents(org, { clusterId: 'cl', name: 'Nilotic', add: ['L1'], remove: ['L3'] })).toEqual([]);
    org = apply(org, c.clusterEvents(org, { clusterId: 'cl', remove: ['L2'] }));
    expect(orgClusters(org)[0]).toMatchObject({ name: 'Nilotic', languageIds: ['L1'] });
  });

  it('publish to the library: the item when new or renamed, then a version unless that document is one', () => {
    let org = start();
    const item = { itemId: 't1', kind: 'template' as const, name: 'Passages', description: 'FIA', docHash: H1 };
    expect(c.publishToLibrary(org, { ...item, note: 'first' }).map((s) => s.type)).toEqual(['v1.LibraryItemDefined', 'v1.LibraryVersionPublished']);
    org = apply(org, c.publishToLibrary(org, item));
    expect(c.publishToLibrary(org, item)).toEqual([]);
    expect(c.publishToLibrary(org, { ...item, docHash: H2, note: 'more' })).toEqual([
      { type: 'v1.LibraryVersionPublished', payload: { itemId: 't1', kind: 'template', docHash: H2, note: 'more' } }
    ]);
    expect(c.publishToLibrary(org, { ...item, name: 'Sections' }).map((s) => s.type)).toEqual(['v1.LibraryItemDefined']);
    // From no fold (the seed, a copy): every event, as written.
    const copiedFrom = { orgId: 'o2', orgName: 'Other', itemId: 'x', docHash: H1 };
    expect(c.defineLibraryItem(null, { ...item, copiedFrom })[0]!.payload).toEqual({ itemId: 't1', kind: 'template', name: 'Passages', description: 'FIA', copiedFrom });
  });

  it('share, archive and refuse to change an item that follows another organization', () => {
    let org = apply(start(), c.publishToLibrary(null, { itemId: 't1', kind: 'flow', name: 'Checks', description: '', docHash: H1 }));
    // Following needs sharing: an item not shared is never followable.
    expect(c.setLibrarySharing(org, { itemId: 't1', kind: 'flow', shared: false, subscribable: true })).toEqual([]);
    org = apply(org, c.setLibrarySharing(org, { itemId: 't1', kind: 'flow', shared: true, subscribable: true }));
    expect(libraryItemView(org.library, 't1')).toMatchObject({ shared: true, subscribable: true });
    expect(c.setLibrarySharing(org, { itemId: 't1', kind: 'flow', shared: true, subscribable: true })).toEqual([]);
    org = apply(org, c.archiveLibraryItem(org, { itemId: 't1', kind: 'flow', archived: true }));
    expect(c.archiveLibraryItem(org, { itemId: 't1', kind: 'flow', archived: true })).toEqual([]);
    org = apply(org, [{
      type: 'v1.LibrarySubscribed',
      payload: { itemId: 'f1', kind: 'flow', sourceOrgId: 'o2', sourceOrgName: 'Other', sourceItemId: 'x', name: 'X', autoUpdate: true, active: true }
    }]);
    expect(() => c.publishToLibrary(org, { itemId: 'f1', kind: 'flow', name: 'X', description: '', docHash: H2 })).toThrow(CommandError);
  });

  it('follow an item at a version, change how it follows, and pin another, each only when it differs', () => {
    let org = start();
    const follow = { itemId: 'f1', kind: 'flow' as const, sourceOrgId: 'o2', sourceOrgName: 'Other', sourceItemId: 'x', name: 'X', autoUpdate: false, docHash: H1 };
    expect(c.setFollowing(org, 'f1', { active: false })).toEqual([]);
    expect(c.followLibraryItem(org, follow).map((s) => s.type)).toEqual(['v1.LibrarySubscribed', 'v1.LibraryPinned']);
    org = apply(org, c.followLibraryItem(org, follow));
    expect(c.followLibraryItem(org, follow)).toEqual([]);
    expect(c.setFollowing(org, 'f1', { autoUpdate: false })).toEqual([]);
    org = apply(org, c.setFollowing(org, 'f1', { active: false }));
    expect(libraryItemView(org.library, 'f1')?.subscription).toMatchObject({ active: false, autoUpdate: false });
    // Following again after stopping writes the subscription again, at the version it is pinned to.
    expect(c.followLibraryItem(org, follow).map((s) => s.type)).toEqual(['v1.LibrarySubscribed']);
    org = apply(org, c.pinLibraryVersion(org, { itemId: 'f1', kind: 'flow', docHash: H2 }));
    expect(libraryItemView(org.library, 'f1')?.current).toBe(H2);
    expect(c.pinLibraryVersion(org, { itemId: 'f1', kind: 'flow', docHash: H2 })).toEqual([]);
  });

  it('name a language its shared words are in once', () => {
    let org = start();
    expect(c.nameSharedLanguage(org, 'xyz', ' ')).toEqual([]);
    org = apply(org, c.nameSharedLanguage(org, 'xyz', ' Xyzian '));
    expect(org.sharedKeyTerms?.names?.['xyz']?.value).toBe('Xyzian');
    expect(c.nameSharedLanguage(org, 'xyz', 'Xyzian')).toEqual([]);
  });

  it('define a shared word once, keep its language, and put it away or back', () => {
    let org = start();
    org = apply(org, c.defineSharedKeyTerm(org, { termId: 's1', language: 'eng', term: ' grace ', gloss: ' favour ' }));
    expect(sharedKeyTerm(org.sharedKeyTerms, 's1')).toMatchObject({ language: 'eng', term: 'grace', gloss: 'favour' });
    expect(c.defineSharedKeyTerm(org, { termId: 's1', language: 'fra', term: 'grace', gloss: 'favour' })).toEqual([]);
    expect(c.defineSharedKeyTerm(org, { termId: 's1', language: 'fra', term: 'grâce', gloss: 'favour' })[0]!.payload).toMatchObject({ language: 'eng', term: 'grâce' });
    org = apply(org, c.archiveSharedKeyTerm(org, 's1', true));
    expect(c.archiveSharedKeyTerm(org, 's1', true)).toEqual([]);
    expect(c.archiveSharedKeyTerm(org, 's1', false)).toHaveLength(1);
  });

  it("change the organization's key-word fields: define with choices, rename, set a choice, show or hide", () => {
    let org = start();
    expect(() => c.defineOrgKeyTermField(org, { fieldId: 'f1', name: ' ', kind: 'text' })).toThrow('Name the field.');
    expect(() => c.defineOrgKeyTermField(org, { fieldId: 'status', name: 'S', kind: 'text' })).toThrow('That field id cannot be used.');
    const defined = c.defineOrgKeyTermField(org, { fieldId: 'f1', name: ' Register ', kind: 'choice', options: [{ optionId: 'o1', label: ' High ' }, { optionId: 'o2', label: ' ' }] });
    expect(defined).toEqual([
      { type: 'v1.OrgKeyTermFieldDefined', payload: { fieldId: 'f1', name: 'Register', kind: 'choice' } },
      { type: 'v1.OrgKeyTermFieldOptionSet', payload: { fieldId: 'f1', optionId: 'o1', label: 'High', removed: false } }
    ]);
    // A text field has no choices, whatever is sent.
    expect(c.defineOrgKeyTermField(org, { fieldId: 'f2', name: 'Note', kind: 'text', options: [{ optionId: 'o1', label: 'x' }] })).toHaveLength(1);
    org = apply(org, defined);
    expect(c.defineOrgKeyTermField(org, { fieldId: 'f1', name: 'Register', kind: 'choice', options: [{ optionId: 'o1', label: 'High' }] })).toEqual([]);
    expect(() => c.renameOrgKeyTermField(org, 'nope', 'X')).toThrow('That field is not here.');
    expect(() => c.renameOrgKeyTermField(org, 'f1', ' ')).toThrow('Name the field.');
    expect(c.renameOrgKeyTermField(org, 'f1', 'Register')).toEqual([]);
    org = apply(org, c.renameOrgKeyTermField(org, 'f1', 'Level'));
    expect(() => c.setOrgKeyTermFieldOption(org, { fieldId: 'nope', optionId: 'o1', label: 'x', removed: false })).toThrow('That field is not here.');
    expect(() => c.setOrgKeyTermFieldOption(org, { fieldId: 'f1', optionId: 'a b', label: 'x', removed: false })).toThrow('That choice id cannot be used.');
    expect(() => c.setOrgKeyTermFieldOption(org, { fieldId: 'f1', optionId: 'o3', label: ' ', removed: false })).toThrow('Name the choice.');
    expect(c.setOrgKeyTermFieldOption(org, { fieldId: 'f1', optionId: 'o1', label: 'High ', removed: false })).toEqual([]);
    org = apply(org, c.setOrgKeyTermFieldOption(org, { fieldId: 'f1', optionId: 'o1', label: 'High', removed: true }));
    expect(c.showOrgKeyTermField(org, 'f1', true)).toEqual([]);
    org = apply(org, c.showOrgKeyTermField(org, 'f1', false));
    expect(c.showOrgKeyTermField(org, 'f1', false)).toEqual([]);
    const field = keyTermFieldsFor(org.keyTermFields, null).find((f) => f.fieldId === 'f1')!;
    expect(field).toMatchObject({ name: 'Level', orgShown: false });
    expect(field.options).toEqual([]);
  });
});

describe('outside writes', () => {
  it('say what a review from outside, a release and an external value hold', () => {
    expect(outsideReview({
      reviewId: 'r1', takeId: 't1', kindId: 'listener', outcome: 'needs_changes', givenBy: 'Ana', comment: ' slower ',
      voiceNotes: [{ hash: 'b', durationMs: 2, format: 'm4a', atMs: 900 }, { hash: 'a', durationMs: 1, format: 'wav' }]
    })).toEqual({
      type: 'v1.ReviewRecorded',
      payload: {
        reviewId: 'r1', takeId: 't1', kindId: 'listener', outcome: 'needs_changes', via: 'link', people: 1, givenBy: 'Ana', comment: ' slower ',
        artifacts: [{ hash: 'a', durationMs: 1, format: 'wav' }, { hash: 'b', durationMs: 2, format: 'm4a', atMs: 900 }]
      }
    });
    expect(outsideReview({ reviewId: 'r', takeId: 't', kindId: 'k', outcome: 'looks_good', givenBy: 'B' }).payload).not.toHaveProperty('artifacts');
    expect(versionRelease({ takeId: 't', channel: 'App', live: true })).toEqual({ type: 'v1.VersionReleased', payload: { takeId: 't', channel: 'App', live: true } });
    expect(versionRelease({ takeId: 't', channel: 'App', live: false, url: 'https://x' }).payload.url).toBe('https://x');
    expect(externalValue('org.example/a', null)).toEqual({ type: 'v1.ExternalValueSet', payload: { key: 'org.example/a', data: null } });
  });
});
