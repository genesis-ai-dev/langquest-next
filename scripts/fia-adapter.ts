/**
 * FIA study material into library documents (docs/library.md).
 *
 * FIA (Familiarize, Internalize, Articulate, fia.bible) sends each pericope
 * as GraphQL JSON: per language, six step renderings of markdown with audio,
 * plus the pictures, map and Master Glossary terms the text links to
 * (`#m387`, `#c47`, `#t63`). `fiaStudyDoc` turns one of those into a
 * `study@1` document, with the same meaning the app gives it today
 * (`fiaGuideFromApi` and `fiaGlossaryFromApi` in apps/mobile/src/study/fia.ts):
 * the same step ids, phases and purposes, the smallest audio encoding, and
 * resources as media, then maps, then terms. FIA numbers verses as English
 * Bibles do, so every guide names the English versification.
 *
 * With LangQuest keeping FIA's files (`--fia-files`, scripts/fia-files.ts), `withFiaFiles` makes
 * the guide a `study@2` that names each file by hash beside FIA's address
 * (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md).
 *
 * Pure: JSON in, document out. `scripts/library-seed.ts` reads the files.
 */
import { formatRef, usfmOf, withDeps, type MediaRef, type StudyDoc, type StudyDoc2, type StudyFilmFile, type StudyResourceDoc } from '@langquest-next/core';
import type { FiaFileOf } from './fia-files';
import type { FiaFilmOf } from './fia-films';

/** FIA's holder, and its licence as its Aquifer releases state them (github.com/BibleAquifer/FIATranslationGuide). */
export const FIA_CREDIT = '© 2025 Word Collective';
export const FIA_ATTRIBUTION = `${FIA_CREDIT}, CC BY-SA 4.0`;
/** The same licence as LangQuest names it (core license.ts): a guide adapted from FIA's keeps it. */
export const FIA_LICENSE = 'CC-BY-SA-4.0';

const FIA_ABOUT =
  'FIA takes the team through six steps for each passage, in audio and text, before anyone drafts: Familiarize, then Internalize, then Articulate. Each step asks you to listen to the passage again. Answers and notes the team adds stay with the passage, so reviewers can see the study behind the draft.';

/** FIA's steps by their API identifier; the ids are the app's, because study records point at them. */
export const FIA_STEPS: Record<string, { id: string; phase: string; purpose: string }> = {
  'hear-and-heart': { id: 'hear', phase: 'Familiarize', purpose: 'Hear the passage in more than one translation, then talk about it together.' },
  'setting-the-stage': { id: 'stage', phase: 'Familiarize', purpose: 'Where the passage sits in the bigger story, and its culture, history and places.' },
  'defining-the-scenes': { id: 'scenes', phase: 'Internalize', purpose: 'Frame the passage: its scenes, settings and people. Draw or build them.' },
  'embodying-the-text': { id: 'embody', phase: 'Internalize', purpose: 'Act the passage out twice: first straight through, then stopping to ask how people feel.' },
  'filling-the-gaps': { id: 'gaps', phase: 'Articulate', purpose: "The words to choose, with the key terms in FIA's Master Glossary." },
  'speaking-the-word': { id: 'speak', phase: 'Articulate', purpose: 'Tell it in your own language, together, until everyone agrees on a version.' }
};

