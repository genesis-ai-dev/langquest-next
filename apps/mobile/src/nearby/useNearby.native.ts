import { languagePeople } from '@langquest-next/core';
import type { CopyNeed } from '@langquest-next/sync';
import type { NearbyRoom, NearbyRoomEvent, NearbySessionReport } from '@langquest-next/sync/nearby';
import { NavigationContext } from '@react-navigation/native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { noteChainNames } from './chainNames';
import { noteExpected } from '../diagnostics/report';
import type { NativeCapabilities } from '../../modules/nearby-link';
import { showsLock } from '../appLock/appLockModel';
import { useAppLock } from '../appLock/useAppLock';
import type { Ctx } from '../shell/ctx';
import { useAppCovered } from '../shell/useAppCovered';
import { isOffline } from '../sync/uploadsModel';
import { certificateLimited, nearbyOpenOrgs, nearbyOpenSwitch, onNearbyHeld, pressOpenSwitch } from './nearbyIdentity.native';
import { holdsCertificate } from './nearbyPhone.native';
import { nearbyFlag, onNearbyFlag } from './nearbyFlag';
import { nearbyRowShown } from './nearbyRowModel';
import { nearbyRadio } from './nearbyLink.native';
import { carryFactsOf, lastSessionsOf, noteLastSession, quietFactsOf, type StoredCarryFacts } from './nearbyCarry.native';
import type { LastSession } from './lastSessionModel';
import { copySourceOf } from './nearbyCopySource';
import { roomCopyTargetFor } from './nearbyCopyTarget.native';
import { nearbyLibraryOf } from './nearbyLibrary.native';
import { nearbyBlockedOf } from './nearbyDiagModel';
import { holdsTeammates, notesMetOf, radiosMayRun } from './nearbyModel';
import { endShareRun, startShareRun } from './shareRun';
import { runShown, runUntil } from './shareRunModel';
import { cardKeys, type NearbyCard } from './nearbyCardsModel';
import { cardsLocalNet } from './nearbyCards';
import { settleLocalNetwork } from './nearbyAwdl.native';
import { nearbyOwner } from './nearbyOwner';
import { askingForNearby, askNearbyPermissions, checkNearbyPermissions, openNearbySettings, phoneSystem } from './nearbyPermissions';
import {
  afterPrompt, permissionsStateOf, permissionStepOf, radiosOffOf, unavailableReasonOf, type PermissionAnswers
} from './nearbyPermissionsModel';
import { nearbyDiagFor, nearbyNamesOf, nearbyOfferedFor, nearbyPiecesFor, nearbyRoomOf } from './nearbyRun.native';
import {
  NEARBY_PROGRESS_MS, NEARBY_RUN_START, NEARBY_START_MS, NEARBY_TICK_MS, NearbyStartHeld, nearbyRunReducer, nearbyViewOf, startWithin, type NearbyHandle,
  type NearbyWhyNot
} from './nearbyRunModel';
import { quietLineOf, quietLinesShown, quietUntilOf, type QuietLine } from './quietUntilModel';
import { readyToCarryOf } from './readyToCarryModel';
import { useRadioClaim } from './useRadioClaim';
import { useRadiosRecheck } from './useRadiosRecheck.native';
import { radiosReported } from './radiosNow';
import { sharingTap } from './sharingRunNow';
import { useLocalNet, useNearbyCards, useShareRun, useSharingNoted, useSharingRun } from './useSharingRun';

