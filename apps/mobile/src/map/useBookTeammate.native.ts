import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { bookOfferOf, nearWaitOf, transferMoving } from '../nearby/nearbySaveModel';
import { teammateVia } from '../nearby/teammateList.native';
import {
  useComingAlready, useNearbyBestStocked, useNearbyBringer, useNearbyHasText, useNearbyHolders, useNearbyInRange, useNearbySaveStart, useNearbySaveView, useNearbyTransfer
} from '../nearby/useNearbySave.native';
import type { Ctx } from '../shell/ctx';
import type { TeammateChange } from '../sync/offline';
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
 * now, a teammate in range whose phone has none of them or has not said what it holds, or nobody in range. `change`: a kept book's "What it includes",
 * worked out from the teammate in range whose phone has the most, and what is added in it downloaded from that phone
 * (Carl, 2026-12-22: offline its Save only noted the choice, and nothing came).
 *
 * Nothing is offered while a session is bringing the book already (`comingAlready`). `unkept`: a book with passages not
 * kept is offered too where a teammate's phone holds its guides' files, though its recordings are all here
 * (`useNearbyBringer`). An outline's sections leave it out: they all show at once, and each would read its own guides.
 */
export function useBookTeammate(ctx: Ctx, languageId: string, unitIds: readonly string[], what: string, unkept = false): {
  offer: { label: string; help: string; onPress: () => void } | null; wait: WaitReason | null | undefined; openDownload: (() => void) | null;
  list: TeammateList | null; change: TeammateChange | null;
} {
  const [listing, setListing] = useState(false);
  const holders = useNearbyHolders(ctx, languageId);
  const transfer = useNearbyTransfer(ctx, languageId);
  const near = useNearbyInRange(ctx, languageId);
  const hasText = useNearbyHasText(ctx, languageId);
  const stocked = useNearbyBestStocked(ctx, languageId);
  const start = useNearbySaveStart(ctx);
  const saving = useNearbySaveView(ctx, languageId, unitIds).save;
  const offline = isOffline(ctx.language.online);
  const coming = useComingAlready(ctx, languageId, unitIds);
  const { keptUnits } = ctx.language.blobs;
  const held = bookOfferOf(unitIds, holders);
  const look = unkept && offline && !saving && !held && unitIds.some((u) => !keptUnits.has(u));
  const bringer = useNearbyBringer(ctx, languageId, unitIds, look);
  const offerOf = held ?? (bringer ? { holder: bringer, unitIds: [...unitIds] } : null);
  // The list a tap opened stays while its person chooses in it, though files begin to come meanwhile.
  const offer = offline && offerOf && !saving && (!coming || listing) ? offerOf : null;
  const name = offer ? holderName(ctx, offer.holder) : '';
  const wait: WaitReason | null = !offline ? null
    : transfer && transferMoving(transfer) ? { t: 'coming', name: holderName(ctx, transfer) }
    // A teammate in range whose phone holds these is the button's to offer: the line says only that it waits.
    : offer ? null
    // One whose phone holds text this phone lacks: what the book waits for may be named in it, and it is coming.
    : hasText ? null
    : nearWaitOf(near, near ? holderName(ctx, near) : '');
  const { orgId } = ctx.language;
  const from = offline && !saving ? stocked : null;
  const key = from?.key ?? null;
  const via = useMemo(() => (key === null ? null : teammateVia({ orgId, languageId, key })), [orgId, languageId, key]);
  const fromName = from ? holderName(ctx, from) : '';
  return {
    change: from && via ? {
      name: fromName, label: t('nearby.save.downloadFrom', { name: fromName }), help: t('nearby.save.listHelp', { name: fromName }), body: t('nearby.save.changeBody', { name: fromName }),
      via, start: (kept, choice) => start(from, what, kept, true, choice)
    } : null,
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
