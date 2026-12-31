// One coverage query for the passage path and What helps here. A book
// index is only a candidate. The actual rows decide whether Study opens.
import { materialsFor, unitTitle, type libraryUnitRange, type TemplateDoc } from '@langquest-next/core';
import { useMemo } from 'react';
import { useLibraryDocs } from '../library/useLibrary';
import type { Ctx } from '../shell/ctx';
import { articlesHere, dictionariesOf, dictionaryBooks } from './dictionaryModel';
import { mediaShelf, official } from './openMediaModel';
import {
  noteBooks, notesHere, offeredAmong, passageChoices, passageHelps,
  templateVersification, writtenHelps
} from './passagesModel';
import { useRefItems } from './useReference';

export function usePassageResources(ctx: Ctx, unitId: string, languageId: string, adding = false, preview = false) {
  const state = ctx.language.state;
  const canManage = !preview && ctx.session.can('manage_reference');
  const shelf = useMemo(() => mediaShelf(ctx.org.state, ctx.org.media), [ctx.org.state, ctx.org.media]);
  const chosen = useMemo(() => passageChoices(shelf, state, unitId), [shelf, state, unitId]);
  const { rows, docs } = useRefItems(ctx, it => !it.archived &&
    (adding || chosen.has(it.itemId) || (!preview && !official(it))), true);
  const passage = useMemo(() => {
    if (!state || !state.units[unitId] || languageId !== ctx.language.languageId) return null;
    return { unitId, label: unitTitle(state, unitId), range: null as ReturnType<typeof libraryUnitRange> };
  }, [state, unitId, languageId, ctx.language.languageId]);
  const sel = state?.template?.value;
  const tdocs = useLibraryDocs(ctx.language.orgId, [sel?.docHash]);
  const offered = useMemo(() => offeredAmong(shelf.recommendations, state, rows), [shelf, state, rows]);
  const result = useMemo(() => {
    if (!state || !passage) return null;
    const template = sel?.docHash ? (tdocs.get(sel.docHash) as TemplateDoc | null) : null;
    return passageHelps(state, passage, templateVersification(template, (h) => tdocs.get(h)), offered, rows, docs.get);
  }, [state, passage, sel?.docHash, tdocs, offered, rows, docs.get]);
  const inApp = useMemo(() => (state && passage ? writtenHelps(materialsFor(state, { unitId })) : []), [state, passage, unitId]);
  // Each set of notes' books this passage needs (one book, or the part of a big book), fetched only for it.
  const bookFor = useMemo(() => (result ? noteBooks({ helps: canManage ? result : { ...result, hidden: [] }, rows, get: docs.get }) : new Map<string, string[]>()), [result, rows, docs.get, canManage]);
  const noteDocs = useLibraryDocs(ctx.language.orgId, [...bookFor.values()].flat(), { deps: false });
  const onPassage = new Map<string, ReturnType<typeof notesHere>>();
  const notesOf = (itemId: string) => {
    if (onPassage.has(itemId)) return onPassage.get(itemId);
    const set = rows.find((r) => r.it.itemId === itemId)?.doc;
    const books = bookFor.get(itemId);
    if (set?.format !== 'helps@1' || !result) return undefined;
    const found = books ? notesHere(set, books, result.range, result.versification, (h) => noteDocs.get(h) ?? docs.get(h)) : [];
    onPassage.set(itemId, found);
    return found;
  };
  // The dictionaries on this passage (decision 2026-12-07): each book's index, fetched only for it, says which articles speak of its verses.
  const dicts = useMemo(() => (result ? dictionariesOf(rows.filter((r) => [...result.here, ...(canManage ? result.hidden : [])].some((h) => h.itemId === r.it.itemId))) : []),
    [result, rows, canManage]);
  const dictBookFor = useMemo(() => (result ? dictionaryBooks(dicts, result.range, result.versification, docs.get) : new Map<string, string>()), [result, dicts, docs.get]);
  const dictDocs = useLibraryDocs(ctx.language.orgId, [...dictBookFor.values()], { deps: false });
  const articlesOf = (itemId: string) => {
    const d = dicts.find((x) => x.itemId === itemId);
    return d && result ? articlesHere(d, dictBookFor.get(itemId), result.range, result.versification, (h) => dictDocs.get(h) ?? docs.get(h)) : null;
  };
  return { rows, docs, passage, result, inApp, notesOf, dicts, articlesOf };
}