/**
 * Share nearby on an Android phone or an iPhone (docs/nearby-sync-plan.md 5.8, 5.11, 5.12, 15.23, and section 7's
 * phase 5): what the screen shows and does, as plain data; it draws nothing. On a phone with no cover the page is a
 * view (docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md): it runs no room and claims no radio.
 * The one sharing room runs by itself on every screen while the Share nearby switch is on (useNearbyWhileOpen,
 * docs/decisions/2026-12-08-share-nearby-is-one-switch.md), and the page shows what it sees (`useSharingRun`) and the
 * cards that wait on the person (`useNearbyCards`), sets the switch, starts a share at full speed from a card's button
 * (shareRun.ts) and sends Connect to the room (`sharingTap`), so opening the page changes nothing and leaving it cuts
 * nothing. An iPhone's Local Network question is asked here as soon as the switch is on and Bluetooth is allowed, and what
 * it means for recordings is said here at once (`setUpNeedOf`), not once recordings wait (2026-12-22).
 *
 * A phone that wears a cover has no switch and no cards, and keeps the page's own room (decision 231): built for the
 * open language from the phone's identity pieces (nearbyRun.native.ts) and run only while `radiosMayRun` says so:
 * focused, on screen, not covered, not stopped, pressed, and offline. Every start asks the gate again after each
 * await. A `blur` or the background stops it, and the lock clears the press, so only a new press restarts it. Its own
 * stops (idle, the run limit, "Up to date") latch until Look again or a press. It keeps the screen awake from start to
 * stop, under its own tag. While focused it claims the radios (`useRadioClaim`) and its room starts and stops in
 * `nearbyOwner`'s turn, so two rooms never run together (15.6). Progress stays in this hook's state, read by Share
 * nearby alone, never in `ctx`. The permission rules are the phone's own (nearbyPermissions.android.ts,
 * nearbyPermissions.ios.ts), and only Android serves a newcomer's starting copy (nearbyCopySource).
 */

const KEEP_AWAKE = 'nearby-share';

/** Whether this screen is the focused one; a `focus` after a `blur` is the screen opened again. */
export function useFocus(onReopen: () => void): boolean {
  const nav = useContext(NavigationContext);
  const [focused, setFocused] = useState(() => nav?.isFocused() ?? true);
  const reopen = useRef(onReopen);
  reopen.current = onReopen;
  useEffect(() => {
    if (!nav) return;
    const on = nav.addListener('focus', () => { setFocused(true); reopen.current(); });
    const off = nav.addListener('blur', () => setFocused(false));
    return () => { on(); off(); };
  }, [nav]);
  return focused;
}

