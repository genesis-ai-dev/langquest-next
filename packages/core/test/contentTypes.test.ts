import { describe, expect, it } from 'vitest';
import { CONTENT_FORMATS, CONTENT_TYPES, contentFilesOf, contentRightsOf, contentType, contentTypeIdReads, contentTypeOfFormat, isContentTypeId } from '../src/contentTypes';
import type { LibraryDoc } from '../src/libraryDocs';
import { libraryFilesOf, libraryLinksOf, STARTING_COPY_FORMATS } from '../src/libraryInUse';
import { offerContentType } from '../src/orgCommands';
import { applyReferenceEvent, contentTypeOffered, contentTypeSwitches, emptyReferenceState } from '../src/references';
import { buildRecordFixture } from './fixtures';

/**
 * The types of reference material (docs/offline-content-plan.md section 3). Why these tests:
 * material with no type would be on no row of a download's sheet, so nobody could include it
 * or leave it out, and a file `contentFilesOf` misses would download unsized or not at all.
 */

const h = (c: string) => c.repeat(64).slice(0, 64);

describe('the table of types', () => {
  it('gives each type an id that reads, once, and a name', () => {
    const ids = CONTENT_TYPES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of CONTENT_TYPES) {
      expect(contentTypeIdReads(t.id)).toBe(true);
      expect(t.nameKey).toMatch(/^contentTypes\.name\.[A-Za-z]+$/);
      expect(contentType(t.id)).toBe(t);
    }
  });

  it('starts every type on except videos, for a person and for a language', () => {
    expect(CONTENT_TYPES.filter((t) => !t.startsOn).map((t) => t.id)).toEqual(['videos']);
    expect(CONTENT_TYPES.filter((t) => !t.languageStartsOn).map((t) => t.id)).toEqual(['videos']);
  });

  it('names a type a split came from only when it is one of the table', () => {
    for (const t of CONTENT_TYPES as readonly { id: string; from?: string }[]) if (t.from !== undefined) expect(isContentTypeId(t.from)).toBe(true);
  });

  it('knows no type it was not given, and reads a later build\'s id as a word', () => {
    expect(contentType('maps')).toBeNull();
    expect(isContentTypeId('maps')).toBe(false);
    expect(contentTypeIdReads('maps')).toBe(true);
    for (const bad of ['', 'Maps', 'a b', '__proto__', 'x'.repeat(33), 5, null, undefined]) expect(contentTypeIdReads(bad)).toBe(false);
    expect(contentType('__proto__')).toBeNull();
    expect(contentType('constructor')).toBeNull();
  });
});

describe('a document\'s type', () => {
  it('gives every format a starting copy may carry a type or says it is setup', () => {
    expect([...CONTENT_FORMATS].sort()).toEqual([...STARTING_COPY_FORMATS].sort());
    for (const f of CONTENT_FORMATS) {
      const type = contentTypeOfFormat(f);
      expect(type === 'setup' || isContentTypeId(type)).toBe(true);
    }
  });

  it('puts a language\'s setup outside the types, and reads no other format', () => {
    for (const f of ['template@1', 'template@2', 'flow@1', 'versification@1', 'names@1', 'labels@1']) expect(contentTypeOfFormat(f)).toBe('setup');
    expect(contentTypeOfFormat('source@1')).toBe('bible-text');
    expect(contentTypeOfFormat('collection@1')).toBe('guides');
    expect(contentTypeOfFormat('dictionaryPart@1')).toBe('helps');
    expect(contentTypeOfFormat('film@9')).toBeNull();
    expect(contentTypeOfFormat('toString')).toBeNull();
    expect(contentTypeOfFormat(undefined)).toBeNull();
  });
});

const study2: LibraryDoc = {
  format: 'study@2', title: 'Luke 1', pattern: 'FIA', about: '', source: '', language: 'eng', deps: [],
  steps: [
    { id: 's1', title: 'Hear', text: '', audio: { hash: h('a'), url: 'https://files.example/s1.mp3', format: 'mp3' } },
    { id: 's2', title: 'Hear again', text: '', audio: { url: 'https://files.example/s2.mp3' } }
  ],
  resources: [{
    ref: 'r1', kind: 'media', title: 'Pictures', media: [
      { id: 'm1', kind: 'photo', title: '', caption: '', file: { hash: h('b'), lowHash: h('c') } },
      { id: 'm2', kind: 'video', title: '', caption: '', file: { url: 'https://files.example/film-720.mp4', lowHash: h('d'), lowBytes: 4_000_000, poster: h('e') } },
      { id: 'm3', kind: 'video', title: '', caption: '', file: { url: 'https://files.example/other.mp4' } }
    ]
  }],
  terms: [{ id: 't1', term: 'mercy', body: '', audio: { hash: h('a'), format: 'mp3' } }, { id: 't2', term: 'grace', body: '', audio: { hash: h('8') } }]
};

