import type { AnyEvent, EventPayloads, EventType } from '../src/events';
import { HlcClock } from '../src/hlc';
import type { DocHead, LibraryDoc } from '../src/libraryDocs';
import { docHeadOf, mediaFileOf } from '../src/libraryDocs';
import { docsChoiceLeavesOut, docsThisLanguageNames, docsThisLanguageSetsUp, labelKeysOf, libraryFilesOf, olderVersionsOf, libraryLinkFormat, libraryLinksOf, nearbyDocHeadOf, docsThisLanguageUses, guidesThisLanguageOffers, mayGoInStartingCopy, SHARED_DOCS_MAX, STARTING_COPY_FORMATS } from '../src/libraryInUse';
import { foldOrg } from '../src/org';
import { emptyLanguageState, type LanguageState } from '../src/state';

/**
 * The library documents a starting copy may carry (docs/nearby-sync-plan.md 5.12, "Documents a
 * language uses"; Carl's answers 6 and 19). Why these tests: a chain holder must not be able to
 * read another language's template or a publisher's document through a starting copy, and a
 * format added later must stay out until someone decides it may go.
 */

const h = (c: string) => c.repeat(64).slice(0, 64);
/** A guide collection only the wider library offers, and a step guide it names. */
const offeredGuides = 'cb'.repeat(32);
const offeredStudy = 'dc'.repeat(32);
const reg = <V>(value: V) => ({ value, hlc: '001800000000000:000000:dA', eventId: 'e' });

function org(extra: (emit: <T extends EventType>(type: T, payload: EventPayloads[T]) => void) => void) {
  const events: AnyEvent[] = [];
  let wall = 1_800_000_000_000;
  let seq = 0;
  const clock = new HlcClock('dA', () => wall);
  const emit = <T extends EventType>(type: T, payload: EventPayloads[T]) => {
    wall += 1000;
    seq += 1;
    events.push({ id: `o${seq}`, type, orgId: 'org1', streamId: '_org', actorId: 'admin', deviceId: 'dA', hlc: clock.next(), payload, serverSeq: seq } as AnyEvent);
  };
  extra(emit);
  return foldOrg(events);
}

/** An item and its versions. */
const item = (emit: Parameters<Parameters<typeof org>[0]>[0], itemId: string, kind: 'template' | 'flow' | 'material' | 'names' | 'versification' | 'labels', ...versions: string[]) => {
  emit('v1.LibraryItemDefined', { itemId, kind, name: itemId, description: '' });
  for (const docHash of versions) emit('v1.LibraryVersionPublished', { itemId, kind, docHash });
};

const library = org((emit) => {
  item(emit, 'tpl', 'template', h('1'), h('2'));
  item(emit, 'flow', 'flow', h('3'));
  item(emit, 'names', 'names', h('4'));
  item(emit, 'own-notes', 'material', h('5'));
  item(emit, 'hidden-notes', 'material', h('6'));
  item(emit, 'linked-notes', 'material', h('7'));
  item(emit, 'help-notes', 'material', h('8'));
  item(emit, 'archived-rec', 'material', h('9'));
  item(emit, 'archived-help', 'material', h('a'));
  item(emit, 'unused', 'material', h('b'));
  item(emit, 'other-tpl', 'template', h('c'));
  item(emit, 'fia-guides', 'material', offeredGuides);
  emit('v1.LibraryItemArchived', { itemId: 'archived-rec', kind: 'material', archived: true });
  emit('v1.LibraryItemArchived', { itemId: 'archived-help', kind: 'material', archived: true });
  // A material copied from a publisher, and one followed: their source is not this organization.
  emit('v1.LibraryItemDefined', { itemId: 'fia-copy', kind: 'material', name: 'FIA', description: '', copiedFrom: { orgId: 'pub', orgName: 'Publisher', itemId: 'fia', docHash: h('d') } });
  emit('v1.LibraryVersionPublished', { itemId: 'fia-copy', kind: 'material', docHash: h('d') });
  emit('v1.LibrarySubscribed', { itemId: 'sub.pub.words', kind: 'material', sourceOrgId: 'pub', sourceOrgName: 'Publisher', sourceItemId: 'words', name: 'Words', autoUpdate: true, active: true });
  emit('v1.LibraryPinned', { itemId: 'sub.pub.words', kind: 'material', docHash: h('e') });
  emit('v1.ReferenceRecommended', { itemId: 'own-notes', recommended: true });
  emit('v1.ReferenceRecommended', { itemId: 'hidden-notes', recommended: true });
  emit('v1.ReferenceRecommended', { itemId: 'archived-rec', recommended: true });
  emit('v1.ReferenceRecommended', { itemId: 'fia-copy', recommended: true });
  emit('v1.ReferenceRecommended', { itemId: 'sub.pub.words', recommended: true });
  emit('v1.ReferenceRecommended', { itemId: '__proto__', recommended: true });
});