/** "hear-and-heart" -> "Hear and heart". */
const stepName = (id: string) => id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** About 140 words a minute, with room for the pauses FIA asks for (the app's estimate). */
const secondsFor = (words: number) => Math.round(words / 2.2);

// ---- the API's shape (only what is read) ------------------------------------------

export type Edges<T> = { edges: { node: T }[] };
export type ByLanguage = { language: { id: string; nameEnglish?: string } };

export interface FiaPericopeJson {
  id: string;
  startChapter: number;
  startVerse: number;
  startPortion?: string | null;
  endChapter: number;
  endVerse: number;
  endPortion?: string | null;
  book: { id: string };
  pericopeTranslations: Edges<ByLanguage & {
    bookTranslation?: { title: string } | null;
    stepRenderings: Edges<{
      step: { uniqueIdentifier: string };
      stepTranslation: { title: string | null } | null;
      /** Some queries ask only for the plain text; it reads as markdown too. */
      textAsMarkdown?: string | null;
      textPlain?: string | null;
      textWordCount: number;
      audioUrlVbr6?: string | null;
    }>;
  }>;
  mediaItems: Edges<{
    id: string;
    mediaItemTranslations: Edges<ByLanguage & { title: string; description: string | null }>;
    mediaAssets: Edges<{
      id: string;
      assetType: { id: string };
      /** A picture's sizes (`ImageAttachment`) or a film's (`VideoAttachment`, which has no `url500`). */
      attachment: { url500?: string | null; url720p?: string | null; url480p?: string | null; urlOriginal?: string | null } | null;
      mediaAssetTranslations: Edges<ByLanguage & { title: string; description: string | null }>;
    }>;
  }>;
  map: Edges<{ id: string; mapTranslations: Edges<ByLanguage & { title: string; imageUrl1500: string | null }> }>;
  terms: Edges<{
    id: string;
    termTranslations: Edges<ByLanguage & { translatedTerm: string; descriptionHint: string | null; textPlain: string | null; audioUrlVbr4?: string | null }>;
  }>;
}

/** The pericope in a file as the API returns it (`{ pericope }`), or the pericope itself. */
export function fiaPericope(json: unknown): FiaPericopeJson {
  const p = (json as { pericope?: unknown }).pericope ?? json;
  if (!p || typeof p !== 'object' || !('pericopeTranslations' in p)) throw new Error('not an FIA pericope');
  return p as FiaPericopeJson;
}

/**
 * The text in one language. Pictures, maps and terms are often translated
 * into fewer languages than the steps, so those fall back to English, then
 * to whatever there is (the app falls back to the first).
 */
/**
 * A film's address: its 720-line file, the one the Video Bible Dictionary names too, so both find
 * LangQuest's one phone copy of it (`scripts/fia-films.ts`); else its 480-line file, else the original.
 * FIA's films have no 500-pixel size; reading only that left every film out of LangQuest's guides
 * until 2026-12-08.
 */
export function filmAddress(a: { url720p?: string | null; url480p?: string | null; urlOriginal?: string | null; url500?: string | null } | null | undefined): string | undefined {
  return a?.url720p || a?.url480p || a?.urlOriginal || a?.url500 || undefined;
}

export const inLanguage = <T extends ByLanguage>(edges: Edges<T>, lang: string): T | undefined => {
  const nodes = edges.edges.map((e) => e.node);
  return nodes.find((n) => n.language.id === lang) ?? nodes.find((n) => n.language.id === 'eng') ?? nodes[0];
};

/** The languages a pericope's steps are rendered in, with their English names. */
export function fiaLanguages(json: unknown): { id: string; name: string }[] {
  return fiaPericope(json).pericopeTranslations.edges
    .filter(({ node }) => node.stepRenderings.edges.length > 0)
    .map(({ node }) => ({ id: node.language.id, name: node.language.nameEnglish ?? node.language.id }));
}

/** The pericope's range in English numbering, portions kept: "GEN 2:4-25", "JDG 5:1-11a". */
export function fiaRef(p: Pick<FiaPericopeJson, 'book' | 'startChapter' | 'startVerse' | 'startPortion' | 'endChapter' | 'endVerse' | 'endPortion'>): string {
  const book = usfmOf(p.book.id);
  const start = `${p.startChapter}:${p.startVerse}${p.startPortion ?? ''}`;
  const end = `${p.endVerse}${p.endPortion ?? ''}`;
  if (p.startChapter === p.endChapter && p.startVerse === p.endVerse && (p.startPortion ?? '') === (p.endPortion ?? '')) return `${book} ${start}`;
  return p.startChapter === p.endChapter ? `${book} ${start}-${end}` : `${book} ${start}-${p.endChapter}:${end}`;
}

/** "Genesis 2:4–25", in the language's own book name, as the app titles a guide. */
function fiaTitle(p: FiaPericopeJson, bookTitle: string): string {
  const range = formatRef({ book: '', start: { chapter: p.startChapter, verse: p.startVerse }, end: { chapter: p.endChapter, verse: p.endVerse } }).trim();
  return `${bookTitle} ${range.replace('-', '–')}`;
}

/**
 * One FIA pericope in one language as a `study@1` document, numbered in the
 * English versification (`englishVersification` is that document's hash).
 * Null when FIA has no steps for the pericope in that language.
 */
export function fiaStudyDoc(json: unknown, lang: string, englishVersification: string): StudyDoc | null {
  const p = fiaPericope(json);
  const rendering = p.pericopeTranslations.edges.map((e) => e.node).find((n) => n.language.id === lang);
  if (!rendering || rendering.stepRenderings.edges.length === 0) return null;
  // A few renderings have no step title (Bislama Mark 1, 2025): take the English one, else the step's own name.
  const english = p.pericopeTranslations.edges.map((e) => e.node).find((n) => n.language.id === 'eng');
  const englishTitle = (step: string) => english?.stepRenderings.edges.find((e) => e.node.step.uniqueIdentifier === step)?.node.stepTranslation?.title;
  const steps: StudyDoc['steps'] = rendering.stepRenderings.edges.map(({ node }) => {
    const info = FIA_STEPS[node.step.uniqueIdentifier];
    const step = node.step.uniqueIdentifier;
    return {
      id: info?.id ?? step,
      title: node.stepTranslation?.title || englishTitle(step) || stepName(step),
      ...(info ? { phase: info.phase } : {}),
      purpose: info?.purpose ?? '',
      text: node.textAsMarkdown ?? node.textPlain ?? '',
      audio: { ...(node.audioUrlVbr6 ? { url: node.audioUrlVbr6 } : {}), seconds: secondsFor(node.textWordCount) }
    };
  });
  const media: StudyResourceDoc[] = p.mediaItems.edges.map(({ node }) => {
    const t = inLanguage(node.mediaItemTranslations, lang);
    return {
      ref: `m${node.id}`, kind: 'media', title: t?.title ?? 'Pictures', ...(t?.description ? { description: t.description } : {}),
      media: node.mediaAssets.edges.map(({ node: a }) => {
        const at = inLanguage(a.mediaAssetTranslations, lang);
        const film = a.assetType.id === 'video';
        const url = (film ? filmAddress(a.attachment) : a.attachment?.url500) ?? undefined;
        return { id: a.id, kind: film ? 'video' : 'photo', title: at?.title ?? '', caption: at?.description ?? '', ...(url ? { url } : {}) };
      })
    };
  });
  const maps: StudyResourceDoc[] = p.map.edges.map(({ node }) => {
    const t = inLanguage(node.mapTranslations, lang);
    const title = t?.title ?? 'Map';
    return { ref: `c${node.id}`, kind: 'map', title, media: [{ id: `c${node.id}`, kind: 'map', title, caption: '', ...(t?.imageUrl1500 ? { url: t.imageUrl1500 } : {}) }] };
  });
  const termResources: StudyResourceDoc[] = [];
  const terms: StudyDoc['terms'] = [];
  for (const { node } of p.terms.edges) {
    const t = inLanguage(node.termTranslations, lang);
    termResources.push({ ref: `t${node.id}`, kind: 'term', title: t?.translatedTerm ?? '', ...(t?.descriptionHint ? { description: t.descriptionHint } : {}) });
    terms.push({
      id: `t${node.id}`,
      term: t?.translatedTerm ?? '',
      ...(t?.descriptionHint ? { hint: t.descriptionHint } : {}),
      body: t?.textPlain ?? '',
      ...(t?.audioUrlVbr4 ? { audioUrl: t.audioUrlVbr4 } : {})
    });
  }
  const languageName = rendering.language.nameEnglish ?? lang;
  return withDeps<StudyDoc>({
    format: 'study@1',
    title: fiaTitle(p, rendering.bookTranslation?.title ?? usfmOf(p.book.id)),
    pattern: 'FIA',
    about: FIA_ABOUT,
    // FIA is CC BY-SA 4.0 and asks for attribution; the source line is what readers see.
    source: `fia.bible · ${languageName} · ${FIA_ATTRIBUTION}`,
    language: lang,
    ref: fiaRef(p),
    versification: englishVersification,
    steps,
    resources: [...media, ...maps, ...termResources],
    terms,
    deps: []
  });
}

/**
 * A film as a guide names it: FIA's address, with LangQuest's phone copy of it beside it, when there
 * is one, with its size, length and still picture, so a phone can keep it with the passage where the
 * admin lets videos download
 * (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md, amended 2026-12-08).
 */
export function fiaFilmFile(url: string, filmOf: FiaFilmOf): StudyFilmFile {
  const c = filmOf(url);
  return { url, format: 'mp4', ...(c ? { lowHash: c.mp4.hash, lowBytes: c.mp4.bytes, ...(c.jpg ? { poster: c.jpg.hash } : {}), ...(c.seconds ? { seconds: Math.round(c.seconds) } : {}) } : {}) };
}

/**
 * An FIA guide as `study@2`: each step recording, picture, map and term recording LangQuest keeps
 * (`fileOf`) named by hash beside FIA's address, so a phone plays LangQuest's copy and FIA's
 * address stands in only when that cannot come. A file LangQuest does not keep stays at the
 * address alone, and a film at its address with LangQuest's phone copy beside it (`filmOf`); a picture or map with no address at all is left out, as `study@2` names
 * every one by address or hash. So is a key word FIA has not put into the guide's language, which
 * has no word there (FIA's "israel" and "jews" in Chinese and Indonesian, "sacrifice" in French,
 * December 2026): `study@2` names every row and every glossary entry, and a link to it in the text
 * reads as plain words (apps/mobile/src/study/guideMatch.ts `glossaryEntryOf`). FIA's licence and
 * credit are said outright, as the guide editor reads them (apps/mobile/src/guides/draftModel.ts).
 */
export function withFiaFiles(doc: StudyDoc, fileOf: FiaFileOf, filmOf: FiaFilmOf = () => undefined): StudyDoc2 {
  const ref = (url: string, seconds?: number): MediaRef => {
    const f = fileOf(url);
    return { url, ...(f ? { hash: f.hash, format: f.format, ...(f.bytes ? { bytes: f.bytes } : {}) } : {}), ...(seconds !== undefined ? { seconds } : {}) };
  };
  const film = (url: string) => fiaFilmFile(url, filmOf);
  return withDeps<StudyDoc2>({
    format: 'study@2',
    title: doc.title,
    pattern: doc.pattern,
    about: doc.about,
    source: doc.source,
    language: doc.language,
    ref: doc.ref,
    versification: doc.versification,
    license: FIA_LICENSE,
    credit: FIA_CREDIT,
    steps: doc.steps.map((s) => ({
      id: s.id, title: s.title, ...(s.phase ? { phase: s.phase } : {}), ...(s.purpose !== undefined ? { purpose: s.purpose } : {}), text: s.text,
      ...(s.audio?.url ? { audio: ref(s.audio.url, s.audio.seconds) } : {})
    })),
    resources: doc.resources.filter((r) => r.title).map((r) => ({
      ref: r.ref, kind: r.kind, title: r.title, ...(r.description ? { description: r.description } : {}),
      ...(r.media ? {
        media: r.media.flatMap((m) => (m.url ? [{ id: m.id, kind: m.kind, title: m.title, caption: m.caption, file: m.kind === 'video' ? film(m.url) : ref(m.url) }] : []))
      } : {})
    })),
    terms: doc.terms.filter((t) => t.term).map((t) => ({ id: t.id, term: t.term, ...(t.hint ? { hint: t.hint } : {}), body: t.body, ...(t.audioUrl ? { audio: ref(t.audioUrl) } : {}) })),
    deps: []
  });
}
