// Aquifer Open Study Notes in the app (docs/decisions/2026-12-02-notes-on-verses-are-a-set-of-books.md):
// a set of notes is reference material of its own kind, one choice with its
// language (decision 84), placed by its books, read on a passage from the one
// book it needs, and brought in by the importer LangQuest turns on.
import { describe, expect, it } from 'vitest';
import {
  foldOrg, libraryItemView, subscriptionItemId, type AnyEvent, type HelpBookDoc, type HelpsDoc, type LanguageState, type LibraryDoc, type VerseRange
} from '@langquest-next/core';
import { t } from '../src/i18n';
import type { SharedItem } from '../src/library/model';
import { coverage, itemRangesIn } from '../src/reference/coverage';
import { guideSets, setKindOf, setReach } from '../src/reference/guideSets';
import { helpItems, helpSections, reachesWhenChosen, turnOnSay, type HelpItemsInput } from '../src/reference/helpItemsModel';
import { languageChoices } from '../src/reference/languageChoices';
import { docLanguage } from '../src/reference/languages';
import { booksOf, helpsCount, refKindOf } from '../src/reference/model';
import { helpCards, helpPreview, noteAt, noteBooks, notesHere } from '../src/reference/passagesModel';
import type { RefItem } from '../src/reference/useReference';
import {
  AOSN_LANGUAGES, importedItemId, importedLine, importerLine, importerName, importerTexts, languageChoices as importChoices, newsTexts
} from '../src/imports/model';

const H = (c: string) => c.repeat(64);
let seq = 0;
const envelope = (type: string, payload: unknown): AnyEvent =>
  ({ id: `e${++seq}`, orgId: 'o', streamId: '_org', actorId: 'admin', deviceId: 'd', hlc: `${String(++seq).padStart(15, '0')}:000000:d`, type, payload }) as AnyEvent;

const notes = (language: string, books: HelpsDoc['books']): HelpsDoc => ({
  format: 'helps@1', kind: 'notes', title: `Aquifer Open Study Notes (${language})`, description: 'Study notes on the verses of every book.', language, pattern: 'AOSN',
  source: 'Aquifer Open Study Notes · CC BY-SA 4.0', versification: H('e'), books, deps: []
});
const john: HelpBookDoc = {
  format: 'helpBook@1', book: 'JHN', deps: [],
  rows: [
    { id: 'intro.1', ref: 'front:intro', text: 'John wrote his gospel to inspire faith.' },
    { id: '18784', ref: '1:1-18', title: 'John 1:1–18', text: 'The start might be a **hymn**.' },
    { id: '18805', ref: '1:3', title: 'John 1:3', text: 'The Word made everything.' },
    { id: '19000', ref: '3:16', text: 'God loved the world.' }
  ]
};
const docs: Record<string, LibraryDoc> = {
  [H('1')]: notes('eng', [{ book: 'GEN', doc: H('g'), rows: 900 }, { book: 'JHN', doc: H('j'), rows: 4 }]),
  [H('2')]: notes('fra', [{ book: 'JHN', doc: H('k'), rows: 3 }]),
  [H('j')]: john
};
const get = (h: string | null | undefined) => (h ? docs[h] ?? null : null);
const range = (book: string, c: number, v: number, ec: number, ev: number): VerseRange => ({ book, start: { chapter: c, verse: v }, end: { chapter: ec, verse: ev } });
const shared = (item: string, name: string, hash: string): SharedItem => ({
  org_id: 'langquest', org_name: 'LangQuest', item_id: item, kind: 'material', name, description: '', subscribable: true, version_count: 1, latest_hash: hash, updated_hlc: ''
});

