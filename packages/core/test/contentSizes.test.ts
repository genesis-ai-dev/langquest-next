import { documentSizeOf, isDocumentSize, sizeByType, SIZES_VERSION } from '../src/contentSizes';
import type { LibraryDoc } from '../src/libraryDocs';

// How much a document brings with it, by type (docs/offline-content-plan.md section 5): the
// server keeps what `documentSizeOf` says of each document, and a phone sums a request's.

const h = (c: string) => c.repeat(64);

const sourceBook = {
  format: 'sourceBook@1', book: 'MAT',
  chapters: [
    { chapter: 1, verses: [], audio: { url: 'https://example.org/mat1.mp3', hash: h('a'), bytes: 4_000_000 } },
    { chapter: 2, verses: [], audio: { url: 'https://example.org/mat2.mp3', bytes: 3_000_000 } },
    { chapter: 3, verses: [], audio: { url: 'https://example.org/mat3.mp3' } },
    { chapter: 4, verses: [] }
  ]
} as unknown as LibraryDoc;

const guide = {
  format: 'study@2', title: 'Matthew 1', language: 'en',
  steps: [{ id: 's1', title: 'Hear', text: '', audio: { hash: h('1'), format: 'mp3', bytes: 500_000 } }, { id: 's2', title: 'Learn', text: '', audio: { hash: h('2'), format: 'mp3' } }],
  resources: [{ id: 'r1', title: 'Map', media: [
    { kind: 'image', file: { hash: h('3'), lowHash: h('4'), format: 'jpg', bytes: 80_000 } },
    { kind: 'video', file: { url: 'https://example.org/film.mp4', lowHash: h('5'), lowBytes: 9_000_000, poster: h('6') } }
  ] }],
  terms: []
} as unknown as LibraryDoc;

describe('a document\'s size', () => {
  it('leaves out the files a phone already has, so a size is what is still to fetch', () => {
    const size = documentSizeOf(sourceBook, 0, undefined, (f) => f.hash === h('a') || f.url === 'https://example.org/mat3.mp3');
    expect(size.text).toBe(0);
    expect(size.files).toEqual([{ type: 'bible-audio', chapter: 2, bytes: 3_000_000, files: 1, unsized: 0 }]);
  });

  it('counts a source book\'s recordings a chapter at a time, and says which have no size', () => {
    const size = documentSizeOf(sourceBook, 250_000);
    expect(size).toEqual({
      v: SIZES_VERSION, type: 'bible-text', text: 250_000,
      files: [
        { type: 'bible-audio', chapter: 1, bytes: 4_000_000, files: 1, unsized: 0 },
        { type: 'bible-audio', chapter: 2, bytes: 3_000_000, files: 1, unsized: 0 },
        { type: 'bible-audio', chapter: 3, bytes: 0, files: 1, unsized: 1 }
      ]
    });
    expect(isDocumentSize(size)).toBe(true);
  });

  it('puts a guide\'s films under videos and the rest under guides', () => {
    const size = documentSizeOf(guide, 20_000);
    expect(size.type).toBe('guides');
    expect(size.files).toEqual([
      { type: 'guides', bytes: 580_000, files: 3, unsized: 1 },
      { type: 'videos', bytes: 9_000_000, files: 2, unsized: 1 }
    ]);
  });

  it('takes a size the server found for a file that names none, and never over one the document names', () => {
    const size = documentSizeOf(guide, 20_000, (f) => (f.hash === h('2') ? 700_000 : f.hash === h('1') ? 1 : undefined));
    expect(size.files[0]).toEqual({ type: 'guides', bytes: 1_280_000, files: 3, unsized: 0 });
    // A size that is not a whole number above nothing is no size.
    expect(documentSizeOf(guide, 20_000, () => -5).files[0]!.unsized).toBe(1);
  });

  it('gives setup and unknown formats no type of their own', () => {
    expect(documentSizeOf({ format: 'labels@1' } as unknown as LibraryDoc, 900)).toEqual({ v: SIZES_VERSION, type: 'setup', text: 900, files: [] });
    expect(documentSizeOf({ format: 'maps@9' } as unknown as LibraryDoc, 900).type).toBe('setup');
  });
});

describe('a request\'s size by type', () => {
  const sizes = [documentSizeOf(sourceBook, 250_000), documentSizeOf(guide, 20_000)];

  it('sums text and files under each type', () => {
    const all = sizeByType(sizes);
    expect(all['bible-text']).toEqual({ bytes: 250_000, files: 0, unsized: 0 });
    expect(all['bible-audio']).toEqual({ bytes: 7_000_000, files: 3, unsized: 1 });
    expect(all.guides).toEqual({ bytes: 600_000, files: 3, unsized: 1 });
    expect(all.videos).toEqual({ bytes: 9_000_000, files: 2, unsized: 1 });
    expect(all.helps).toEqual({ bytes: 0, files: 0, unsized: 0 });
  });

  it('counts only the chapters asked for, and the book\'s text whole', () => {
    const some = sizeByType(sizes, new Set([2, 3]));
    expect(some['bible-audio']).toEqual({ bytes: 3_000_000, files: 2, unsized: 1 });
    expect(some['bible-text'].bytes).toBe(250_000);
    // Files with no chapter are not a book's chapters: they count whatever was asked.
    expect(some.guides.files).toBe(3);
  });

  it('leaves out what it cannot read', () => {
    const later = { v: SIZES_VERSION, type: 'maps', text: 5, files: [{ type: 'maps', bytes: 9, files: 1, unsized: 0 }, { type: 'constructor', bytes: 9, files: 1, unsized: 0 }] };
    expect(Object.values(sizeByType([later as never])).every((s) => s.bytes === 0)).toBe(true);
    expect(isDocumentSize({ ...later, v: 99 })).toBe(false);
    expect(isDocumentSize({ v: SIZES_VERSION, type: 'guides', text: -1, files: [] })).toBe(false);
    expect(isDocumentSize(null)).toBe(false);
  });
});
