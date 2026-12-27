import { describe, expect, it } from 'vitest';
import { addedToast, backTarget, draftPlan, pageOf, startingSpecs, uniqueKinds } from '../src/org/newLanguageModel';
import { commands, DEFAULT_KINDS, emptyLanguageState, type LibraryDoc } from '@langquest-next/core';
import type { SharedItem } from '../src/library/model';
import type { GuideSet } from '../src/reference/guideSets';
import { fiaRank, newLanguageOffers, webRank, sharedKey } from '../src/org/newLanguageOffersModel';
import { grantableRoles, membersByLanguage, mayInviteAt, mayInviteAtAll } from '../src/org/permissionsModel';
import { memberEntries } from '../src/org/orgAdmin';
import { ORG } from './sessions';
import type { LanguageDraft } from '../src/checks/languageDraftModel';

const say = (key: string, params: Record<string, string | number>) => `${key}:${JSON.stringify(params)}`;
const draft = (from: string, specs: number, given: number) => ({ from, specs: new Array(specs).fill({}), given }) as unknown as LanguageDraft;

describe('new language wizard rules', () => {
  it('keeps a kind once, the first', () => {
    expect(uniqueKinds([{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'a', n: 3 }])).toEqual([{ id: 'a', n: 1 }, { id: 'b', n: 2 }]);
  });
  it('opens the draft made from this flow, asks before dropping edits, else starts fresh', () => {
    expect(draftPlan(draft('x', 5, 2), 'x', false)).toBe('open');
    expect(draftPlan(draft('y', 5, 2), 'x', false)).toBe('ask');
    expect(draftPlan(draft('y', 5, 2), 'x', true)).toBe('fresh');
    expect(draftPlan(draft('y', 2, 2), 'x', false)).toBe('fresh');
    expect(draftPlan(null, 'x', false)).toBe('fresh');
  });
  it('starts a choosing draft from no steps, and a flow from its kinds once each', () => {
    const fresh = commands(emptyLanguageState());
    expect(startingSpecs({ commandId: 'c', flow: null })).toEqual(fresh.saveFlowSteps({ commandId: 'c', steps: [] }));
    const steps = [{ kindIds: ['peer'] }, { kindIds: ['final'] }];
    expect(startingSpecs({ commandId: 'c', flow: { name: 'Quick', kinds: [...DEFAULT_KINDS, DEFAULT_KINDS[0]!], steps } }))
      .toEqual(fresh.copyFlow({ commandId: 'c', name: 'Quick', kinds: DEFAULT_KINDS, steps }));
  });
  it('goes back one page of a step first, then a step', () => {
    const at = { languagePage: 'team', flowPage: 'pick' } as const;
    expect(backTarget(1, at)).toEqual({ languagePage: 'name' });
    expect(backTarget(2, at)).toEqual({ step: 1 });
    expect(backTarget(4, { ...at, flowPage: 'checks' })).toEqual({ flowPage: 'pick' });
    expect(backTarget(3, at)).toEqual({ step: 2 });
  });
  it('names every page apart, so each opens at its top', () => {
    const at = { languagePage: 'name', flowPage: 'pick' } as const;
    const pages = [
      pageOf(0, at, 'what', false),
      pageOf(1, at, 'what', false),
      pageOf(1, { ...at, languagePage: 'team' }, 'what', false),
      ...(['what', 'why', 'how', 'numbered', 'ways'] as const).map((q) => pageOf(2, at, q, false)),
      pageOf(3, at, 'ways', false),
      pageOf(4, at, 'ways', false),
      pageOf(4, { ...at, flowPage: 'checks' }, 'ways', false),
      pageOf(4, { ...at, flowPage: 'checks' }, 'ways', true)
    ];
    expect(new Set(pages).size).toBe(pages.length);
    // Divide into sections, then Reference material: a new page, which once opened as far down as the last was scrolled.
    expect(pageOf(2, at, 'ways', false)).not.toBe(pageOf(3, at, 'ways', false));
    // What only changes another step's page does not move this one.
    expect(pageOf(3, at, 'ways', false)).toBe(pageOf(3, { ...at, languagePage: 'team', flowPage: 'checks' }, 'what', false));
  });
  it('words the toast by how many and what was not offered', () => {
    const base = { count: 2, first: 'Dinka', org: 'O', cluster: 'C' };
    expect(addedToast({ ...base, many: false, notOffered: [] }, say)).toContain('org.newLanguage.added:');
    expect(addedToast({ ...base, many: false, notOffered: ['A', 'B'] }, say)).toContain('org.newLanguage.addedNotOffered');
    expect(addedToast({ ...base, many: true, notOffered: [] }, say)).toContain('clusters.newLanguage.added:');
    expect(addedToast({ ...base, many: true, notOffered: ['A'] }, say)).toContain('clusters.newLanguage.addedNotOffered');
  });
});