describe('a set of notes as reference material', () => {
  it('is a note for translators, in its language, speaking to its books', () => {
    expect(refKindOf(docs[H('1')])).toBe('note');
    expect(refKindOf({ ...notes('eng', []), kind: 'questions' })).toBe('questions');
    expect(booksOf(docs[H('1')])).toEqual(['GEN', 'JHN']);
    expect(docLanguage(docs[H('2')])).toBe('fra');
  });

  it('reaches every passage of a book it has, and none of another', () => {
    const map = coverage({
      passages: [{ unitId: 'j', label: 'John 1:1-5', range: range('JHN', 1, 1, 1, 5) }, { unitId: 'l', label: 'Luke 1:1-4', range: range('LUK', 1, 1, 1, 4) }],
      versification: null, offered: new Map([['aosn', 'language']]), docs: new Map([['aosn', docs[H('1')]!]]), get, link: () => undefined, linkedHere: () => []
    });
    expect(map.get('j')).toEqual([{ itemId: 'aosn', kind: 'note', why: 'language', match: 'book' }]);
    expect(map.get('l')).toEqual([]);
    expect(itemRangesIn(docs[H('1')]!, get, 'JHN', null)).toEqual({ kind: 'note', parts: [], wholeBook: true });
  });
});

describe('a set of notes in several languages, chosen as one', () => {
  const sets = guideSets([], [
    { s: shared('langquest.aosn.eng', 'Aquifer Open Study Notes (English)', H('1')), doc: docs[H('1')]! },
    { s: shared('langquest.aosn.fra', 'Aquifer Open Study Notes (French)', H('2')), doc: docs[H('2')]! }
  ]);

  it('is one set of notes, its languages by how many notes each has', () => {
    expect(sets.map((s) => [s.key, s.name, setKindOf(s)])).toEqual([['langquest|AOSN|notes', 'Aquifer Open Study Notes', 'notes']]);
    expect(sets[0]!.members.map((m) => [m.language, m.passages])).toEqual([['eng', 904], ['fra', 3]]);
    // One more piece of material in each language, not a guide set's passages.
    expect(languageChoices(sets, [], []).map((c) => [c.language, c.sets.length, c.other])).toEqual([['eng', 0, 1], ['fra', 0, 1]]);
  });

  it('reaches a team only in the language chosen for it, so its phones fetch that one alone', () => {
    const follow = (lang: string, hash: string) => {
      const itemId = subscriptionItemId('langquest', `langquest.aosn.${lang}`);
      return [
        envelope('v1.LibrarySubscribed', { itemId, kind: 'material', sourceOrgId: 'langquest', sourceOrgName: 'LangQuest', sourceItemId: `langquest.aosn.${lang}`, name: `Aquifer Open Study Notes (${lang})`, autoUpdate: true, active: true }),
        envelope('v1.LibraryPinned', { itemId, kind: 'material', docHash: hash })
      ];
    };
    const org = foldOrg([...follow('eng', H('1')), ...follow('fra', H('2'))]);
    const own = Object.keys(org.library).map((id) => libraryItemView(org.library, id)!).map((it) => ({ it, doc: get(it.current) }));
    const [set] = guideSets(own, []);
    const state = { languageReferences: {}, recommendations: {} } as unknown as LanguageState;
    // Unlike a guide set, nothing reaches a language that never chose.
    expect(setReach(set!, undefined, state)).toEqual([]);
    const items: HelpItemsInput = {
      items: own.map((o) => o.it), others: [], doc: get, itemOf: (id) => libraryItemView(org.library, id), recommendations: undefined, state: null,
      offered: new Map(), reads: 'eng', reader: 'eng', guidesIncoming: false
    };
    const rows = helpItems(items);
    expect(rows.map((h) => [h.name, h.kind, h.on, h.family])).toEqual([['Aquifer Open Study Notes', 'note', false, 'langquest|AOSN']]);
  });

  it('a single language is one switch that is off until chosen, and turning it on recommends it', () => {
    const others = [shared('langquest.aosn.eng', 'Aquifer Open Study Notes (English)', H('1'))];
    const out = helpItems({ items: [], others, doc: get, itemOf: () => undefined, recommendations: undefined, state: null, offered: new Map(), reads: 'eng', reader: 'eng', guidesIncoming: false });
    expect(out.map((h) => [h.name, h.kind, h.on, h.from])).toEqual([['Aquifer Open Study Notes (English)', 'note', false, 'LangQuest']]);
    expect(reachesWhenChosen('note', docs[H('1')])).toBe(true);
    expect(reachesWhenChosen('note', { format: 'material@1', kind: 'note', title: 'x', deps: [] })).toBe(false);
    // Hidden by the language, it is recommended again rather than following an organization that does not recommend it.
    expect(turnOnSay('aosn', 'note', { org: false, language: 'hidden', effective: null }, docs[H('1')])).toEqual({ itemId: 'aosn', state: 'recommended' });
  });
});