describe('the files a document names', () => {
  it('names a guide\'s recordings and pictures as guides and its films as videos, each once', () => {
    const files = contentFilesOf(study2);
    expect(files).toEqual([
      { type: 'guides', role: 'audio', hash: h('a'), format: 'mp3', url: 'https://files.example/s1.mp3' },
      { type: 'guides', role: 'audio', url: 'https://files.example/s2.mp3' },
      // A phone takes the picture's smaller copy.
      { type: 'guides', role: 'picture', hash: h('c'), format: 'jpg' },
      { type: 'videos', role: 'film', hash: h('d'), format: 'mp4', url: 'https://files.example/film-720.mp4', bytes: 4_000_000 },
      { type: 'videos', role: 'poster', hash: h('e'), format: 'jpg' },
      { type: 'videos', role: 'film', url: 'https://files.example/other.mp4' },
      // The word's recording that is the step's too is one file.
      { type: 'guides', role: 'audio', hash: h('8'), format: 'm4a' }
    ]);
  });

  it('names everything that passes between phones today, and more', () => {
    const named = contentFilesOf(study2);
    for (const f of libraryFilesOf(study2)) expect(named.some((n) => n.hash === f.hash && n.format === f.format)).toBe(true);
    for (const url of libraryLinksOf(study2)) expect(named.some((n) => n.url === url)).toBe(true);
    expect(named.filter((n) => n.type === 'videos').length).toBe(3);
  });

  it('names a first-format guide\'s files by address', () => {
    const doc: LibraryDoc = {
      format: 'study@1', title: '', pattern: 'FIA', about: '', source: '', language: 'eng', ref: 'LUK 1:1-4', versification: h('f'), deps: [h('f')],
      steps: [{ id: 's1', title: '', text: '', audio: { url: 'https://fia.example/s1.mp3' } }],
      resources: [{ ref: 'r', kind: 'media', title: '', media: [{ id: 'm', kind: 'map', title: '', caption: '', url: 'https://fia.example/map.jpg' }, { id: 'v', kind: 'video', title: '', caption: '', url: 'https://fia.example/v.mp4' }] }],
      terms: [{ id: 't', term: '', body: '', audioUrl: 'https://fia.example/t.mp3' }]
    };
    expect(contentFilesOf(doc).map((f) => [f.type, f.role, f.url])).toEqual([
      ['guides', 'audio', 'https://fia.example/s1.mp3'],
      ['guides', 'picture', 'https://fia.example/map.jpg'],
      ['videos', 'film', 'https://fia.example/v.mp4'],
      ['guides', 'audio', 'https://fia.example/t.mp3']
    ]);
  });

  it('names a source book\'s recordings as Bible audio, a chapter each', () => {
    const doc: LibraryDoc = {
      format: 'sourceBook@1', book: 'MAT', deps: [],
      chapters: [
        { chapter: 1, verses: [[1, 1, 'The book']], audio: { hash: h('1') } },
        { chapter: 2, audio: { url: 'https://cdn.example/MAT_2.mp3' } },
        { chapter: 3, verses: [[1, 1, 'In those days']] },
        { chapter: 4, audio: { hash: h('4'), format: 'm4a' } }
      ]
    };
    expect(contentFilesOf(doc)).toEqual([
      { type: 'bible-audio', role: 'audio', hash: h('1'), format: 'mp3', chapter: 1 },
      { type: 'bible-audio', role: 'audio', url: 'https://cdn.example/MAT_2.mp3', chapter: 2 },
      { type: 'bible-audio', role: 'audio', hash: h('4'), format: 'm4a', chapter: 4 }
    ]);
  });

  it('names a key-word list\'s recordings, a set\'s pictures and a dictionary\'s films', () => {
    const words: LibraryDoc = { format: 'material@1', kind: 'key_terms', title: 'Words', deps: [], terms: [{ id: 't1', term: 'mercy', gloss: '', audio: { url: 'https://fia.example/t1.mp3' } }, { id: 't2', term: 'grace', gloss: '', audio: { hash: h('9') } }] };
    expect(contentFilesOf(words)).toEqual([
      { type: 'helps', role: 'audio', url: 'https://fia.example/t1.mp3' },
      { type: 'helps', role: 'audio', hash: h('9'), format: 'm4a' }
    ]);
    const pictures: LibraryDoc = { format: 'helpBook@1', book: 'JHN', deps: [], rows: [{ id: 'a', ref: '1:1', text: 'A lamp', picture: 'https://ubs.example/lamp.jpg' }, { id: 'b', ref: '8:12', text: 'A lamp', picture: 'https://ubs.example/lamp.jpg' }, { id: 'c', ref: '1:2', text: 'A note' }] };
    expect(contentFilesOf(pictures)).toEqual([{ type: 'helps', role: 'picture', url: 'https://ubs.example/lamp.jpg' }]);
    // LangQuest's copy beside the address (docs/offline-content-plan.md section 8): named by hash, with its size, once.
    const copy = { hash: h('5'), format: 'jpg', bytes: 120_000 };
    const kept: LibraryDoc = { format: 'helpBook@1', book: 'JHN', deps: [], rows: [{ id: 'a', ref: '1:1', text: 'A lamp', picture: 'https://ubs.example/lamp.jpg', pictureFile: copy }, { id: 'b', ref: '8:12', text: 'A lamp', picture: 'https://ubs.example/lamp.jpg', pictureFile: copy }] };
    expect(contentFilesOf(kept)).toEqual([{ type: 'helps', role: 'picture', hash: h('5'), format: 'jpg', url: 'https://ubs.example/lamp.jpg', bytes: 120_000 }]);
    expect(libraryFilesOf(kept)).toEqual([{ hash: h('5'), format: 'jpg', kind: 'words' }]);
    expect(libraryFilesOf(pictures)).toEqual([]);
    const part: LibraryDoc = { format: 'dictionaryPart@1', deps: [], entries: [{ id: 'e1', headword: 'ark', body: '', video: { url: 'https://v.example/ark.mp4', lowHash: h('7'), lowBytes: 9, poster: 'https://v.example/ark.jpg' } }, { id: 'e2', headword: 'altar', body: '' }] };
    expect(contentFilesOf(part)).toEqual([
      { type: 'videos', role: 'film', hash: h('7'), format: 'mp4', url: 'https://v.example/ark.mp4', bytes: 9 },
      { type: 'videos', role: 'poster', url: 'https://v.example/ark.jpg' }
    ]);
  });

  it('names nothing for a document with no files, or an address that is not https', () => {
    expect(contentFilesOf({ format: 'names@1', name: '', description: '', language: 'eng', books: [], deps: [] })).toEqual([]);
    const doc: LibraryDoc = { format: 'helpBook@1', book: 'JHN', deps: [], rows: [{ id: 'a', ref: '1:1', text: '', picture: 'http://plain.example/x.jpg' }, { id: 'b', ref: '1:2', text: '', picture: 'file:///etc/passwd' }] };
    expect(contentFilesOf(doc)).toEqual([]);
  });
});

