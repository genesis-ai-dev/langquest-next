// The videos a set of passages has (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md):
// each passage's articles in the team's dictionaries of videos, as the Dictionary pill finds them, and
// each article's phone copy and still picture. A book's download sheet says how many there are and how
// big; the passages kept on this phone take them along when videos download (StudyPrefetch.tsx). The
// same film in two languages of the dictionary is one file.
import { libraryUnitRange, versesInChapter, type TemplateDoc, type VersificationDoc } from '@langquest-next/core';
import { useMemo } from 'react';
import { useLibraryDocs } from '../library/useLibrary';
import { articleIn, articlesHere, dictionaryBooks, partFor } from '../reference/dictionaryModel';
import type { Ctx } from '../shell/ctx';
import { useDictionaries } from '../helps/useDictionaries';
import { videoFilesOf, type VideoFile } from './keptVideosModel';

export function useKeptVideos(ctx: Ctx, unitIds: readonly string[], on = true): { byUnit: Map<string, VideoFile[]>; ready: boolean } {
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
  const ready = here.every(([, list]) => list.every(({ d, words }) => words !== null && words.every((w) => !!parts.get(partFor(d.dict, w.id)))));
  const found = here.flatMap(([u, list]) => {
    const files = videoFilesOf(list.flatMap(({ d, words }) => (words ?? []).map((w) => articleIn(parts.get(partFor(d.dict, w.id)), w.id))));
    return files.length ? [[u, files] as const] : [];
  });
  // The same map while the same files are named, so what follows it (the downloads ahead) runs only when they change.
  const sig = found.map(([u, files]) => `${u}:${files.map((f) => f.hash).join('+')}`).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `sig` names every passage and file
  const byUnit = useMemo(() => new Map<string, VideoFile[]>(found.map(([u, f]) => [u, f])), [sig]);
  return { byUnit, ready };
}
