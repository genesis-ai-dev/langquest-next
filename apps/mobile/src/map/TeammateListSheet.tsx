import type { Ctx } from '../shell/ctx';
import type { TeammateList } from './teammateListModel';

/**
 * The list of a download from a teammate's phone, which only a phone has (TeammateListSheet.native.tsx,
 * docs/offline-content-plan.md section 6): on the web no teammate's phone offers one.
 */
export function TeammateListSheet(_props: { ctx: Ctx; list: TeammateList | null }) {
  return null;
}
