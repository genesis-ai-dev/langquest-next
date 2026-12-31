import fs from 'node:fs';
import path from 'node:path';
import { foldOrg } from '../src/org';
import { foldLanguage as fold } from '../src/reducer';
import { emptyLanguageState } from '../src/state';
import { buildOrgFixture, shuffle } from './fixtures';
import { followerItemId, libraryItems, libraryItemView, subscriptionItemId, type LibraryItemState } from '../src/library';
import { canonicalJson, kindOfDoc, validateDoc, withDeps, type CollectionDoc, type FlowDoc, type LabelsDoc, type MaterialDoc, type TemplateDoc } from '../src/libraryDocs';
import { libraryFlowId, selectFlowSpecs, selectTemplateSpecs, studyEntriesFor, templateUnits } from '../src/libraryApply';
import { deriveFlow } from '../src/passageFlow';
import { templateLabel, unitParent, unitPlace, unitTitle, unitTitleRecording } from '../src/unitPlace';
import { languagePassages, buildIndexes } from '../src/indexes';
import { parseRef, type VersificationDoc } from '../src/versification';
import type { AnyEvent } from '../src/events';
import type { EventSpec } from '../src/commands';

const H = (c: string) => c.repeat(64);

function load(code: string): VersificationDoc {
  const raw = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../library/versifications', `${code}.json`), 'utf8'));
  return {
    format: 'versification@1', code, name: code,
    maxVerses: Object.fromEntries(Object.entries(raw.maxVerses as Record<string, string[]>).map(([b, vs]) => [b, vs.map(Number)])),
    mappedVerses: raw.mappedVerses ?? {}, excludedVerses: raw.excludedVerses ?? [], partialVerses: raw.partialVerses ?? {}
  };
}
const eng = load('eng');
const org = load('org');

describe('the library in the organization stream', () => {
  const events = buildOrgFixture();
  const canonical = foldOrg(events);

  it('folds the same in any order, and twice is once (invariants 2 and 3)', () => {
    for (let seed = 1; seed <= 100; seed++) expect(foldOrg(shuffle(events, seed))).toEqual(canonical);
    expect(foldOrg([...events, ...shuffle(events, 7)])).toEqual(canonical);
  });

  it('numbers versions by when they were published, and keeps one of a version published twice', () => {
    const health = libraryItemView(canonical.library, 'health')!;
    expect(health.versions.map((v) => [v.n, v.docHash])).toEqual([[1, H('a')], [2, H('b')], [3, H('c')]]);
    // Same clock from two devices: the lower event id stands.
    expect(health.versions[2]!.note).toBe('from dB');
    expect(health.current).toBe(H('c'));
    // Sharing off later wins; subscribable cannot outlive shared.
    expect([health.shared, health.subscribable]).toEqual([false, false]);
  });

  it('knows a copy from a subscription, and a subscription uses its pinned version', () => {
    const copy = libraryItemView(canonical.library, 'fia-copy')!;
    expect(copy.source).toBe('copy');
    expect(copy.copiedFrom?.orgId).toBe('langquest');
    const sub = libraryItemView(canonical.library, 'sub.langquest.langquest.standard')!;
    expect(sub.source).toBe('subscription');
    expect(sub.name).toBe('Standard Bible Flow');
    // Same clock: a register goes to the higher event id ('lib-d'), as every register in the reducer does.
    expect(sub.current).toBe(H('c'));
    expect(libraryItems(canonical.library, 'flow').map((i) => i.itemId)).toEqual(['sub.langquest.langquest.standard']);
  });
});

