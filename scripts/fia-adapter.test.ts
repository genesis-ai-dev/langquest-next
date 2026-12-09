import { readFileSync } from 'node:fs';
import { parseRef, validateDoc } from '@langquest-next/core';
import { fiaLanguages, fiaPericope, fiaRef, fiaStudyDoc, withFiaFiles } from './fia-adapter';

// The FIA API's own material for Genesis 2:4-25, the copy the seed reads.
const GEN_P2: unknown = JSON.parse(readFileSync(new URL('../library/fia/pericope_gen-p2.json', import.meta.url), 'utf8'));
const ENG = 'a'.repeat(64);

describe('FIA adapter', () => {
  const doc = fiaStudyDoc(GEN_P2, 'eng', ENG)!;

  it('makes a valid study document numbered in English', () => {
    expect(validateDoc(doc)).toBeNull();
    expect(doc.ref).toBe('GEN 2:4-25');
    expect(doc.title).toBe('Genesis 2:4–25');
    expect(doc.versification).toBe(ENG);
    expect(doc.deps).toEqual([ENG]);
    // FIA is CC BY-SA 4.0: every guide carries its attribution where readers see the source.
    expect(doc.source).toBe('fia.bible · English · © 2025 Word Collective, CC BY-SA 4.0');
    expect(doc.language).toBe('eng');
  });

  it('keeps the six steps in order, with phases and the smallest audio', () => {
    expect(doc.steps.map((s) => s.id)).toEqual(['hear', 'stage', 'scenes', 'embody', 'gaps', 'speak']);
    expect(doc.steps.map((s) => s.phase)).toEqual(['Familiarize', 'Familiarize', 'Internalize', 'Internalize', 'Articulate', 'Articulate']);
    expect(doc.steps[0]!.title).toBe('Hear and Heart');
    expect(doc.steps[0]!.text).toMatch(/^Hear Genesis 2:4-25/);
    expect(doc.steps[0]!.audio).toEqual({ url: 'https://s3.amazonaws.com/cbbt-er.public/pericopes/eng/gen/p2/s1/v1/vbr6.mp3', seconds: 38 });
    expect(doc.steps.every((s) => s.audio?.url?.endsWith('/vbr6.mp3'))).toBe(true);
  });

  it('carries the pictures, the map and the glossary', () => {
    expect(doc.resources.map((r) => r.ref)).toEqual(['m302', 'm385', 'm386', 'm387', 'c47', 't63', 't173', 't174', 't187']);
    expect(doc.resources.find((r) => r.ref === 'c47')).toMatchObject({ kind: 'map', title: 'Garden of Eden' });
    expect(doc.terms.find((t) => t.id === 't63')).toMatchObject({
      term: 'heaven', hint: 'the visible sky or the place where God lives', audioUrl: 'https://s3.amazonaws.com/cbbt-er.public/terms/audio/eng/t63/v1/vbr4.mp3'
    });
    expect(doc.terms.every((t) => t.body.length > 0)).toBe(true);
  });

  it('means what the app read from the API before the library (steps, resources, glossary)', () => {
    // The app used to parse this JSON itself; these are the facts its tests held it to.
    expect(doc.steps.map((st) => st.id)).toEqual(['hear', 'stage', 'scenes', 'embody', 'gaps', 'speak']);
    expect(doc.steps[0]!.title).toBe('Hear and Heart');
    expect(doc.steps[1]!.audio?.url).toMatch(/^https:/);
    expect(doc.resources.map((r) => r.ref).sort()).toEqual(['c47', 'm302', 'm385', 'm386', 'm387', 't173', 't174', 't187', 't63']);
    expect(doc.about.length).toBeGreaterThan(20);
    expect(doc.terms.find((t) => t.id === 't63')?.body).toMatch(/^The word heaven/);
  });

  it('makes one document per language FIA renders, and none for others', () => {
    expect(fiaLanguages(GEN_P2).map((l) => l.id)).toEqual(['cmn', 'eng', 'fra', 'hin', 'por']);
    const fra = fiaStudyDoc(GEN_P2, 'fra', ENG)!;
    expect(validateDoc(fra)).toBeNull();
    expect(fra.title).toBe('Genèse 2:4–25');
    expect(fra.source).toBe('fia.bible · French · © 2025 Word Collective, CC BY-SA 4.0');
    expect(fra.steps[0]!.text).not.toBe(doc.steps[0]!.text);
    expect(fiaStudyDoc(GEN_P2, 'deu', ENG)).toBeNull();
  });

  it('gives a step with no title in its language the English title, else its own name', () => {
    const blank = structuredClone(GEN_P2) as typeof GEN_P2;
    const fra = (blank as { pericope: { pericopeTranslations: { edges: { node: { language: { id: string }; stepRenderings: { edges: { node: { stepTranslation: { title: string | null } | null } }[] } } }[] } } })
      .pericope.pericopeTranslations.edges.find((e) => e.node.language.id === 'fra')!.node;
    fra.stepRenderings.edges[0]!.node.stepTranslation = { title: null };
    fra.stepRenderings.edges[1]!.node.stepTranslation = null;
    const doc = fiaStudyDoc(blank, 'fra', ENG)!;
    expect(validateDoc(doc)).toBeNull();
    expect(doc.steps[0]!.title).toBe('Hear and Heart');
    const eng = (blank as { pericope: { pericopeTranslations: { edges: { node: { language: { id: string } } }[] } } }).pericope.pericopeTranslations;
    eng.edges = eng.edges.filter((e) => e.node.language.id !== 'eng');
    expect(fiaStudyDoc(blank, 'fra', ENG)!.steps[0]!.title).toBe('Hear and heart');
  });

  it('keeps verse portions and chapter crossings in the ref', () => {
    const p = fiaPericope(GEN_P2);
    expect(fiaRef({ ...p, book: { id: 'jdg' }, startChapter: 5, startVerse: 11, startPortion: 'b', endChapter: 5, endVerse: 18, endPortion: null })).toBe('JDG 5:11b-18');
    expect(fiaRef({ ...p, book: { id: '1sa' }, startChapter: 3, startVerse: 15, endChapter: 4, endVerse: 1, endPortion: 'a' })).toBe('1SA 3:15-4:1a');
    expect(parseRef('1SA 3:15-4:1a')).toEqual({ book: '1SA', start: { chapter: 3, verse: 15 }, end: { chapter: 4, verse: 1 } });
  });
});

