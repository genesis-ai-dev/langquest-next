// After a join offline (docs/offline-content-plan.md section 7, UX demo: the
// book's download sheet): the newcomer's phone shows the list for the
// passages the teammate chose for them, with what the teammate's phone holds,
// and brings what they include while the two are still together. Closed, the
// passages keep the remembered choice, and each book's line offers the list
// again ("Download from Sam's phone"). Phones only, as a join is.
import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { clearJoinList, readJoinList } from '../nearby/joinList';
import { bookOfferOf } from '../nearby/nearbySaveModel';
import { useNearbyHolders, useNearbySaveStart, useNearbySaveView } from '../nearby/useNearbySave.native';
import type { Ctx } from '../shell/ctx';
import { isOffline } from '../sync/uploadsModel';
import { TeammateListSheet } from './TeammateListSheet.native';

const NONE: readonly string[] = [];

export function JoinList(props: { ctx: Ctx; languageId: string; book: (unitIds: readonly string[]) => { what: string; unitIds: readonly string[] } | null }) {
  const { ctx, languageId } = props;
  const { orgId } = ctx.language;
  const [units, setUnits] = useState<readonly string[] | null>(null);
  useEffect(() => {
    let live = true;
    void readJoinList(orgId, languageId).then((ids) => { if (live) setUnits(ids); });
    return () => { live = false; };
  }, [orgId, languageId]);
  // The list is for one book, named in its title: the one most of the passages given are in.
  const book = units ? props.book(units) : null;
  const holders = useNearbyHolders(ctx, languageId);
  const start = useNearbySaveStart(ctx);
  const saving = useNearbySaveView(ctx, languageId, book?.unitIds ?? NONE).save;
  // Only while the phone that let them in, or another teammate's, is in range with files these passages lack.
  const offer = book && isOffline(ctx.language.online) && !saving ? bookOfferOf(book.unitIds, holders) : null;
  if (!book || !offer) return null;
  const { what } = book;
  const done = () => {
    setUnits(null);
    void clearJoinList(orgId, languageId);
  };
  return (
    <TeammateListSheet ctx={ctx} list={{
      what, name: offer.holder.profileId ? ctx.name(offer.holder.profileId) : t('nearby.save.teammate'), teammate: offer.holder.key, unitIds: offer.unitIds,
      visible: true, close: done,
      download: (choice) => { void start(offer.holder, what, offer.unitIds, true, choice); }
    }} />
  );
}