export function useNearby(ctx: Ctx): NearbyHandle {
  const radio = nearbyRadio();
  const { language, org } = ctx;
  const { actorId, readOnly } = ctx.session;
  const { orgId, languageId } = language;
  const { covered, worn } = useAppCovered();
  // The page's own room's, on a phone that wears a cover; on any other the one sharing room's.
  const [own, dispatch] = useReducer(nearbyRunReducer, NEARBY_RUN_START);
  const sharing = useSharingRun();
  const run = worn ? own : sharing;
  const share = useShareRun();
  const [facts, setFacts] = useState<NativeCapabilities | null>(null);
  const [answers, setAnswers] = useState<PermissionAnswers>({});
  const [offered, setOffered] = useState<boolean | null>(null);
  // Teammates' recordings are held unless the phone wears a cover: no row to turn it off (2026-11-30).
  const hold = holdsTeammates(worn);
  const holding = useSyncExternalStore(language.syncStatus.subscribe, () => language.syncStatus.get().holding);
  const present = useSyncExternalStore(language.syncStatus.subscribe, () => language.syncStatus.get().present);
  const [stored, setStored] = useState<StoredCarryFacts | null>(null);
  /** When this phone last finished a session with each teammate (`nearbyLast`, 2026-11-30), read with Ready to carry's facts. */
  const [last, setLast] = useState<ReadonlyMap<string, LastSession>>(() => new Map());
  /** The Share nearby switch (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md), null until read. */
  const [switchOn, setSwitchShown] = useState<boolean | null>(null);
  const offline = isOffline(language.online);
  /** What this person's starting copy still needs of a teammate (2026-11-24, review items 6 and 26), as Share nearby says it. */
  const [copyNeed, setCopyNeed] = useState<CopyNeed>(null);
  const [copyHeld, setCopyHeld] = useState(false);
  const wornRef = useRef(worn);
  wornRef.current = worn;
  const { os, sdk } = phoneSystem();

  /**
   * Ready to carry's facts from the store, and what a starting copy still needs: on opening, after each session and at
   * "Up to date" (5.8).
   */
  const nearbyLanguage = language.nearby;
  const orgClientNow = useRef(org.client);
  orgClientNow.current = org.client;
  const readCarry = useCallback(() => {
    const open = nearbyLanguage();
    if (!open) return;
    carryFactsOf(open, orgId, languageId).then(setStored).catch((e: unknown) => noteExpected('nearby: ready to carry', e));
    lastSessionsOf(open, orgId, languageId).then(setLast).catch((e: unknown) => noteExpected('nearby: last sessions', e));
    roomCopyTargetFor({ actorId, orgId, languageId, language: open.client, org: orgClientNow.current() })
      .then((t) => setCopyNeed(t?.need ?? null)).catch((e: unknown) => noteExpected('nearby: copy need', e));
    Promise.all([open.client.holdsCopy(), orgClientNow.current()?.holdsCopy() ?? false])
      .then(([mine, org]) => setCopyHeld(mine || org)).catch((e: unknown) => noteExpected('nearby: copy held', e));
  }, [nearbyLanguage, actorId, orgId, languageId]);
  // The sharing room finished noting a session, or said "Up to date": the lines again (a phone with no cover).
  const noted = useSharingNoted();
  useEffect(() => { if (!worn) readCarry(); }, [noted, worn, readCarry]);

  /** What the phone, its permissions and its identity say now: asked on focus and on coming back, never with a prompt. */
  const refresh = useCallback(() => {
    readCarry();
    if (!radio) return;
    radio.facts().then(setFacts).catch((e: unknown) => noteExpected('nearby: capabilities', e));
    checkNearbyPermissions().then(setAnswers).catch((e: unknown) => noteExpected('nearby: permissions', e));
    nearbyOfferedFor(actorId, orgId, languageId).then(setOffered).catch((e: unknown) => { noteExpected('nearby: offered', e); setOffered(false); });
    nearbyOpenSwitch().then(setSwitchShown).catch((e: unknown) => noteExpected('nearby: switch', e));
  }, [radio, actorId, orgId, languageId, readCarry]);
  // Again as the phone goes offline or online: airplane mode turned on over the page takes Wi-Fi and Bluetooth with it and
  // leaves LangQuest in front, and the page went on saying "Starting…" while the header's button knew (2026-12-23).
  useEffect(refresh, [refresh, offline]);
  // A certificate or this language's key that arrives while the page is open shows at once, as on Sync's row: the page
  // told someone to connect, and went on saying so after they had (Carl, 2026-12-21).
  useEffect(() => {
    let live = true;
    const off = onNearbyHeld(() => {
      nearbyOfferedFor(actorId, orgId, languageId).then((o) => { if (live) setOffered(o); }).catch((e: unknown) => noteExpected('nearby: offered', e));
    });
    return () => { live = false; off(); };
  }, [actorId, orgId, languageId]);

  const focused = useFocus(useCallback(() => { dispatch({ t: 'reopened', worn: wornRef.current }); refresh(); }, [refresh]));
  // Only the room of a phone that wears a cover runs here, and claims the radios while the page is focused.
  useRadioClaim(focused && worn);

  // The background stops the radios, but not a permission prompt or the hotspot's join dialog on a phone with no cover (5.8).
  // An iPhone's system prompts (Bluetooth, Local Network, a Wi-Fi join) and Control Center leave the app `inactive`, still on
  // screen; only `background` is leaving. Android never says `inactive`.
  const [onScreen, setOnScreen] = useState(() => AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') { setOnScreen(true); refresh(); return; }
      if (state === 'inactive') return;
      if (!wornRef.current && askingForNearby()) return;
      if (!wornRef.current && radio?.joiningHotspot()) {
        // The dialog's background is not leaving, but a person may leave while it is up: looked at again once the join ends.
        void radio.whenJoinsEnd().then(() => { if (AppState.currentState === 'background') setOnScreen(false); });
        return;
      }
      setOnScreen(false);
    });
    return () => sub.remove();
  }, [radio, refresh]);
  // Wi-Fi turned on from Android's quick settings leaves the app in front, so none of the reads above sees it: while the
  // page says a radio is off, read again until it is on, as the header and the sharing room do (2026-12-08).
  useRadiosRecheck(radio, facts, os, focused && onScreen, setFacts);

  // A lock clears the press, and a code typed afterwards does not set it again (Carl's answer 15).
  useEffect(() => { if (covered) dispatch({ t: 'covered', worn }); }, [covered, worn]);

  const diag = useMemo(() => nearbyDiagFor(orgId, languageId), [orgId, languageId]);
  useEffect(() => radio?.onFindError((code) => {
    dispatch({ t: 'find-error', code });
    // Its mode, as sharing while LangQuest is open says its own (2026-12-04).
    diag({ t: { event: 'find', code, mode: 'screen' } });
  }), [radio, diag]);

  // A phone holding the organization's certificate but not yet this language's key says so: the header's button opens
  // this page where it cannot share here, and said the same in its own words before 2026-12-04. `nearbyOfferedFor` has
  // read the certificates by the time `offered` is known.
  const whyNot: NearbyWhyNot | null = readOnly ? 'read-only'
    : unavailableReasonOf(facts, radio !== null, sdk, os) ?? (facts === null || offered === null ? 'loading' : offered ? null
      : certificateLimited(actorId) ? 'limited' : holdsCertificate(actorId, orgId) ? 'no-key' : 'no-certificate');
  const radiosOff = useMemo(() => radiosOffOf(facts, os), [facts, os]);
  const state = permissionsStateOf(sdk, answers, os);
  const step = useMemo(
    () => permissionStepOf({ sdk, os, answers, worn, warned: run.warned, firstPress: !run.warnedOnce }),
    [sdk, os, answers, worn, run.warned, run.warnedOnce]
  );
  // An iPhone's advert goes out alone: one tap covers every teammate it cannot get an echo from (Carl's answer 26).
  const tapCoversAll = facts?.scanResponse === false;
  const permissions = useMemo(() => ({ state, step }), [state, step]);

  // Diagnostics hear once per reason while the screen is open why it cannot run, never who.
  const blocked = nearbyBlockedOf(whyNot, radiosOff, state);
  useEffect(() => { if (blocked) diag({ t: { event: 'blocked', why: blocked } }); }, [blocked, diag]);

  // The app lock stands in front like a cover: a phone left on this screen does not start again behind it (decision 253).
  const locked = showsLock(useAppLock());
  // Only on a phone that wears a cover, after a press, and only offline (2026-11-29); any other shares through the one
  // sharing room (2026-12-04).
  const mayRun = worn && radiosMayRun({ focused, onScreen, covered: covered || locked, worn, pressed: own.pressed, stopped: own.stopped !== null })
    && offline && whyNot === null && radiosOff.length === 0 && step.t === 'ready' && org.state !== null && language.state !== null;
  const gate = useRef(mayRun);
  gate.current = mayRun;

  const held = useRef<{ room: NearbyRoom; ticker: ReturnType<typeof setInterval> | null } | null>(null);
  const attempt = useRef(0);
  const names = useRef<ReadonlyMap<string, string>>(new Map());
  const lastProgress = useRef(0);
  const awake = useRef(false);
  const keepAwake = useCallback((on: boolean) => {
    if (awake.current === on) return;
    awake.current = on;
    if (on) activateKeepAwakeAsync(KEEP_AWAKE).catch((e: unknown) => noteExpected('nearby: keep awake', e));
    else deactivateKeepAwake(KEEP_AWAKE).catch((e: unknown) => noteExpected('nearby: keep awake', e));
  }, []);

  const release = useCallback((room: NearbyRoom | null) => {
    const h = held.current;
    if (!h || (room && h.room !== room)) return null;
    held.current = null;
    if (h.ticker) clearInterval(h.ticker);
    keepAwake(false);
    return h.room;
  }, [keepAwake]);

  const stop = useCallback(async () => {
    attempt.current += 1;
    const room = release(null);
    if (room) await nearbyOwner.turn(() => room.stop()).catch((e: unknown) => noteExpected('nearby: stop', e));
  }, [release]);

  // Read when a start needs them: the fold and the language's handle change with every revision, which must not restart the radios.
  const orgState = useRef(org.state);
  orgState.current = org.state;
  const inspectOrg = useRef(org.inspect);
  inspectOrg.current = org.inspect;
  const orgClient = useRef(org.client);
  orgClient.current = org.client;
  const start = useCallback(async () => {
    const mine = ++attempt.current;
    const still = () => mine === attempt.current && gate.current;
    const open = nearbyLanguage();
    const fold = orgState.current;
    if (!radio || !open || !fold || held.current) return;
    try {
      const got = await nearbyPiecesFor({ actorId, orgId, languageId, org: fold, inspectOrg: () => inspectOrg.current() });
      names.current = await nearbyNamesOf(open, orgId);
      if (!still()) return;
      if (!got.ok) {
        // The screen says it stopped; diagnostics say why it could not run, as for a reason known before a start (2026-12-04).
        diag({ t: { event: 'blocked', why: got.why } });
        dispatch({ t: 'room', report: { t: 'stopped', why: 'no-key' }, worn });
        return;
      }
      let room: NearbyRoom | null = null;
      const report = (e: NearbyRoomEvent) => {
        // The radios' state for the header's button, whichever room says it (radiosNow.ts).
        if (e.t === 'radios') radiosReported(e.on);
        dispatch({ t: 'room', report: e, worn, names: names.current });
        if (e.t === 'ended') void nearbyNamesOf(open, orgId).then((n) => { names.current = n; }).catch(() => undefined);
        // Someone let in offline, met before the server knows them: their chain names them (14.1, 5).
        // And whoever else a checked chain named, on a batch or a holdings entry this phone took (review item 12).
        if (e.t === 'ended' && (e.report.peer?.name || e.report.names.length > 0)) {
          const named = [...(e.report.peer?.name ? [{ profileId: e.report.peer.profileId, name: e.report.peer.name }] : []), ...e.report.names];
          void noteChainNames(actorId, named).catch((x: unknown) => noteExpected('nearby: chain name', x));
        }
        // How the session ended, for the teammate's row (`nearbyLast`), then the store read again; none under a cover (2026-11-30).
        if (e.t === 'ended' && !wornRef.current) {
          void noteLastSession(open, orgId, languageId, e.report).catch((x: unknown) => noteExpected('nearby: last session', x)).finally(readCarry);
        } else if (e.t === 'ended' || e.t === 'level') readCarry();
        // A copy taken: what is still wanted, read again for the screen.
        if (e.t === 'ended' && e.report.copy) void roomCopyTargetFor({ actorId, orgId, languageId, language: open.client, org: orgClient.current() })
          .then((t) => setCopyNeed(t?.need ?? null)).catch((x: unknown) => noteExpected('nearby: copy need', x));
        // A stop of its own (idle, the run limit, "Up to date" on a worn phone): nothing more to stop here.
        if (e.t === 'stopped' && room) release(room);
      };
      const progress = (r: Readonly<NearbySessionReport>) => {
        const now = Date.now();
        if (now - lastProgress.current < NEARBY_PROGRESS_MS) return;
        lastProgress.current = now;
        dispatch({ t: 'progress', report: r });
      };
      // Any teammate whose read gate passes a newcomer's chain sends a starting copy, on the same versions (14.1, 4): on Android; an iPhone has none.
      const copy = copySourceOf({ actorId, language: open.client, org: orgClient.current() });
      // Any teammate, iPhone or Android, swaps the library documents the language uses (14.1, 2026-11-24).
      const library = nearbyLibraryOf({ language: open.client, org: () => orgState.current });
      // A person let in offline whose copy is missing, short or lost to an update takes one from any teammate on the same
      // versions here, as the join screen's Look did before they were set (2026-11-24, review items 6 and 26).
      const takeCopy = await roomCopyTargetFor({ actorId, orgId, languageId, language: open.client, org: orgClient.current() });
      const holdsCopy = (await open.client.holdsCopy()) || ((await orgClient.current()?.holdsCopy()) ?? false);
      if (!still()) return;
      setCopyNeed(takeCopy?.need ?? null);
      setCopyHeld(holdsCopy);
      room = nearbyRoomOf({
        radio, pieces: got.pieces, language: open, actorId, orgId, languageId, worn, report, progress, copy, library,
        ...(takeCopy ? { takeCopy: takeCopy.target } : {})
      });
      held.current = { room, ticker: null };
      const starting = room;
      // After the quiet room's stop, which this screen's claim asked for first (15.6).
      await nearbyOwner.turn(async () => {
        if (!still()) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await startWithin(starting.start(Date.now()), new Promise<void>((done) => { timer = setTimeout(done, NEARBY_START_MS); }), () => starting.startingAt);
        } finally {
          clearTimeout(timer);
        }
      });
      if (!still()) {
        // Stopped while it started: `stop` may have found nothing to stop yet, and a stopped room stops again as nothing.
        release(room);
        await nearbyOwner.turn(() => starting.stop());
        return;
      }
      if (!room.isRunning) { release(room); return; }
      dispatch({ t: 'started' });
      keepAwake(true);
      const ticking = room;
      held.current.ticker = setInterval(() => {
        void ticking.tick(Date.now()).catch((e: unknown) => noteExpected('nearby: tick', e));
      }, NEARBY_TICK_MS);
    } catch (e) {
      noteExpected('nearby: start', e, e instanceof NearbyStartHeld ? e.at : undefined);
      const room = release(null);
      if (room) await nearbyOwner.turn(() => room.stop()).catch(() => undefined);
      if (mine === attempt.current) dispatch({ t: 'failed' });
    }
  }, [radio, nearbyLanguage, actorId, orgId, languageId, worn, release, readCarry, diag, keepAwake]);

  // Runs while the gate is open, and stops when it closes, when the language or person changes, and on leaving.
  useEffect(() => {
    if (!mayRun) return;
    void start();
    return () => { void stop(); };
  }, [mayRun, start, stop]);

  const granted = state === 'granted' || state === 'none';
  // An iPhone's Local Network question, the one left once the switch is on and Bluetooth allowed (2026-12-08), however the
  // two came about: the switch pressed, the phone's question answered, or Bluetooth allowed from its settings (2026-12-22).
  // Once asked, a yes is taken as heard, and anything else is looked at again each time the page opens or comes back, from
  // Control Center too, where Wi-Fi is turned on with the page still on screen (`inactive`).
  const settlesLocalNet = os === 'ios' && !worn && switchOn === true && granted && whyNot === null && focused && onScreen;
  useEffect(() => {
    if (!settlesLocalNet) return;
    const settle = () => {
      settleLocalNetwork({ recheck: false }).then((a) => { if (a) cardsLocalNet(a); }).catch((e: unknown) => noteExpected('nearby: local network', e));
    };
    settle();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') settle(); });
    return () => sub.remove();
  }, [settlesLocalNet]);

  const askPermissions = useCallback(async () => {
    if (step.t !== 'explain') return;
    const got = await askNearbyPermissions(step.permissions);
    // The continuation asks the gate by drawing again with what was granted.
    setAnswers((before) => afterPrompt(before, got));
    // An iPhone says whether Bluetooth is on only once Bluetooth is allowed.
    radio?.facts().then(setFacts).catch((e: unknown) => noteExpected('nearby: capabilities', e));
  }, [step, radio]);

  const actions = useMemo(() => ({
    press: () => dispatch({ t: 'press', worn }),
    lookAgain: () => dispatch({ t: 'look-again', worn }),
    // Connect: the page's own room on a phone that wears a cover, else the one sharing room, which offers it (2026-12-08).
    tap: (tag: string) => {
      if (!worn) { sharingTap(tag, tapCoversAll); return; }
      held.current?.room.tap(tag);
      dispatch({ t: 'tapped', tag, all: tapCoversAll });
    },
    warned: () => dispatch({ t: 'warned' }),
    askPermissions,
    openSettings: openNearbySettings,
    setSwitch: async (on: boolean) => {
      setSwitchShown(on);
      // Off ends a tapped share too: nothing runs with the switch off.
      if (!on) endShareRun();
      await pressOpenSwitch(on);
    },
    share: (card: NearbyCard) => {
      if (worn) return;
      if (card.t === 'connect') { sharingTap(card.tag, tapCoversAll); return; }
      if (card.t === 'recordings' && card.who === 'settings') { void openNearbySettings(); return; }
      if (card.t === 'recordings' && card.who === 'there') return;
      // Their own tap: an iPhone that said no to joining a teammate's Wi-Fi may be asked again.
      radio?.forgetDeclined();
      startShareRun(card.t, cardKeys(card));
    },
    stopShare: () => endShareRun()
  }), [worn, askPermissions, tapCoversAll, radio]);

  const members = useMemo(() => [...languagePeople(org.state, languageId).keys()], [org.state, languageId]);
  const carry = useMemo(() => readyToCarryOf({
    me: actorId, members, present, inRange: run.teammates.map((t) => t.key), hold,
    noRoom: run.sessions.some((l) => l.noRoom), olderFromServer: run.sessions.some((l) => l.olderFromServer), farAhead: run.farAhead,
    todayStartMs: new Date().setHours(0, 0, 0, 0),
    myKey: stored?.myKey ?? null, names: stored?.names ?? new Map(), vectorKeys: stored?.vectorKeys ?? [], holdings: stored?.holdings ?? new Map(),
    batches: stored?.batches ?? [], pulledUnshared: stored?.pulledUnshared ?? false, lastOnlineMs: stored?.lastOnlineMs ?? null, ...(stored?.onServer ? { onServer: stored.onServer } : {})
  }), [actorId, members, present, run.teammates, hold, run.sessions, run.farAhead, stored]);

  const iphone = os === 'ios';
  const cards = useNearbyCards(tapCoversAll);
  const localNet = useLocalNet();
  const shareShown = useMemo(() => (runShown(share, { offline }) ? { keys: share.keys, until: runUntil(share) } : null), [share, offline]);
  const view = useMemo(
    () => nearbyViewOf({ offered: offered === true, iphone, tapCoversAll, whyNot, radiosOff, permissions, worn, run, holding, hold, switchOn, sharing: shareShown, cards, localNet, offline, carry, copyNeed, copyHeld, last }),
    [offered, iphone, tapCoversAll, whyNot, radiosOff, permissions, worn, run, holding, hold, switchOn, shareShown, cards, localNet, offline, carry, copyNeed, copyHeld, last]
  );
  return useMemo(() => ({ view, actions }), [view, actions]);
}

