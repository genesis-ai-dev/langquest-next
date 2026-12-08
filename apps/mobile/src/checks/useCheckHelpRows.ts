// The help rows a check shows (checks/parts.tsx).
import { checkHelps, helpKey, type LanguageState } from '@langquest-next/core';
import { useMemo } from 'react';
import type { Ctx } from '../shell/ctx';
import type { IconName } from '../ui/kit';
import { useLibrary, useLibraryDocs } from '../library/useLibrary';
import { refKindOf } from '../reference/model';
import { docLanguage } from '../reference/languages';
import { referenceKindName } from '../config/model';

/** A help on a check, as a reviewer opens it: a note or document, a study guide, a Bible, or a key-word list (decision 172). */
export interface HelpRow {
  key: string;
  /** The help as a note names it (`item:<id>`, `material:<id>`; decisions.md 149). */
  help: string;
  name: string;
  sub?: string;
  icon: IconName;
  /** The language the help is written in, when it says (decision 84): a review puts the reader's languages first. */
  language?: string;
  open: { screen: 'material_editor'; params: Record<string, string> } | { screen: 'study_guide' } | { bible: string } | { words: string };
}

/** A check's helps (decision 91) with their names and how each opens. */
export function useCheckHelpRows(ctx: Ctx, state: LanguageState | null | undefined, kindId: string): HelpRow[] {
  const lib = useLibrary(ctx);
  const helps = useMemo(() => (state ? checkHelps(state, kindId) : []), [state, kindId]);
  const docs = useLibraryDocs(lib.orgId, helps.map((h) => ('itemId' in h ? lib.item(h.itemId)?.current : undefined)), { deps: false });
  if (!state) return [];
  return helps.flatMap((h): HelpRow[] => {
    if ('materialId' in h) {
      const m = state.materials[h.materialId];
      if (!m) return [];
      return [{ key: h.materialId, help: helpKey(h), name: m.title, sub: referenceKindName(m.kind), icon: 'note', open: { screen: 'material_editor', params: { materialId: h.materialId, languageId: ctx.language.languageId } } }];
    }
    const it = lib.item(h.itemId);
    if (!it) return [];
    const doc = docs.get(it.current);
    const kind = refKindOf(doc);
    const lang = docLanguage(doc);
    const language = lang ? { language: lang } : {};
    if (kind === 'source') return [{ key: h.itemId, help: helpKey(h), name: it.name, icon: 'book', ...language, open: { bible: h.itemId } }];
    if (kind === 'guide') return [{ key: h.itemId, help: helpKey(h), name: it.name, icon: 'sparkle', ...language, open: { screen: 'study_guide' } }];
    if (kind === 'words') return [{ key: h.itemId, help: helpKey(h), name: it.name, icon: 'key', ...language, open: { words: h.itemId } }];
    return [{ key: h.itemId, help: helpKey(h), name: it.name, ...(it.description ? { sub: it.description } : {}), icon: 'note', ...language, open: { screen: 'material_editor', params: { itemId: h.itemId } } }];
  });
}