describe('a set of notes on one passage', () => {
  const set = docs[H('1')] as HelpsDoc;
  const rows: RefItem[] = [{ it: { itemId: 'aosn', name: 'Aquifer Open Study Notes (English)', archived: false, current: H('1') } as RefItem['it'], doc: set, kind: 'note' }];
  const reach = { itemId: 'aosn', kind: 'note' as const, why: 'language' as const, match: 'book' as const };
  const helps = (r: VerseRange | null) => ({ here: [reach], hidden: [], range: r, versification: null });

  it('needs only the book the passage is in', () => {
    expect([...noteBooks({ helps: helps(range('JHN', 1, 1, 1, 5)), rows, get })]).toEqual([['aosn', [H('j')]]]);
    expect(noteBooks({ helps: helps(range('LUK', 1, 1, 1, 4)), rows, get }).size).toBe(0);
    expect(noteBooks({ helps: helps(null), rows, get }).size).toBe(0);
  });

  it('reads the notes on the passage from that book, and waits while it loads', () => {
    const here = notesHere(set, [H('j')], range('JHN', 1, 1, 1, 5), null, get)!;
    expect(here.map((p) => [p.row.id, p.at ?? ''])).toEqual([['intro.1', ''], ['18784', '1:1'], ['18805', '1:3']]);
    expect(notesHere(set, [H('x')], range('JHN', 1, 1, 1, 5), null, get)).toBeNull();
    expect(noteAt(undefined)).toBe(t('reference.studyNotes.introduction'));
    expect(noteAt('1:3-5')).toBe('1:3–5');
  });

  it('shows the first note on its card, how many there are, and says when there are none', () => {
    const base = { doc: set, study: null, range: range('JHN', 1, 1, 1, 5), verseText: '', get, detail: () => null };
    const here = notesHere(set, [H('j')], range('JHN', 3, 16, 3, 21), null, get)!;
    expect(helpPreview({ ...base, notes: here })).toEqual({ lead: '3:16', text: 'God loved the world.' });
    expect(helpPreview({ ...base, notes: [] })).toEqual({ text: t('reference.studyNotes.none') });
    expect(helpPreview({ ...base, notes: null })).toBeNull();
    // A note on some words (unfoldingWord's) says which first.
    expect(helpPreview({ ...base, notes: [{ row: { id: 'n1', ref: '3:16', quote: 'so loved', text: 'Loved **so much**.' }, at: '3:16' }] }))
      .toEqual({ lead: '3:16', text: 'so loved · Loved so much.' });

    const all = notesHere(set, [H('j')], range('JHN', 1, 1, 1, 5), null, get)!;
    const cards = helpCards({
      state: { passageLinks: {} } as unknown as LanguageState, unitId: 'u', helps: helps(range('JHN', 1, 1, 1, 5)), ownGuide: null, canManage: false,
      byId: new Map(rows.map((r) => [r.it.itemId, r])), studies: { get: () => null }, guideFor: new Map(), verseText: '', get, detail: () => null,
      notes: [], inApp: [], termsHere: [], notesOf: () => all, onLink: () => undefined
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]!.notes).toHaveLength(3);
    expect(cards[0]!.sub).toContain(t('reference.passageText.notesSub', { count: 3 }));
    expect(cards[0]!.preview).toEqual({ lead: t('reference.studyNotes.introduction'), text: 'John wrote his gospel to inspire faith.' });
  });
});