function language(): LanguageState {
  const s = emptyLanguageState();
  s.template = reg({ itemId: 'tpl', docHash: h('2'), unitPrefix: 'tpl@2' });
  s.templateHistory = { [h('1')]: { unitPrefix: 'tpl@1', hlc: '001800000000000:000000:dA', eventId: 'e1' }, [h('2')]: { unitPrefix: 'tpl@2', hlc: '001800000000000:000000:dA', eventId: 'e2' } };
  s.flow = reg({ flowId: 'f', itemId: 'flow', docHash: h('3') });
  s.bookNamesFrom = reg({ itemId: 'names', docHash: h('4'), language: 'din', names: {} });
  s.languageReferences = { 'hidden-notes': reg('hidden' as const) };
  s.passageLinks = { u1: { 'linked-notes': reg(true), unused: reg(false) } };
  s.checkHelps = { peer: { 'item:help-notes': reg(true), 'item:archived-help': reg(true), 'material:m1': reg(true), 'item:unused': reg(false) } };
  return s;
}

const versification = h('f');
const docs = new Map<string, LibraryDoc>([
  [h('1'), { format: 'template@1', bible: { versification } } as unknown as LibraryDoc],
  [h('2'), { format: 'template@2', bible: { versification } } as unknown as LibraryDoc],
  [h('3'), { format: 'flow@1' } as unknown as LibraryDoc],
  [h('4'), { format: 'names@1' } as unknown as LibraryDoc],
  [h('5'), { format: 'material@1', kind: 'document', title: 'Notes', deps: [] } as unknown as LibraryDoc],
  [h('7'), { format: 'material@1', kind: 'document', title: 'Linked', versification, deps: [versification] } as unknown as LibraryDoc],
  [h('8'), { format: 'material@1', kind: 'key_terms', title: 'FIA words', source: 'fia.bible', pattern: 'FIA', deps: [] } as unknown as LibraryDoc],
  [h('a'), { format: 'material@1', kind: 'document', title: 'Archived help', deps: [] } as unknown as LibraryDoc],
  [versification, { format: 'versification@1' } as unknown as LibraryDoc],
  // In the library, chosen by nobody: a note, which the app shows only where chosen, and a guide collection, which it offers.
  [h('b'), { format: 'material@1', kind: 'document', title: 'Unused', deps: [] } as unknown as LibraryDoc],
  [offeredGuides, { format: 'collection@1', entries: [{ ref: 'MRK 1:1-8', doc: offeredStudy }] } as unknown as LibraryDoc]
]);
const get = (hash: string) => { const doc = docs.get(hash); return doc ? docHeadOf(doc) : null; };

describe('docsThisLanguageNames', () => {
  // Carl, 2026-11-24: a phone that joined offline does what its inviter's does, so a publisher's material the language
  // chose (FIA's, copied or followed) is in, as the organization's own is.
  it('names the template and every one used, the flow, the book names, and the recommended, linked and helping items, own, copied or followed', () => {
    expect(docsThisLanguageNames(library, language())).toEqual([h('1'), h('2'), h('3'), h('4'), h('5'), h('7'), h('8'), h('a'), h('d'), h('e')].sort());
  });

  it('leaves out an item the language hid, an archived recommendation, the rest of the library and another language\'s template', () => {
    const names = docsThisLanguageNames(library, language());
    for (const left of [h('6'), h('9'), h('b'), h('c')]) expect(names).not.toContain(left);
  });

  it('keeps an archived help, as the check\'s help rows do', () => {
    expect(docsThisLanguageNames(library, language())).toContain(h('a'));
  });

  it('names only what the organization recommends for a language that chose nothing, and only hashes', () => {
    // The organization recommends both notes; only the language that hid one leaves it out.
    expect(docsThisLanguageNames(library, emptyLanguageState())).toEqual([h('5'), h('6'), h('d'), h('e')]);
    const s = emptyLanguageState();
    s.flow = reg({ flowId: 'custom' });
    s.template = reg({ itemId: 'x', docHash: 'not-a-hash', unitPrefix: 'x' });
    expect(docsThisLanguageNames(org(() => undefined), s)).toEqual([]);
  });
});