describe('what a licence allows', () => {
  const source = (provider: Extract<LibraryDoc, { format: 'source@1' }>['provider'], offline: 'allowed' | 'stream'): LibraryDoc =>
    ({ format: 'source@1', name: '', abbreviation: '', language: 'eng', versification: h('f'), provider, offline, copyright: {}, books: [], deps: [] });

  it('lets an open item be kept, passed on and shared', () => {
    expect(contentRightsOf({ itemId: 'bsb', doc: source({ kind: 'library' }, 'allowed') })).toEqual({ keep: true, pass: true, leaveOrganization: true });
    expect(contentRightsOf({ itemId: 'fia.eng' })).toEqual({ keep: true, pass: true, leaveOrganization: true });
    expect(contentRightsOf({})).toEqual({ keep: true, pass: true, leaveOrganization: true });
  });

  it('never passes Bible Brain on, and keeps it only where FCBH allows', () => {
    const bb = { kind: 'biblebrain', bibleId: 'ENGESV' } as const;
    expect(contentRightsOf({ itemId: 'esv', doc: source(bb, 'allowed') })).toMatchObject({ keep: true, pass: false });
    expect(contentRightsOf({ itemId: 'esv', doc: source(bb, 'stream') })).toMatchObject({ keep: false, pass: false });
  });

  it('keeps a DBL Bible inside its organization', () => {
    expect(contentRightsOf({ itemId: 'dbl.abc123', doc: source({ kind: 'library' }, 'allowed') })).toEqual({ keep: true, pass: true, leaveOrganization: false });
  });
});

