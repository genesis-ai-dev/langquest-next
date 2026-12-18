import { AppState, Dimensions, Platform, type ScaledSize } from 'react-native';
import { reportError } from '../diagnostics/report';
import { holdsPortrait, lockFailureCode } from './orientationModel';

type ScreenOrientationModule = typeof import('expo-screen-orientation');

/**
 * Phones stay portrait; tablets turn (decisions.md 55). iOS says so in
 * app.json (portrait on iPhone, every way on iPad). Android has one setting
 * for every device, left free there, so a phone is held to portrait here:
 * a device whose short side is under 600dp, Android's own phone/tablet line.
 *
 * A folding phone is both: a phone's screen folded, a tablet's open. So the
 * lock follows the screen, not the start: it is asked for when the screen
 * becomes a phone's and taken off when it becomes a tablet's. Before, it was
 * asked for once at start, and on Android 15 and older a phone opened folded
 * kept its open screen in portrait, which Google Play's adaptive quality
 * rules refuse from April 2027 (LAN-542).
 *
 * The native module is loaded only here, on Android, and inside the try: a
 * binary built without it reports the miss and runs on, rather than failing
 * at startup. A refused lock is reported with a code of its own
 * (orientationModel.ts): the native one is a class name R8 renamed.
 */
export function lockPhonesToPortrait(
  load: () => ScreenOrientationModule = () => require('expo-screen-orientation') as ScreenOrientationModule
): void {
  if (Platform.OS !== 'android') return;
  let held = false;
  const follow = (screen: ScaledSize) => {
    const hold = holdsPortrait(screen.width, screen.height);
    if (hold === held) return;
    held = hold;
    try {
      const ScreenOrientation = load();
      const asked = hold ? ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP) : ScreenOrientation.unlockAsync();
      asked.catch((e: unknown) => { reportError('lock phone to portrait', e, false, lockFailureCode(e, AppState.currentState)); });
    } catch (e) {
      reportError('lock phone to portrait', e);
    }
  };
  follow(Dimensions.get('screen'));
  // Android sends the new size when the phone folds or unfolds; the activity
  // stays (its configChanges hold smallestScreenSize), so this listener does too.
  Dimensions.addEventListener('change', ({ screen }: { screen: ScaledSize }) => follow(screen));
}