describe('docsThisLanguageUses', () => {
  it('walks to what those refer to, a template\'s numbering among them, and FIA\'s key words, which say source and pattern, with them', () => {
    const uses = docsThisLanguageUses(library, language(), get);
    expect(uses).toContain(versification);
    expect(uses).toContain(h('8'));
    // Copied and followed materials the test holds no document for stay on the list, so a newcomer knows to ask;
    // so does the step guide the offered collection names.
    // What the language names comes first, then the offered guides: a phone that takes only some this time takes those first.
    expect(uses).toEqual([...[h('1'), h('2'), h('3'), h('4'), h('5'), h('7'), h('8'), h('a'), h('d'), h('e'), versification].sort(), ...[offeredGuides, offeredStudy].sort()]);
  });

  it('keeps a hash it cannot read on the list, with nothing to walk, so a newcomer knows to ask', () => {
    expect(docsThisLanguageUses(library, language(), () => null)).toEqual([...docsThisLanguageNames(library, language()), ...guidesThisLanguageOffers(library, language())]);
  });

  // Carl, 2026-11-24: a phone that joined offline shows the guides its inviter's shows, and the app offers guides from
  // the whole library (apps/mobile/src/reference/offered.ts), not only from what the language chose.
  it('takes a guide the wider library offers, never another kind from it, nor one the language hid or that is archived', () => {
    const offers = guidesThisLanguageOffers(library, language());
    expect(offers).toEqual([h('b'), offeredGuides].sort());
    const uses = docsThisLanguageUses(library, language(), get);
    expect(uses).toContain(offeredGuides);
    expect(uses).not.toContain(h('b'));
    for (const left of [h('6'), h('9'), h('c')]) expect(offers).not.toContain(left);
    // A language that hides the guides' item leaves them out.
    const s = language();
    s.languageReferences = { ...s.languageReferences, 'fia-guides': reg('hidden' as const) };
    expect(docsThisLanguageUses(library, s, get)).not.toContain(offeredGuides);
  });

  // The 2026-11-24 review (item 9): other organizations' shared Bibles the team reads travel too, after what it chose and before the guides.
  it('takes the shared Bibles the app lists, and their books, after what the language chose and before the offered guides; never under a cover', () => {
    const bible = h('51');
    const book = h('52');
    const notBible = h('53');
    const heads = new Map<string, DocHead>([
      [bible, { format: 'source@1', refs: [book] }], [book, { format: 'sourceBook@1', refs: [] }], [notBible, { format: 'study@2', refs: [] }]
    ]);
    const read = (x: string) => heads.get(x) ?? get(x);
    const uses = docsThisLanguageUses(library, language(), read, { shared: [notBible, bible, 'not a hash'] });
    const named = docsThisLanguageUses(library, language(), read, { offered: false });
    expect(uses.slice(0, named.length)).toEqual(named);
    expect(uses.slice(named.length, named.length + 2)).toEqual([bible, book].sort());
    expect(uses).not.toContain(notBible);
    expect(docsThisLanguageUses(library, language(), read, { shared: [bible], offered: false })).toEqual(named);
    // One not held here stays on the list, so a teammate is asked for it.
    expect(docsThisLanguageUses(library, language(), get, { shared: [h('54')] })).toContain(h('54'));
  });

  // The security review of 2026-11-24: a teammate's rows name the roots, so what lies below them is bounded too.
  it('below a shared Bible follows only its books, numbering and timings, and puts no more than SHARED_DOCS_MAX on the list', () => {
    const bible = h('71');
    const guide = h('72');
    const book = h('73');
    const heads = new Map<string, DocHead>([
      [bible, { format: 'source@1', refs: [book, guide] }], [book, { format: 'sourceBook@1', refs: [] }], [guide, { format: 'study@2', refs: [] }]
    ]);
    const read = (x: string) => heads.get(x) ?? get(x);
    const uses = docsThisLanguageUses(library, language(), read, { shared: [bible] });
    expect(uses).toEqual(expect.arrayContaining([bible, book]));
    expect(uses).not.toContain(guide);
    // A source naming thousands of books puts at most SHARED_DOCS_MAX on the list.
    const many = Array.from({ length: SHARED_DOCS_MAX + 500 }, (_, i) => i.toString(16).padStart(64, '0'));
    const huge = h('74');
    const big = new Map<string, DocHead>([[huge, { format: 'source@1', refs: many }]]);
    const named = docsThisLanguageUses(library, language(), get, { offered: false });
    const withHuge = docsThisLanguageUses(library, language(), (x) => big.get(x) ?? get(x), { shared: [huge], offered: false });
    expect(withHuge).toEqual(named);
    const listed = docsThisLanguageUses(library, language(), (x) => big.get(x) ?? get(x), { shared: [huge] });
    expect(listed.length - docsThisLanguageUses(library, language(), get).length).toBeLessThanOrEqual(SHARED_DOCS_MAX);
  });

  // Review P13: the app leaves a guide set's other languages out once a language chose one (`chosenOnly`); so does the walk.
  it('leaves out the other languages of a guide set the language chose, from that publisher only', () => {
    const french = h('61');
    const english = h('62');
    const elsewhere = h('63');
    const sets = org((emit) => {
      for (const [itemId, docHash, orgId] of [['fia-fra', french, 'fia'], ['fia-eng', english, 'fia'], ['other-eng', elsewhere, 'other']] as const) {
        emit('v1.LibraryItemDefined', { itemId, kind: 'material', name: itemId, description: '', copiedFrom: { orgId, orgName: orgId, itemId, docHash } });
        emit('v1.LibraryVersionPublished', { itemId, kind: 'material', docHash });
      }
      emit('v1.ReferenceRecommended', { itemId: 'fia-fra', recommended: true });
    });
    const collection = (language: string, title: string) => ({ format: 'collection@1', title, language, pattern: 'FIA', entries: [] }) as unknown as LibraryDoc;
    const heads = new Map([[french, collection('fra', 'FIA French')], [english, collection('eng', 'FIA English')], [elsewhere, collection('eng', 'Other FIA')]]);
    const read = (x: string) => { const d = heads.get(x); return d ? docHeadOf(d) : null; };
    expect(read(english)?.set).toBe('FIA');
    const uses = docsThisLanguageUses(sets, emptyLanguageState(), read);
    expect(uses).toContain(french);
    expect(uses).not.toContain(english);
    expect(uses).toContain(elsewhere);
    // Before anything is chosen, every language of the set is offered.
    const none = org((emit) => {
      emit('v1.LibraryItemDefined', { itemId: 'fia-eng', kind: 'material', name: 'x', description: '', copiedFrom: { orgId: 'fia', orgName: 'fia', itemId: 'x', docHash: english } });
      emit('v1.LibraryVersionPublished', { itemId: 'fia-eng', kind: 'material', docHash: english });
    });
    expect(docsThisLanguageUses(none, emptyLanguageState(), read)).toContain(english);
  });

  it('a document the language chose counts though the wider library also offers it', () => {
    const s = language();
    s.passageLinks = { ...s.passageLinks, u2: { unused: reg(true) } };
    expect(docsThisLanguageUses(library, s, get)).toContain(h('b'));
  });

  it('a document in a format this build does not know is refused and not walked: what only it refers to stays out', () => {
    const later = h('9');
    const s = language();
    s.template = reg({ itemId: 'tpl', docHash: later, unitPrefix: 'x' });
    s.templateHistory = {};
    const only = new Map<string, LibraryDoc>([[later, { format: 'template@9', bible: { versification: h('0') } } as unknown as LibraryDoc]]);
    const uses = docsThisLanguageUses(library, s, (x) => (only.has(x) ? docHeadOf(only.get(x)!) : get(x)));
    expect(uses).not.toContain(later);
    expect(uses).not.toContain(h('0'));
  });
});