/**
 * For the Sync screen's row: whether to show Share nearby, and why it is disabled (5.8, Carl's
 * answer 7). Shown once the phone holds a certificate and the language's discovery key, and, where
 * the organization has nearby on, disabled with what is missing while it does not (`nearbyRowShown`,
 * 2026-11-19). Checked again whenever the server's flag or what the phone holds may have changed, so
 * a certificate that arrives while Sync is open shows at once. Starts nothing and asks nothing.
 */
export function useNearbyOffered(ctx: Ctx): { offered: boolean; whyNot: NearbyWhyNot | null } {
  const radio = nearbyRadio();
  const { actorId, readOnly } = ctx.session;
  const { orgId, languageId } = ctx.language;
  const [facts, setFacts] = useState<NativeCapabilities | null>(null);
  const [offered, setOffered] = useState(false);
  const [heard, setHeard] = useState(0);
  useEffect(() => {
    const again = () => setHeard((n) => n + 1);
    const offHeld = onNearbyHeld(again);
    const offFlag = onNearbyFlag(again);
    return () => { offHeld(); offFlag(); };
  }, []);
  useEffect(() => {
    let live = true;
    radio?.facts().then((f) => { if (live) setFacts(f); }).catch((e: unknown) => noteExpected('nearby: capabilities', e));
    nearbyOfferedFor(actorId, orgId, languageId).then((o) => { if (live) setOffered(o); }).catch((e: unknown) => noteExpected('nearby: offered', e));
    return () => { live = false; };
  }, [radio, actorId, orgId, languageId, heard]);
  const { os, sdk } = phoneSystem();
  const features = nearbyFlag(actorId).features;
  const row = nearbyRowShown({ offered, orgOn: features ? (features[orgId] ?? []).includes('nearby') : null, limited: certificateLimited(actorId), readOnly });
  const whyNot: NearbyWhyNot | null = readOnly ? 'read-only' : unavailableReasonOf(facts, radio !== null, sdk, os) ?? row.missing;
  return useMemo(() => ({ offered: row.shown, whyNot }), [row.shown, whyNot]);
}

