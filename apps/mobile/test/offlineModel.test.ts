import { emptyLanguageState, type LanguageState, type OrgState, type SourceBookDoc, type SourceDoc } from '@langquest-next/core';
import type { SourceOption } from '../src/sources/model';
import {
  audioFormatOf, bbKey, bibleBrainTextKey, bookHashesFor, libAudioKey, libraryTextKey, offlineOptions, sourceHashes, textAheadOptions, textWantsByUnit,
  wantedChapters, wantsByUnit
} from '../src/sources/offlineModel';

/**
 * Which source audio a phone wants to keep (src/sources/offlineModel.ts):
 * the offline scope, the sources whose document allows keeping, and the
 * chapters of those inside the scope.
 */
const H = (c: string) => c.repeat(64);
const state = emptyLanguageState();

const source = (over: Partial<SourceDoc> = {}): SourceDoc => ({
  format: 'source@1', name: 'BSB', abbreviation: 'BSB', language: 'eng', versification: H('a'),
  provider: { kind: 'library' }, offline: 'allowed', copyright: {}, books: [{ book: 'GEN', name: 'Genesis', doc: H('b') }], deps: [], ...over
});
const book: SourceBookDoc = {
  format: 'sourceBook@1', book: 'GEN', deps: [],
  chapters: [
    { chapter: 1, audio: { url: 'https://x/gen1.m4a', hash: H('1'), format: 'm4a' } as never },
    { chapter: 2, audio: { url: 'https://x/gen2.mp3' } as never },
    { chapter: 3, audio: { hash: H('3') } as never },
    { chapter: 4 }
  ]
};

/** An organization library with these source items, each at the version given. */
function org(items: Record<string, string>, recommended: string[] = []): Pick<OrgState, 'library' | 'recommendations'> {
  const reg = <T>(value: T) => ({ value, hlc: '1:0:a' });
  const library = Object.fromEntries(Object.entries(items).map(([itemId, docHash]) => [itemId, {
    kind: reg('source'), name: reg(itemId), description: reg(''), copiedFrom: reg(null), subscription: reg(null), pinned: reg(null),
    sharing: reg({ shared: false, subscribable: false }), archived: reg(false),
    versions: { v1: { eventId: 'v1', hlc: '1:0:a', docHash } }
  }]));
  return {
    library: library as unknown as OrgState['library'],
    recommendations: Object.fromEntries(recommended.map((id) => [id, reg(true)])) as OrgState['recommendations']
  };
}

describe('which sources are offered for keeping', () => {
  const get = (docs: Record<string, SourceDoc>) => (h: string) => docs[h] ?? null;

  it('only a source whose document says offline is allowed; a stream-only source is never downloaded', () => {
    const o = org({ keep: H('1'), stream: H('2') }, ['keep', 'stream']);
    const options = offlineOptions(o, state, [], get({ [H('1')]: source(), [H('2')]: source({ offline: 'stream', name: 'Stream' }) }));
    expect(options.map((x) => [x.itemId, x.from, x.name])).toEqual([['keep', 'organization', 'BSB']]);
  });

  it("includes the person's own library picks, but not a Bible Brain pick or a document that is not a source", () => {
    const o = org({ mine: H('1'), notSource: H('2') });
    const docs = { [H('1')]: source({ name: 'Mine' }), [H('2')]: { format: 'timing@1' } as never };
    const mine = [
      { itemId: 'mine', kind: 'library' }, { itemId: 'notSource', kind: 'library' }, { itemId: 'bb', kind: 'biblebrain', bibleId: 'ENG' }
    ];
    expect(offlineOptions(o, state, mine, get(docs)).map((x) => [x.itemId, x.from])).toEqual([['mine', 'mine']]);
    expect(sourceHashes(o, state, mine)).toEqual(new Set([H('1'), H('2')]));
  });

  it('a document not on the phone yet leaves its source out until it arrives', () => {
    expect(offlineOptions(org({ keep: H('1') }, ['keep']), state, [], () => null)).toEqual([]);
    expect(offlineOptions(null, state, [], () => null)).toEqual([]);
    expect(sourceHashes(undefined, state, [])).toEqual(new Set());
  });
});

describe("which Bibles' text is read ahead", () => {
  const fromBibleBrain = (offline: SourceDoc['offline']) =>
    source({ provider: { kind: 'biblebrain', bibleId: 'ENGWEB', text: { OT: 'ENGWEBO_ET', NT: 'ENGWEBN_ET' } }, offline, books: [{ book: 'GEN', name: 'Genesis' }] });
  const lib = (itemId: string, doc: SourceDoc): SourceOption => ({ itemId, kind: 'library', from: 'organization', name: itemId, abbreviation: itemId, language: 'eng', doc, docHash: H('1') });
  const pick = (itemId: string, text: boolean): SourceOption =>
    ({ itemId, kind: 'biblebrain', from: 'mine', name: itemId, abbreviation: itemId, language: 'eng', bible: { offline: { text, audio: true } } as never });

  it("a library edition from Bible Brain that phones may keep, and a person's pick whose text FCBH lets phones keep", () => {
    const options = textAheadOptions(
      [lib('web', fromBibleBrain('allowed')), lib('esv', fromBibleBrain('stream')), lib('bsb', source())],
      [pick('mine', true), pick('streamed', false)]
    );
    // A library Bible's text is its books' documents, which the Bible pass brings: it is not read here.
    expect(options.map((o) => o.itemId)).toEqual(['web', 'mine']);
  });
});

