// What this phone has for use without a connection, said where people look:
// a download button on each passage's row and tile and at the top of the
// passage, one over a book's passages and beside an outline section's name
// for all of them at once (LAN-316), and in Settings (decisions.md 61, 166).
// Text, status and history of the open language are here once its first
// download has filled every passage in (decisions.md 147; until then the Map
// says it is downloading, and a passage not reached yet shows its line); audio
// (core `offlineCountsOf`) and, on a phone, study pictures and audio
// (study/studyFiles.ts) are here only for passages kept offline. The worry this
// answers: someone browses passages online, plays their audio, and finds out
// in the field that none of it came along.
import { unitTitle, type UnitOffline } from '@langquest-next/core';
import { deriveKinds, passageSummary } from '../i18n/coreText';
import { useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { Card, GhostBtn, Header, HelpInfo, Ico, MovingBar, PrimaryBtn, ProgressBar, Screen, Sheet, SmallBtn, type IconName } from '../ui/kit';
import { HelpBadge } from '../helpMode/helpBadge';
import { OFFERS_OFFLINE } from './offersOffline';
import { isOffline } from './uploadsModel';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { txt } from '../ui/textStyles';
import { t } from '../i18n';
import { C, onColor, pressedShade, radius, space, TINT, type as T } from '../ui/theme';
import { noMaterial, withStudy, type KeptOffline } from './offlineText';
import { useKeptCountOf } from './useKeptOffline';
import { fillBanner, groupButtonSize, groupSpoken, keepConfirm, keepShownAfter, offlineLook, sectionTapOf, type FillSeen, type GroupLook, type KeepAsk, type KeepShown, type OfflineLook } from './offlineModel';
import { useReferenceOf } from './useOfflineSummary';
import { WaveArrow } from './transit';
import { a11yState } from '../ui/a11yModel';
import { useLayout } from '../ui/useLayout';
import { useComing, useGroupOffline, type GroupOffer } from './useGroupOffline';
import { useNearbyCanRun } from '../nearby/useNearbyCanRun';
import { usePassageWait } from '../nearby/usePassageWait';
import { DownloadSheet } from './DownloadSheet';
import { useServerDownload } from './useBookDownload';
import type { ServerDownloadView } from './useBookDownload.native';
import type { WaitReason } from './bookDownloadModel';
import { choiceOfUnit, NO_CHOICE, type ContentChoice, type ContentTypeId } from '@langquest-next/core';
import { formatBytes, formatPercent, wholeSentences } from '../i18n/format';
import { shareOfRoom } from '../study/keptVideosModel';
import { useRoom } from './useRoom';
import { ContentRows } from '../study/ContentRows';
import { listAdds, listBrings, listTotal, type ListRow } from '../study/contentListModel';
import type { ListVia } from '../study/useContentList';
import { askToFree, contentChoices, forgetChoiceFor, keepChoiceFor } from './contentChoice';
import { useContentChoice } from './useContentChoice';
import { useListChoice } from './useListChoice';

/**
 * Where one passage stands, from what this device has counted and nothing
 * else (decisions.md 166): the session's count of every passage it keeps
 * (useLanguage, worked out from the phone's table), or "checking" until that
 * count has this passage in it. A passage the count leaves out is not kept.
 */
function useOffline(ctx: Ctx, unitId: string): KeptOffline | 'checking' {
  const counted = useKeptCountOf(ctx, unitId);
  const { keptUnits } = ctx.language.blobs;
  useReferenceOf(unitId);
  if (counted === null) return 'checking';
  if (counted) return withStudy(counted, unitId);
  // Just kept: the count has not caught up with it yet.
  return keptUnits.has(unitId) ? 'checking' : NOT_KEPT;
}


/** Why a passage is kept on this device. */
function reasonText(reason: NonNullable<UnitOffline['reason']>): string {
  switch (reason) {
    case 'asked': return t('offline.reason.asked');
    case 'worked': return t('offline.reason.worked');
    case 'chosen': return t('offline.reason.chosen');
  }
}

/** What tapping the download button does: keep a passage, stop keeping one chosen, or say why it is kept. */
function useKeepToggle(ctx: Ctx, unitId: string, u: KeptOffline | 'checking', offline: boolean, nearby: boolean): { onPress: (() => void) | undefined; help: string } {
  if (u === 'checking') return { help: t('offline.checkingHelp'), onPress: undefined };
  if (!u.reason) {
    // Offline nothing can come down from the server (decisions.md 166). Where Share nearby can run, keeping it is a want a
    // teammate's phone fills, so it is offered (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md).
    // One tap, with what this phone's remembered choice includes (docs/offline-content-plan.md section 2): the choice
    // is kept with the passage, so a later change to the remembered one does not change what this passage took.
    const { orgId, languageId } = ctx.language;
    const keep = () => {
      if (languageId) keepChoiceFor(orgId, languageId, [unitId], contentChoices(orgId, languageId)?.choice ?? NO_CHOICE);
      void ctx.language.blobs.keepOffline(unitId, true);
    };
    if (offline && nearby) return { help: t('offline.keepFromTeammateHelp'), onPress: keep };
    if (offline) return { help: t('offline.needsConnectionHelp'), onPress: undefined };
    // No toast: the button itself says what happens, as it happens.
    return { help: t('offline.keepHelp'), onPress: keep };
  }
  if (u.reason === 'chosen') {
    const { orgId, languageId } = ctx.language;
    return {
      help: t('offline.stopKeepingHelp'),
      onPress: () => {
        // Nothing is freed at the tap: its audio goes when the device needs room, as the toast says (Carl, 2026-12-16).
        if (languageId) forgetChoiceFor(orgId, languageId, [unitId]);
        void ctx.language.blobs.keepOffline(unitId, false);
        ctx.toast(t('offline.toast.notKept'));
      }
    };
  }
  const why = reasonText(u.reason);
  return { help: why, onPress: () => ctx.toast(why) };
}

const DISC = 34;

/** The round download mark: an outline to download, an arrow wave while it does (amber offline), green once it is all here. */
function DownloadDisc(props: { look: { kind: OfflineLook['kind'] | GroupLook['kind'] }; size?: number }) {
  const { look } = props;
  const size = props.size ?? DISC;
  const ready = look.kind === 'ready';
  const amber = look.kind === 'partial' || look.kind === 'noRoom';
  const quiet = look.kind === 'checking' || look.kind === 'noConnection';
  const tint = ready ? C.white : amber ? TINT.amberText : quiet ? C.faint : C.primary;
  return (
    <View style={[styles.disc, { width: size, height: size, borderRadius: size / 2 },
      ready ? { backgroundColor: onColor.green, borderColor: onColor.green }
        : look.kind === 'none' ? { borderColor: C.primary }
        : quiet ? { borderColor: C.border }
        : { borderColor: 'transparent', backgroundColor: amber ? TINT.amber : C.light }]}>
      {look.kind === 'downloading'
        ? <WaveArrow direction="down" color={C.primary} size={Math.round(size * 0.3)} />
        : <Ico name={look.kind === 'noConnection' ? 'notOnPhone' : 'download'} size={Math.round(size * 0.5)} color={tint} strokeWidth={ready ? 2.75 : 2.25} />}
    </View>
  );
}

/**
 * A passage's download button, on its row of a list and its chapter's
 * tile (decisions.md 166): what the tiny cloud mark used to say, as a
 * button that keeps the passage on this device. `fill`: the button is the
 * whole of what holds it, the disc in its middle (a chapter tile's strip,
 * map/mapParts.tsx `ChapterTileView`), shaded while pressed.
 */
export function DownloadButton(props: { ctx: Ctx; unitId: string; testID?: string; size?: number; fill?: boolean }) {
  const { ctx, unitId } = props;
  const u = useOffline(ctx, unitId);
  const offline = isOffline(ctx.language.online);
  const nearby = useNearbyCanRun();
  const look = offlineLook(u, { offline, downloading: useComing([unitId]), nearby });
  const keep = useKeepToggle(ctx, unitId, u, offline, nearby);
  const spot = useHelpSpot(look.label, keep.help, keep.onPress);
  return (
    <Pressable {...(props.testID ? { testID: props.testID } : {})} onPress={spot.onPress} disabled={!keep.onPress && !spot.id} accessibilityRole="button" accessibilityLabel={look.label}
      {...a11yState({ disabled: !keep.onPress }, 'button')} {...(props.fill ? {} : { hitSlop: 4 })}
      style={({ pressed }) => (props.fill ? [styles.discFill, pressed && { backgroundColor: pressedShade }] : [styles.discTap, pressed && { opacity: 0.6 }])}>
      <DownloadDisc look={look} {...(props.size ? { size: props.size } : {})} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const NOT_KEPT: KeptOffline = { reason: null, audio: 0, here: 0, toFetch: 0, bytesToFetch: 0, notSent: 0, ready: false, ...noMaterial() };

/**
 * The top of a passage: whether its audio is on this device, and the
 * button that changes it, where nobody has to look for it (decisions.md
 * 61, 166). The whole line is the button.
 */
export function PassageOfflineBar(props: { ctx: Ctx; unitId: string }) {
  const { ctx, unitId } = props;
  const u = useOffline(ctx, unitId);
  const offline = isOffline(ctx.language.online);
  const nearby = useNearbyCanRun();
  // Offline, why it still waits, as the book's line says it (docs/book-download-plan.md).
  const wait = usePassageWait(ctx, unitId);
  const look = offlineLook(u, { offline, downloading: useComing([unitId]), nearby, wait });
  const keep = useKeepToggle(ctx, unitId, u, offline, nearby);
  const spot = useHelpSpot(look.label, keep.help, keep.onPress);
  const tone = toneOf(look.kind);
  return (
    <Pressable testID="passage-offline" onPress={spot.onPress} disabled={!keep.onPress && !spot.id} accessibilityRole="button" accessibilityLabel={look.label}
      {...a11yState({ disabled: !keep.onPress }, 'button')}
      style={({ pressed }) => [styles.bar, { backgroundColor: tone.bg, borderColor: look.kind === 'none' ? C.border : tone.bg }, pressed && { opacity: 0.7 }]}>
      <DownloadDisc look={look} size={30} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[txt.sm, { fontWeight: '700', color: tone.fg }]}>{look.label}</Text>
        {/* Files that cannot come, said, since no wait will bring them: what the study guide names and its source does not
            have, and reference audio there is no room kept for or that cannot be downloaded now. */}
        {/* A recording its phone has not sent: no device can download it, and nothing plays it until it is (decision 61, amended 2026-11-23). */}
        {u !== 'checking' && u.reason && u.notSent ? <Text style={[txt.xs, { color: tone.fg }]}>{t('offline.notSent', { count: u.notSent })}</Text> : null}
        {u !== 'checking' && u.studyRefused ? <Text style={[txt.xs, { color: tone.fg }]}>{t('offline.studyRefused', { count: u.studyRefused })}</Text> : null}
        {u !== 'checking' && u.refFull ? <Text style={[txt.xs, { color: tone.fg }]}>{t('offline.referenceFull')}</Text> : null}
        {u !== 'checking' && u.refUnavailable ? <Text style={[txt.xs, { color: tone.fg }]}>{t('offline.referenceUnavailable')}</Text> : null}
      </View>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A download line's colours: green when it is all here, amber when some is missing or there is no room, quiet while it cannot be told. */
function toneOf(kind: GroupLook['kind']): { bg: string; fg: string } {
  if (kind === 'ready') return { bg: TINT.green, fg: TINT.greenText };
  if (kind === 'partial' || kind === 'noRoom') return { bg: TINT.amber, fg: TINT.amberText };
  if (kind === 'checking' || kind === 'noConnection') return { bg: C.card, fg: C.muted };
  return { bg: C.card, fg: C.primary };
}

/**
 * Before a book's or a section's passages are let go: what that does, and a
 * red button to do it. A tap on a line that said "on this device" used to
 * let a whole book go at once, which nobody could tell it would (Carl,
 * 2026-11-20).
 */
function RemoveSheet(props: { name: string; stay: number; visible: boolean; onClose: () => void; onRemove: () => void }) {
  return (
    <Sheet visible={props.visible} title={t('offline.group.removeTitle', { name: props.name })} onClose={props.onClose}
      footer={(
        <View style={{ gap: space.sm }}>
          <PrimaryBtn label={t('offline.group.removeConfirm')} tone="red" icon="close" onPress={() => { props.onClose(); props.onRemove(); }} help={t('offline.group.letGoHelp')} />
          <GhostBtn label={t('common.cancel')} onPress={props.onClose} full help={t('offline.group.removeCancelHelp')} />
        </View>
      )}>
      <Text style={txt.body}>{t('offline.group.removeBody')}</Text>
      {props.stay > 0 ? <Text style={txt.body}>{t('offline.group.removeStay', { count: props.stay })}</Text> : null}
    </Sheet>
  );
}

/**
 * Before a book's passages download: how much data its recordings are, said
 * large, then the list of reference material they can take along, each type
 * with what is still to fetch and a switch (docs/offline-content-plan.md
 * section 2), and the room there is, with Download and Cancel (Carl,
 * 2026-11-25). The recordings' size is asked again at the tap, as before, so
 * it is the size now; the button says the recordings and what is switched on
 * together. Where nothing would come now it says "Keep for offline", and
 * `onKeep` is told no download follows (`keepConfirm`).
 */
function KeepSheet(props: {
  ask: KeepAsk | null; rows: readonly ListRow[] | null; onToggle: (type: ContentTypeId, itemId: string | undefined, on: boolean) => void;
  visible: boolean; onClose: () => void; onKeep: (download: boolean) => void;
}) {
  const ask = props.ask;
  const extra = props.rows ? listTotal(props.rows) : null;
  const total = (ask?.bytes ?? 0) + (extra?.bytes ?? 0);
  const room = useRoom(ask?.room ?? null);
  const button = ask ? keepConfirm(ask, extra) : null;
  return (
    <Sheet visible={props.visible} title={ask?.title ?? ''} onClose={props.onClose}
      footer={ask && button ? (
        <View style={{ gap: space.sm }}>
          <PrimaryBtn label={button.label} icon="download" onPress={() => { props.onClose(); props.onKeep(button.download); }} help={ask.help} />
          <GhostBtn label={t('common.cancel')} onPress={props.onClose} full help={t('offline.group.keepCancelHelp')} />
        </View>
      ) : undefined}>
      {ask ? (
        <>
          <View testID="keep-size" accessible accessibilityLabel={ask.size ? t('shell.a11y.labelDetail', { label: ask.size, detail: ask.what }) : ask.what}>
            {ask.size ? <Text style={styles.keepSize}>{ask.size}</Text> : null}
            <Text style={[txt.body, { fontWeight: '700' }]}>{ask.what}</Text>
          </View>
          {ask.lines.map((line) => <Text key={line} style={txt.body}>{line}</Text>)}
          <Text style={txt.label}>{t('contentList.title')}</Text>
          <ContentRows testID="keep-list" rows={props.rows} onToggle={props.onToggle} remembers />
          {/* Nothing comes now: there is no share of the room to say. */}
          {button?.download === false ? null : <RoomLine bytes={total} room={room} />}
        </>
      ) : null}
    </Sheet>
  );
}

/**
 * A kept book's list (docs/offline-content-plan.md section 2, "A kept book can change"): what its passages take
 * along, to add an item (a further download) or remove one (which frees its files). The same rows as the download's.
 * Offline with a teammate in range (`from`), the rows say what that phone has, and where it has some of what is on, the
 * button downloads it from there (Carl, 2026-12-22). `body`: when what is added comes.
 */
function ChangeSheet(props: {
  name: string; rows: readonly ListRow[] | null; onToggle: (type: ContentTypeId, itemId: string | undefined, on: boolean) => void;
  visible: boolean; onClose: () => void; onSave: () => void; body: string; from: TeammateChange | null;
}) {
  const { from } = props;
  const download = from && props.rows && listBrings(props.rows) ? from : null;
  return (
    <Sheet visible={props.visible} title={t('contentList.change.title', { name: props.name })} onClose={props.onClose}
      footer={(
        <View style={{ gap: space.sm }}>
          <PrimaryBtn label={download ? download.label : t('common.save')} icon={download ? 'download' : 'check'}
            onPress={() => { props.onClose(); props.onSave(); }} help={download ? download.help : t('contentList.change.saveHelp')} />
          <GhostBtn label={t('common.cancel')} onPress={props.onClose} full help={t('offline.group.keepCancelHelp')} />
        </View>
      )}>
      <Text style={txt.body}>{props.body}</Text>
      <ContentRows testID="keep-change-list" rows={props.rows} onToggle={props.onToggle} {...(from ? { teammate: from.name } : {})} />
    </Sheet>
  );
}

/** This device's free room and the part of it the download takes, as words and a bar; nothing where the room is not known. */
function RoomLine(props: { bytes: number; room: number | null }) {
  const share = shareOfRoom(props.bytes, props.room);
  if (share === null || props.room === null) return null;
  const free = t('offline.room.free', { room: formatBytes(props.room) });
  const uses = t('offline.room.uses', { percent: formatPercent(share) });
  return (
    <View testID="keep-room" style={{ gap: space.xs }} accessible accessibilityLabel={t('shell.a11y.labelDetail', { label: free, detail: uses })}>
      <View style={styles.roomWords}>
        <Text style={txt.sm}>{free}</Text>
        <Text style={[txt.sm, { fontWeight: '700' }]}>{uses}</Text>
      </View>
      <ProgressBar value={Math.max(share, 2)} color={share >= 50 ? TINT.amberText : C.primary} height={8} />
    </View>
  );
}

/**
 * Where the Download button was, once a book's download is asked for: how
 * many of the files its passages need are on this device, in words and as a
 * bar (Carl, 2026-11-25): the one count on the page while it shows. Amber
 * while nothing is coming down, as the header is.
 */
function GroupProgress(props: { progress: { here: number; total: number } | 'checking'; tone: GroupLook['tone']; testID: string; onPress?: (() => void) | null }) {
  const { progress } = props;
  // From the tap until the passages just kept are counted: a bar that moves, so the tap is seen to have done something.
  const counting = progress === 'checking';
  const words = counting ? t('offline.summary.checking') : t('offline.group.progressFiles', { here: progress.here, count: progress.total });
  const color = props.tone === 'waiting' && !counting ? TINT.amberText : C.primary;
  const body = (
    <>
      <Text style={[txt.xs, { fontWeight: '700', color }]}>{words}</Text>
      {counting ? <MovingBar color={color} /> : <ProgressBar value={(progress.here / progress.total) * 100} color={color} />}
    </>
  );
  const value = counting ? {} : { accessibilityValue: { min: 0, max: progress.total, now: progress.here } };
  // With a download its sheet follows, a tap opens the sheet again: the bar stands for it on the book (docs/book-download-plan.md).
  // Help mode's label stays put as the count moves, so its numbering does not churn with every file.
  const spot = useHelpSpot(t('offline.downloading'), t('offline.bookDownload.rowHelp'), props.onPress ?? undefined);
  if (props.onPress) {
    return (
      <Pressable testID={props.testID} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={words} accessibilityHint={t('offline.bookDownload.rowHelp')}
        {...value} style={({ pressed }) => [styles.progress, { gap: space.xs }, pressed && { opacity: 0.6 }]}>
        {body}
        <HelpBadge spot={spot} />
      </Pressable>
    );
  }
  return (
    <HelpInfo label={t('offline.downloading')} detail={t('offline.group.progressHelp')} style={styles.progress}>
      <View testID={props.testID} accessible accessibilityRole="progressbar" accessibilityLabel={words} {...value} style={{ gap: space.xs }}>{body}</View>
    </HelpInfo>
  );
}

/**
 * A book's header line under how many of its passages are recorded: where
 * they stand on this device, and what they still lack there (a recording not
 * uploaded yet, reference audio that cannot come). The book's counts are in one
 * place, the header, rather than one "of 97 passages" over another (Carl,
 * 2026-11-23), until a download is asked for: while the bar under it counts the
 * files (`GroupProgress`), the header says only whether they come or wait. Held at the tallest it has been on this screen, as the buttons
 * under it are, so a word that wraps in one state and not the next does not
 * move the page.
 */
export function GroupStatusLine(props: { group: GroupOffer; lead: string; testID?: string }) {
  const [tallest, setTallest] = useState(0);
  const centred = useLayout().kind === 'phone';
  const { look, progress } = props.group;
  const words = progress ? look.state : look.title;
  const align = centred ? { textAlign: 'center' as const } : null;
  const color = look.tone === 'ready' ? TINT.greenText : look.tone === 'waiting' ? TINT.amberText : look.tone === 'downloading' ? C.primary : C.muted;
  return (
    <View onLayout={(e) => { const h = e.nativeEvent.layout.height; if (h > tallest) setTallest(h); }} style={{ minHeight: tallest, alignItems: centred ? 'center' : 'flex-start' }}>
      <Text style={[txt.xs, align]}>{props.lead}</Text>
      {props.group.count > 0 ? (
        <Text testID={props.testID} style={[txt.xs, { fontWeight: '700', color }, align]}>{look.note ? `${words} · ${look.note}` : words}</Text>
      ) : null}
    </View>
  );
}

/**
 * Over a book's passages, its download buttons and no words (Carl,
 * 2026-11-23: the line over them said little the header and the buttons did
 * not) but the title of their card, "Offline storage", so someone always
 * online can see they need none of it (Carl, 2026-12-02): "Download", with
 * the size its sheet's Download says (the recordings to come and what the
 * list includes) once both are known (Carl, 2026-12-15), asks first in a
 * sheet that says how much data will come, and its Download there
 * downloads the passages not kept yet for offline (LAN-316; Carl,
 * 2026-11-25). Once asked for, how many of their files are here takes
 * the Download button's place, in words and as a bar, until all are; "Stop
 * keeping", once some passage the person chose is kept, lets them go after
 * asking (it deletes nothing at the tap: their files go when the device
 * needs room). Where the passages stand, and what they lack, is in the
 * header (`GroupStatusLine`). A download that cannot run now (no connection,
 * the language still coming, too little room, the device still counting)
 * keeps its place, dimmed, and says why when tapped. Held at the tallest it
 * has been on this screen, so the chapters under it never move under a thumb
 * (LAN-253 for the banner). Nothing for a book with no passages.
 */
/** From this width the row holds three buttons: "Download · 240 MB", "What it includes" and "Stop keeping", in the longest catalogs too. */
const CHANGE_BESIDE_WIDTH = 720;

export function GroupOfflineBar(props: {
  ctx: Ctx; group: GroupOffer; name: string; testID?: string;
  /** Offline, a teammate in range whose phone holds what this book lacks: the download comes from it (map/NearbySave.native.tsx). */
  teammate?: TeammateOffer | null;
  /** Offline, the teammate in range this kept book's list is added to from. */
  change?: TeammateChange | null;
  /** A save from a teammate's phone under way for this book: the progress bar opens its sheet again. */
  openDownload?: (() => void) | null;
}) {
  const { look, remove, progress } = props.group;
  const testID = props.testID ?? 'group-offline';
  const { server, download, later, sheets, extra } = useGroupDownload(props.ctx, props.group, props.name, testID, true);
  const [removing, setRemoving] = useState(false);
  // A kept book's list: what the passages the person chose take along, to add to or remove from.
  const [changing, setChanging] = useState(false);
  const [changed, setChanged] = useState(false);
  const { orgId, languageId } = props.ctx.language;
  const chosen = props.group.chosen;
  const now = languageId ? contentChoices(orgId, languageId) : null;
  const before = chosen[0] ? choiceOfUnit(now?.kept, now?.choice, chosen[0]) : NO_CHOICE;
  // Offline, what is added comes from a teammate's phone: the one in range now, or, where Share nearby can run, one near later.
  const from = props.change ?? null;
  const kept = useListChoice(props.ctx, chosen, changed, before, from?.via, true);
  const offline = isOffline(props.ctx.language.online);
  const shares = useNearbyCanRun();
  const saveChange = async () => {
    if (!languageId) return;
    if (from && kept.rows && listBrings(kept.rows)) {
      // Another download under way, or no room, is said, and the switches stay as they were set.
      if (!await from.start(chosen, kept.choice)) return;
    } else {
      keepChoiceFor(orgId, languageId, chosen, kept.choice);
      const adds = offline && kept.rows !== null && listAdds(kept.rows, before);
      props.ctx.toast(!adds ? t('contentList.change.saved') : shares ? t('nearby.save.changeSaved') : t('contentList.change.savedOnline'));
    }
    askToFree(orgId, languageId);
    kept.reset();
  };
  const changeBody = !offline ? t('contentList.change.body') : from ? from.body : shares ? t('nearby.save.changeLater') : t('contentList.change.bodyOnline');
  const [tallest, setTallest] = useState(0);
  const [width, setWidth] = useState(0);
  if (props.group.count === 0) return null;
  // "Download", never "Download the rest": the header says how much is here, and beside "Stop keeping" the longer words
  // did not fit a phone's row, so it wrapped and the passages moved (Carl, 2026-11-23). Its size is the sheet's
  // Download's: the recordings and what the list includes (Carl, 2026-12-15).
  const size = groupButtonSize(look, extra);
  const label = later ? t('offline.bookDownload.getWhenPossible')
    : size ? t('offline.group.downloadButtonSize', { size }) : t('offline.group.downloadButton');
  const teammate = props.teammate;
  // While it runs the bar is always there to open the sheet again, counting before there is anything to count.
  const lead = server ? (progress || server.state.running ? <GroupProgress progress={progress ?? 'checking'} tone={look.tone} testID={`${testID}-progress`} onPress={server.open} /> : null)
    : teammate ? <SmallBtn testID={`${testID}-teammate`} tone="primary" icon="people" onPress={teammate.onPress} help={teammate.help} label={teammate.label} />
    : download ? (
      <SmallBtn testID={`${testID}-download`} icon="download" onPress={download} dimmed={look.blocked !== null}
        help={later ? t('offline.bookDownload.getWhenPossibleHelp') : look.blocked ?? look.help} label={label} />
    ) : progress ? <GroupProgress progress={progress} tone={look.tone} testID={`${testID}-progress`} onPress={props.openDownload ?? null} /> : null;
  return (
    <>
      {/* On a card titled "Offline storage", so someone who is always online can see they need none of it (Carl,
          2026-12-02). Once it has shown it stays, as the row keeps its height, so the passages do not move. */}
      {lead || remove || tallest > 0 ? (
        <Card style={styles.groupCard}>
          <Text style={[txt.label, styles.groupCardTitle]}>{t('offline.group.cardTitle')}</Text>
          <View testID={testID} onLayout={(e) => { const { height: h, width: w } = e.nativeEvent.layout; if (h > tallest) setTallest(h); if (w !== width) setWidth(w); }}
            style={[styles.groupActions, { minHeight: tallest }]}>
            {lead}
            {/* Only where the row has room for it: a third button beside "Download" and "Stop keeping" wrapped on a phone,
                and the passages under the card moved (e2e/ui/04-map.spec.ts MAP-036). So a phone shows it once nothing is
                left to download and nothing is coming; a wide screen always. */}
            {remove && (!lead || width >= CHANGE_BESIDE_WIDTH) ? <SmallBtn testID={`${testID}-change`} label={t('contentList.change.button')} icon="settings" help={t('contentList.change.help')} onPress={() => { setChanged(true); setChanging(true); }} /> : null}
            {remove ? <SmallBtn testID={`${testID}-remove`} label={t('offline.group.removeConfirm')} icon="close" help={t('offline.group.letGoHelp')} onPress={() => setRemoving(true)} /> : null}
          </View>
        </Card>
      ) : null}
      {remove ? <RemoveSheet name={props.name} stay={remove.stay} visible={removing} onClose={() => setRemoving(false)} onRemove={remove.run} /> : null}
      {remove ? <ChangeSheet name={props.name} rows={kept.rows} onToggle={kept.toggle} visible={changing} onClose={() => setChanging(false)} onSave={() => { void saveChange(); }}
        body={changeBody} from={from} /> : null}
      {sheets}
    </>
  );
}

/** Offline, a teammate in range whose phone holds what a book or section lacks: the download from it (map/useBookTeammate.native.ts). */
type TeammateOffer = { label: string; help: string; onPress: () => void };

/**
 * Offline, the teammate in range a kept book's list is added to from (map/useBookTeammate.native.ts, Carl, 2026-12-22):
 * their name, the words for the list and its button, the list as their phone can fill it, and the download of what is on
 * for the passages kept, which answers whether it began.
 */
export interface TeammateChange { name: string; label: string; help: string; body: string; via: ListVia; start: (kept: readonly string[], choice: ContentChoice) => Promise<boolean> }

/**
 * What a book's or an outline section's download does at a tap, and the sheets it opens: one flow for the book's card
 * and the section's round mark (Carl, 2026-12-09: a section's mark downloaded at once, with no size sheet, no videos, no
 * sheet to follow it and no "Get when possible", as a book's did before 2026-12-01). A download that can run asks first,
 * in the size sheet; offline with nobody to bring it now, it is kept and comes later; one that cannot run says why.
 * The list of what the passages can take along is worked out from the first tap on, so a map of many books and sections
 * asks nothing until one is tapped; a book's screen, one book, works it out with the size (`atOnce`), so its button says
 * what the sheet's Download will (Carl, 2026-12-15).
 */
function useGroupDownload(ctx: Ctx, group: GroupOffer, name: string, testID: string, atOnce = false): {
  server: ServerDownloadView | null;
  /** The download's tap: the size sheet, "Get when possible", or why it cannot run now. Null where nothing is to download. */
  download: (() => void) | null;
  /** Offline with nobody to deliver it now: a tap keeps it, and it comes when a teammate who has it is near, or online. */
  later: boolean;
  sheets: ReactNode;
  /** What the list includes under the choice the sheet starts from (`listTotal`): null until it is worked out. */
  extra: { bytes: number; atLeast: boolean } | null;
} {
  const { look, onPress, via } = group;
  // The download from the server under way for this book or section, or its result: its line and its sheet (docs/book-download-plan.md).
  const server = useServerDownload(ctx, name);
  // What the sheet says stays while it slides away, so it does not empty first.
  const [keeping, setKeeping] = useState<KeepShown>(null);
  // The list is worked out from the first tap on.
  const [tapped, setTapped] = useState(false);
  // One sheet for one tap: where the size is not known before the tap it is asked first, which takes a moment.
  const pending = useRef(false);
  // The latest tap's: an answer to an earlier one never changes the sheet.
  const asking = useRef(0);
  // What the passages can take along, by type, and this person's choice of it: the sheet starts from the choice this
  // phone remembers for the language, and Download remembers the one made (docs/offline-content-plan.md section 2).
  const content = useContentChoice(ctx);
  // Offline with nobody to deliver it now: kept, and it comes when a teammate who has it is near, or online (Carl, 2026-12-01).
  const later = via === 'later' && look.blocked === null;
  // At once only where the button says a size: a download offered and sized, which no sheet asks first offline.
  const list = useListChoice(ctx, group.toKeep, tapped || (atOnce && look.bytes !== null && !later), content.remembered);
  // The sheet opens at once from the size the button shows, and says the size and room asked again when they come (Carl,
  // 2026-12-02: while his own passages came down the tap took seconds to answer).
  const ask = () => {
    if (pending.current) return;
    setTapped(true);
    const asked = group.ask(name);
    if (!asked) return;
    const id = ++asking.current;
    const atOnce = asked.now !== null;
    if (asked.now) setKeeping({ ask: asked.now, open: true });
    else pending.current = true;
    void asked.fresh.then((fresh) => { if (asking.current === id) setKeeping((shown) => keepShownAfter(shown, atOnce, fresh)); })
      .finally(() => { if (!atOnce) pending.current = false; });
  };
  const download = (look.tap === 'keep' || look.blocked !== null) && onPress ? (later ? () => group.getWhenPossible(name) : look.tap === 'keep' ? ask : onPress) : null;
  const sheets = (
    <>
      <KeepSheet ask={keeping?.ask ?? null} rows={list.rows} onToggle={list.toggle} visible={!!keeping?.open} onClose={() => setKeeping((k) => k && { ...k, open: false })}
        onKeep={(download) => {
          content.remember(list.choice);
          // Nothing to fetch now: kept, so their recordings come as they are made, with no download to follow.
          if (download) group.startDownload(name, list.choice);
          else { group.keep(list.choice); ctx.toast(t('offline.group.keptToast', { name })); }
          list.reset();
        }} />
      {server ? (
        <DownloadSheet visible={server.sheet} what={name} words={server.words} state={server.state} parts={server.parts}
          onHide={server.hide} onStop={server.stop} onDone={server.dismiss} testID={`${testID}-sheet`} />
      ) : null}
    </>
  );
  return { server, download, later, sheets, extra: list.rows ? listTotal(list.rows) : null };
}

/**
 * The same download as a round mark, at the end of an outline section's label
 * (lessons, stories), for the section's passages. One mark, one tap, where a
 * book's card has two buttons: a download under way opens its sheet, offline
 * a teammate's phone in range brings the passages, else it downloads what is
 * left in the book's flow (`useGroupDownload`: the size sheet first, its
 * sheet while it runs, "Get when possible" offline), and once every passage
 * is kept it asks before letting them go. Its spoken label names the
 * section; the size is asked at the tap.
 */
export function GroupDownloadButton(props: {
  ctx: Ctx; unitIds: readonly string[]; name: string; testID?: string;
  /** Offline, a teammate in range whose phone holds what this section lacks (map/useBookTeammate.native.ts). */
  teammate?: TeammateOffer | null;
  /** A save from a teammate's phone under way for this section: a tap opens its sheet again. */
  openDownload?: (() => void) | null;
  /** Why its kept passages wait, offline (`useBookTeammate`). */
  wait?: WaitReason | null | undefined;
}) {
  const group = useGroupOffline(props.ctx, props.unitIds, false, props.wait);
  const { look, remove: keptRemove, progress } = group;
  const { server, download, later, sheets } = useGroupDownload(props.ctx, group, props.name, props.testID ?? 'group-download');
  const [asking, setAsking] = useState(false);
  // It asks to remove only once every passage is kept: before that, a tap downloads what is left.
  const remove = look.tap === 'letGo' ? keptRemove : null;
  const teammate = props.teammate ?? null;
  // A download under way, from the server or a teammate's phone: the tap opens its sheet, as the book's progress bar does.
  const following = server && (progress || server.state.running) ? server.open : props.openDownload ?? null;
  const letGo = remove ? () => setAsking(true) : null;
  const tap = sectionTapOf({ follow: !!following, teammate: !!teammate, download: !!download, letGo: !!letGo, why: !!group.onPress });
  const press = tap ? { follow: following, teammate: teammate?.onPress ?? null, download, letGo, why: group.onPress ?? null }[tap] : null;
  const getLater = tap === 'download' && later;
  const detail = tap === 'teammate' && teammate ? teammate.label : getLater ? t('offline.bookDownload.getWhenPossible') : groupSpoken(look);
  const help = tap === 'follow' ? t('offline.group.progressHelp') : tap === 'teammate' && teammate ? teammate.help
    : getLater ? t('offline.bookDownload.getWhenPossibleHelp') : look.blocked ?? look.help;
  const label = t('shell.a11y.labelDetail', { label: props.name, detail });
  const spot = useHelpSpot(label, help, press ?? undefined);
  if (props.unitIds.length === 0) return null;
  return (
    <>
      <Pressable {...(props.testID ? { testID: props.testID } : {})} onPress={spot.onPress} disabled={!press && !spot.id} accessibilityRole="button" accessibilityLabel={label}
        {...a11yState({ disabled: !press }, 'button')} hitSlop={4} style={({ pressed }) => [styles.discTap, pressed && { opacity: 0.6 }]}>
        <DownloadDisc look={look} />
        <HelpBadge spot={spot} />
      </Pressable>
      {remove ? <RemoveSheet name={props.name} stay={remove.stay} visible={asking} onClose={() => setAsking(false)} onRemove={remove.run} /> : null}
      {sheets}
    </>
  );
}

/**
 * Every mark a download button can show, drawn as the buttons draw it, with
 * what it means: the map's key for them (Carl, 2026-11-20: the marks were
 * defined nowhere). A Bible book's Filter shows it.
 */
export function DownloadKey() {
  const marks: { look: OfflineLook; sub: string }[] = [
    { look: { kind: 'none', label: t('offline.download') }, sub: t('offline.key.noneSub') },
    { look: { kind: 'downloading', label: t('offline.downloading') }, sub: t('offline.key.downloadingSub') },
    { look: { kind: 'partial', label: t('offline.key.partial') }, sub: t('offline.key.partialSub') },
    { look: { kind: 'ready', label: t('offline.onDevice') }, sub: t('offline.key.readySub') },
    { look: { kind: 'noConnection', label: t('offline.needsConnection') }, sub: t('offline.key.noConnectionSub') },
    { look: { kind: 'checking', label: t('offline.summary.checking') }, sub: t('offline.key.checkingSub') }
  ];
  return (
    <View style={{ gap: space.md }}>
      {marks.map((m) => (
        <View key={m.look.kind} style={styles.keyLine} accessible accessibilityLabel={t('shell.a11y.labelDetail', { label: m.look.label, detail: m.sub })}>
          <DownloadDisc look={m.look} size={30} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={[txt.sm, { fontWeight: '700' }]}>{m.look.label}</Text>
            <Text style={txt.xs}>{m.sub}</Text>
          </View>
        </View>
      ))}
      <Text style={txt.xs}>{t('offline.key.tap')}</Text>
    </View>
  );
}

/**
 * While a first download fills a language in (decisions.md 147): how many
 * passages are on this device, with decision 61's progress bar. The Map
 * and the Sync screen show it; it goes once every passage is here.
 */
export function FillBanner(props: { ctx: Ctx }) {
  const { fill, languageId } = props.ctx.language;
  // Kept once shown, so the finished fill stays in place, as tall as it was (fillBanner, LAN-253).
  const [seen, setSeen] = useState<FillSeen | null>(null);
  const [height, setHeight] = useState(0);
  if (fill && fill.total > 0 && (seen?.languageId !== languageId || seen.total !== fill.total)) setSeen({ languageId, total: fill.total });
  const shown = fillBanner(fill, seen, languageId);
  if (!shown) return null;
  const offline = isOffline(props.ctx.language.online);
  const count = t('offline.fill.count', { filled: shown.filled, total: shown.total });
  const title = t(shown.done ? 'offline.onDevice' : 'offline.fill.title');
  const body = shown.done ? count : wholeSentences(count, !offline ? t('offline.stayConnected') : OFFERS_OFFLINE ? t('offline.connectToFinish') : t('offline.connectToFinishWeb'));
  return (
    <View onLayout={(e) => { if (!shown.done) setHeight(e.nativeEvent.layout.height); }} style={{ minHeight: shown.done ? height : 0 }}>
      <Card style={{ flexGrow: 1 }} accessibilityLabel={t('shell.a11y.labelDetail', { label: title, detail: body })}>
        <Block icon={shown.done ? 'check' : 'download'} tint={shown.done ? TINT.greenText : offline ? TINT.amberText : C.primary} bg={shown.done ? TINT.green : offline ? TINT.amber : C.light} title={title} body={body} />
        <HelpInfo label={title} detail={t('offline.fill.barHelp')}>
          <ProgressBar value={(shown.filled / shown.total) * 100} />
        </HelpInfo>
      </Card>
    </View>
  );
}

/**
 * A passage the first download has not reached, opened without a
 * connection (decisions.md 147): what its line knows (where it stands, its
 * latest version and by whom, open requests), and that the rest comes once
 * the device is connected.
 */
export function PassageNotHere(props: { ctx: Ctx; unitId: string }) {
  const { ctx, unitId } = props;
  const state = ctx.language.state;
  const line = ctx.language.lines.get(unitId);
  const title = state ? unitTitle(state, unitId) : '';
  const status = state ? passageSummary(line, deriveKinds(state), ctx.session.actorId, (id) => ctx.name(id, true)) : '';
  // One fact a line: where it stands, its latest version and by whom, its open requests.
  const facts = [
    status,
    line.latest ? t('offline.notHere.latest', { n: line.latest.n, name: ctx.name(line.latest.by, true) }) : null,
    line.openRequests.length ? t('offline.notHere.requests', { n: line.openRequests.length }) : null
  ].filter((f): f is string => !!f);
  return (
    <Screen header={<Header title={title} onBack={ctx.back} />}>
      <Card accessibilityLabel={t('shell.a11y.labelDetail', { label: title, detail: wholeSentences(...facts) })}>
        {facts.map((f) => <Text key={f} style={txt.body}>{f}</Text>)}
      </Card>
      <Card>
        <Block icon="notOnPhone" tint={TINT.amberText} bg={TINT.amber} title={t('offline.notHere.title')} body={t('offline.notHere.body')} />
      </Card>
    </Screen>
  );
}

/** A tile with an icon, a bold title and a line under it: the Map's banners and Sync's Ready for offline list. */
export function Block(props: { icon: IconName; tint: string; bg: string; title: string; body: string }) {
  return (
    <View style={styles.head} accessible accessibilityLabel={t('shell.a11y.labelDetail', { label: props.title, detail: props.body })}>
      <View style={[styles.tile, { backgroundColor: props.bg }]}><Ico name={props.icon} size={22} color={props.tint} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[txt.body, { fontWeight: '700' }]}>{props.title}</Text>
        <Text style={txt.xs}>{props.body}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  tile: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  disc: { alignItems: 'center', justifyContent: 'center', borderWidth: 2, backgroundColor: C.card },
  discTap: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  discFill: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48, paddingHorizontal: space.md, paddingVertical: space.xs,
    borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  /** Under the words: Download and Remove side by side, the line's full width so both fit on a phone. */
  groupActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  /**
   * Around a book's download buttons. Narrow at the sides, so "Download · 240 MB" and "Stop keeping" still share a row
   * on a phone as wide as an iPhone 17, as they did with no card (Carl, 2026-11-23).
   */
  groupCard: { paddingHorizontal: space.sm, paddingVertical: space.md, gap: space.sm },
  groupCardTitle: { paddingHorizontal: space.xs },
  /** In the Download button's place, as tall as it, beside Stop keeping. */
  progress: { flexGrow: 1, flexBasis: 160, minHeight: 48, justifyContent: 'center' },
  /** How much data a download brings, said large in the sheet that asks first. */
  keepSize: { fontSize: T.display, lineHeight: 38, fontWeight: '800', color: C.dark },
  videosRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  roomWords: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  keyLine: { flexDirection: 'row', alignItems: 'center', gap: space.md }
});