describe('a set of questions on verses (unfoldingWord Translation Questions)', () => {
  const questions = (language: string, books: HelpsDoc['books']): HelpsDoc => ({
    ...notes(language, books), kind: 'questions', title: `unfoldingWord® Translation Questions (${language})`, pattern: 'UW', source: 'unfoldingWord® Translation Questions · CC BY-SA 4.0'
  });
  const jude: HelpBookDoc = {
    format: 'helpBook@1', book: 'JUD', deps: [],
    rows: [{ id: '128549', ref: '1:1', text: 'Who wrote this letter?', answer: 'Jude, a servant of Jesus Christ.' }]
  };
  const qDocs: Record<string, LibraryDoc> = {
    [H('5')]: questions('eng', [{ book: 'JUD', doc: H('u'), rows: 1 }]),
    [H('6')]: questions('npi', [{ book: 'JUD', doc: H('v'), rows: 1 }]),
    [H('u')]: jude
  };
  const qGet = (h: string | null | undefined) => (h ? qDocs[h] ?? null : null);
  const input = (others: SharedItem[]): HelpItemsInput => ({
    items: [], others, doc: qGet, itemOf: () => undefined, recommendations: undefined, state: null, offered: new Map(), reads: 'eng', reader: 'eng', guidesIncoming: false
  });

  it('is a set of questions, apart from the notes of the same work, and counts questions', () => {
    const sets = guideSets([], [
      { s: shared('langquest.uwtq.eng', 'unfoldingWord® Translation Questions (English)', H('5')), doc: qDocs[H('5')]! },
      { s: shared('langquest.uwtq.npi', 'unfoldingWord® Translation Questions (Nepali)', H('6')), doc: qDocs[H('6')]! }
    ]);
    expect(sets.map((x) => [x.key, x.name, setKindOf(x)])).toEqual([['langquest|UW|questions', 'unfoldingWord® Translation Questions', 'questions']]);
    const rows = helpItems(input([shared('langquest.uwtq.eng', 'unfoldingWord® Translation Questions (English)', H('5')), shared('langquest.uwtq.npi', 'unfoldingWord® Translation Questions (Nepali)', H('6'))]));
    expect(rows.map((h) => [h.name, h.kind, h.on, h.family])).toEqual([['unfoldingWord® Translation Questions', 'questions', false, 'langquest|UW']]);
    // Reference material lists it with the notes.
    expect(helpSections(rows, false).notes.map((h) => h.name)).toEqual(['unfoldingWord® Translation Questions']);
    expect(helpsCount('questions', 15882)).toBe(t('config.questions.count', { count: 15882 }));
    expect(helpsCount('notes', 16923)).toBe(t('reference.notesCount', { count: 16923 }));
  });

  it('in one language is one switch that is off until chosen', () => {
    const rows = helpItems(input([shared('langquest.uwtq.eng', 'unfoldingWord® Translation Questions (English)', H('5'))]));
    expect(rows.map((h) => [h.name, h.kind, h.on, h.from])).toEqual([['unfoldingWord® Translation Questions (English)', 'questions', false, 'LangQuest']]);
    expect(reachesWhenChosen('questions', qDocs[H('5')])).toBe(true);
  });

  it('shows the first question on a passage\'s card, says how many, and opens them as questions', () => {
    const set = qDocs[H('5')] as HelpsDoc;
    const range1 = range('JUD', 1, 1, 1, 4);
    const here = notesHere(set, [H('u')], range1, null, qGet)!;
    const base = { doc: set, study: null, range: range1, verseText: '', get: qGet, detail: () => null };
    expect(helpPreview({ ...base, notes: here })).toEqual({ lead: '1:1', text: 'Who wrote this letter?' });
    expect(helpPreview({ ...base, notes: [] })).toEqual({ text: t('reference.studyNotes.questionsNone') });
    const qRows: RefItem[] = [{ it: { itemId: 'uwtq', name: 'unfoldingWord® Translation Questions (English)', archived: false, current: H('5') } as RefItem['it'], doc: set, kind: 'questions' }];
    const cards = helpCards({
      state: { passageLinks: {} } as unknown as LanguageState, unitId: 'u',
      helps: { here: [{ itemId: 'uwtq', kind: 'questions', why: 'language', match: 'book' }], hidden: [], range: range1, versification: null }, ownGuide: null, canManage: false,
      byId: new Map(qRows.map((r) => [r.it.itemId, r])), studies: { get: () => null }, guideFor: new Map(), verseText: '', get: qGet, detail: () => null,
      notes: [], inApp: [], termsHere: [], notesOf: () => here, onLink: () => undefined
    });
    expect(cards.map((c) => [c.questions, c.notes?.length])).toEqual([[true, 1]]);
    expect(cards[0]!.sub).toContain(t('reference.passageText.questionsSub', { count: 1 }));
    expect(cards[0]!.sub).not.toContain(t('reference.passageText.notesSub', { count: 1 }));
  });
});

