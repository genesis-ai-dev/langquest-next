import { Linking, PermissionsAndroid, Platform, type Permission } from 'react-native';
import { nearbyPermissionsFor, promptAnswersOf, type NearbyPermission, type PermissionAnswer, type PermissionAnswers, type PhoneSystem } from './nearbyPermissionsModel';
import { promptAnswered } from './nearbyPromptAnswered';

/**
 * Share nearby's permission prompts through React Native's `PermissionsAndroid`
 * (docs/nearby-sync-plan.md 5.8, section 9). No native code: it lists every permission the
 * module's manifest declares. Asked only when the person presses the screen's button after its
 * line saying why, never at launch and never for a background. What to ask and what an answer
 * means are nearbyPermissionsModel.ts. An iPhone's are nearbyPermissions.ios.ts, with the same
 * exports but `androidSdk`, which only Android's own files read.
 */

const full = (p: NearbyPermission) => `android.permission.${p}` as Permission;

/** This phone's Android API level. */
export function androidSdk(): number {
  return typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version) || 0;
}

/** Android, at its API level, for the rules in nearbyPermissionsModel.ts. */
export function phoneSystem(): PhoneSystem {
  return { os: 'android', sdk: androidSdk() };
}

/** A prompt is open: it takes the app to the background, which is not leaving it (as the recorder's microphone prompt). */
let asking = 0;
export function askingForNearby(): boolean {
  return asking > 0;
}

/**
 * What Android said this run that it will not ask for again. Its check says only granted or not, and
 * the page checks as it comes back from the very prompt that was refused: without this the check took
 * the refusal's place, and Continue asked a question Android no longer shows (LAN-758). A refusal from
 * an earlier run reads as `denied`, and the next press finds out at once, with no prompt.
 */
const refused = new Set<NearbyPermission>();

/** What is granted now, with no prompt, and what Android will not ask for again. */
export async function checkNearbyPermissions(sdk = androidSdk()): Promise<PermissionAnswers> {
  const out: PermissionAnswers = {};
  for (const p of nearbyPermissionsFor(sdk)) {
    const granted = await PermissionsAndroid.check(full(p));
    // Allowed in the app's settings since.
    if (granted) refused.delete(p);
    out[p] = granted ? 'granted' : refused.has(p) ? 'never_ask_again' : 'denied';
  }
  return out;
}

/** The system's prompts for these, in one request: Android groups them as it shows them. */
export async function askNearbyPermissions(permissions: readonly NearbyPermission[]): Promise<PermissionAnswers> {
  if (permissions.length === 0) return {};
  asking += 1;
  try {
    const answers = await PermissionsAndroid.requestMultiple(permissions.map(full));
    const said: PermissionAnswers = {};
    for (const p of permissions) said[p] = (answers[full(p)] ?? 'denied') as PermissionAnswer;
    const out = promptAnswersOf(said);
    for (const p of permissions) {
      if (out[p] === 'never_ask_again') refused.add(p);
      else refused.delete(p);
    }
    return out;
  } finally {
    asking -= 1;
    // The one sharing room reads the permissions again: this question was no reason for it to (nearbyPromptAnswered.ts).
    promptAnswered();
  }
}

/** Android will not prompt again: the app's own settings page. */
export async function openNearbySettings(): Promise<void> {
  await Linking.openSettings();
}