describe('which chapters are wanted', () => {
  const lib: SourceOption = { itemId: 'keep', kind: 'library', from: 'organization', name: 'BSB', abbreviation: 'BSB', language: 'eng', doc: source(), docHash: H('1') };
  const docs = new Map<string, unknown>([[H('b'), book]]);

  it('names only the book documents for books the scope is in', () => {
    expect(bookHashesFor(['item/GEN.1', 'item/EXO.1', 'u-opaque'], [lib])).toEqual(new Set([H('b')]));
    expect(bookHashesFor(['item/EXO.1'], [lib])).toEqual(new Set());
  });

  it('a library chapter is wanted when it has a link; by its hash when it has one, else by its link', () => {
    const wants = wantedChapters(['item/GEN.1.1-2.3'], [lib], docs);
    expect(wants).toEqual([
      { key: `lib:${H('1')}`, url: 'https://x/gen1.m4a', hash: H('1'), format: 'm4a', book: 'GEN', chapter: 1 },
      { key: 'url:https://x/gen2.mp3', url: 'https://x/gen2.mp3', format: 'mp3', book: 'GEN', chapter: 2 }
    ]);
  });

  it('wants nothing when the book document has not arrived, the passage is unreadable, or the chapter has no audio', () => {
    expect(wantedChapters(['item/GEN.1'], [lib], new Map())).toEqual([]);
    expect(wantedChapters(['u-opaque'], [lib], docs)).toEqual([]);
    expect(wantedChapters(['item/GEN.4.1-4.2'], [lib], docs)).toEqual([]);
  });

  it('a library chapter named only by its hash is wanted as the organization\'s own file (a DBL Bible\'s recording)', () => {
    expect(wantedChapters(['item/GEN.3.1-3.2'], [lib], docs)).toEqual([
      { key: `lib:${H('3')}`, hash: H('3'), orgFile: true, format: 'mp3', book: 'GEN', chapter: 3 }
    ]);
  });

  it('a Bible Brain option wants each chapter of the audio fileset for the book, and none where there is no audio', () => {
    const bible = {
      bibleId: 'ENGESV', name: 'ESV', abbreviation: 'ESV', language: 'eng', languageName: 'English', text: {}, audio: { OT: 'ENGESVO2DA' },
      timestamps: {}, books: [], copyright: {}, offline: { text: false, audio: true }
    };
    const bb = { itemId: 'bb', kind: 'biblebrain', from: 'mine', name: 'ESV', abbreviation: 'ESV', language: 'eng', bible } as unknown as SourceOption;
    expect(wantedChapters(['item/GEN.1.1-2.3'], [bb], docs).map((w) => [w.key, w.fileset])).toEqual([
      [bbKey('ENGESVO2DA', 'GEN', 1), 'ENGESVO2DA'], [bbKey('ENGESVO2DA', 'GEN', 2), 'ENGESVO2DA']
    ]);
    expect(wantedChapters(['item/MAT.1.1-1.5'], [bb], docs)).toEqual([]);
  });
});

// Each passage's reference audio, for its download button to count (decision amended 2026-11-23).
describe("each passage's reference audio", () => {
  const lib: SourceOption = { itemId: 'keep', kind: 'library', from: 'organization', name: 'BSB', abbreviation: 'BSB', language: 'eng', doc: source(), docHash: H('1') };
  const docs = new Map<string, unknown>([[H('b'), book]]);
  const read = { sources: false, books: false };

  it('says which chapters each passage wants, and wants each chapter once however many passages share it', () => {
    const { wants, perUnit, unknown } = wantsByUnit(['item/GEN.1.1-1.5', 'item/GEN.1.6-2.3', 'u-opaque'], [lib], docs, read);
    expect(perUnit.get('item/GEN.1.1-1.5')).toEqual([`lib:${H('1')}`]);
    expect(perUnit.get('item/GEN.1.6-2.3')).toEqual([`lib:${H('1')}`, 'url:https://x/gen2.mp3']);
    // A passage with no place in the Bible wants nothing, and that is known.
    expect(perUnit.get('u-opaque')).toEqual([]);
    expect(wants.map((w) => w.key)).toEqual([`lib:${H('1')}`, 'url:https://x/gen2.mp3']);
    expect(unknown).toEqual(new Set());
  });

  it("cannot say what a passage wants while a document it needs is neither here nor readable", () => {
    // The book document is missing and could not be read (offline): not known. Read and not there: it wants nothing.
    expect(wantsByUnit(['item/GEN.1'], [lib], new Map(), { sources: false, books: true }).unknown).toEqual(new Set(['item/GEN.1']));
    expect(wantsByUnit(['item/GEN.1'], [lib], new Map(), read)).toMatchObject({ unknown: new Set(), perUnit: new Map([['item/GEN.1', []]]) });
    // A source document missing and unreadable: every passage with a place in the Bible is unknown; one with none is not.
    expect(wantsByUnit(['item/GEN.1', 'u-opaque'], [], new Map(), { sources: true, books: false }).unknown).toEqual(new Set(['item/GEN.1']));
    // A book of another source, or a passage in a book the source lacks, needs no document.
    expect(wantsByUnit(['item/EXO.1'], [lib], new Map(), { sources: false, books: true }).unknown).toEqual(new Set());
  });
});