describe('documents', () => {
  it('have one canonical text whatever order their keys were written in', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe('{"a":[{"c":3,"d":2}],"b":1}');
    expect(canonicalJson({ a: undefined, b: null })).toBe('{"b":null}');
  });

  it('must list exactly the documents they refer to', () => {
    const t: TemplateDoc = {
      format: 'template@1', name: 'Ruth', description: '', structure: 'bible', levels: [{ name: 'Book' }, { name: 'Passage' }],
      bible: { versification: H('e'), books: [{ book: 'RUT', name: 'Ruth' }], divide: 'passages', passages: [{ ref: 'RUT 1:1-16' }] },
      deps: []
    };
    expect(validateDoc(t)).toMatch(/deps/);
    expect(validateDoc(withDeps(t))).toBeNull();
    expect(validateDoc({ ...withDeps(t), bible: { ...t.bible!, passages: [{ ref: 'Ruth one' }] } })).toMatch(/readable ref/);
  });

  it('carry a key-word list with each word\'s meaning, recording and verses (decision 172)', () => {
    const list: MaterialDoc = withDeps({
      format: 'material@1', kind: 'key_terms', title: 'FIA key words (English)', language: 'eng', pattern: 'FIA', source: 'fia.bible', versification: H('e'),
      terms: [{ id: 't104', term: 'prophet', gloss: 'a person who gives messages from God', match: ['prophets'], body: 'Gives [messages](#t91).', audio: { url: 'https://example.org/t104.mp3' }, links: [{ ref: 'LUK 13:31-35' }] }],
      deps: []
    });
    expect(validateDoc(list)).toBeNull();
    // A list from before words carried meanings still reads.
    expect(validateDoc({ ...list, terms: [{ id: 'k1', term: 'grace', gloss: '' }] })).toBeNull();
    expect(validateDoc({ ...list, terms: [{ id: 't1', term: 'x', gloss: 'y', links: [{ ref: 'Luke thirteen' }] }] })).toMatch(/ref/);
    expect(validateDoc({ ...list, terms: [{ id: 't1', term: 'x', gloss: 'y', audio: {} }] })).toMatch(/audio/);
    expect(validateDoc({ ...list, terms: [{ id: 't1', term: '', gloss: 'y' }] })).toMatch(/key word/);
    expect(validateDoc({ ...list, pattern: 3 })).toMatch(/pattern/);
  });

  it('carry a key word\'s pictures and videos, as the list\'s publisher put them in it (2026-12-18)', () => {
    const list: MaterialDoc = withDeps({
      format: 'material@1', kind: 'key_terms', title: 'Words with pictures', language: 'eng', source: 'UBS Images', versification: H('e'),
      terms: [{ id: 'jar', term: 'alabaster jar', gloss: 'a jar of soft white stone', links: [{ ref: 'MRK 14:3' }], media: [
        { kind: 'picture', title: 'An alabaster jar', hash: H('1'), lowHash: H('2'), format: 'jpg', credit: '© H. Zell, CC BY-SA 3.0' },
        { kind: 'picture', title: 'A map with French names', hash: H('5'), language: 'fra' },
        { kind: 'picture', title: 'By address', url: 'https://example.org/jar.jpg' },
        { kind: 'video', title: 'A film', lowHash: H('3'), poster: H('4'), seconds: 40 },
        { kind: 'video', title: 'A film by address', url: 'https://example.org/jar.mp4', poster: 'https://example.org/still.jpg' }
      ] }],
      deps: []
    });
    expect(validateDoc(list)).toBeNull();
    const word = list.terms![0]!;
    const withMedia = (media: unknown) => ({ ...list, terms: [{ ...word, media }] });
    for (const bad of [
      {}, [{ title: 'No kind', hash: H('1') }], [{ kind: 'map', title: 'M', hash: H('1') }], [{ kind: 'picture', title: '', hash: H('1') }],
      [{ kind: 'picture', title: 'No file' }], [{ kind: 'picture', title: 'P', hash: 'not a hash' }], [{ kind: 'video', title: 'V', lowHash: H('3'), poster: 'http://x/a.jpg' }],
      [{ kind: 'picture', title: 'P', hash: H('1'), credit: 3 }], [{ kind: 'picture', title: 'P', hash: H('1'), language: 'French' }]
    ]) expect(validateDoc(withMedia(bad)), JSON.stringify(bad)).toMatch(/pictures and videos/);
  });

  it('name an organization\'s own items in one language, each item once (decision 195)', () => {
    const hindi: LabelsDoc = {
      format: 'labels@1', name: 'Library names (Hindi)', description: '', language: 'hin',
      items: [{ itemId: 'langquest.bible.chapters', name: 'अध्याय के अनुसार' }, { itemId: 'langquest.flow.quick_check', name: 'त्वरित जाँच', description: 'एक साथी सुनता है।' }],
      deps: []
    };
    expect(validateDoc(hindi)).toBeNull();
    expect(kindOfDoc(hindi)).toBe('labels');
    expect(validateDoc({ ...hindi, language: '' })).toMatch(/language/);
    expect(validateDoc({ ...hindi, items: [{ itemId: 'langquest.bible.chapters', name: '' }] })).toMatch(/item id and a name/);
    expect(validateDoc({ ...hindi, items: [{ itemId: 'a/b', name: 'x' }] })).toMatch(/item id and a name/);
    expect(validateDoc({ ...hindi, items: [{ itemId: 'x', name: 'y', description: 3 }] })).toMatch(/item id and a name/);
    expect(validateDoc({ ...hindi, items: [hindi.items[0], hindi.items[0]] })).toMatch(/twice/);
    expect(validateDoc({ ...hindi, deps: ['0'.repeat(64)] })).toMatch(/deps/);
  });
});