// 2026-12-07 (LAN-388): a session asks for these right after the events and the rest of the list after the files, so a
// language's guides and Bible books never hold up the recordings, and a template an event names still comes first.
describe('docsThisLanguageSetsUp: the few documents a language is set up with', () => {
  it('is what the language names and what those refer to, a template\'s numbering among them, all on the list', () => {
    const setsUp = docsThisLanguageSetsUp(library, language(), get);
    expect(setsUp).toEqual([...docsThisLanguageNames(library, language()), versification].sort());
    const uses = new Set(docsThisLanguageUses(library, language(), get));
    for (const x of setsUp) expect(uses.has(x)).toBe(true);
  });

  it('takes a collection or a Bible the language chose, but none of its guides or books, nor what the library only offers', () => {
    const bible = h('81');
    const book = h('82');
    const timing = h('83');
    const heads = new Map<string, DocHead>([
      [bible, { format: 'source@1', refs: [versification, book, timing] }], [book, { format: 'sourceBook@1', refs: [] }], [timing, { format: 'timing@1', refs: [] }]
    ]);
    const read = (x: string) => heads.get(x) ?? get(x);
    const s = language();
    s.passageLinks = { ...s.passageLinks, u2: { 'fia-guides': reg(true) } };
    const chose = org((emit) => {
      item(emit, 'bible', 'material', bible);
      emit('v1.ReferenceRecommended', { itemId: 'bible', recommended: true });
    });
    const both = { ...library, library: { ...library.library, ...chose.library }, recommendations: { ...library.recommendations, ...chose.recommendations } };
    const setsUp = docsThisLanguageSetsUp(both, s, read);
    expect(setsUp).toEqual(expect.arrayContaining([offeredGuides, bible]));
    for (const below of [offeredStudy, book, timing]) expect(setsUp).not.toContain(below);
    // Every one of them is still on the language's list, after the files.
    expect(docsThisLanguageUses(both, s, read)).toEqual(expect.arrayContaining([offeredStudy, book, timing]));
    // A collection the library only offers is not part of the language's setup.
    expect(docsThisLanguageSetsUp(library, language(), get)).not.toContain(offeredGuides);
  });

  it('keeps a hash it cannot read, with nothing to walk, and leaves out a format this build cannot read through', () => {
    expect(docsThisLanguageSetsUp(library, language(), () => null)).toEqual(docsThisLanguageNames(library, language()));
    const later = h('9');
    const s = language();
    s.template = reg({ itemId: 'tpl', docHash: later, unitPrefix: 'x' });
    s.templateHistory = {};
    const only = new Map<string, LibraryDoc>([[later, { format: 'template@9', bible: { versification: h('0') } } as unknown as LibraryDoc]]);
    const setsUp = docsThisLanguageSetsUp(library, s, (x) => (only.has(x) ? docHeadOf(only.get(x)!) : get(x)));
    expect(setsUp).not.toContain(later);
    expect(setsUp).not.toContain(h('0'));
  });
});

describe('docHeadOf: what the walk keeps of a document', () => {
  it('keeps the format and what it refers to, and says when this build cannot read through it', () => {
    const tpl = docs.get(h('1'))!;
    expect(docHeadOf(tpl)).toEqual({ format: tpl.format, refs: expect.arrayContaining([versification]) });
    // A phone's walk reads the files it names too; the web never carries that.
    expect(nearbyDocHeadOf(tpl)).toEqual({ format: tpl.format, refs: expect.arrayContaining([versification]), files: [], links: [] });
    expect(docHeadOf({ format: 'collection@1', entries: 5 } as unknown as LibraryDoc).refs).toBeNull();
  });

  it('a document this build cannot read through leaves the list, and what only it names stays out', () => {
    const s = language();
    const broken = h('9');
    s.template = reg({ itemId: 'tpl', docHash: broken, unitPrefix: 'x' });
    s.templateHistory = {};
    const uses = docsThisLanguageUses(library, s, (x) => (x === broken ? { format: 'template@2', refs: null } : get(x)));
    expect(uses).not.toContain(broken);
  });
});

