import { Keyboard, Platform } from 'react-native';
import { backPutsKeyboardAway } from './keyboardBackModel';

// When the keyboard last went away; null while it is up or before it has been seen.
let hidAt: number | null = null;
let following = false;

function followKeyboard() {
  if (following) return;
  following = true;
  Keyboard.addListener('keyboardDidShow', () => { hidAt = null; });
  Keyboard.addListener('keyboardDidHide', () => { hidAt = Date.now(); });
}

/**
 * A sheet's Back on Android (its Modal's onRequestClose), keyboard first:
 * with the keyboard up, Back puts the keyboard away and leaves the sheet as
 * it is, with what was typed in it (keyboardBackModel.ts). A browser's is
 * keyboardBack.web.ts.
 * Android 15 and the Back gesture already do this. On Android 16 a Back that
 * comes as a key (TalkBack's Back, a Back key, Maestro's hideKeyboard) hid
 * the keyboard on its press and reached the sheet on its release, because
 * React Native's Modal closes on a Back key's release whether or not it saw
 * the press: the sheet closed, or went a step back, and what was typed was
 * lost. The next Back does what `back` does (decision 137).
 */
export function sheetBack(back: () => void): () => void {
  if (Platform.OS !== 'android') return back;
  followKeyboard();
  return () => {
    if (!backPutsKeyboardAway({ visible: Keyboard.isVisible(), hidAt }, Date.now())) {
      back();
      return;
    }
    Keyboard.dismiss();
  };
}
