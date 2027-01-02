// The header's sync state as one icon, always shown (replaces the text chip on My Work).
// The glyph says where the phone stands (standingIcon), and the dot says it
// again in colour (STANDING_COLOR); the ring turns while files go up or come
// down, and the number is what waits to upload. Motion, and when it is drawn,
// is in syncRing.ts. Tapping opens the Sync screen.
import { useEffect, useInsertionEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { Ctx } from '../shell/ctx';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { Ico } from '../ui/kit';
import { atRest, IDLE, paceRing, ringOpacity, startPace, turning, type RingInput, type RingPace, type RingState } from './syncRing';
import { C, TINT, type as T } from '../ui/theme';
import { useReduceMotion } from '../ui/useReduceMotion';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Text } from '../ui/text';
import { OFFERS_OFFLINE, syncTitle } from './offersOffline';
import { useSignInBlocked } from './useSignInBlocked';
import { useDownloadsNow } from './useDownloadsNow';
import { useStorageLow } from './useStorageLow';
import { useSyncStatus } from './useSyncStatus';
import { waitingWords } from './uploadsModel';
import { useUploadState } from './useUploadState';
import { iconStanding, syncStanding, standingIcon, standingTitle, STANDING_COLOR, type SyncStanding, previewCount, previewListeners, iconCounts } from './syncStanding';

// A round button the size of the header's others (the bell, ?, Back): 48 across, with their 1-point grey outline at
// its edge. The laps run just inside it, so the thickest (3.5) is not cut off.
const SIZE = 48;
const R = SIZE / 2 - 0.5;
const LAP_R = SIZE / 2 - 3.5 / 2;
const CIRC = 2 * Math.PI * LAP_R;
/** Lighter to heavier: each lap a deeper colour and a thicker stroke. */
const LAPS = [
  { color: C.soft, width: 2.5, opacity: 0.6 },
  { color: C.primary, width: 3, opacity: 0.9 },
  { color: C.dark, width: 3.5, opacity: 1 }
];

/** What the glyph and the dot's colour mean, as help mode says it. */
function standingHelp(s: SyncStanding): string {
  return s === 'signIn' ? t('account.sync.help.signIn') : s === 'live' ? t('help.sync.live') : s === 'offline' ? t('help.sync.offline')
    : s === 'connected' ? t('help.sync.connected') : s === 'checking' ? t('help.sync.checking') : s === 'tooOld' ? t('help.sync.tooOld') : t('help.sync.refused');
}