describe('mayGoInStartingCopy: an allowlist that fails closed', () => {
  it('takes each format on the list', () => {
    for (const format of STARTING_COPY_FORMATS) expect(mayGoInStartingCopy({ format } as unknown as LibraryDoc), format).toBe(true);
  });

  it('takes every format this build reads, publishers\' and sources\' among them (Carl, 2026-11-24)', () => {
    expect([...STARTING_COPY_FORMATS].sort()).toEqual(['collection@1', 'dictionary@1', 'dictionaryBook@1', 'dictionaryPart@1', 'flow@1', 'helpBook@1', 'helps@1', 'labels@1', 'material@1', 'names@1', 'source@1', 'sourceBook@1', 'study@1', 'study@2', 'template@1', 'template@2', 'timing@1', 'versification@1']);
  });

  it('refuses a format made up for the test, and nothing at all', () => {
    for (const format of ['template@3', 'material@2', 'toString', '__proto__', '']) {
      expect(mayGoInStartingCopy({ format } as unknown as LibraryDoc), format).toBe(false);
    }
    expect(mayGoInStartingCopy(null)).toBe(false);
    expect(mayGoInStartingCopy(undefined)).toBe(false);
    expect(mayGoInStartingCopy({} as LibraryDoc)).toBe(false);
  });

  it('takes a material that says source or pattern, as FIA\'s key words do', () => {
    expect(mayGoInStartingCopy({ format: 'material@1', source: 'fia.bible' } as unknown as LibraryDoc)).toBe(true);
    expect(mayGoInStartingCopy({ format: 'material@1', pattern: 'FIA' } as unknown as LibraryDoc)).toBe(true);
    expect(mayGoInStartingCopy({ format: 'material@1', kind: 'document' } as unknown as LibraryDoc)).toBe(true);
  });
});