describe('a set of pictures on verses (UBS Images)', () => {
  const URL = 'https://cdn.aquifer.bible/aquifer-content/resources/Media/';
  const pictures = (language: string, books: HelpsDoc['books'], count: number): HelpsDoc => ({
    ...notes(language, books), kind: 'pictures', title: `UBS Images (${language})`, pattern: 'UBS Images', source: 'UBS Images · © United Bible Societies', pictures: count
  });
  // The fig tree is on two verses of the passage: it shows once, at the first.
  const luke: HelpBookDoc = {
    format: 'helpBook@1', book: 'LUK', deps: [],
    rows: [
      { id: '1900@13:4', ref: '13:4', text: 'Tower', picture: `${URL}tower.jpg` },
      { id: '1801@13:6', ref: '13:6', text: 'Unripe Figs on a Branch', picture: `${URL}figs.jpg` },
      { id: '1801@13:9', ref: '13:9', text: 'Unripe Figs on a Branch', picture: `${URL}figs.jpg` }
    ]
  };
  const pDocs: Record<string, LibraryDoc> = {
    [H('7')]: pictures('eng', [{ book: 'LUK', doc: H('w'), rows: 3 }], 2),
    [H('8')]: pictures('fra', [{ book: 'LUK', doc: H('x'), rows: 3 }], 2),
    [H('w')]: luke
  };
  const pGet = (h: string | null | undefined) => (h ? pDocs[h] ?? null : null);

  it('is a set of pictures of its own, listed with the notes, that counts its pictures, not its rows', () => {
    const sets = guideSets([], [
      { s: shared('langquest.ubs-images.eng', 'UBS Images (English)', H('7')), doc: pDocs[H('7')]! },
      { s: shared('langquest.ubs-images.fra', 'UBS Images (French)', H('8')), doc: pDocs[H('8')]! }
    ]);
    expect(sets.map((x) => [x.key, x.name, setKindOf(x), x.members.map((m) => m.passages)])).toEqual([['langquest|UBS Images|pictures', 'UBS Images', 'pictures', [2, 2]]]);
    expect(refKindOf(pDocs[H('7')])).toBe('pictures');
    const rows = helpItems({
      items: [], others: [shared('langquest.ubs-images.eng', 'UBS Images (English)', H('7')), shared('langquest.ubs-images.fra', 'UBS Images (French)', H('8'))],
      doc: pGet, itemOf: () => undefined, recommendations: undefined, state: null, offered: new Map(), reads: 'eng', reader: 'eng', guidesIncoming: false
    });
    expect(rows.map((h) => [h.name, h.kind, h.on])).toEqual([['UBS Images', 'pictures', false]]);
    expect(helpSections(rows, false).notes.map((h) => h.name)).toEqual(['UBS Images']);
    expect(reachesWhenChosen('pictures', pDocs[H('7')])).toBe(true);
    expect(helpsCount('pictures', 1054)).toBe(t('reference.picturesCount', { count: 1054 }));
  });

  it('fills picture gaps after other sets without overriding placement or hiding admin controls', () => {
    const set = pDocs[H('7')] as HelpsDoc;
    const r = range('LUK', 13, 1, 13, 9);
    const here = notesHere(set, [H('w')], r, null, pGet)!;
    const sources: RefItem[] = ['media', 'other'].map(itemId => ({
      it: { itemId, name: itemId, subscription: itemId === 'media' ? {
        sourceOrgId: 'langquest', sourceItemId: 'open-media.pictures.eng', active: true
      } : null } as RefItem['it'], doc: set, kind: 'pictures'
    }));
    function cards(count: number, canManage = false, linked = false) {
      return helpCards({
        state: { passageLinks: {} } as unknown as LanguageState, unitId: 'u',
        helps: { here: sources.map(({ it }) => ({
          itemId: it.itemId, kind: 'pictures', why: linked ? 'linked' : 'language', match: 'book'
        })), hidden: [], range: r, versification: null }, ownGuide: null, canManage,
        byId: new Map(sources.map(x => [x.it.itemId, x])), studies: { get: () => null },
        guideFor: new Map(), verseText: '', get: pGet, detail: () => null,
        notes: [], inApp: [], termsHere: [], onLink: () => undefined,
        notesOf: key => key === 'media' ? here : here.slice(0, count)
      });
    }
    expect(cards(1).map(c => [c.key, c.notes?.length])).toEqual([['other', 1], ['media', 1]]);
    expect(cards(2).map(c => c.key)).toEqual(['other']);
    expect(cards(2, true)[1]?.onSet).toBeDefined();
    expect(cards(2, false, true)[0]?.notes).toEqual(here);
  });

  it('shows each picture once on a passage, says what they show on its card, and opens them as pictures', () => {
    const set = pDocs[H('7')] as HelpsDoc;
    const r = range('LUK', 13, 1, 13, 9);
    const here = notesHere(set, [H('w')], r, null, pGet)!;
    expect(here.map((p) => [p.at, p.row.text])).toEqual([['13:4', 'Tower'], ['13:6', 'Unripe Figs on a Branch']]);
    const base = { doc: set, study: null, range: r, verseText: '', get: pGet, detail: () => null };
    expect(helpPreview({ ...base, notes: here })).toEqual({ lead: '13:4', text: 'Tower · Unripe Figs on a Branch' });
    expect(helpPreview({ ...base, notes: [] })).toEqual({ text: t('reference.studyNotes.picturesNone') });
    const pRows: RefItem[] = [{ it: { itemId: 'ubs', name: 'UBS Images (English)', archived: false, current: H('7') } as RefItem['it'], doc: set, kind: 'pictures' }];
    const cards = helpCards({
      state: { passageLinks: {} } as unknown as LanguageState, unitId: 'u',
      helps: { here: [{ itemId: 'ubs', kind: 'pictures', why: 'language', match: 'book' }], hidden: [], range: r, versification: null }, ownGuide: null, canManage: false,
      byId: new Map(pRows.map((x) => [x.it.itemId, x])), studies: { get: () => null }, guideFor: new Map(), verseText: '', get: pGet, detail: () => null,
      notes: [], inApp: [], termsHere: [], notesOf: () => here, onLink: () => undefined
    });
    expect(cards.map((c) => [c.pictures, c.questions, c.notes?.length, c.icon])).toEqual([[true, undefined, 2, 'camera']]);
    expect(cards[0]!.sub).toContain(t('reference.passageText.picturesSub', { count: 2 }));
  });
});

