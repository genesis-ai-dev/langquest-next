import type { Ctx } from '../shell/ctx';
import type { WaitReason } from '../sync/bookDownloadModel';
import type { TeammateChange } from '../sync/offline';
import type { TeammateList } from './teammateListModel';

/**
 * A book's side of nearby, which only a phone has (useBookTeammate.native.ts, docs/book-download-plan.md): on the web no
 * teammate's phone offers a download, and the book's line keeps its own words.
 */
export function useBookTeammate(_ctx: Ctx, _languageId: string, _unitIds: readonly string[], _what: string, _unkept?: boolean): {
  offer: { label: string; help: string; onPress: () => void } | null; wait: WaitReason | null | undefined; openDownload: (() => void) | null;
  list: TeammateList | null; change: TeammateChange | null;
} {
  return NO_TEAMMATE;
}
const NO_TEAMMATE = { offer: null, wait: undefined, openDownload: null, list: null, change: null };