// 2026-11-24: the files a team's guide and key-word list name go between teammates' phones, the same file the app reads.
describe('libraryFilesOf: the files a document names that may go between phones', () => {
  const H = (c: string) => c.repeat(64).slice(0, 64);
  it('takes a guide\'s step and word audio, the phone\'s copy of each picture, and a film\'s phone copy marked as a film\'s', () => {
    const guide = {
      format: 'study@2', steps: [{ id: 's', title: 'T', text: 't', audio: { hash: H('1') } }, { id: 'u', title: 'U', text: 'u', audio: { url: 'https://fia.bible/a.mp3' } }],
      resources: [{ ref: 'MRK 1:1', kind: 'media', title: 'R', media: [
        { id: 'p', kind: 'photo', title: 'P', caption: '', file: { hash: H('2'), lowHash: H('3'), format: 'png' } },
        { id: 'm', kind: 'map', title: 'M', caption: '', file: { hash: H('4'), format: 'JPEG' } },
        { id: 'v', kind: 'video', title: 'V', caption: '', file: { hash: H('5'), lowHash: H('6') } }
      ] }],
      terms: [{ id: 't', term: 'water', body: '', audio: { hash: H('7'), format: 'mp3' } }]
    } as unknown as LibraryDoc;
    expect(libraryFilesOf(guide)).toEqual([
      { hash: H('1'), format: 'm4a' }, { hash: H('3'), format: 'jpg' }, { hash: H('4'), format: 'jpg' }, { hash: H('6'), format: 'mp4', kind: 'film' }, { hash: H('7'), format: 'mp3' }
    ]);
    expect(nearbyDocHeadOf(guide).files).toEqual(libraryFilesOf(guide));
    expect(docHeadOf(guide).files).toBeUndefined();
  });

  // 2026-12-11 (docs/offline-content-plan.md section 8): LangQuest's copy by hash is kept and passed on, whether or not
  // FIA's address stands beside it. Before, a word with an address played from it and was never kept.
  it('takes a key word\'s audio by its hash, with or without an address beside it, never one named only by address', () => {
    const words = { format: 'material@1', kind: 'key_terms', terms: [
      { id: 'a', term: 'a', gloss: '', audio: { hash: H('8'), format: 'm4a' } },
      { id: 'b', term: 'b', gloss: '', audio: { hash: H('9'), format: 'mp3', url: 'https://fia.bible/t.mp3' } },
      { id: 'c', term: 'c', gloss: '', audio: { url: 'https://fia.bible/u.mp3' } }
    ] } as unknown as LibraryDoc;
    expect(libraryFilesOf(words)).toEqual([{ hash: H('8'), format: 'm4a', kind: 'words' }, { hash: H('9'), format: 'mp3', kind: 'words' }]);
  });

  // 2026-12-18: a key-word list's pictures go as the phone keeps them (its copy), with the list's audio; its videos as films.
  it('takes a key word\'s pictures as the phone\'s copy, marked as the words\', and its videos as films, never one named only by address', () => {
    const words = { format: 'material@1', kind: 'key_terms', terms: [
      { id: 'a', term: 'a', gloss: '', audio: { hash: H('8'), format: 'm4a' }, media: [
        { kind: 'picture', title: 'P', hash: H('1'), lowHash: H('2'), format: 'png' },
        { kind: 'picture', title: 'Q', hash: H('3'), format: 'jpeg' },
        { kind: 'picture', title: 'R', url: 'https://x.test/r.jpg' },
        { kind: 'video', title: 'V', lowHash: H('4'), poster: H('5') },
        { kind: 'video', title: 'W', url: 'https://x.test/w.mp4' }
      ] }
    ] } as unknown as LibraryDoc;
    expect(libraryFilesOf(words)).toEqual([
      { hash: H('2'), format: 'jpg', kind: 'words' }, { hash: H('3'), format: 'jpg', kind: 'words' },
      { hash: H('4'), format: 'mp4', kind: 'film' }, { hash: H('5'), format: 'jpg', kind: 'film' }, { hash: H('8'), format: 'm4a', kind: 'words' }
    ]);
  });

  // 2026-12-11: films pass between phones as the phone copies phones keep, with their still pictures.
  it('takes a film\'s phone copy and its still picture, a guide\'s and a dictionary article\'s, never a film with no phone copy', () => {
    const guide = {
      format: 'study@2', steps: [], terms: [],
      resources: [{ ref: 'MRK 1:1', kind: 'media', title: 'R', media: [
        { id: 'v', kind: 'video', title: 'V', caption: '', file: { url: 'https://x.test/720p.mp4', lowHash: H('6'), lowBytes: 3_200_000, poster: H('a') } },
        { id: 'w', kind: 'video', title: 'W', caption: '', file: { hash: H('5'), format: 'mp4', poster: 'https://x.test/still.jpg' } },
        { id: 'x', kind: 'video', title: 'X', caption: '', file: { url: 'https://x.test/only.mp4' } }
      ] }]
    } as unknown as LibraryDoc;
    expect(libraryFilesOf(guide)).toEqual([{ hash: H('6'), format: 'mp4', kind: 'film' }, { hash: H('a'), format: 'jpg', kind: 'film' }]);
    const part = { format: 'dictionaryPart@1', entries: [
      { id: 'e1', video: { lowHash: H('b'), lowBytes: 1_000_000, poster: H('c'), seconds: 40 } }, { id: 'e2', video: { url: 'https://x.test/v.mp4' } }, { id: 'e3' }
    ] } as unknown as LibraryDoc;
    expect(libraryFilesOf(part)).toEqual([{ hash: H('b'), format: 'mp4', kind: 'film' }, { hash: H('c'), format: 'jpg', kind: 'film' }]);
    expect(nearbyDocHeadOf(part).files).toEqual(libraryFilesOf(part));
  });

  it('takes a source book\'s chapter audio by its hash, as the app keeps it, marked as a source\'s', () => {
    const book = { format: 'sourceBook@1', book: 'GEN', chapters: [
      { chapter: 1, audio: { url: 'https://x/1.mp3', hash: H('b') } }, { chapter: 2, audio: { url: 'https://x/2.m4a', hash: H('c'), format: 'm4a' } },
      { chapter: 3, audio: { url: 'https://x/3.mp3' } }, { chapter: 4 }
    ], deps: [] } as unknown as LibraryDoc;
    expect(libraryFilesOf(book)).toEqual([{ hash: H('b'), format: 'mp3', kind: 'source' }, { hash: H('c'), format: 'm4a', kind: 'source' }]);
  });

  it('takes audio the web editor recorded as webm, but never a webm named as a picture, which may be a film', () => {
    const guide = {
      format: 'study@2', steps: [{ id: 's', title: 'T', text: 't', audio: { hash: H('1'), format: 'webm' } }],
      resources: [{ ref: 'MRK 1:1', kind: 'media', title: 'R', media: [{ id: 'p', kind: 'photo', title: 'P', caption: '', file: { hash: H('2'), format: 'webm' } }] }],
      terms: [{ id: 't', term: 'water', body: '', audio: { hash: H('3'), format: 'webm' } }]
    } as unknown as LibraryDoc;
    expect(libraryFilesOf(guide)).toEqual([{ hash: H('1'), format: 'webm' }, { hash: H('3'), format: 'webm' }]);
    const words = { format: 'material@1', kind: 'key_terms', terms: [{ id: 'a', term: 'a', gloss: '', audio: { hash: H('4'), format: 'webm' } }] } as unknown as LibraryDoc;
    expect(libraryFilesOf(words)).toEqual([{ hash: H('4'), format: 'webm', kind: 'words' }]);
  });

  it('never a file of another format, a name that is not a hash, or anything of a document that names none', () => {
    const odd = { format: 'study@2', steps: [{ id: 's', title: 'T', text: 't', audio: { hash: H('a'), format: 'apk' } }, { id: 'x', title: 'X', text: 'x', audio: { hash: '../x' } }], resources: [], terms: [] } as unknown as LibraryDoc;
    expect(libraryFilesOf(odd)).toEqual([]);
    expect(libraryFilesOf(docs.get(h('1'))!)).toEqual([]);
    expect(mediaFileOf({ url: 'https://x' }, 'audio', true)).toBeUndefined();
  });

  it('gives a phone a film\'s phone copy when the film itself is only an address (FIA\'s films, 2026-12-08), and a browser none', () => {
    const film = { url: 'https://s3.amazonaws.com/cbbt-er.public/media/videos/a183/720p.mp4', lowHash: H('c'), format: 'mp4' };
    expect(mediaFileOf(film, 'video', true)).toEqual({ hash: H('c'), format: 'mp4' });
    expect(mediaFileOf(film, 'video', false)).toBeUndefined();
  });
});

