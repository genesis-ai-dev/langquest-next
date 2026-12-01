import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { formatAgo } from '../i18n/format';
import { bookOfferOf, SAVE_WORDS, stillComing, transferShown, transferWords, type NearbyHolder, type NearbySave, type TeammateTransfer } from '../nearby/nearbySaveModel';
import { useNearbyHolders, useNearbySaveStart, useNearbySaveView, useNearbyTransfer } from '../nearby/useNearbySave.native';
import type { Ctx } from '../shell/ctx';
import { DownloadButton } from '../sync/offline';
import { keptOfflineMap } from '../sync/offlineText';
import { a11yState } from '../ui/a11yModel';
import { Group, Ico, MovingBar, ProgressBar, Row, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space, TINT } from '../ui/theme';

/**
 * Saving from a teammate's phone on the Map
 * (docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md). While the Share nearby
 * switch is on and the phone is offline, a book whose passages a teammate in range holds and this
 * phone lacks offers "Save from Sam's phone" over its chapters, and each such chapter's button
 * saves that chapter. A tap keeps the passages offline and asks the quiet room to meet that phone
 * at once; their files come first, outside the 100 MB limit, and the book says how it goes and how
 * it ended. Elsewhere, and on the web (NearbySave.tsx), the Map's own download buttons stand alone.
 *
 * A book whose kept passages still wait for files says what the quiet room is doing for them
 * (2026-11-30, Carl's offline test: "Waiting for a teammate's phone" said nothing of whether files
 * were coming or had stopped, and nothing could start them again): files coming from a teammate's
 * phone and when the last came, or how the session stopped short, with "Try again", which saves the
 * rest from that phone.
 */

const holderName = (ctx: Ctx, h: { profileId: string | null }) => (h.profileId ? ctx.name(h.profileId) : t('nearby.save.teammate'));

/**
 * Over a book's chapters: the save under way and how it ended; else, while some of its kept passages still wait for
 * files, what the quiet room is doing for them; else the offer. Nothing where none of that applies.
 */
export function NearbySaveBar(props: { ctx: Ctx; languageId: string; unitIds: readonly string[]; what: string }) {
  const { ctx } = props;
  const holders = useNearbyHolders(ctx, props.languageId);
  const view = useNearbySaveView(ctx, props.languageId, props.unitIds);
  const transfer = useNearbyTransfer(ctx, props.languageId);
  const counted = keptOfflineMap(ctx);
  const coming = useMemo(() => stillComing(props.unitIds, counted), [props.unitIds, counted]);
  const start = useNearbySaveStart(ctx);
  // A session with no file yet shows once it has gone on a while: time alone changes that.
  const now = useTicking(transfer?.phase === 'meeting');
  if (view.save) return <SaveStatus ctx={ctx} save={view.save} progress={view.progress} onStop={view.stop} onDismiss={view.dismiss} />;
  if (transferShown(transfer, now) && coming.length > 0) {
    const { key } = transfer;
    // Try again: a save of the passages still to come from that teammate's phone, which the room meets at once, past its back-off.
    const retry = key === null ? null : () => { void start({ key, tag: transfer.tag ?? '', profileId: transfer.profileId }, props.what, coming); };
    return <TransferStatus ctx={ctx} transfer={transfer} onRetry={retry} />;
  }
  const offer = bookOfferOf(props.unitIds, holders);
  if (!offer) return null;
  const name = holderName(ctx, offer.holder);
  return (
    <Group>
      <Row testID="nearby-save-offer" icon="people" label={t('nearby.save.offerTitle', { name })} sub={t('nearby.save.offerSub', { count: offer.unitIds.length, what: props.what })}
        help={t('nearby.save.help')} last
        action={<SmallBtn testID="nearby-save-offer-save" tone="primary" icon="download" label={t('common.save')} help={t('nearby.save.help')}
          onPress={() => { void start(offer.holder, props.what, offer.unitIds); }} />} />
    </Group>
  );
}

