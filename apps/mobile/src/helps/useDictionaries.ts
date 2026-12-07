// The dictionaries a team has (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md):
// those recommended to the language, as a key word's Look it up and the
// recording screen's Dictionary pill find them. It reads the library itself,
// not through the reference screens' models, so a screen that only asks
// whether there is one does not load those models.
import { libraryItems, recommendedFor } from '@langquest-next/core';
import { useMemo } from 'react';
import { useLibrary, useLibraryDocs } from '../library/useLibrary';
import type { DictionaryHere } from '../reference/dictionaryModel';
import type { Ctx } from '../shell/ctx';

export function useDictionaries(ctx: Ctx): DictionaryHere[] {
  const lib = useLibrary(ctx);
  const state = ctx.language.state;
  // A dictionary reaches the team when it is recommended to it (reference/helpItemsModel.ts `reachesWhenChosen`).
  const offered = recommendedFor(ctx.org.state?.recommendations, state);
  const items = libraryItems(ctx.org.state?.library ?? {}, 'material').filter((it) => it.current && !it.archived && offered.has(it.itemId));
  const docs = useLibraryDocs(lib.orgId, items.map((it) => it.current));
  // As reference/dictionaryModel.ts `dictionariesOf`, here so that a screen that only asks does not load that model.
  const dicts = items.flatMap((it): DictionaryHere[] => { const doc = docs.get(it.current); return doc?.format === 'dictionary@1' ? [{ itemId: it.itemId, name: it.name, dict: doc }] : []; });
  const key = dicts.map((d) => `${d.itemId}@${d.dict.title}`).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the item ids name the dictionaries
  return useMemo(() => dicts, [key]);
}