// 2026-11-24: FIA's guides name their media by address; a phone keeps them by address, and passes them on on a teammate's word.
describe('libraryLinksOf: the addresses a guide names that a phone keeps', () => {
  it('takes FIA\'s step audio, pictures, maps and word audio, as the app takes them along, never a film', () => {
    const fia = {
      format: 'study@1', ref: 'MRK 1:1-8', versification: h('0'),
      steps: [{ id: 's', title: 'Listen', text: 't', audio: { url: 'https://fia.bible/a/s1.mp3' } }, { id: 'u', title: 'Read', text: 'u' }],
      resources: [{ ref: 'r', kind: 'media', title: 'R', media: [
        { id: 'p', kind: 'photo', title: 'P', caption: '', url: 'https://fia.bible/p/one.JPEG' },
        { id: 'm', kind: 'map', title: 'M', caption: '', url: 'https://fia.bible/m/map.png?v=2' },
        { id: 'v', kind: 'video', title: 'V', caption: '', url: 'https://fia.bible/v/film.mp4' }
      ] }],
      terms: [{ id: 't', term: 'water', body: '', audioUrl: 'https://fia.bible/t/water.mp3' }]
    } as unknown as LibraryDoc;
    expect(libraryLinksOf(fia)).toEqual([
      'https://fia.bible/a/s1.mp3', 'https://fia.bible/m/map.png?v=2', 'https://fia.bible/p/one.JPEG', 'https://fia.bible/t/water.mp3'
    ]);
    expect(nearbyDocHeadOf(fia).links).toEqual(libraryLinksOf(fia));
    expect(libraryLinkFormat('https://fia.bible/p/one.JPEG')).toBe('jpg');
  });

  it('never an address that is not https, not audio or a picture, or a carried build', () => {
    for (const url of ['http://fia.bible/a.mp3', 'file:///sdcard/a.mp3', 'https://x/LangQuest.apk', 'https://x/build.carried', 'https://x/film.mp4', 'https://x/noext', 'https://x/a b.mp3']) {
      expect(libraryLinkFormat(url), url).toBeNull();
    }
    // An address beside a file named by hash is not a link (2026-12-11): the file goes by its hash, which is checked.
    // One beside a file phones do not pass by hash, or with no file, still is.
    const team = { format: 'study@2', steps: [
      { id: 's', title: 'T', text: 't', audio: { url: 'https://team.org/s.m4a', hash: h('1') } },
      { id: 'u', title: 'U', text: 'u', audio: { url: 'https://team.org/u.mp3' } },
      { id: 'w', title: 'W', text: 'w', audio: { url: 'https://team.org/w.mp3', hash: h('2'), format: 'flac' } }
    ], resources: [{ ref: 'MRK 1:1', kind: 'media', title: 'R', media: [
      { id: 'p', kind: 'photo', title: 'P', caption: '', file: { url: 'https://team.org/p.jpg', hash: h('3'), lowHash: h('4') } },
      { id: 'q', kind: 'photo', title: 'Q', caption: '', file: { url: 'https://team.org/q.jpg' } }
    ] }], terms: [{ id: 't', term: 'water', body: '', audio: { url: 'https://team.org/t.mp3', hash: h('5'), format: 'mp3' } }] } as unknown as LibraryDoc;
    expect(libraryLinksOf(team)).toEqual(['https://team.org/q.jpg', 'https://team.org/u.mp3', 'https://team.org/w.mp3']);
    expect(libraryFilesOf(team).map((f) => f.hash)).toEqual([h('1'), h('4'), h('5')]);
    expect(libraryLinksOf(docs.get(h('8'))!)).toEqual([]);
  });
});

describe('the names a labels set gives this language\'s items (decision 195; review item 13)', () => {
  it('are the followed items whose version the language uses, by their source, and with no list every followed item', () => {
    expect(labelKeysOf(library, [h('e')])).toEqual(['pub/words']);
    // A copy keeps its own name, and an item not used names nothing.
    expect(labelKeysOf(library, [h('d'), h('c')])).toEqual([]);
    expect(labelKeysOf(library, [])).toEqual([]);
    expect(labelKeysOf(library)).toEqual(['pub/words']);
  });
});

describe('older versions a phone serves a teammate whose organization data is behind (review item 17)', () => {
  it('are the recorded versions of items on the list, newest first and a few an item, never one on the list or of an item off it', () => {
    // The template's first version, its second being on the list; the other template is not on it.
    expect(olderVersionsOf(library, [h('2'), h('3')])).toEqual([h('1')]);
    expect(olderVersionsOf(library, [h('1')])).toEqual([h('2')]);
    expect(olderVersionsOf(library, [h('c')])).toEqual([]);
    const many = org((emit) => item(emit, 'tpl', 'template', h('1'), h('2'), h('3'), h('4'), h('5'), h('6'), h('7')));
    expect(olderVersionsOf(many, [h('7')])).toEqual([h('3'), h('4'), h('5'), h('6')]);
    expect(olderVersionsOf(many, [h('7')], 1)).toEqual([h('6')]);
    // A followed item records only its newest pin.
    expect(olderVersionsOf(library, [h('e')])).toEqual([]);
  });
});

