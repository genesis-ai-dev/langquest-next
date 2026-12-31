import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { formatAgo } from '../i18n/format';
import {
  bibleAudioLater, partsFromTeammate, saveCounts, saveDownloadWords, saveNeedsWait, saveRest, stillComing, transferShown, transferWords, type NearbyHolder, type NearbySave, type TeammateTransfer
} from '../nearby/nearbySaveModel';
import { useComingAlready, useNearbyHolders, useNearbySaveStart, useNearbySaveView, useNearbyTransfer, useTeammateHolds } from '../nearby/useNearbySave.native';
import type { Ctx } from '../shell/ctx';
import { downloadSheetOpen } from '../sync/bookDownload';
import { downloadPartsOf, downloadStateOf, partsTotal } from '../sync/bookDownloadModel';
import { materialOf, sentences } from '../sync/offlineText';
import { DownloadSheet, type DownloadWords } from '../sync/DownloadSheet';
import { DownloadButton } from '../sync/offline';
import { useKeptOffline } from '../sync/useKeptOffline';
import { isOffline } from '../sync/uploadsModel';
import { useBookDownloadState } from '../sync/useBookDownload';
import { a11yState } from '../ui/a11yModel';
import { Group, Ico, MovingBar, Row, SmallBtn } from '../ui/kit';
import { C, pressedShade, TINT } from '../ui/theme';
import { useKeepAwake } from '../ui/useKeepAwake';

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
 * Over a book's chapters: the sheet of the save under way from a teammate's phone, or of how it ended;
 * else, while some of its kept passages still wait for files, what the quiet room is doing for them. The offer itself is
 * the book's download button (`useBookTeammate`, docs/book-download-plan.md). Nothing where none of that applies.
 */
export function NearbySaveBar(props: { ctx: Ctx; languageId: string; unitIds: readonly string[]; what: string }) {
  const { ctx } = props;
  const view = useNearbySaveView(ctx, props.languageId, props.unitIds);
  const transfer = useNearbyTransfer(ctx, props.languageId);
  const counted = useKeptOffline(ctx);
  const coming = useMemo(() => stillComing(props.unitIds, counted), [props.unitIds, counted]);
  const start = useNearbySaveStart(ctx);
  // A session with no file yet shows once it has gone on a while: time alone changes that.
  const now = useTicking(transfer?.phase === 'meeting');
  if (view.save) return <SaveDownload ctx={ctx} save={view.save} book={props.what} onStop={view.stop} onDismiss={view.dismiss} />;
  if (transferShown(transfer, now) && coming.length > 0) {
    const { key } = transfer;
    // Try again: a save of the passages still to come from that teammate's phone, which the room meets at once, past its back-off.
    const retry = key === null ? null : () => { void start({ key, tag: transfer.tag ?? '', profileId: transfer.profileId }, props.what, coming, true); };
    return <TransferStatus ctx={ctx} transfer={transfer} onRetry={retry} />;
  }
  return null;
}

/**
 * A save from a teammate's phone as a book's download (docs/book-download-plan.md): its sheet, with how much of each kind
 * of file is here of what that phone can bring (`partsFromTeammate`) and the result it ended with, which the book's progress bar opens again, and that its Bible audio comes
 * once the phone is online where it could not come from the teammate. Continue, where the teammate went out of range or
 * room ran out, saves the rest from the same phone.
 */