describe('the switches for a language', () => {
  const reg = (value: boolean) => ({ value, hlc: '001800000000000:000000:dA', eventId: 'e' });
  const on = (s: { id: string; offered: boolean }[]) => s.filter((x) => x.offered).map((x) => x.id);

  it('offers every type but videos until an admin chooses', () => {
    expect(on(contentTypeSwitches(null, null))).toEqual(['bible-text', 'bible-audio', 'guides', 'helps']);
    expect(on(contentTypeSwitches({}, {}))).toEqual(['bible-text', 'bible-audio', 'guides', 'helps']);
  });

  it('lets a language narrow what the organization offers, and never widen it', () => {
    const org = { contentTypes: { 'bible-audio': reg(false) } };
    expect(contentTypeOffered(org, { contentTypes: { 'bible-audio': reg(true) } }, 'bible-audio')).toBe(false);
    expect(contentTypeOffered(null, { contentTypes: { guides: reg(false) } }, 'guides')).toBe(false);
    expect(contentTypeOffered(null, { contentTypes: { videos: reg(true) } }, 'videos')).toBe(true);
    expect(contentTypeOffered({ contentTypes: { videos: reg(false) } }, { contentTypes: { videos: reg(true) } }, 'videos')).toBe(false);
    // The switches say where it was stopped, so a language's screen can say the organization turned it off.
    expect(contentTypeSwitches(org, { contentTypes: { 'bible-audio': reg(true) } }).find((s) => s.id === 'bible-audio')).toEqual({ id: 'bible-audio', organization: false, language: true, offered: false });
  });

  it('reads the videos setting this replaces until the language says otherwise', () => {
    const was = (value: 'always' | 'never' | 'person') => ({ videoDownloads: { value, hlc: '001800000000000:000000:dA', eventId: 'v' } });
    expect(contentTypeOffered(null, was('always'), 'videos')).toBe(true);
    expect(contentTypeOffered(null, was('person'), 'videos')).toBe(true);
    expect(contentTypeOffered(null, was('never'), 'videos')).toBe(false);
    expect(contentTypeOffered(null, { ...was('always'), contentTypes: { videos: reg(false) } }, 'videos')).toBe(false);
    expect(contentTypeOffered(null, { ...was('never'), contentTypes: { videos: reg(true) } }, 'videos')).toBe(true);
  });

  it('offers no type it does not know, and is not fooled by a word every object has', () => {
    expect(contentTypeOffered(null, { contentTypes: { maps: reg(true) } }, 'maps')).toBe(false);
    expect(contentTypeOffered(null, null, 'constructor')).toBe(false);
    expect(on(contentTypeSwitches({ contentTypes: JSON.parse('{"__proto__":{"guides":{"value":false,"hlc":"1","eventId":"x"}}}') }, null))).toContain('guides');
  });

  it('folds each event as a register per type, in any order', () => {
    const events = buildRecordFixture().filter((e) => e.type === 'v1.ContentTypeOffered');
    expect(events.length).toBeGreaterThan(2);
    const fold = (list: typeof events) => { const s = emptyReferenceState(); for (const e of list) applyReferenceEvent(s, e); return s.contentTypes; };
    const forward = fold(events);
    expect(fold([...events].reverse())).toEqual(forward);
    expect(fold([...events, ...events])).toEqual(forward);
    // A later build's type is kept, though this one shows no row for it.
    expect(Object.keys(forward ?? {}).sort()).toEqual(['bible-audio', 'maps', 'videos']);
  });

  it('builds the organization\'s event only when it changes something this build knows', () => {
    expect(offerContentType(null, 'videos', true)).toEqual([]);
    expect(offerContentType(null, 'videos', false).map((e) => [e.type, e.payload])).toEqual([['v1.OrgContentTypeOffered', { type: 'videos', offered: false }]]);
    expect(offerContentType({ contentTypes: { videos: reg(false) } }, 'videos', false)).toEqual([]);
    expect(offerContentType(null, 'maps', false)).toEqual([]);
  });
});
