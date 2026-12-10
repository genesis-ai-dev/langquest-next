import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateDoc, type CollectionDoc, type LibraryDoc, type StudyDoc2 } from '@langquest-next/core';
import { addFilms, filmArgsProblem, filmCollection, filmsNamed, filmsOfMediaItems, filmsOfPericopes, type FiaMediaItem } from './fia-films-add';
import { fiaFilmOf, filmUrl } from './fia-films';

const H = (c: string) => c.repeat(64);
const A186 = filmUrl('a186');
const copies = { format: 'videoCopies@1' as const, videos: { [A186]: { mp4: { hash: H('a'), bytes: 3_200_000 }, jpg: { hash: H('b'), bytes: 20_000 }, seconds: 52.4 } } };
const films = fiaFilmOf(copies);
const words = (title: string, description: string | null = null, lang = 'eng') => ({ edges: [{ node: { title, description, language: { id: lang } } }] });

/** The synagogue group as FIA has it: film 186 before picture 284. */
const synagogue: FiaMediaItem = {
  id: '9186',
  mediaItemTranslations: { edges: [{ node: { title: 'Synagogue', description: null, language: { id: 'eng' } } }, { node: { title: 'Synagogue', description: null, language: { id: 'fra' } } }] },
  mediaAssets: {
    edges: [
      { node: { id: '186', assetType: { id: 'video' }, attachment: { url720p: A186, urlOriginal: 'https://example.org/original.mp4' }, mediaAssetTranslations: { edges: [{ node: { title: 'A synagogue', description: 'Inside', language: { id: 'eng' } } }, { node: { title: 'Une synagogue', description: 'Dedans', language: { id: 'fra' } } }] } } },
      { node: { id: '284', assetType: { id: 'photo' }, attachment: null, mediaAssetTranslations: words('Ruins') } }
    ]
  },
  pericopes: {
    edges: [
      { node: { book: { id: 'luk' }, startChapter: 13, startVerse: 10, endChapter: 13, endVerse: 17 } },
      { node: { book: { id: 'mrk' }, startChapter: 1, startVerse: 21, endChapter: 1, endVerse: 28 } }
    ]
  }
};
const trees: FiaMediaItem = {
  id: '385', mediaItemTranslations: words('Trees'), pericopes: synagogue.pericopes,
  mediaAssets: { edges: [{ node: { id: '1333', assetType: { id: 'photo' }, attachment: { url500: 'https://example.org/1333.jpg' }, mediaAssetTranslations: words('Fig') } }] }
};

/** A guide as the seed published it before 2026-12-08: the synagogue group with its picture and no film. */
function guide(lang = 'eng', ref = 'LUK 13:10-17'): StudyDoc2 {
  return {
    format: 'study@2', title: 'Luke 13:10–17', pattern: 'FIA', about: '', source: 'fia.bible', language: lang, ref, versification: H('e'),
    license: 'CC-BY-SA-4.0', credit: '© 2025 Word Collective',
    steps: [{ id: 'hear', title: 'Hear', text: 'Read [the synagogue](#m9186).', audio: { url: 'https://example.org/step1.mp3', hash: H('c'), format: 'mp3', seconds: 60 } }],
    resources: [
      { ref: 'm9186', kind: 'media', title: 'Synagogue', media: [{ id: '284', kind: 'photo', title: 'Ruins', caption: '', file: { url: 'https://example.org/284.jpg', hash: H('d'), format: 'jpg' } }] },
      { ref: 't1', kind: 'term', title: 'Sabbath' }
    ],
    terms: [{ id: 't1', term: 'Sabbath', body: 'The day of rest.' }],
    deps: []
  };
}