// A person's choice of what downloads (docs/offline-content-plan.md section 6): a teammate's phone is not asked for
// the text of an item the choice leaves out, only for its head, so the download's list can still name it.
describe('docsChoiceLeavesOut', () => {
  const numbering = h('f1');
  const otherNumbering = h('f2');
  const bible = h('b1');
  const notes = h('b2');
  const guides = h('b3');
  const words = h('b4');
  const secondBible = h('b5');
  const lib = org((emit) => {
    item(emit, 'tpl', 'template', h('1'));
    item(emit, 'bsb', 'material', bible);
    item(emit, 'ulb', 'material', secondBible);
    item(emit, 'notes', 'material', notes);
    item(emit, 'fia', 'material', guides);
    item(emit, 'words', 'material', words);
    for (const itemId of ['bsb', 'ulb', 'notes', 'fia', 'words']) emit('v1.ReferenceRecommended', { itemId, recommended: true });
  });
  const heads = new Map<string, DocHead>([
    [h('1'), { format: 'template@2', refs: [numbering] }],
    [numbering, { format: 'versification@1', refs: [] }],
    [otherNumbering, { format: 'versification@1', refs: [] }],
    [bible, { format: 'source@1', refs: [numbering, h('c1'), h('c2')] }],
    [h('c1'), { format: 'sourceBook@1', refs: [h('c3')] }],
    [h('c3'), { format: 'timing@1', refs: [numbering] }],
    // The second Bible has its own numbering, and shares a book with the first.
    [secondBible, { format: 'source@1', refs: [otherNumbering, h('c1'), h('c4')], always: [otherNumbering] }],
    [notes, { format: 'helps@1', refs: [numbering, h('d1')] }],
    [guides, { format: 'collection@1', refs: [numbering, h('e1'), h('e2')] }],
    [h('e1'), { format: 'study@2', refs: [numbering] }],
    [words, { format: 'material@1', refs: [] }]
  ]);
  const get = (x: string) => heads.get(x) ?? null;
  const state = () => {
    const s = emptyLanguageState();
    s.template = reg({ itemId: 'tpl', docHash: h('1'), unitPrefix: 'x' });
    return s;
  };
  const list = () => docsThisLanguageUses(lib, state(), get);
  const leftOut = (includes: Parameters<typeof docsChoiceLeavesOut>[4]) => [...docsChoiceLeavesOut(lib, state(), list(), get, includes)].sort();

  it('leaves nothing out of the first choice, where everything with text is on', () => {
    expect(leftOut(() => true)).toEqual([]);
  });

  it('leaves out what lies below an excluded item, held or not, and never its head or the language\'s own numbering', () => {
    const out = leftOut((type) => type !== 'guides' && type !== 'videos');
    // Both guides, the one this phone holds and the one it does not.
    expect(out).toEqual([h('e1'), h('e2')].sort());
    expect(out).not.toContain(guides);
    expect(out).not.toContain(numbering);
  });

  it('asks about each item by its id: one Bible is left out and another stays, with a book they share', () => {
    const asked: [string, string | undefined][] = [];
    const out = leftOut((type, itemId) => { asked.push([type, itemId]); return itemId !== 'ulb'; });
    // The second Bible's own book goes. Its numbering comes whatever is left out, so the list can still say which of
    // its books some passages need; the book the first Bible names too stays, with its timing.
    expect(out).toEqual([h('c4')]);
    expect(asked).toContainEqual(['bible-text', 'bsb']);
    expect(asked).toContainEqual(['helps', 'notes']);
    expect(asked).toContainEqual(['guides', 'fia']);
    // A list of key words is one document: nothing lies below it to ask about.
    expect(asked.map(([, itemId]) => itemId)).not.toContain('words');
  });

  // Carl, 2026-12-22: a type switched on offline brought nothing. A Bible's book names its recordings, and a guide its films, so
  // a person who takes only those needs the text too: online it is read for them already (`bookHashesFor`, StudyPrefetch).
  it('keeps the text a Bible\'s recordings, or a guide\'s films, are named in, where only those are included', () => {
    expect(leftOut((type) => type === 'bible-audio')).toEqual([h('d1'), h('e1'), h('e2')].sort());
    expect(leftOut((type) => type === 'videos')).toEqual([h('c1'), h('c2'), h('c3'), h('c4'), h('d1')].sort());
    // By item too: the recordings of one Bible, and nothing of the other.
    expect(leftOut((type, itemId) => type === 'bible-audio' && itemId === 'bsb')).toEqual([h('c4'), h('d1'), h('e1'), h('e2')].sort());
  });

  it('leaves out everything below when every type is off', () => {
    expect(leftOut(() => false)).toEqual([h('c1'), h('c2'), h('c3'), h('c4'), h('d1'), h('e1'), h('e2')].sort());
  });
});