/**
 * Share nearby's Teammates list, while LangQuest is open (docs/nearby-sync-plan.md 15.8): until when
 * this phone shares with each teammate, as far as it knows (`quietUntilOf`), as each one's line
 * (`quietLineOf`), so the web's Share nearby chunk carries none of the model. Read when the screen
 * opens or is focused, and again when the switch is pressed; null where the mode does not run here (the feature, the
 * switch, a cover) or while the language is online, where it never runs.
 */
export function useQuietUntil(ctx: Ctx, usable: boolean): ReadonlyMap<string, QuietLine> | null {
  const { language } = ctx;
  const { actorId } = ctx.session;
  const { orgId, languageId } = language;
  const { worn } = useAppCovered();
  const offline = isOffline(language.online);
  const [switched, setSwitched] = useState(0);
  useEffect(() => onNearbyHeld(() => setSwitched((n) => n + 1)), []);
  const [read, setRead] = useState<{ languageId: string; notesMet: boolean; until: ReadonlyMap<string, number> } | null>(null);
  const nearbyLanguage = language.nearby;
  const load = useCallback(() => {
    const open = usable && offline && !worn ? nearbyLanguage() : null;
    if (!open) return;
    Promise.all([nearbyOpenOrgs(actorId), nearbyOpenSwitch(), quietFactsOf(open, actorId, orgId, languageId)])
      .then(([orgs, switchOn, facts]) => setRead({ languageId, notesMet: notesMetOf({ feature: orgs.has(orgId), switchOn, worn: false }), until: quietUntilOf(facts) }))
      .catch((e: unknown) => noteExpected('nearby: quiet until', e));
  }, [usable, offline, worn, nearbyLanguage, actorId, orgId, languageId]);
  // Read again when the switch is pressed on Share nearby.
  useEffect(load, [load, switched]);
  useFocus(load);
  const shown = usable && !worn && read?.languageId === languageId && quietLinesShown({ notesMet: read.notesMet, offline });
  return useMemo(() => {
    if (!shown) return null;
    const now = Date.now();
    const lines = new Map<string, QuietLine>();
    for (const [profileId, untilMs] of read.until) {
      const line = quietLineOf(untilMs, now);
      if (line) lines.set(profileId, line);
    }
    return lines;
  }, [shown, read]);
}