describe('offer ranking', () => {
  it('ranks FIA first, examples last, and the World English Bible first', () => {
    expect(['Examples', 'Other', 'FIA guides'].sort((a, b) => fiaRank(a) - fiaRank(b))).toEqual(['FIA guides', 'Other', 'Examples']);
    expect(webRank('World English Bible')).toBeLessThan(webRank('Berean'));
    expect(webRank('World English Bible')).toBeLessThan(webRank('World English Bible Updated'));
    expect(webRank('World English Bible Updated')).toBeLessThan(webRank('Berean'));
    expect(sharedKey({ org_id: 'o', item_id: 'i' })).toBe('o/i');
  });
});

const doc = (format: string, name: string, language: string, extra: object = {}) => ({ format, name, language, ...(format === 'source@1' ? { provider: { kind: 'library' } } : {}), ...extra }) as unknown as LibraryDoc;
const shared = (item_id: string, name: string, org_name: string) => ({ org_id: 'langquest', item_id, name, org_name, latest_hash: `s-${item_id}` }) as unknown as SharedItem;

describe('newLanguageOffers', () => {
  it('suggests only the official pictures, words and reading, leaving speech optional', () => {
    const pictures = 'open-media.pictures.eng';
    const words = 'open-media.words.eng';
    const read = 'open-media.read.eng';
    const speech = 'open-media.speech.eng';
    const topics = 'open-media.topics.eng';
    const docs: Record<string, LibraryDoc> = {
      ['s-' + pictures]: doc('helps@1', 'Images', 'eng', { kind: 'pictures' }),
      ['s-' + words]: doc('material@1', 'Words', 'eng', { kind: 'key_terms' }),
      ['s-' + read]: doc('helps@1', 'Read', 'eng', { kind: 'notes' }),
      ['s-' + speech]: doc('helps@1', 'Listen', 'eng', { kind: 'notes' }),
      ['s-' + topics]: doc('dictionary@1', 'Topics', 'eng', { kind: 'articles' })
    };
    const material = {
      own: [], sets: [], doc: (h: string) => docs[h] ?? null, readsAll: ['fra', 'eng'],
      others: [pictures, words, read, speech, topics].map(id => shared(id, id, 'LangQuest'))
    };
    const offers = newLanguageOffers(material);
    expect(offers.items).toHaveLength(5);
    expect(offers.suggested).toEqual(new Set([pictures, words, read].map(id => 'langquest/' + id)));
    expect(newLanguageOffers({ ...material, readsAll: ['fra'] }).items).toEqual([]);
    expect(newLanguageOffers({ ...material, others: material.others.map(s => ({ ...s, org_id: 'copy' })) }).suggested.size).toBe(0);
    const own = [true, false].map(active => ({
      name: pictures, itemId: String(active), current: 's-' + pictures,
      subscription: { sourceOrgId: 'langquest', sourceItemId: pictures, active }
    }));
    expect(newLanguageOffers({ ...material, others: [], own }).suggested).toEqual(new Set(['true']));
  });
  const docs: Record<string, LibraryDoc> = {
    h1: doc('source@1', 'Berean', 'eng'), h2: doc('source@1', 'World English Bible', 'eng'), h3: doc('material@1', 'Notes', 'eng', { kind: 'note' }),
    h4: doc('study@1', 'FIA study guides (English)', 'eng'),
    's-web': doc('source@1', 'World English Bible', 'eng'), 's-guide': doc('study@1', 'Other guides', 'eng'), 's-fra': doc('source@1', 'Louis Segond', 'fra')
  };
  const own = [
    { itemId: 'bsb', name: 'Berean', current: 'h1' }, { itemId: 'web', name: 'World English Bible', current: 'h2' },
    { itemId: 'note', name: 'Notes', current: 'h3' }, { itemId: 'fiaOwn', name: 'FIA study guides (English)', current: 'h4' }
  ];
  const others = [shared('web', 'World English Bible', 'LangQuest'), shared('guide', 'Other guides', 'LangQuest'), shared('fra', 'Louis Segond', 'LangQuest')];
  const member = (itemId: string | null, name: string) => ({ itemId, shared: null, name, language: 'eng', passages: 10 });
  const sets: GuideSet[] = [
    { key: 'ex', pattern: 'ex', name: 'Example guides', members: [member(null, 'Example guides (English)')] },
    { key: 'fia', pattern: 'fia', name: 'FIA study guides', members: [member('fiaOwn', 'FIA study guides (English)')] }
  ];
  const result = newLanguageOffers({ own, others, doc: (h) => docs[h] ?? null, sets, readsAll: ['eng'] });

  it('lists Bibles (own before shared), then guide sets (FIA first), then the rest', () => {
    expect(result.items.map((x) => x.key)).toEqual(['bsb', 'web', 'langquest/web', 'set:fia', 'set:ex', 'note', 'langquest/guide']);
  });
  it('leaves a set member out of the single rows, and other languages out', () => {
    const keys = result.items.map((x) => x.key);
    expect(keys).not.toContain('fiaOwn');
    expect(keys).not.toContain('langquest/fra');
  });
  it('ticks the own World English Bible and FIA\'s set', () => {
    expect([...result.suggested].sort()).toEqual(['set:fia', 'web']);
  });
  it('falls back to the shared Bible when the organization has none, and to the first guide', () => {
    const r = newLanguageOffers({ own: [], others, doc: (h) => docs[h] ?? null, sets: [], readsAll: ['eng'] });
    expect([...r.suggested].sort()).toEqual(['langquest/guide', 'langquest/web']);
  });
  it('ticks LangQuest’s own shared Bible before one from Bible Aquifer, and a whole Bible before a few books', () => {
    const src = (books: number) => doc('source@1', 'x', 'hin', { books: Array.from({ length: books }, (_, i) => ({ book: `B${i}`, doc: 'h' })) });
    const hinDocs: Record<string, LibraryDoc> = { 's-aquifer-bible.hin.gatewayliteraltexthindi': src(29), 's-aquifer-bible.hin.indianrevisedversion': src(66), 's-langquest.source.hinohc': src(66) };
    const hindi = [shared('aquifer-bible.hin.gatewayliteraltexthindi', 'Gateway Literal Text (Hindi)', 'LangQuest'), shared('aquifer-bible.hin.indianrevisedversion', 'Indian Revised Version', 'LangQuest'), shared('langquest.source.hinohc', 'Hindi Contemporary Version', 'LangQuest')];
    const tick = (others: SharedItem[]) => [...newLanguageOffers({ own: [], others, doc: (h) => hinDocs[h] ?? null, sets: [], readsAll: ['hin'] }).suggested];
    expect(tick(hindi)).toEqual(['langquest/langquest.source.hinohc']);
    expect(tick(hindi.slice(0, 2))).toEqual(['langquest/aquifer-bible.hin.indianrevisedversion']);
    const english = [shared('aquifer-bible.eng.worldenglishbibleupdated', 'World English Bible Updated', 'LangQuest'), shared('web', 'World English Bible', 'LangQuest')];
    expect([...newLanguageOffers({ own: [], others: english, doc: (h) => docs[h] ?? doc('source@1', 'x', 'eng', { books: [] }), sets: [], readsAll: ['eng'] }).suggested]).toEqual(['langquest/web']);
  });
  it('offers material in any of the languages the team reads', () => {
    const r = newLanguageOffers({ own: [], others, doc: (h) => docs[h] ?? null, sets: [], readsAll: ['eng', 'fra'] });
    expect(r.items.map((x) => x.key)).toContain('langquest/fra');
  });
  it("lists Bible Brain's Bibles after the library's, once each, none ticked, leaving out ones the library has (LAN-194)", () => {
    const brain = (bibleId: string, name: string) => ({ bibleId, name, abbreviation: bibleId, language: 'eng', languageName: 'English', text: { NT: `${bibleId}N_ET` }, audio: {} }) as never;
    const linked = { ...docs, h1: doc('source@1', 'Berean', 'eng', { provider: { kind: 'biblebrain', bibleId: 'ENGBSB' } }) };
    const r = newLanguageOffers({ own, others, doc: (h) => linked[h] ?? null, sets, readsAll: ['eng'],
      bibleBrain: [brain('ENGBSB', 'Berean Standard Bible'), brain('ENGNIV', 'New International Version'), brain('ENGNIV', 'New International Version')] });
    const keys = r.items.map((x) => x.key);
    expect(keys.slice(0, 4)).toEqual(['bsb', 'web', 'langquest/web', 'biblebrain:ENGNIV']);
    expect(r.items.find((x) => x.key === 'biblebrain:ENGNIV')).toMatchObject({ kind: 'source', itemId: null, shared: null, bibleBrain: { bibleId: 'ENGNIV' } });
    expect([...r.suggested].sort()).toEqual(['set:fia', 'web']);
  });
  it("says what each Bible Brain Bible holds, so an admin does not choose a New Testament Bible for Exodus (LAN-381)", () => {
    const swahili = (bibleId: string, name: string, audio: object) => ({ bibleId, name, abbreviation: bibleId.slice(3), language: 'swh', languageName: 'Kiswahili', text: {}, audio }) as never;
    const r = newLanguageOffers({ own: [], others: [], doc: () => null, sets: [], readsAll: ['eng', 'swa'],
      bibleBrain: [swahili('SWHBTK', 'Bible Society of Tanzania and Bible Society of Kenya', { OT: 'SWHBTKO1DA' }), swahili('SWHSUV', 'Biblia Habari Njema (Interconfessional)', { NT: 'SWAHNVN2DA' })] });
    expect(r.items.find((x) => x.key === 'biblebrain:SWHBTK')?.sub).toMatch(/Audio only · Old Testament only$/);
    expect(r.items.find((x) => x.key === 'biblebrain:SWHSUV')?.sub).toMatch(/Audio only · New Testament only$/);
  });
});

