// The dictionaries a team has (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md):
// those recommended to the language, as a key word's Look it up and the
// recording screen's Dictionary pill find them. It reads the library itself,
// not through the reference screens' models, so a screen that only asks
// whether there is one does not load those models.
import { languageInfo, recommendedFor } from '@langquest-next/core';
import { mediaShelf, official } from '../reference/openMediaModel';
import { useMemo } from 'react';
import { useLibrary, useLibraryDocs } from '../library/useLibrary';
import type { DictionaryHere } from '../reference/dictionaryModel';
import { sameLanguage } from '../reference/languageCodesModel';
import type { Ctx } from '../shell/ctx';

export function useDictionaries(ctx: Ctx): DictionaryHere[] {
  const lib = useLibrary(ctx);
  const state = ctx.language.state;
  // A dictionary reaches the team when it is recommended to it (reference/helpItemsModel.ts `reachesWhenChosen`).
  const shelf = mediaShelf(ctx.org.state, ctx.org.media);
  const offered = recommendedFor(shelf.recommendations, state);
  const items = shelf.items.filter((it) => it.current && !it.archived && offered.has(it.itemId)
    && (!official(it) || official(it)?.kind === 'topics'));
  const docs = useLibraryDocs(lib.orgId, items.map((it) => it.current));
  // As reference/dictionaryModel.ts `dictionariesOf`, here so that a screen that only asks does not load that model.
  const found = items.flatMap((it): DictionaryHere[] => { const doc = docs.get(it.current); return doc?.format === 'dictionary@1' ? [{ itemId: it.itemId, name: it.name, dict: doc }] : []; });
  // A dictionary in several languages (Caleb, 2026-12-07): the team's reference language first, as reference/languages.ts `teamLanguage` reads it.
  const main = state?.referenceLanguage?.value ?? languageInfo(ctx.org.state, ctx.language.languageId ?? '')?.sourceCode ?? 'eng';
  const rank = (d: DictionaryHere) => (sameLanguage(d.dict.language, main) || sameLanguage(d.dict.languoid?.code, main) ? 0 : 1);
  const dicts = found.map((d, i) => ({ d, i })).sort((a, b) => rank(a.d) - rank(b.d) || a.i - b.i).map((x) => x.d);
  const key = dicts.map((d) => `${d.itemId}@${d.dict.title}`).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the item ids name the dictionaries
  return useMemo(() => dicts, [key]);
}
