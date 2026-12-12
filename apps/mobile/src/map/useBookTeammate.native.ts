import { useState } from 'react';
import { t } from '../i18n';
import { bookOfferOf, transferMoving } from '../nearby/nearbySaveModel';
import { useNearbyHolders, useNearbyInRange, useNearbySaveStart, useNearbySaveView, useNearbyTransfer } from '../nearby/useNearbySave.native';
import type { Ctx } from '../shell/ctx';
import type { WaitReason } from '../sync/bookDownloadModel';
import { downloadSheetOpen } from '../sync/bookDownload';
import { isOffline } from '../sync/uploadsModel';
import type { TeammateList } from './teammateListModel';

const holderName = (ctx: Ctx, h: { profileId: string | null }) => (h.profileId ? ctx.name(h.profileId) : t('nearby.save.teammate'));

/**
 * A book's side of nearby, offline (docs/book-download-plan.md): the download from a teammate's phone in range that holds
 * what the book lacks, as the book's button ("Download from Sam's phone"), which opens the list of what that phone can
 * bring (`list`, drawn by map/TeammateListSheet.native.tsx; docs/offline-content-plan.md section 6), then keeps the
 * whole book and saves what the person included (`bookOfferOf`); and why its kept passages wait, for its line: files coming from a teammate's phone
 * now, a teammate in range whose phone has none of them, or nobody in range.
 */
export function useBookTeammate(ctx: Ctx, languageId: string, unitIds: readonly string[], what: string): {
  offer: { label: string; help: string; onPress: () => void } | null; wait: WaitReason | null | undefined; openDownload: (() => void) | null;
  list: TeammateList | null;
} {
  const [listing, setListing] = useState(false);
  const holders = useNearbyHolders(ctx, languageId);
  const transfer = useNearbyTransfer(ctx, languageId);
  const near = useNearbyInRange(ctx, languageId);
  const start = useNearbySaveStart(ctx);
  const saving = useNearbySaveView(ctx, languageId, unitIds).save;
  const offline = isOffline(ctx.language.online);
  const offerOf = bookOfferOf(unitIds, holders);
  const offer = offline && offerOf && !saving ? offerOf : null;
  const name = offer ? holderName(ctx, offer.holder) : '';
  const wait: WaitReason | null = !offline ? null
    : transfer && transferMoving(transfer) ? { t: 'coming', name: holderName(ctx, transfer) }
    // A teammate in range whose phone holds these is the button's to offer: the line says only that it waits.
    : offer ? null
    : near ? { t: 'near', name: holderName(ctx, near) }
    : { t: 'nobody' };
  return {
    offer: offer ? {
      label: t('nearby.save.downloadFrom', { name }), help: t('nearby.save.downloadFromHelp', { name }),
      onPress: () => setListing(true)
    } : null,
    // The list that tap opens: the download starts from it, with the choice made there.
    list: offer ? {
      what, name, teammate: offer.holder.key, unitIds: offer.unitIds, visible: listing, close: () => setListing(false),
      download: (choice) => { void start(offer.holder, what, offer.unitIds, true, choice); }
    } : null,
    wait,
    // This book's save under way, or its result: the book's progress bar opens its sheet again.
    openDownload: saving ? () => downloadSheetOpen(true) : null
  };
}