function SaveDownload(props: { ctx: Ctx; save: NearbySave; book: string; onStop: () => void; onDismiss: () => void }) {
  const { ctx, save } = props;
  const counted = useKeptOffline(ctx);
  const holds = useTeammateHolds(save.key);
  const bringing = useMemo(() => {
    const all = downloadPartsOf(save.unitIds, counted, materialOf);
    return all === 'checking' ? all : partsFromTeammate(all, save.unitIds, counted, holds);
  }, [save.unitIds, counted, holds]);
  // Counted once there is a total to count towards; time alone can end the wait for one.
  const now = useTicking(saveNeedsWait(save, holds.workedOut, Date.now()));
  const parts = bringing === 'checking' ? bringing : saveCounts(save, bringing, holds, now);
  // The sheet of this book's save, a chapter's too: opened at the start of a book's, and again from the book's progress bar.
  const sheet = useBookDownloadState().sheet;
  const start = useNearbySaveStart(ctx);
  // The sheet stays awake while the phones must stay close.
  useKeepAwake('book-download', sheet && (save.phase === 'waiting' || save.phase === 'moving'));
  const state = downloadStateOf(save.phase);
  const name = holderName(ctx, save);
  const counts = parts === 'checking' ? { here: 0, total: 0 } : partsTotal(parts);
  // Its Bible audio never comes from a phone: said once the save ends, so the downloads that follow online are expected.
  const w = saveDownloadWords(save.phase, bibleAudioLater(save.unitIds, counted, isOffline(ctx.language.online)), save.tap, save.busy);
  // An iPhone that joins their phone's Wi-Fi asks each time, over this sheet (2026-12-23).
  const asks = Platform.OS === 'ios' && save.tap === 'here' && (save.phase === 'waiting' || save.phase === 'moving');
  const sub = t(w.sub, { name, what: save.what, here: counts.here, total: counts.total });
  const words: DownloadWords = { title: t(w.title, { name, what: save.what }), sub: asks ? sentences(sub, t('nearby.share.joinLine')) : sub };
  const done = () => { downloadSheetOpen(false); props.onDismiss(); };
  const again = () => {
    const rest = saveRest(save, counted);
    const text = save.text && save.text !== 'working' ? save.text.left : [];
    props.onDismiss();
    if (rest.length > 0) void start({ key: save.key, tag: save.tag, profileId: save.profileId }, save.what, rest, true, undefined, text);
  };
  return (
    <DownloadSheet visible={sheet} what={save.what} words={words} state={state} parts={parts} testID={`nearby-save-sheet-${save.phase}`}
      onHide={() => downloadSheetOpen(false)} onStop={() => { downloadSheetOpen(false); props.onStop(); }} onContinue={again} onDone={done} />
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
 * them from that phone; otherwise the Map's own download button, as while a session is bringing it already.
 */
export function PassageSaveButton(props: { ctx: Ctx; languageId: string; unitId: string; what: string; testID?: string; size?: number; fill?: boolean }) {
  const holder = useNearbyHolders(props.ctx, props.languageId).get(props.unitId);
  const unitIds = useMemo(() => [props.unitId], [props.unitId]);
  const coming = useComingAlready(props.ctx, props.languageId, unitIds);
  if (!holder || coming) return <DownloadButton ctx={props.ctx} unitId={props.unitId} {...(props.testID ? { testID: props.testID } : {})} {...(props.size ? { size: props.size } : {})} {...(props.fill ? { fill: true } : {})} />;
  return <SaveDisc {...props} holder={holder} />;
}

function SaveDisc(props: { ctx: Ctx; unitId: string; what: string; holder: NearbyHolder; testID?: string; size?: number; fill?: boolean }) {
  const start = useNearbySaveStart(props.ctx);
  const name = holderName(props.ctx, props.holder);
  const label = t('nearby.save.passage', { what: props.what, name });
  const spot = useHelpSpot(label, t('nearby.save.passageHelp', { name }), () => { void start(props.holder, props.what, [props.unitId]); });
  const size = props.size ?? DISC;
  return (
    <Pressable {...(props.testID ? { testID: `${props.testID}-nearby` } : {})} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={label}
      {...a11yState({}, 'button')} {...(props.fill ? {} : { hitSlop: 4 })}
      style={({ pressed }) => (props.fill ? [styles.fill, pressed && { backgroundColor: pressedShade }] : [styles.tap, pressed && { opacity: 0.6 }])}>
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
  // A chapter tile's strip, as the download button fills it (sync/offline.tsx `DownloadButton`).
  fill: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  disc: { alignItems: 'center', justifyContent: 'center', backgroundColor: C.primary }
});