function SaveStatus(props: { ctx: Ctx; save: NearbySave; progress: { here: number; total: number } | 'checking'; onStop: () => void; onDismiss: () => void }) {
  const { save, progress } = props;
  const name = holderName(props.ctx, save);
  const words = SAVE_WORDS[save.phase];
  const asking = save.phase === 'waiting' || save.phase === 'moving';
  const counting = progress === 'checking';
  const count = counting ? t('offline.summary.checking') : t('offline.group.progressFiles', { here: progress.here, count: progress.total });
  const tone = save.phase === 'done' ? C.green : save.phase === 'gone' || save.phase === 'partial' || save.phase === 'noRoom' ? TINT.amberText : C.primary;
  const below = save.phase === 'done' ? null : (
    <View style={{ gap: space.xs }} accessible accessibilityRole="progressbar" accessibilityLabel={count}
      {...(counting ? {} : { accessibilityValue: { min: 0, max: progress.total, now: progress.here } })}>
      <Text style={[txt.xs, { fontWeight: '700', color: tone }]}>{count}</Text>
      {counting || save.phase === 'waiting' ? <MovingBar color={tone} /> : <ProgressBar value={progress.total ? (progress.here / progress.total) * 100 : 0} color={tone} />}
    </View>
  );
  return (
    <Group>
      <Row testID={`nearby-save-${save.phase}`} icon="people" label={t(words.title, { name, what: save.what })} sub={t(words.sub, { name, what: save.what })}
        help={t('nearby.save.statusHelp')} below={below} last
        action={asking
          ? <SmallBtn testID="nearby-save-stop" icon="close" label={t('nearby.save.stop')} help={t('nearby.save.stopHelp')} onPress={props.onStop} />
          : <SmallBtn testID="nearby-save-dismiss" icon="close" label={t('common.close')} help={t('nearby.save.closeHelp')} onPress={props.onDismiss} />} />
    </Group>
  );
}

/** The time, again every 5 seconds while `on`, so what time alone changes keeps up ("Last file: 3 min ago"). */
function useTicking(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [on]);
  return on ? now : Date.now();
}

/**
 * What the quiet room's sessions are doing for a book's files: coming from a teammate's phone, with when the last came,
 * or how they stopped, with "Try again" where a try can help (`transferWords`).
 */
function TransferStatus(props: { ctx: Ctx; transfer: TeammateTransfer; onRetry: (() => void) | null }) {
  const { transfer } = props;
  useTicking(true);
  const name = holderName(props.ctx, transfer);
  const words = transferWords(transfer);
  const coming = transfer.phase === 'meeting';
  const tone = coming ? C.primary : TINT.amberText;
  const sub = t(words.sub, { name, ago: transfer.lastFileAt === null ? '' : formatAgo(transfer.lastFileAt) });
  const below = coming ? <MovingBar color={tone} /> : null;
  const retry = words.retry && props.onRetry;
  return (
    <Group>
      <Row testID={`nearby-transfer-${transfer.phase}`} icon="people" iconColor={tone} label={t(words.title, { name })} sub={sub}
        help={t('nearby.transfer.help')} below={below} last
        {...(retry ? {
          action: <SmallBtn testID="nearby-transfer-retry" tone="primary" icon="download" label={t('common.tryAgain')} help={t('nearby.transfer.retryHelp', { name })} onPress={retry} />
        } : {})} />
    </Group>
  );
}

/**
 * A chapter's or a passage's button: where a teammate in range holds its recordings and this phone does not, it saves
 * them from that phone; otherwise the Map's own download button.
 */
export function PassageSaveButton(props: { ctx: Ctx; languageId: string; unitId: string; what: string; testID?: string; size?: number }) {
  const holder = useNearbyHolders(props.ctx, props.languageId).get(props.unitId);
  if (!holder) return <DownloadButton ctx={props.ctx} unitId={props.unitId} {...(props.testID ? { testID: props.testID } : {})} {...(props.size ? { size: props.size } : {})} />;
  return <SaveDisc {...props} holder={holder} />;
}

function SaveDisc(props: { ctx: Ctx; unitId: string; what: string; holder: NearbyHolder; testID?: string; size?: number }) {
  const start = useNearbySaveStart(props.ctx);
  const name = holderName(props.ctx, props.holder);
  const label = t('nearby.save.passage', { what: props.what, name });
  const spot = useHelpSpot(label, t('nearby.save.passageHelp', { name }), () => { void start(props.holder, props.what, [props.unitId]); });
  const size = props.size ?? DISC;
  return (
    <Pressable {...(props.testID ? { testID: `${props.testID}-nearby` } : {})} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={label}
      {...a11yState({}, 'button')} hitSlop={4} style={({ pressed }) => [styles.tap, pressed && { opacity: 0.6 }]}>
      <View style={[styles.disc, { width: size, height: size, borderRadius: size / 2 }]}>
        <Ico name="people" size={Math.round(size * 0.5)} color={C.white} />
      </View>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** As the download button's disc, so a chapter's tile keeps its size. */
const DISC = 34;

const styles = StyleSheet.create({
  tap: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  disc: { alignItems: 'center', justifyContent: 'center', backgroundColor: C.primary }
});