// FIA deletes a step's recording when it publishes a newer version of it (Luke, 2026-12-02): LangQuest keeps the files.
describe('FIA guides with the files LangQuest keeps', () => {
  const plain = fiaStudyDoc(GEN_P2, 'eng', ENG)!;
  const kept = new Map<string, { hash: string; format: string }>();
  const fileOf = (url: string) => {
    if (url.includes('/s6/')) return undefined;
    const f = { hash: String(kept.size % 10).repeat(64), format: url.endsWith('.mp3') ? 'mp3' : 'jpg' };
    kept.set(url, f);
    return f;
  };
  const doc = withFiaFiles(plain, fileOf);

  it('is a valid study@2 that says FIA\'s licence and credit outright, and reads the same', () => {
    expect(validateDoc(doc)).toBeNull();
    expect(doc).toMatchObject({ format: 'study@2', title: plain.title, ref: plain.ref, versification: ENG, source: plain.source, license: 'CC-BY-SA-4.0', credit: '© 2025 Word Collective' });
    expect(doc.deps).toEqual([ENG]);
    expect(doc.steps.map((s) => [s.id, s.title, s.text])).toEqual(plain.steps.map((s) => [s.id, s.title, s.text]));
    expect(doc.resources.map((r) => r.ref)).toEqual(plain.resources.map((r) => r.ref));
  });

  it('names each file LangQuest keeps by hash beside FIA\'s address, and leaves the rest at the address', () => {
    const first = plain.steps[0]!.audio!;
    expect(doc.steps[0]!.audio).toEqual({ url: first.url, ...kept.get(first.url!), seconds: first.seconds });
    // A file LangQuest does not keep stays at FIA's address alone.
    expect(doc.steps[5]!.audio).toEqual({ url: plain.steps[5]!.audio!.url, seconds: plain.steps[5]!.audio!.seconds });
    const picture = doc.resources.find((r) => r.ref === 'm387')!.media![0]!;
    expect(picture.file).toEqual({ url: plain.resources.find((r) => r.ref === 'm387')!.media![0]!.url, ...kept.get(picture.file.url!) });
    const term = doc.terms.find((t) => t.id === 't63')!;
    expect(term.audio).toEqual({ url: 'https://s3.amazonaws.com/cbbt-er.public/terms/audio/eng/t63/v1/vbr4.mp3', ...kept.get(term.audio!.url!) });
  });

  it('leaves a film at FIA\'s address, and leaves out a picture with no address', () => {
    const json = JSON.parse(JSON.stringify(GEN_P2)) as { pericope: { mediaItems: { edges: { node: { mediaAssets: { edges: { node: { assetType: { id: string } } }[] } } }[] } } };
    json.pericope.mediaItems.edges[0]!.node.mediaAssets.edges[0]!.node.assetType.id = 'video';
    const film = withFiaFiles(fiaStudyDoc(json, 'eng', ENG)!, fileOf).resources[0]!.media![0]!;
    expect(film.kind).toBe('video');
    expect(film.file.hash).toBeUndefined();
    const noAddress = { ...plain, resources: [{ ref: 'c1', kind: 'map' as const, title: 'Map', media: [{ id: 'c1', kind: 'map' as const, title: 'Map', caption: '' }] }] };
    const out = withFiaFiles(noAddress, fileOf);
    expect(out.resources).toEqual([{ ref: 'c1', kind: 'map', title: 'Map', media: [] }]);
    expect(validateDoc(out)).toBeNull();
  });

  it('keeps a film FIA names by its sizes, with LangQuest\'s phone copy beside its address', () => {
    // FIA's films have a 720-line and a 480-line file and no 500-pixel one: reading only that left every film out (until 2026-12-08).
    const json = JSON.parse(JSON.stringify(GEN_P2)) as { pericope: { mediaItems: { edges: { node: { mediaAssets: { edges: { node: { id: string; assetType: { id: string }; attachment: unknown } }[] } } }[] } } };
    const asset = json.pericope.mediaItems.edges[0]!.node.mediaAssets.edges[0]!.node;
    const url = 'https://s3.amazonaws.com/cbbt-er.public/media/videos/a183/720p.mp4';
    asset.assetType.id = 'video';
    asset.attachment = { urlOriginal: 'https://s3.amazonaws.com/cbbt-er.public/media/videos/a183/original.mp4', url720p: url, url480p: url.replace('720p', '480p') };
    const study1 = fiaStudyDoc(json, 'eng', ENG)!;
    expect(study1.resources[0]!.media![0]).toMatchObject({ kind: 'video', url });
    const copy = { mp4: { hash: 'c'.repeat(64), bytes: 3_200_000 }, jpg: { hash: 'd'.repeat(64), bytes: 20_000 }, seconds: 66.9 };
    const withCopy = withFiaFiles(study1, fileOf, (u) => (u === url ? copy : undefined));
    expect(withCopy.resources[0]!.media![0]!.file).toEqual({ url, format: 'mp4', lowHash: copy.mp4.hash, lowBytes: copy.mp4.bytes, poster: copy.jpg.hash, seconds: 67 });
    expect(validateDoc(withCopy)).toBeNull();
    // With no copy yet, the film plays from FIA's address alone.
    expect(withFiaFiles(study1, fileOf).resources[0]!.media![0]!.file).toEqual({ url, format: 'mp4' });
  });

  it('leaves out a key word FIA has not put into the guide\'s language, which study@2 cannot name', () => {
    // FIA's "jews" (t77) has a Chinese translation with no word in it (December 2026): no title, no term, no body.
    const untranslated = {
      ...plain,
      resources: [...plain.resources, { ref: 't77', kind: 'term' as const, title: '' }],
      terms: [...plain.terms, { id: 't77', term: '', body: '', audioUrl: 'https://s3.amazonaws.com/cbbt-er.public/terms/audio/cmn/t77/v1/vbr4.mp3' }]
    };
    const out = withFiaFiles(untranslated, fileOf);
    expect(out.resources.map((r) => r.ref)).toEqual(plain.resources.map((r) => r.ref));
    expect(out.terms.map((t) => t.id)).toEqual(plain.terms.map((t) => t.id));
    expect(validateDoc(out)).toBeNull();
  });
});
