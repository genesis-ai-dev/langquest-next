// The videos a set of passages has (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md):
// each passage's articles in the team's dictionaries of videos, as the Dictionary pill finds them, and
// each article's phone copy and still picture. A book's download sheet says how many there are and how
// big; the passages kept on this phone take them along when videos download (StudyPrefetch.tsx). The
// same film in two languages of the dictionary is one file. The films the passages' study guides show
// count too (FIA's guides name LangQuest's phone copy of each film, scripts/fia-films.ts), and a film a
// guide and a dictionary both show is one file.
import { libraryUnitRange, versesInChapter, type TemplateDoc, type VersificationDoc } from '@langquest-next/core';
import { useMemo } from 'react';
import { useLibraryDocs } from '../library/useLibrary';
import { articleIn, articlesHere, dictionaryBooks, partFor } from '../reference/dictionaryModel';
import type { Ctx } from '../shell/ctx';
import { useDictionaries } from '../helps/useDictionaries';
import { guideFilmsOf, sameFilmsOnce, videoFilesOf, type KeptVideos, type VideoFile } from './keptVideosModel';
import { useStudyGuideSet } from './useStudyGuides';
import { useSlowly } from '../ui/useSlowly';
import type { StudyGuide } from './guides';

/** A set of passages' guides, and which passages have been looked up (useStudyGuides.ts `useStudyGuideSet`). */
export interface GuidesLookedUp { guides: ReadonlyMap<string, StudyGuide>; lookedUp: ReadonlySet<string> }

/** How far behind the language the looking up of guides may run (StudyPrefetch.tsx's). */
const FOLLOW_MS = 3000;

const NO_UNITS: readonly string[] = [];

/**
 * `guides`: the passages' guides when the caller has them looked up already (StudyPrefetch.tsx); else they are
 * looked up here, following the language a few seconds behind, as StudyPrefetch does, since a sync changes it
 * many times a second and matching a book's passages takes a while.
 */
export function useKeptVideos(ctx: Ctx, unitIds: readonly string[], on = true, given?: GuidesLookedUp): KeptVideos {
  const all = useDictionaries(ctx);
  const dicts = useMemo(() => (on ? all.filter((d) => d.dict.kind === 'videos') : []), [all, on]);
  const sel = ctx.language.state?.template?.value;
  const tdocs = useLibraryDocs(ctx.language.orgId, [dicts.length ? sel?.docHash : undefined]);
  const template = sel?.docHash ? (tdocs.get(sel.docHash) as TemplateDoc | null) : null;
  const v11n = template?.bible ? ((tdocs.get(template.bible.versification) as VersificationDoc | null) ?? null) : null;
  const ranges = useMemo(() => (dicts.length ? unitIds.map((u) => [u, libraryUnitRange(u, v11n ? (b, c) => versesInChapter(v11n, b, c) : undefined)] as const) : []),
    [dicts.length, unitIds, v11n]);
  const vdocs = useLibraryDocs(ctx.language.orgId, dicts.map((d) => d.dict.versification), { deps: false });
  // Each passage's book index in each dictionary: a book's passages share one.
  const bookFor = useMemo(() => ranges.map(([u, r]) => [u, r, dictionaryBooks(dicts, r, v11n, vdocs.get)] as const), [ranges, dicts, v11n, vdocs.get]);
  const books = useLibraryDocs(ctx.language.orgId, [...new Set(bookFor.flatMap(([, , m]) => [...m.values()]))], { deps: false });
  const get = (h: string | null | undefined) => (h ? books.get(h) ?? vdocs.get(h) : null);
  const here = bookFor.map(([u, r, m]) => [u, dicts.map((d) => ({ d, words: articlesHere(d, m.get(d.itemId), r, v11n, get) }))] as const);
  const parts = useLibraryDocs(ctx.language.orgId, [...new Set(here.flatMap(([, list]) => list.flatMap(({ d, words }) => (words ?? []).map((w) => partFor(d.dict, w.id)))))], { deps: false });
  const slow = useSlowly(ctx.language.state, FOLLOW_MS);
  const own = useStudyGuideSet(ctx, on && !given ? unitIds : NO_UNITS, { state: slow ?? ctx.language.state });
  const guides = given ?? own;
  const ready = here.every(([, list]) => list.every(({ d, words }) => words !== null && words.every((w) => !!parts.get(partFor(d.dict, w.id)))))
    && (!on || unitIds.every((u) => guides.lookedUp.has(u)));
  const dictFilms = new Map(here.map(([u, list]) => [u, videoFilesOf(list.flatMap(({ d, words }) => (words ?? []).map((w) => articleIn(parts.get(partFor(d.dict, w.id)), w.id))))]));
  const found = (on ? unitIds : NO_UNITS).flatMap((u) => {
    const guide = guides.guides.get(u);
    const files = sameFilmsOnce(dictFilms.get(u) ?? [], guide ? guideFilmsOf([guide]) : []);
    return files.length ? [[u, files] as const] : [];
  });
  // The same map while the same files are named, so what follows it (the downloads ahead) runs only when they change.
  const sig = found.map(([u, files]) => `${u}:${files.map((f) => f.hash).join('+')}`).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `sig` names every passage and file
  const byUnit = useMemo(() => new Map<string, VideoFile[]>(found.map(([u, f]) => [u, f])), [sig]);
  return { byUnit, ready };
}