describe('adding FIA\'s films to the published guides', () => {
  it('finds each film group\'s passages, and leaves out groups with no film', () => {
    const byRef = filmsOfMediaItems([synagogue, trees]);
    expect([...byRef.keys()]).toEqual(['LUK 13:10-17', 'MRK 1:21-28']);
    expect(byRef.get('LUK 13:10-17')!.map((g) => g.id)).toEqual(['9186']);
    expect(byRef.get('LUK 13:10-17')![0]!.films).toEqual([expect.objectContaining({ id: '186', url: A186 })]);
    expect(byRef.get('LUK 13:10-17')![0]!.order).toEqual(['186', '284']);
    expect([...filmsNamed(byRef)]).toEqual([A186]);
    expect([...filmsNamed(byRef, new Set(['GEN 1:1-5']))]).toEqual([]);
  });

  it('reads the same groups from FIA\'s downloaded pericopes', () => {
    const json = JSON.parse(readFileSync(join(__dirname, '..', 'library', 'fia', 'pericope_gen-p2.json'), 'utf8')) as { pericope: Record<string, unknown> };
    const p = json.pericope as { mediaItems: { edges: unknown[] } };
    p.mediaItems.edges = [{ node: synagogue }, { node: trees }];
    const byRef = filmsOfPericopes([json]);
    expect([...byRef.keys()]).toEqual(['GEN 2:4-25']);
    expect(byRef.get('GEN 2:4-25')!.map((g) => g.id)).toEqual(['9186']);
  });

  it('puts the film where FIA puts it, with its phone copy, in the guide\'s language, and changes nothing else', () => {
    const before = guide('fra');
    const out = addFilms(before, filmsOfMediaItems([synagogue]).get('LUK 13:10-17')!, films)!;
    expect(out.films).toBe(1);
    expect(out.groups).toBe(0);
    const media = out.doc.resources[0]!.media!;
    expect(media.map((m) => m.id)).toEqual(['186', '284']);
    expect(media[0]).toEqual({ id: '186', kind: 'video', title: 'Une synagogue', caption: 'Dedans', file: { url: A186, format: 'mp4', lowHash: H('a'), lowBytes: 3_200_000, poster: H('b'), seconds: 52 } });
    expect(media[1]).toEqual(before.resources[0]!.media![0]);
    expect(out.doc.steps).toEqual(before.steps);
    expect(out.doc.terms).toEqual(before.terms);
    expect(out.doc.resources[1]).toEqual(before.resources[1]);
    expect(validateDoc(out.doc)).toBeNull();
    expect(before.resources[0]!.media).toHaveLength(1);
  });

  it('adds a film group the guide lacks after its last picture group, and changes nothing when the film is there', () => {
    const lacking = { ...guide(), resources: [guide().resources[1]!] };
    const out = addFilms(lacking, filmsOfMediaItems([synagogue]).get('LUK 13:10-17')!, films)!;
    expect(out.groups).toBe(1);
    expect(out.doc.resources.map((r) => r.ref)).toEqual(['m9186', 't1']);
    expect(out.doc.resources[0]!.media!.map((m) => m.id)).toEqual(['186']);
    expect(addFilms(out.doc, filmsOfMediaItems([synagogue]).get('LUK 13:10-17')!, films)).toBeNull();
  });

  it('names the copy of a film the guide shows without one, once the copy is made', () => {
    const groups = filmsOfMediaItems([synagogue]).get('LUK 13:10-17')!;
    const without = addFilms(guide(), groups, () => undefined)!.doc;
    expect(without.resources[0]!.media![0]!.file).toEqual({ url: A186, format: 'mp4' });
    const now = addFilms(without, groups, films)!;
    expect(now.films).toBe(1);
    expect(now.doc.resources[0]!.media![0]!.file.lowHash).toBe(H('a'));
  });

  it('replaces only the guides that gain a film in a new version of the collection', () => {
    const luke = guide();
    const other = guide('eng', 'GEN 2:4-25');
    const docs = new Map<string, LibraryDoc>([[H('1'), luke], [H('2'), other]]);
    const live: CollectionDoc = {
      format: 'collection@1', title: 'FIA', description: '', language: 'eng', pattern: 'FIA', versification: H('e'),
      entries: [{ ref: 'GEN 2:4-25', title: 'Genesis', doc: H('2') }, { ref: 'LUK 13:10-17', title: 'Luke', doc: H('1') }], deps: [H('2'), H('1'), H('e')]
    };
    const out = filmCollection(live, (h) => docs.get(h), filmsOfMediaItems([synagogue]), films)!;
    expect(out.guides).toBe(1);
    expect(out.films).toBe(1);
    expect(out.next.entries[0]).toEqual(live.entries[0]);
    expect(out.next.entries[1]!.doc).not.toBe(H('1'));
    expect(out.documents.map((d) => d.body.format)).toEqual(['study@2', 'collection@1']);
    expect(out.next.deps).toContain(out.next.entries[1]!.doc);
    expect(out.next.deps).not.toContain(H('1'));
    expect(filmCollection(live, (h) => docs.get(h), filmsOfMediaItems([trees]), films)).toBeNull();
  });

  it('refuses options it does not know', () => {
    expect(filmArgsProblem(['--dry-run', '--hosted', '--only', 'langquest.fia.eng'])).toBeNull();
    expect(filmArgsProblem(['--fia-files', 'x'])).toMatch(/does not know --fia-files/);
    expect(filmArgsProblem(['--only'])).toMatch(/--only needs a value/);
  });
});
