import { withChoice, type ContentChoice, type ContentTypeId } from '@langquest-next/core';
import { useState } from 'react';
import { Platform } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { listRows, type ListPart, type ListRow } from '../study/contentListModel';
import { useContentList, type ListVia } from '../study/useContentList';
import { useContentChoice } from './useContentChoice';

/**
 * A list for some passages, with the choice a person is making in it: the parts worked out (study/useContentList.ts),
 * the rows they come to under the choice so far, and the switch. `start`: the choice the list opens with. A browser
 * keeps no study files (study/studyFiles.ts), so there the list has no guides' files and no videos to offer. `via`: a
 * list from a teammate's phone (map/TeammateListSheet.native.tsx; docs/offline-content-plan.md section 6). `kept`: a kept
 * book's list, whose parts can be turned off wherever the list is from.
 */
export function useListChoice(ctx: Ctx, unitIds: readonly string[], shown: boolean, start: ContentChoice, via?: ListVia, kept = false): {
  rows: ListRow[] | null; choice: ContentChoice; toggle: (type: ContentTypeId, itemId: string | undefined, on: boolean) => void; reset: () => void;
} {
  const content = useContentChoice(ctx);
  const [mine, setMine] = useState<ContentChoice | null>(null);
  const choice = mine ?? start;
  const found = useContentList(ctx, unitIds, shown, via);
  const parts: ListPart[] | null = found && Platform.OS === 'web' ? found.filter((p) => p.type !== 'videos' && p.type !== 'guides') : found;
  const rows = parts ? listRows(parts, choice, content.offered, kept ? start : undefined) : null;
  return { rows, choice, toggle: (type, itemId, on) => setMine(withChoice(choice, type, itemId, on)), reset: () => setMine(null) };
}