describe('a language using library versions', () => {
  const v1: TemplateDoc = withDeps({
    format: 'template@1', name: 'Ruth stories', description: '', structure: 'bible', levels: [{ name: 'Book' }, { name: 'Story' }],
    bible: {
      versification: H('e'), books: [{ book: 'RUT', name: 'Rut' }], divide: 'passages',
      passages: [{ ref: 'RUT 1:1-16', name: 'Naomi goes home' }, { ref: 'RUT 1:17-22' }]
    },
    deps: []
  });

  it('turns a template into units named in the language, with ids from the item', () => {
    const units = templateUnits(v1, 'health', eng);
    expect(units.map((u) => [u.unitId, u.label])).toEqual([
      ['health/RUT', 'Rut'],
      ['health/RUT.1.1-16', 'Naomi goes home'],
      ['health/RUT.1.17-22', 'Rut 1:17–22']
    ]);
    const chapters = templateUnits({ ...v1, bible: { ...v1.bible!, divide: 'chapters' } }, 'x', eng);
    expect(chapters.filter((u) => u.kind === 'chapter')).toHaveLength(4);
  });

  it('hides the parts a new version drops and brings them back when a later one has them again (TPL-7)', () => {
    const apply = (state: ReturnType<typeof emptyLanguageState>, specs: EventSpec[], at: number) =>
      fold(specs.map((s, i) => ({ ...s, orgId: 'o', streamId: 'L1', actorId: 'a', deviceId: 'd', hlc: `${String(at + i).padStart(15, '0')}:000000:d` }) as AnyEvent), state);
    let state = emptyLanguageState();
    state = apply(state, selectTemplateSpecs(state, { commandId: 'c1', itemId: 'ruth', docHash: H('1'), doc: v1, versification: eng }), 10);
    const leaves = () => languagePassages(state, buildIndexes(state));
    expect(leaves()).toEqual(['ruth/RUT.1.1-16', 'ruth/RUT.1.17-22']);

    const v2: TemplateDoc = { ...v1, bible: { ...v1.bible!, passages: [{ ref: 'RUT 1:1-22', name: 'Ruth 1' }] } };
    state = apply(state, selectTemplateSpecs(state, { commandId: 'c2', itemId: 'ruth', docHash: H('2'), doc: v2, versification: eng }), 100);
    expect(leaves()).toEqual(['ruth/RUT.1.1-22']);
    // Nothing is deleted: the first version's units are still in the log.
    expect(state.units['ruth/RUT.1.1-16']).toBeDefined();

    state = apply(state, selectTemplateSpecs(state, { commandId: 'c3', itemId: 'ruth', docHash: H('1'), doc: v1, versification: eng }), 200);
    expect(leaves()).toEqual(['ruth/RUT.1.1-16', 'ruth/RUT.1.17-22']);
  });

  describe('an outline changed after a language took it (LAN-239)', () => {
    const apply = (state: ReturnType<typeof emptyLanguageState>, specs: EventSpec[], at: number) =>
      fold(specs.map((s, i) => ({ ...s, orgId: 'o', streamId: 'L1', actorId: 'a', deviceId: 'd', hlc: `${String(at + i).padStart(15, '0')}:000000:d` }) as AnyEvent), state);
    const outline = (nodes: NonNullable<TemplateDoc['outline']>): TemplateDoc =>
      ({ format: 'template@1', name: 'Stories', description: '', structure: 'outline', levels: [{ name: 'Section' }, { name: 'Lesson' }], outline: nodes, deps: [] });
    let version = 0;
    const select = (state: ReturnType<typeof emptyLanguageState>, doc: TemplateDoc) =>
      selectTemplateSpecs(state, { commandId: `c${++version}`, itemId: 'st', docHash: H(String(version % 10)), doc, versification: null });
    const use = (state: ReturnType<typeof emptyLanguageState>, doc: TemplateDoc) => apply(state, select(state, doc), version * 100);
    const passages = (state: ReturnType<typeof emptyLanguageState>) => languagePassages(state, buildIndexes(state));
    const start = outline([{ id: 'f1', title: 'Beginnings', children: [{ id: 's1', title: 'Creation' }, { id: 's2', title: 'The flood' }] }, { id: 'f2', title: 'Healing', children: [] }]);
    const [beginnings, healing] = start.outline!;

    it('reads a folder by its new name, though the event that added it keeps the first', () => {
      let state = use(emptyLanguageState(), start);
      expect(unitTitle(state, 'st/f1')).toBe('Beginnings');
      const renamed = outline([{ ...beginnings!, title: 'How it began' }, healing!]);
      const specs = select(state, renamed);
      expect(specs.slice(1).map((s) => [s.type, s.payload])).toEqual([['v1.UnitRenamed', { unitId: 'st/f1', label: 'How it began' }]]);
      state = apply(state, specs, version * 100);
      expect(unitTitle(state, 'st/f1')).toBe('How it began');
      expect(unitPlace(state, 'st/s2').bookLabel).toBe('How it began');
      // The same version again renames nothing.
      expect(select(state, renamed)).toHaveLength(1);
    });

    it('keeps an empty folder a folder, never something to record', () => {
      const state = use(emptyLanguageState(), start);
      expect(state.units['st/f2']?.kind).toBe('folder');
      expect(passages(state)).toEqual(['st/s1', 'st/s2']);
    });

    it('puts a lesson in another folder and in another order', () => {
      // Why: where a lesson sits came only from the event that added it, so one moved in the template stayed where it was in every language.
      let state = use(emptyLanguageState(), start);
      state = use(state, outline([{ ...healing!, children: [{ id: 's1', title: 'Creation' }] }, { ...beginnings!, children: [{ id: 's2', title: 'The flood' }] }]));
      expect(unitParent(state, 'st/s1')).toBe('st/f2');
      expect(unitPlace(state, 'st/s1').bookLabel).toBe('Healing');
      expect(passages(state)).toEqual(['st/s1', 'st/s2']);
      state = use(state, outline([{ ...beginnings!, children: [{ id: 's2', title: 'The flood' }, { id: 's1', title: 'Creation' }] }, healing!]));
      expect(passages(state)).toEqual(['st/s2', 'st/s1']);
      expect(unitParent(state, 'st/s1')).toBe('st/f1');
    });

    it('moves nothing when a lesson is only added at the end of its folder or taken out', () => {
      // Why: a template of hundreds of lessons would otherwise write hundreds of events for each one added.
      const state = use(emptyLanguageState(), outline([beginnings!]));
      const added = select(state, outline([{ ...beginnings!, children: [...beginnings!.children!, { id: 's3', title: 'The tower' }] }]));
      expect(added.slice(1).map((s) => s.type)).toEqual(['v1.UnitAdded']);
      const taken = select(state, outline([{ ...beginnings!, children: [beginnings!.children![1]!] }]));
      expect(taken.slice(1).map((s) => [s.type, s.payload])).toEqual([['v1.UnitHidden', { unitId: 'st/s1', hidden: true }]]);
    });

    it("keeps the team's own title, typed or said, when the template names the lesson another way (LAN-48)", () => {
      let state = use(emptyLanguageState(), start);
      const title = (text: string): EventSpec => ({ id: `t${text}`, type: 'v1.UnitTitleSet', payload: { unitId: 'st/s1', title: text } });
      const said = (blobHash: string, durationMs: number): EventSpec => ({ id: `r${durationMs}`, type: 'v1.UnitTitleRecordingSet', payload: { unitId: 'st/s1', blobHash, durationMs } });
      state = apply(state, [title('Mwanzo'), said(H('a'), 2100)], 5000);
      state = use(state, outline([{ ...beginnings!, children: [{ id: 's1', title: 'God makes the world' }, { id: 's2', title: 'The flood' }] }, healing!]));
      expect([unitTitle(state, 'st/s1'), templateLabel(state, 'st/s1')]).toEqual(['Mwanzo', 'God makes the world']);
      expect(unitTitleRecording(state, 'st/s1')).toMatchObject({ blobHash: H('a'), durationMs: 2100 });
      // Taken off, the template's shows again and nothing plays.
      state = apply(state, [title(''), said('', 0)], 9000);
      expect(unitTitle(state, 'st/s1')).toBe('God makes the world');
      expect(unitTitleRecording(state, 'st/s1')).toBeNull();
    });
  });

  it('places a library unit on the Map by its id, with the book named in the language', () => {
    const state = emptyLanguageState();
    state.units['ruth/RUT'] = { parentUnitId: null, kind: 'book', label: 'Rut', order: 'b', hlc: '1' };
    state.units['ruth/RUT.1.17-2.3'] = { parentUnitId: 'ruth/RUT', kind: 'passage', label: 'Rut 1:17–2:3', order: 'p', hlc: '1' };
    const place = unitPlace(state, 'ruth/RUT.1.17-2.3');
    expect([place.bookId, place.bookLabel, place.chapters, place.testament]).toEqual(['rut', 'Rut', [1, 2], 'ot']);
    expect(unitPlace(state, 'ruth/RUT').chapters).toEqual([1, 2, 3, 4]);
  });

  it('applies a flow version with its own kinds and names it', () => {
    const flow: FlowDoc = {
      format: 'flow@1', name: 'Elders first', description: '', deps: [],
      kinds: [{ id: 'elder', name: 'Elder Review', description: '', usualReviewer: 'Elders' }, { id: 'final', name: 'Final Approval', description: '', usualReviewer: '' }],
      steps: [{ stepId: 's1', kindIds: ['elder'] }, { stepId: 's2', kindIds: ['final'], checkpoint: true }]
    };
    expect(validateDoc(flow)).toBeNull();
    // A flow may say the language its words are in (decision 84), as a code.
    expect(validateDoc({ ...flow, language: 'fra' })).toBeNull();
    expect(validateDoc({ ...flow, language: 3 })).toMatch(/language/);
    const specs = selectFlowSpecs(emptyLanguageState(), { commandId: 'f', itemId: 'elders', docHash: H('9'), doc: flow });
    const state = fold(specs.map((s, i) => ({ ...s, orgId: 'o', streamId: 'L1', actorId: 'a', deviceId: 'd', hlc: `${String(i + 1).padStart(15, '0')}:000000:d` }) as AnyEvent));
    const f = deriveFlow(state);
    expect(f.name).toBe('Elders first');
    expect(f.itemId).toBe('elders');
    expect(f.flowId).toBe(libraryFlowId('elders', H('9')));
    expect(f.steps.map((s) => [s.kindIds, s.checkpoint])).toEqual([[['elder'], false], [['final'], true]]);
    expect(state.reviewKinds['elder']?.value.name).toBe('Elder Review');
  });

  it('finds study material for a passage numbered in another versification', () => {
    // Why: FIA's guides are numbered in English; a team following the
    // Hebrew numbering must still get the Joel guide on its Joel passage.
    const collection: CollectionDoc = {
      format: 'collection@1', title: 'FIA', description: '', versification: H('e'), deps: [],
      entries: [
        { ref: 'JOL 2:28-32', title: 'The Spirit poured out', doc: H('1') },
        { ref: 'JOL 2:1-11', title: 'The day of the Lord', doc: H('2') }
      ]
    };
    const hebrewPassage = { range: parseRef('JOL 3:1-5')!, versification: org };
    expect(studyEntriesFor(hebrewPassage, { doc: collection, versification: eng }).map((e) => e.entry.title)).toEqual(['The Spirit poured out']);
  });
});

describe('the item that follows another organization\'s item', () => {
  const following = (sourceOrgId: string, sourceItemId: string) => ({
    subscription: { value: { sourceOrgId, sourceOrgName: sourceOrgId, sourceItemId, name: 'Guides', autoUpdate: true, active: true }, hlc: '1', eventId: 'e' }
  }) as unknown as LibraryItemState;

  it('is the one whose subscription names it, even when made for an item that moved there (decisions.md 175)', () => {
    const library = { 'sub.langquest.fia-eng': following('word-collective', 'fia.eng') };
    expect(followerItemId(library, 'word-collective', 'fia.eng')).toBe('sub.langquest.fia-eng');
  });

  it('is the id a new subscription gets when nothing follows it', () => {
    expect(followerItemId({}, 'word-collective', 'fia.eng')).toBe(subscriptionItemId('word-collective', 'fia.eng'));
    expect(followerItemId({ x: following('other', 'fia.eng') }, 'word-collective', 'fia.eng')).toBe('sub.word-collective.fia.eng');
  });
});
