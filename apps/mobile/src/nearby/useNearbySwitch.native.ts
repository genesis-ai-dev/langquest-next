import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { NativeCapabilities } from '../../modules/nearby-link';
import { noteExpected } from '../diagnostics/report';
import type { Ctx } from '../shell/ctx';
import { useAppCovered } from '../shell/useAppCovered';
import { isOffline } from '../sync/uploadsModel';
import { nearbyOpenOrgs, nearbyOpenSwitch, onNearbyHeld, pressOpenSwitch } from './nearbyIdentity.native';
import { nearbyRadio } from './nearbyLink.native';
import { onRadios, radiosOnNow } from './radiosNow';
import { onScreenRun, screenRunNow } from './screenRunNow';
import { askingForNearby, askNearbyPermissions, checkNearbyPermissions, openNearbySettings, phoneSystem } from './nearbyPermissions';
import { afterPrompt, missingPermissions, permissionsStateOf, permissionStepOf, radiosOffOf, type PermissionAnswers } from './nearbyPermissionsModel';
import { nearbyButtonOf, runShownOf, sameNearbyButton, switchLineOf, type NearbyButtonState, type NearbySwitchHandle } from './shareNearbyModel';
import { useFocus, useNearbyOffered } from './useNearby.native';
import { useRadiosRecheck } from './useRadiosRecheck.native';
import { useQuietRun } from './useNearbyWhileOpen.native';

/**
 * The Share nearby switch, for its rows on Work and on Sync and offline
 * (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md): whether it is on, its line
 * (`switchLineOf`), and pressing it. Null where it has no row: the web, no radio, a Global Viewer,
 * a phone that wears a cover (which shares only after a press each time on Share nearby, decision
 * 231), Share nearby unable to run here, or the organization without `nearby` as last heard. It
 * reads the phone's permissions and radios without a prompt, again on coming back to the screen or
 * to the front, and asks for permissions only when Allow is pressed, after the line says why. The
 * switch's room is the quiet one (useNearbyWhileOpen.native.ts), mounted beside the screens: this
 * hook starts nothing.
 */

export function useNearbySwitch(ctx: Ctx): NearbySwitchHandle | null {
  return useSwitchState(ctx).handle;
}

/**
 * The header's Share nearby button (docs/decisions/2026-11-30-share-nearby-in-every-header.md): wherever the
 * organization has `nearby` as this phone keeps it (offline too), the switch where it can share here, and otherwise why
 * it cannot (`nearbyButtonOf`), so the button never just goes. Nothing on a phone that wears a cover (decision 231),
 * and nothing until what the phone keeps is read, so it never flashes a state it is not in.
 *
 * Read once for every header (App.tsx), not by each screen's header: one read afresh with each screen showed the
 * button a moment after the header, and the title moved onto its own line under it as the screen opened
 * (2026-12-02). `again` changes with the screen on top, which reads it again, as each header did on coming back to
 * its screen. The same object while nothing it shows changes (`sameNearbyButton`), so drawing the app again does
 * not draw every header again.
 */
export function useNearbyButton(ctx: Ctx, again?: unknown): NearbyButtonState | null {
  const next = nearbyButtonOf(useSwitchState(ctx, again));
  const shown = useRef(next);
  if (!sameNearbyButton(shown.current, next)) shown.current = next;
  return shown.current;
}

function useSwitchState(ctx: Ctx, again?: unknown) {
  const radio = nearbyRadio();
  const { actorId, readOnly } = ctx.session;
  const { orgId } = ctx.language;
  const { worn } = useAppCovered();
  const { offered, whyNot } = useNearbyOffered(ctx);
  const offline = isOffline(ctx.language.online);
  // The room that runs: Share nearby's own while its screen shares, else the quiet one (`runShownOf`).
  const run = runShownOf(useQuietRun(), useSyncExternalStore(onScreenRun, screenRunNow));
  // Filled or pale on the header's button: whichever room holds the radios says it (radiosNow.ts).
  const radiosOn = useSyncExternalStore(onRadios, radiosOnNow);
  const usable = !!radio && !readOnly && !worn && offered && whyNot === null;
  const [kept, setKept] = useState<{ actorId: string; orgs: ReadonlySet<string>; on: boolean } | null>(null);
  const [answers, setAnswers] = useState<PermissionAnswers | null>(null);
  const [facts, setFacts] = useState<NativeCapabilities | null>(null);
  const [heard, setHeard] = useState(0);
  useEffect(() => onNearbyHeld(() => setHeard((n) => n + 1)), []);

  const read = useCallback(() => {
    if (worn) return;
    // What the phone keeps: whether the organization has `nearby`, and the switch. Read where it cannot share here too,
    // so the header's button can say why rather than go.
    Promise.all([nearbyOpenOrgs(actorId), nearbyOpenSwitch()])
      .then(([orgs, on]) => setKept({ actorId, orgs, on }))
      .catch((e: unknown) => noteExpected('nearby: switch', e));
    if (!radio || !usable) return;
    checkNearbyPermissions().then(setAnswers).catch((e: unknown) => noteExpected('nearby: permissions', e));
    radio.facts().then(setFacts).catch((e: unknown) => noteExpected('nearby: capabilities', e));
  }, [radio, usable, actorId, worn]);
  useEffect(read, [read, heard, offline, again]);
  useFocus(read);
  // Back from the phone's settings, where the person may have allowed or turned something on. Not back from Android's own
  // question, which takes the app to the background: Allow reads its answer itself, and a check made under it may be stale.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active' && !askingForNearby()) read(); });
    return () => sub.remove();
  }, [read]);

  const { os, sdk } = phoneSystem();
  const on = kept?.on === true;
  // Wi-Fi turned on from Android's quick settings leaves the app in front, so none of the reads above sees it: while the
  // line can say a radio is off (on and offline), read again until it is on (2026-12-01).
  useRadiosRecheck(usable ? radio : null, facts, os, on && offline && !worn, setFacts);
  const set = useCallback(async (next: boolean) => {
    setKept((k) => (k ? { ...k, on: next } : k));
    await pressOpenSwitch(next);
  }, []);
  const allow = useCallback(async () => {
    const missing = missingPermissions(sdk, answers ?? {}, os);
    if (missing.length === 0) return;
    const got = await askNearbyPermissions(missing);
    setAnswers((before) => afterPrompt(before ?? {}, got));
    // An iPhone says whether Bluetooth is on only once Bluetooth is allowed.
    radio?.facts().then(setFacts).catch((e: unknown) => noteExpected('nearby: capabilities', e));
  }, [sdk, os, answers, radio]);

  const permissions = answers ? permissionsStateOf(sdk, answers, os) : null;
  const radiosOff = facts ? radiosOffOf(facts, os) : null;
  const line = switchLineOf({ on, offline, permissions, radiosOff, run });
  const step = permissionStepOf({ sdk, os, answers: answers ?? {}, worn: false, warned: true, firstPress: false });
  const orgOn = !!kept && kept.actorId === actorId && kept.orgs.has(orgId);
  const handle: NearbySwitchHandle | null = usable && orgOn
    ? { on, line, step, iphone: os === 'ios', radiosOn, set, allow, openSettings: openNearbySettings } : null;
  return { handle, known: kept !== null && kept.actorId === actorId, orgOn, worn, radio: !!radio, offered, whyNot };
}
