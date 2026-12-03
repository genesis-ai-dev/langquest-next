import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { NEARBY_BUTTON_WHY_WORDS, NEARBY_BUTTON_WORDS, nearbyButtonLookOf, type NearbyButtonLook, type NearbyButtonState } from '../nearby/shareNearbyModel';
import { Group, Ico, Row, Sheet } from '../ui/kit';
import { C, onColor, target, TINT } from '../ui/theme';
import type { Ctx } from './ctx';
import { NearbySwitchCard } from './NearbySwitchCard.native';

/**
 * The Share nearby button in every header (docs/decisions/2026-11-30-share-nearby-in-every-header.md),
 * beside the sync status and the ?: the switch at a glance, off, on, sharing, waiting for no
 * internet, or needing attention (`nearbyButtonLookOf`). A tap opens a sheet, Experimental beside its
 * title: the switch's card, with what it needs now in one paragraph and its button (Give permission,
 * the phone's settings, a radio to turn on), and a row that opens Share nearby itself: one tap shows
 * the state, and offers both changing it and the details. Wherever the organization has `nearby`
 * (useNearbyButton): where this phone cannot share the open language, grey with a slash, and the sheet
 * says why. Nothing on the web, in an organization without `nearby`, or on a phone that wears a cover
 * (which shares from Share nearby after a press, decision 231). The app reads `state` once for every
 * header, so a new screen's header has the button from its first frame.
 */
export function HeaderNearby(props: { ctx: Ctx; state: NearbyButtonState | null; onOpen: () => void }) {
  const { state } = props;
  const [open, setOpen] = useState(false);
  if (!state) return null;
  // Where the organization has Share nearby but this phone cannot share here, it shows so, grey, and the sheet says why.
  const look = state.t === 'switch' ? nearbyButtonLookOf(state.handle.on, state.handle.line, state.handle.radiosOn) : 'cannot';
  return (
    <>
      <NearbyButton look={look} onPress={() => setOpen(true)} />
      <Sheet visible={open} title={t('nearby.row')} badge={{ label: t('nearby.experimental'), tone: 'amber' }} onClose={() => setOpen(false)}>
        {/* The switch's card holds what it needs now and its button; Share nearby itself is its own card under it. */}
        {state.t === 'switch' ? <NearbySwitchCard ctx={props.ctx} handle={state.handle} /> : (
          <Group>
            <Row icon="nearby" label={t('nearby.row')} sub={t(NEARBY_BUTTON_WHY_WORDS[state.why])} testID="nearby-cannot" last />
          </Group>
        )}
        <Group>
          <Row icon="people" label={t('nearby.screenRow')} sub={t('nearby.screenRowSub')} help={t('nearby.button.openHelp')} testID="header-nearby-open"
            onPress={() => { setOpen(false); props.onOpen(); }} last />
        </Group>
      </Sheet>
    </>
  );
}

function NearbyButton(props: { look: NearbyButtonLook; onPress: () => void }) {
  const { look } = props;
  const label = t(NEARBY_BUTTON_WORDS[look]);
  const spot = useHelpSpot(label, t('nearby.button.help'), props.onPress);
  // The size and outline of the header's other round buttons (the bell, ?, Back). Purple says it works now or soon:
  // filled while the radios find or it shares, pale while they rest between runs. Grey with a slash says it does not
  // share now: off; a phone that cannot share here (its sheet says why); and on with internet, which adds the internet's
  // mark, since it waits until there is none (Carl, 2026-11-30: the mark alone did not say it was not sharing).
  const grey = look === 'off' || look === 'cannot' || look === 'waiting';
  const busy = look === 'on' || look === 'sharing';
  const fill = grey ? C.card : busy ? C.primary : C.light;
  const tint = grey ? C.muted : busy ? C.white : C.faint;
  const dot = look === 'sharing' ? onColor.green : look === 'attention' ? TINT.amberText : null;
  return (
    <Pressable testID="header-nearby" onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}
      style={({ pressed }) => [styles.disc, { backgroundColor: fill }, pressed && { opacity: 0.6 }]}>
      <Ico name="nearby" size={24} color={tint} />
      {grey ? (
        <>
          {/* A gap in the arrows either side of the slash, as the offline cloud's outline breaks round its own. */}
          <View style={[styles.slashGap, { backgroundColor: fill }]} />
          <View style={[styles.slash, { backgroundColor: tint }]} />
        </>
      ) : null}
      {look === 'waiting' ? <View style={styles.badge}><Ico name="globe" size={12} color={C.white} /></View> : null}
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** The icon's stroke at 24 points (kit `Ico`), and the slash's length with its round ends: 20√2 + the stroke. */
const STROKE = 2.2;
const SLASH = 20 * Math.SQRT2 + STROKE;

const styles = StyleSheet.create({
  // The same 1-point grey outline as the bell, ? and sync status, filled or not.
  disc: { width: target.min, height: target.min, borderRadius: target.min / 2, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  // Its centre on the disc's edge at the top right, as the bell's and the sync status's: 48/2 × (1 − 1/√2) ≈ 7 from each
  // side, less half the dot and the 1-point border.
  dot: { position: 'absolute', top: 1, right: 1, width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: C.white },
  // Off: the offline cloud's own slash (lucide's, corner to corner of the 24-point icon: 2,2 to 22,22, a 2.2 stroke with
  // round ends), the same size and place, from top left to bottom right.
  slash: { position: 'absolute', width: SLASH, height: STROKE, borderRadius: STROKE / 2, transform: [{ rotate: '45deg' }] },
  slashGap: { position: 'absolute', width: SLASH, height: STROKE + 3, transform: [{ rotate: '45deg' }] },
  // On with internet: the internet's mark, its centre on the disc's edge at the bottom right, as the dots are at the top.
  badge: { position: 'absolute', bottom: -4, right: -4, width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.white,
    backgroundColor: C.muted, alignItems: 'center', justifyContent: 'center' }
});