// Each passage's Bible text, counted by its download beside its audio
// (docs/decisions/2026-12-16-a-downloads-sheet-counts-by-the-lists-types.md).
describe("each passage's Bible text", () => {
  const lib: SourceOption = { itemId: 'keep', kind: 'library', from: 'organization', name: 'BSB', abbreviation: 'BSB', language: 'eng', doc: source(), docHash: H('1') };
  const bible = {
    bibleId: 'ENGWEB', name: 'WEB', abbreviation: 'WEB', language: 'eng', languageName: 'English', text: { OT: 'ENGWEBO_ET' }, audio: {},
    timestamps: {}, books: [], copyright: {}, offline: { text: true, audio: false }
  };
  const bb = { itemId: 'web', kind: 'biblebrain', from: 'mine', name: 'WEB', abbreviation: 'WEB', language: 'eng', bible } as unknown as SourceOption;

  it("wants a library Bible's book document once, and each chapter of a Bible Brain text the passage is in", () => {
    const { wants, perUnit } = textWantsByUnit(['item/GEN.1.1-1.5', 'item/GEN.1.6-2.3', 'u-opaque', 'item/MAT.1.1-1.5'], [lib], [bb]);
    expect(perUnit.get('item/GEN.1.1-1.5')).toEqual([libraryTextKey(H('b')), bibleBrainTextKey('ENGWEBO_ET', 'GEN', 1)]);
    expect(perUnit.get('item/GEN.1.6-2.3')).toEqual([libraryTextKey(H('b')), bibleBrainTextKey('ENGWEBO_ET', 'GEN', 1), bibleBrainTextKey('ENGWEBO_ET', 'GEN', 2)]);
    // No place in the Bible, or a book neither Bible has: nothing.
    expect(perUnit.get('u-opaque')).toEqual([]);
    expect(perUnit.get('item/MAT.1.1-1.5')).toEqual([]);
    expect([...wants.values()]).toEqual([
      { key: libraryTextKey(H('b')), book: 'GEN', hash: H('b') },
      { key: bibleBrainTextKey('ENGWEBO_ET', 'GEN', 1), book: 'GEN', fileset: 'ENGWEBO_ET', chapter: 1 },
      { key: bibleBrainTextKey('ENGWEBO_ET', 'GEN', 2), book: 'GEN', fileset: 'ENGWEBO_ET', chapter: 2 }
    ]);
  });

  it("wants only the Bibles whose text the passage's choice takes, and never a Bible Brain edition's own document", () => {
    const onlyAudio = textWantsByUnit(['item/GEN.1'], [lib], [bb], (_u, _o, what) => what === 'audio');
    expect(onlyAudio.perUnit.get('item/GEN.1')).toEqual([]);
    const onlyWeb = textWantsByUnit(['item/GEN.1'], [lib], [bb], (_u, o) => o.itemId === 'web');
    expect(onlyWeb.perUnit.get('item/GEN.1')).toEqual([bibleBrainTextKey('ENGWEBO_ET', 'GEN', 1)]);
    // LangQuest's edition from Bible Brain is a library Bible whose text comes from Bible Brain: not a book document.
    const edition: SourceOption = { ...lib, doc: source({ provider: { kind: 'biblebrain', bibleId: 'ENGWEB', text: { OT: 'ENGWEBO_ET' } } }) };
    expect(textWantsByUnit(['item/GEN.1'], [edition], []).perUnit.get('item/GEN.1')).toEqual([]);
  });
});

describe('keys and formats', () => {
  it('names a file by hash when it has one and by link otherwise; formats outside m4a and wav are mp3', () => {
    expect(libAudioKey({ hash: H('1'), url: 'u' })).toBe(`lib:${H('1')}`);
    expect(libAudioKey({ url: 'u' })).toBe('url:u');
    expect(bbKey('F', 'GEN', 3)).toBe('bb:F:GEN:3');
    expect([audioFormatOf('m4a'), audioFormatOf('wav'), audioFormatOf('ogg'), audioFormatOf(undefined)]).toEqual(['m4a', 'wav', 'mp3', 'mp3']);
  });
});
