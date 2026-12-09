import { Pressable, StyleSheet, View } from 'react-native';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { NEARBY_BUTTON_WORDS, nearbyButtonLookOf, type NearbyButtonLook, type NearbyButtonState } from '../nearby/shareNearbyModel';
import { Ico } from '../ui/kit';
import { C, onColor, target, TINT } from '../ui/theme';
import type { Ctx } from './ctx';

/**
 * The Share nearby button in every header (docs/decisions/2026-11-30-share-nearby-in-every-header.md),
 * beside the sync status and the ?: sharing at a glance, off, on, sharing, waiting for no internet, needing
 * attention, or a card that needs the person (`nearbyButtonLookOf`), with a small people badge while a share they
 * tapped for runs. A tap opens Share nearby, where the switch and the cards are, with who is nearby
 * (docs/decisions/2026-12-08-share-nearby-is-one-switch.md): opening it changes nothing. Wherever the
 * organization has `nearby` (useNearbyButton): where this phone cannot share the open language, grey with a slash, and
 * Share nearby says why. Nothing on the web, in an organization without `nearby`, or on a phone that wears a cover
 * (which shares from Share nearby after a press, decision 231). The app reads `state` once for every header, so a new
 * screen's header has the button from its first frame.
 */
export function HeaderNearby(props: { ctx: Ctx; state: NearbyButtonState | null; onOpen: () => void }) {
  const { state } = props;
  if (!state) return null;
  // Where the organization has Share nearby but this phone cannot share here, it shows so, grey, and Share nearby says why.
  const look = state.t === 'switch' ? nearbyButtonLookOf(state.handle.on, state.handle.line, state.handle.radiosOn, state.handle.needsYou) : 'cannot';
  return <NearbyButton look={look} share={state.t === 'switch' && state.handle.on && state.handle.sharing} onPress={props.onOpen} />;
}

function NearbyButton(props: { look: NearbyButtonLook; share: boolean; onPress: () => void }) {
  const { look, share } = props;
  const label = share ? t('nearby.button.inShare', { state: t(NEARBY_BUTTON_WORDS[look]) }) : t(NEARBY_BUTTON_WORDS[look]);
  const spot = useHelpSpot(label, t('nearby.button.help'), props.onPress);
  // The size and outline of the header's other round buttons (the bell, ?, Back). Purple says it works now or soon:
  // filled while the radios find or it shares, pale while they rest between runs. Grey with a slash says it does not
  // share now: off; a phone that cannot share here (Share nearby says why); and on with internet, which adds the internet's
  // mark, since it waits until there is none (Carl, 2026-11-30: the mark alone did not say it was not sharing). A share
  // the person tapped for adds people in a small badge, whatever it shows, on the same disc as the buttons beside it
  // (Carl, 2026-12-04: a ring round the disc made it unlike them). A card that needs the person is attention's amber dot.
  const grey = look === 'off' || look === 'cannot' || look === 'waiting';
  const busy = look === 'on' || look === 'sharing';
  const fill = grey ? C.card : busy ? C.primary : C.light;
  const tint = grey ? C.muted : busy ? C.white : C.faint;
  const dot = look === 'sharing' ? onColor.green : look === 'attention' || look === 'needs' ? TINT.amberText : null;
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
      {share ? <View style={styles.shareBadge}><Ico name="people" size={12} color={C.white} /></View> : null}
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
    backgroundColor: C.muted, alignItems: 'center', justifyContent: 'center' },
  // A share the person tapped for: the same badge at the bottom left, in the brand's purple, so it never covers the internet's mark.
  shareBadge: { position: 'absolute', bottom: -4, left: -4, width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.white,
    backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' }
});
