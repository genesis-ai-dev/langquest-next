import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { NativeCapabilities } from '../../modules/nearby-link';
import { noteExpected } from '../diagnostics/report';
import type { Ctx } from '../shell/ctx';
import { useAppCovered } from '../shell/useAppCovered';
import { isOffline } from '../sync/uploadsModel';
import { nearbyOpenOrgs, nearbyOpenSwitch, onNearbyHeld } from './nearbyIdentity.native';
import { nearbyRadio } from './nearbyLink.native';
import { localNetAnswer } from './nearbyAwdl.native';
import { cardsLocalNet } from './nearbyCards';
import { onRadios, radiosOnNow } from './radiosNow';
import { askingForNearby, checkNearbyPermissions, phoneSystem } from './nearbyPermissions';
import { permissionsStateOf, radiosOffOf, type PermissionAnswers } from './nearbyPermissionsModel';
import { onPromptAnswered, promptsAnswered } from './nearbyPromptAnswered';
import { nearbyButtonOf, sameNearbyButton, switchLineOf, type NearbyButtonState, type NearbySwitchHandle } from './shareNearbyModel';
import { useFocus, useNearbyOffered } from './useNearby.native';
import { useRadiosRecheck } from './useRadiosRecheck.native';
import { needsYouOf } from './nearbyCardsModel';
import { runShown } from './shareRunModel';
import { useLocalNet, useNearbyCards, useShareRun, useSharingRun } from './useSharingRun';

/**
 * Sharing nearby for Sync's Share nearby row and the header's button
 * (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md,
 * docs/decisions/2026-12-08-share-nearby-is-one-switch.md): whether the switch is on, whether a share the person
 * tapped for is under way, whether a card waits on them, and the line saying what sharing does (`switchLineOf`). The
 * switch and the cards are on Share nearby itself, which the button opens. Null where it has no row: the web, no radio, a Global Viewer, a phone that wears a cover (which
 * shares only after a press each time on Share nearby, decision 231), Share nearby unable to run here, or the
 * organization without `nearby` as last heard. It reads the phone's permissions and radios without a prompt, again on
 * coming back to the screen or to the front, and asks for nothing. The one sharing room (useNearbyWhileOpen.native.ts)
 * is mounted beside the screens: this hook starts nothing.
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
  // The one sharing room: Share nearby's page on a phone with no cover runs none of its own (2026-12-04).
  const run = useSharingRun();
  const sharing = runShown(useShareRun(), { offline });
  // Filled or pale on the header's button: whichever room holds the radios says it (radiosNow.ts).
  const radiosOn = useSyncExternalStore(onRadios, radiosOnNow);
  const usable = !!radio && !readOnly && !worn && offered && whyNot === null;
  const [kept, setKept] = useState<{ actorId: string; orgs: ReadonlySet<string>; on: boolean } | null>(null);
  const [answers, setAnswers] = useState<PermissionAnswers | null>(null);
  const [facts, setFacts] = useState<NativeCapabilities | null>(null);
  const [heard, setHeard] = useState(0);
  useEffect(() => onNearbyHeld(() => setHeard((n) => n + 1)), []);
  // A permission answered on Share nearby's page, which shows this button too: the read under its question is skipped below.
  const answered = useSyncExternalStore(onPromptAnswered, promptsAnswered);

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
    // Only what this iPhone last heard: the page and the sharing room look again.
    localNetAnswer().then((a) => { if (a) cardsLocalNet(a); }).catch((e: unknown) => noteExpected('nearby: local network', e));
  }, [radio, usable, actorId, worn]);
  useEffect(read, [read, heard, offline, again, answered]);
  useFocus(read);
  // Back from the phone's settings, where the person may have allowed or turned something on. Not back from Android's own
  // question, which takes the app to the background: a check made under it may be stale, and its answer is read above.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active' && !askingForNearby()) read(); });
    return () => sub.remove();
  }, [read]);

  const { os, sdk } = phoneSystem();
  const on = kept?.on === true;
  // Wi-Fi turned on from Android's quick settings leaves the app in front, so none of the reads above sees it: while the
  // line can say a radio is off (on and offline), read again until it is on (2026-12-01).
  useRadiosRecheck(usable ? radio : null, facts, os, on && offline && !worn, setFacts);
  // What waits on the person: the header's button says it ("needs you"). Only while the switch is on, which runs the room.
  const cards = useNearbyCards(facts?.scanResponse === false);
  // Not online: the work goes through the internet, and Share nearby shows no card then (2026-12-21).
  const needsYou = on && offline && needsYouOf(cards);

  const permissions = answers ? permissionsStateOf(sdk, answers, os) : null;
  const radiosOff = facts ? radiosOffOf(facts, os) : null;
  const localNet = useLocalNet();
  const line = switchLineOf({ on, offline, permissions, radiosOff, localNet, run });
  const orgOn = !!kept && kept.actorId === actorId && kept.orgs.has(orgId);
  const handle: NearbySwitchHandle | null = usable && orgOn ? { on, sharing, needsYou, line, radiosOn } : null;
  return { handle, known: kept !== null && kept.actorId === actorId, orgOn, worn, radio: !!radio, offered, whyNot };
}
