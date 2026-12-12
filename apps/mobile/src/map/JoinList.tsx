import type { Ctx } from '../shell/ctx';

/**
 * The list a newcomer's phone shows after a join offline, which only a phone has (JoinList.native.tsx,
 * docs/offline-content-plan.md section 7): nobody joins offline on the web.
 */
export function JoinList(_props: { ctx: Ctx; languageId: string; book: (unitIds: readonly string[]) => { what: string; unitIds: readonly string[] } | null }) {
  return null;
}
