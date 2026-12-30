import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import type { WaitReason } from '../sync/bookDownloadModel';
import { isOffline } from '../sync/uploadsModel';
import { nearWaitOf, transferMoving } from './nearbySaveModel';
import { useNearbyHolders, useNearbyInRange, useNearbyTransfer } from './useNearbySave.native';

const nameOf = (ctx: Ctx, h: { profileId: string | null }) => (h.profileId ? ctx.name(h.profileId) : t('nearby.save.teammate'));

/**
 * Why a passage kept offline still waits, for its own line, as a book's line says it (docs/book-download-plan.md,
 * section 4, Carl, 2026-12-01): files coming from a teammate's phone now, a teammate in range whose phone has none of
 * this passage's or has not said what it holds, or nobody in range. Null online, and where a teammate in range holds it: its button offers that phone.
 */
export function usePassageWait(ctx: Ctx, unitId: string): WaitReason | null | undefined {
  const { languageId } = ctx.language;
  const holders = useNearbyHolders(ctx, languageId);
  const transfer = useNearbyTransfer(ctx, languageId);
  const near = useNearbyInRange(ctx, languageId);
  if (!isOffline(ctx.language.online)) return null;
  if (transfer && transferMoving(transfer)) return { t: 'coming', name: nameOf(ctx, transfer) };
  if (holders.has(unitId)) return null;
  return nearWaitOf(near, near ? nameOf(ctx, near) : '');
}