describe('the importer for Aquifer Open Study Notes', () => {
  const importer = { importer: 'aquifer-notes', source: 'BibleAquifer', granted_at: '2026-12-02T00:00:00Z' };

  it('offers Aquifer\'s languages, English first, and names what each makes', () => {
    const choices = importChoices('aquifer-notes');
    expect(choices[0]!.code).toBe('eng');
    expect(choices.map((c) => c.code).sort()).toEqual([...AOSN_LANGUAGES].sort());
    expect(importChoices('fia').length).toBeGreaterThan(choices.length);
    expect(importerName('aquifer-notes')).toBe('Aquifer Open Study Notes');
    expect(importedItemId('aquifer-notes', 'fra')).toBe('aosn.fra');
    expect(importedItemId('fia', 'fra')).toBe('fia.fra');
    expect(importerTexts('aquifer-notes', 'LangQuest').intro).toContain('LangQuest');
    expect(importedLine({ itemId: 'aosn.eng', count: 16923 })).toBe('16,923 notes');
    expect(importedLine({ itemId: 'aosn-people.eng', count: 124 })).toBe('124 people');
    expect(importedLine({ itemId: 'fia.eng', count: 1 })).toBe('1 study guide');
  });

  it('says that the source has something new, not a count the catalog cannot give', () => {
    const news = { ...importer, found: { eng: { added: 40, updated: 1 } } };
    expect(importerLine(news, null)).toBe('New at Bible Aquifer since your last import');
    expect(newsTexts(news, 'eng').line).toBe('In your library · new at Bible Aquifer');
    expect(newsTexts({ ...news, importer: 'fia' }).row).toBe('41 new or updated guides since your last import');
  });
});