export function SyncIndicator(props: { ctx: Ctx; language: Ctx['language']; onPress: () => void }) {
  const { language: project } = props;
  const preview = usePreview();
  const status = useSyncStatus();
  // The organization's other languages' work waits here too: the number counts them (decisions.md 166). It alone says what waits over the screens: there is no upload bar (docs/decisions/2026-12-03-the-sync-cloud-alone-says-what-waits-to-upload.md).
  const { work, offline, moving: movingUp } = useUploadState(props.ctx);
  const down = useDownloadsNow(status, !offline);
  const counts = preview === null ? iconCounts(work, down) : { toUpload: preview, inFlight: preview };
  const ring = useRing(counts.inFlight, counts.toUpload, preview === null ? movingUp || down.moving : preview > 0, preview === null && offline);
  const signInBlocked = useSignInBlocked();
  const standing = iconStanding(project, signInBlocked);
  // Where the phone stands, and what the server refused, if anything: "Live, Refused · 2" (PLAN.md invariant 1).
  const stands = standingTitle(syncStanding(project, signInBlocked));
  const named = project.refusedEvents > 0 ? `${stands}, ${t('account.sync.refusedCount', { n: project.refusedEvents })}` : stands;
  const color = STANDING_COLOR[standing];
  // This device is almost out of room: a mark of its own, beside whatever else the icon says.
  const low = useStorageLow() !== null;
  const lap = LAPS[ring.lap]!;
  // The number in the words the Sync screen uses for it, and "Downloading" only while files come down.
  const label = [named, ...(low ? [t('offline.space.low')] : []), ...(counts.toUpload > 0 && preview === null ? [waitingWords(work)] : []), ...(down.moving ? [OFFERS_OFFLINE ? t('offline.downloading') : t('offline.downloadingWeb')] : [])].join(', ');
  const about = counts.toUpload > 0 ? t('help.sync.withWaiting', { standing: standingHelp(standing) })
    : down.moving ? t('help.sync.withReceiving', { standing: standingHelp(standing) }) : standingHelp(standing);
  const help = low ? `${about} ${t('help.sync.lowStorage')}` : about;
  const spot = useHelpSpot(label, help, props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={syncTitle()} testID="sync-indicator" hitSlop={4}
      style={({ pressed }) => [styles.tap, pressed && { opacity: 0.6 }]}>
      <View style={styles.box}>
        <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={C.border} strokeWidth={1} fill={C.card} />
          {LAPS.slice(0, ring.lap).map((l, i) => (
            <Circle key={i} cx={SIZE / 2} cy={SIZE / 2} r={LAP_R} stroke={l.color} strokeOpacity={l.opacity * ringOpacity(ring)}
              strokeWidth={l.width} fill="none" />
          ))}
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={LAP_R} stroke={ring.phase === 'idle' ? 'transparent' : lap.color}
            strokeOpacity={lap.opacity * ringOpacity(ring)} strokeWidth={lap.width} strokeLinecap="round" fill="none"
            strokeDasharray={`${CIRC} ${CIRC}`} strokeDashoffset={CIRC * (1 - ring.shown)}
            transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} />
        </Svg>
        {/* Offline, the slashed cloud is grey, as the Share nearby button is when it does not share. In a View: on the web a
            placed box (the circle above, absoluteFill) is drawn over a box that is not placed, whatever their order, and its
            white fill hid the cloud; a View is placed (position relative), so the cloud is drawn after the circle again. */}
        <View><Ico name={standingIcon(standing)} size={24} color={standing === 'refused' ? C.red : standing === 'tooOld' ? TINT.amberText : standing === 'offline' ? C.muted : C.primary} /></View>
        <View style={[styles.dot, { backgroundColor: color }]} />
        {low ? <View testID="sync-low" style={styles.low}><Ico name="warning" size={13} color={TINT.amberText} /></View> : null}
        {ring.count > 0 ? (
          <View style={styles.count}><Text style={styles.countText} maxFontSizeMultiplier={1.5}>{ring.count > 99 ? t('shell.nav.badgeMax', { max: 99 }) : formatNumber(ring.count)}</Text></View>
        ) : null}
      </View>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

// ---- developer preview: a scripted queue, so the motion can be judged without a slow network ----

function usePreview(): number | null {
  const [n, setN] = useState(previewCount);
  useEffect(() => { previewListeners.add(setN); return () => { previewListeners.delete(setN); }; }, []);
  return n;
}

/**
 * The ring as drawn. Its clock (syncRing.ts `paceRing`) steps the motion and
 * draws only what looks different, so a long or stalled upload does not
 * redraw the header every frame; it rests when there is nothing to show.
 */
function useRing(pending: number, toUpload: number, moving: boolean, offline: boolean): RingState {
  const [ring, setRing] = useState<RingState>(() => ({ ...IDLE, count: toUpload }));
  const now: RingInput = { pending, peak: pending, moving, offline, toUpload };
  const input = useRef(now);
  // The peak starts over each time the ring rests, so a later upload is measured against its own size.
  useInsertionEffect(() => { input.current = { ...now, peak: ring.phase === 'idle' ? pending : Math.max(input.current.peak, pending) }; });
  const pace = useRef<RingPace>(startPace(ring));
  const reduce = useReduceMotion();
  const active = !reduce && !atRest(ring, now);
  const turns = turning(now);
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = Date.now();
    const look = () => {
      const at = Date.now();
      const { pace: next, draw } = paceRing(pace.current, (at - last) / 1000, input.current);
      last = at;
      pace.current = next;
      if (draw) setRing(next.drawn);
      if (next.nextMs === 0) frame = requestAnimationFrame(look);
      else if (next.nextMs > 0) timer = setTimeout(look, next.nextMs);
    };
    frame = requestAnimationFrame(look);
    return () => { cancelAnimationFrame(frame); if (timer !== undefined) clearTimeout(timer); };
    // Started again when the number or the turning changes: a clock that had just come to rest would miss them.
  }, [active, turns, toUpload]);
  // Reduce motion: no ring, just the number.
  return reduce ? { ...IDLE, count: toUpload } : ring;
}

const styles = StyleSheet.create({
  tap: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  box: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  // Its centre on the button's edge at the top right, as the bell's and Share nearby's: 48/2 × (1 − 1/√2) ≈ 7 from each
  // side, less half the dot.
  dot: { position: 'absolute', top: 2, right: 2, width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: C.white },
  low: { position: 'absolute', bottom: -6, left: -6, width: 22, height: 22, borderRadius: 11, backgroundColor: TINT.amber, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: C.white },
  count: { position: 'absolute', bottom: -6, right: -8, minWidth: 20, minHeight: 20, paddingHorizontal: 4, borderRadius: 10,
    backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: C.white },
  countText: { color: C.white, fontSize: T.xs, fontWeight: '700', fontVariant: ['tabular-nums'] }
});