describe('permission rules', () => {
  const sc = { level: 'org' } as const;
  it('needs the privilege held at the scope', () => {
    expect(mayInviteAt(true, ORG, 'coordinator', sc)).toBe(true);
    expect(mayInviteAt(false, ORG, 'coordinator', sc)).toBe(false);
    expect(mayInviteAt(true, ORG, 'translator', sc)).toBe(false);
    expect(mayInviteAt(true, ORG, 'akol', { level: 'language', languageId: 'din' })).toBe(false);
    expect(mayInviteAt(true, null, 'owner', sc)).toBe(false);
  });
  it('needs it at every scope', () => {
    const din = { level: 'language', languageId: 'din' } as const;
    expect(mayInviteAtAll(true, ORG, 'owner', [sc, din])).toBe(true);
    expect(mayInviteAtAll(true, ORG, 'akol', [sc, din])).toBe(false);
    expect(mayInviteAtAll(false, ORG, 'owner', [sc])).toBe(false);
  });
  it('offers only roles the person could grant, and the one held now', () => {
    const ids = (keep?: string) => grantableRoles(ORG, 'coordinator', sc, keep).map((r) => r.id);
    expect(ids()).toContain('viewer');
    expect(ids()).not.toContain('org_admin');
    expect(ids('org_admin')).toContain('org_admin');
    expect(grantableRoles(ORG, 'owner', sc).map((r) => r.id)).toContain('org_admin');
    expect(grantableRoles(ORG, 'owner', null).length).toBe(0);
    expect(grantableRoles(ORG, 'owner', null, 'viewer').map((r) => r.id)).toEqual(['viewer']);
  });
  it('groups language members by language', () => {
    const { groups, count } = membersByLanguage(memberEntries(ORG));
    expect([...groups.keys()]).toEqual(['din']);
    expect(groups.get('din')!.map((e) => e.profileId)).toEqual(['akol']);
    expect(count).toBe(1);
    expect(membersByLanguage([]).count).toBe(0);
  });
});
