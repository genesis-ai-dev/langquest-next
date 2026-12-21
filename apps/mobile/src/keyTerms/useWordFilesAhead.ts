// The key-word recordings and pictures a set of kept passages takes along
// (docs/offline-content-plan.md section 8): of each key-word list the
// passage's download includes, the recordings of the words linked to its
// chapters (wordFilesModel.ts). Loaded by WordFilesFinder.tsx only where
// study files are kept, since it reads the key-word lists.
import type { ContentTypeId } from '@langquest-next/core';
import { useMemo } from 'react';
import type { Ctx } from '../shell/ctx';
import { chaptersOf, unitCoordinates } from '../sources/model';
import { isStoredFormat } from '../storage/storedFormat';
import type { GuideFile } from '../study/guideFilesAhead';
import { teamLanguages } from '../reference/languages';
import { useKeyWordLists } from './useKeyWordLists';
import { wordFilesByChapter, wordFilesFor } from './wordFilesModel';

/** The passages' key-word recordings by passage, and whether every list has been read. */
export interface WordFilesAhead { byUnit: Map<string, GuideFile[]>; ready: boolean }

/** Does this passage's download include this type, for this item (`useContentChoice`)? */
export type UnitIncludes = (unitId: string, type: ContentTypeId, itemId?: string) => boolean;

export function useWordFilesAhead(ctx: Ctx, unitIds: readonly string[], includes: UnitIncludes): WordFilesAhead {
  const { lists, loading } = useKeyWordLists(ctx);
  // Each list's links are read once, not once a passage. Only the pictures in the team's languages, or in none, come.
  const languagesKey = teamLanguages(ctx.org.state, ctx.language.state, ctx.language.languageId).join(',');
  const indexes = useMemo(() => lists.map((l) => ({ itemId: l.itemId, byChapter: wordFilesByChapter(l.words, languagesKey.split(',')) })), [lists, languagesKey]);
  const byUnit = useMemo(() => {
    const out = new Map<string, GuideFile[]>();
    for (const unitId of unitIds) {
      const range = unitCoordinates(unitId);
      if (!range) continue;
      const chapters = chaptersOf(range);
      const files = new Map<string, GuideFile>();
      for (const list of indexes) {
        if (!includes(unitId, 'helps', list.itemId)) continue;
        for (const f of wordFilesFor(list.byChapter, range.book, chapters)) {
          if (isStoredFormat(f.format) && !files.has(f.hash)) files.set(f.hash, { hash: f.hash, format: f.format, ...(f.url ? { url: f.url } : {}) });
        }
      }
      if (files.size) out.set(unitId, [...files.values()]);
    }
    return out;
  }, [unitIds, indexes, includes]);
  return useMemo(() => ({ byUnit, ready: !loading }), [byUnit, loading]);
}
