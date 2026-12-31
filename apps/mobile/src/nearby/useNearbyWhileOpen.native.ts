import type { NearbyCadenceState, NearbyRoom, NearbyRoomEvent } from '@langquest-next/sync/nearby';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { NativeCapabilities } from '../../modules/nearby-link';
import { noteChainNames } from './chainNames';
import { showsLock } from '../appLock/appLockModel';
import { useAppLock } from '../appLock/useAppLock';
import { anythingPlaying, subscribeNowPlaying } from '../audio/nowPlaying';
import { noteExpected } from '../diagnostics/report';
import { microphonePromptOpen } from '../recording/askForMicrophone';
import { isRecording, onRecordingChange } from '../recording/recorderState';
import { wornNow } from '../shell/appCovered';
import type { Ctx } from '../shell/ctx';
import { useAppCovered } from '../shell/useAppCovered';
import { getStore } from '../storage/store';
import { isOffline } from '../sync/uploadsModel';
import { nearbyOpenOrgs, nearbyOpenSwitch, onNearbyHeld } from './nearbyIdentity.native';
import { nearbyRadio } from './nearbyLink.native';
import { checkShareRun, shareRunHeard, shareRunNow, shareRunOnline } from './shareRun';
import { movedAnything, runTakes } from './shareRunModel';
import { cardsHeard, cardsLocalNet, cardsNow, cardsQuiet, cardsSessionEnded } from './nearbyCards';
import { cardId, cardKindOf, cardsOf, needsYouOf } from './nearbyCardsModel';
import { quietFactsOf } from './nearbyCarry.native';
import { quietLineOf, quietUntilOf, type QuietLine } from './quietUntilModel';
import { nearbyBatteryLastHeard } from './nearbyBattery.native';
import { askingForNearby, checkNearbyPermissions, phoneSystem } from './nearbyPermissions';
import { nearbySaveHeard, nearbySaveProgress, nearbySaveRoomStarted, nearbySaveRoomStopped } from './nearbySave.native';
import { notesMetOf, offlineForSharing, openMayRun, timingCarriesOn, NEARBY_ONLINE_GRACE_MS, type OpenGate } from './nearbyModel';
import { openHeldOf, OpenWaitTally, type OpenHeld, type OpenPiecesWhy, type OpenRest } from './openWaitModel';
import { nearbyOwner } from './nearbyOwner';
import { findRecordDue } from './nearbyDiagModel';
import { permissionsStateOf, radiosOffOf, type PermissionAnswers } from './nearbyPermissionsModel';
import { onPromptAnswered, promptsAnswered } from './nearbyPromptAnswered';
import { nearbyLibraryOf } from './nearbyLibrary.native';
import { copySourceOf } from './nearbyCopySource';
import { roomCopyTargetFor } from './nearbyCopyTarget.native';
import { nearbyDiagFor, nearbyNamesOf, nearbyPiecesFor, nearbyRoomOf } from './nearbyRun.native';
import { sharingDid, sharingNoted, sharingRunNow, sharingTapper } from './sharingRunNow';
import { useShareRun, useSharingRun } from './useSharingRun';
import { directWifiMayRun } from './localNetModel';
import { askingLocalNetwork, settleLocalNetwork } from './nearbyAwdl.native';
import {
  NEARBY_OPEN_AWAKE_MS, NEARBY_OPEN_FRESH_MS, NEARBY_OPEN_REST_MS, NEARBY_PROGRESS_MS, NEARBY_START_MS, NEARBY_TICK_MS, NearbyStartHeld, sharingKeptAwake, startWithin,
  turnedAwayUnwelcome, type AwakeFacts, type SharingMode
} from './nearbyRunModel';
import { useNearbyOffered } from './useNearby.native';
import { useRadiosRecheck } from './useRadiosRecheck.native';
import { radiosReported } from './radiosNow';
import { noteLastSession } from './nearbyCarry.native';

/**
 * The one sharing room for the open language (docs/nearby-sync-plan.md 15.6, 15.23, 15.24), run by itself while
 * `openMayRun` says so, on whatever screen is open: what the Share nearby switch turns on, and what a card's button runs
 * at full speed for a while (docs/decisions/2026-12-08-share-nearby-is-one-switch.md). On a phone with no cover Share
 * nearby's page runs no room of its own: it shows this one (sharingRunNow.ts), so opening it changes nothing and leaving
 * it cuts nothing. Mounted once, beside the screens (shell/NearbyWhileOpen.native.tsx), only where it may be wanted at
 * all: the organization has `nearby`, the switch is on, the phone wears no cover and the language is offline, or the
 * room already running came online a moment ago or is in a session (`offlineForSharing`, `useWhileOpenWanted`).
 *
 * The switch's room (`mode: 'open'`) keeps the meetup, steady and sleep timing (`NEARBY_OPEN_CADENCE`), carried on from
 * one run to the next while the switch stays on and the language offline (`timingCarriesOn`), so coming back to
 * LangQuest begins no new meetup. It asks for no permission but an iPhone's Local Network, once, where Share nearby's page
 * never got to (`settleLocalNetwork`), makes a hotspot only for a partner whose person tapped
 * and never has an iPhone join an Android's Wi-Fi (`nearbyRoomOf` with `mode: 'open'`); two iPhones use Apple's direct
 * Wi-Fi once Local Network was asked, unless it was refused (`directWifiMayRun`), and files move by the battery's tier (`openFilesOf`). It keeps
 * the screen awake while it shares with a teammate, and while a card waits on this person, each up to
 * `NEARBY_OPEN_AWAKE_MS`, never on a low battery (`openKeptAwake`). What it hears feeds Share nearby's cards
 * (nearbyCards.ts). A tapped share's room (`mode: 'run'`) offers the hotspot and an iPhone joining an Android's Wi-Fi,
 * moves files with no limit, looks all the time, keeps the screen awake from start to stop, and takes the teammates it
 * was tapped for whatever their certificate's age, noting the day met (`tappedFor`); a system dialog it brings up (a
 * Wi-Fi join) does not count as leaving LangQuest. A share starting or ending changes the room between the two only when
 * no session is under way, so neither cuts one. The share hears of each session (shareRun.ts), which ends it once it is
 * up to date, or quiet, or old (`runUntil`).
 *
 * A screen that runs the radios (Let someone in, Give the app, joining offline, Share nearby on a phone that wears a
 * cover) claims them (`nearbyOwner`), which stops this room first; every start and stop goes through the owner's turn,
 * so two rooms never run at once. At "Up to date" the switch's radios run three minutes of every four
 * (`NEARBY_OPEN_PAUSE`) outside the meetup timing, and it never stops while there is anything to swap. After turning
 * away a phone whose chain did not check, a stop of the room's own or a radio error, it rests a minute
 * (`NEARBY_OPEN_REST_MS`), kept per language so a remount does not end it. It never runs behind the app lock, Hello
 * takes only a teammate whose certificate is recent (`NEARBY_OPEN_FRESH_MS`), whom this phone met in a share tapped
 * for within that long (`nearbyMet`), or whom a share under way was tapped for (`tappedFor`), and a room stopped because a cover went on writes no diagnostics record, which would
 * date it (the security review of 2026-11-23). It draws nothing: what its room sees goes to sharingRunNow.ts, for Share
 * nearby, the header's button and Sync's row. A wait of a minute or more with the app in front, no room running and no
 * screen owning the radios writes one diagnostics record as it ends, naming what held it and why each rest began
 * (`openWaitModel`, 2026-11-25).
 */

// ---- whether it runs now, for Sync and offline ---------------------------------------------

let runningNow = false;
const runningListeners = new Set<() => void>();

function setRunningNow(on: boolean): void {
  if (runningNow === on) return;
  runningNow = on;
  for (const hear of runningListeners) hear();
}

function onRunningNow(hear: () => void): () => void {
  runningListeners.add(hear);
  return () => { runningListeners.delete(hear); };
}

/** The quiet room runs now. */
function useWhileOpenNow(): boolean {
  return useSyncExternalStore(onRunningNow, () => runningNow);
}

// What holds the room while it waits to run, as its wait record names it (`openHeldOf`): Share nearby's "Starting…" says
// the room rests and tries again rather than spin on (startingLookModel.ts, 2026-12-08). Kept joined, so it compares.
let heldNow: string | null = null;
const heldListeners = new Set<() => void>();

function setHeldNow(held: string | null): void {
  if (heldNow === held) return;
  heldNow = held;
  for (const hear of heldListeners) hear();
}

function onHeldNow(hear: () => void): () => void {
  heldListeners.add(hear);
  return () => { heldListeners.delete(hear); };
}

/** What holds the quiet room now; null while it runs, or is not meant to (`openHeldOf`). */
export function useWhileOpenHeld(): readonly OpenHeld[] | null {
  const held = useSyncExternalStore(onHeldNow, () => heldNow);
  return useMemo(() => (held === null ? null : held.split(',') as OpenHeld[]), [held]);
}

/**
 * How long the language has been online, null while offline: a room already running goes on for
 * `NEARBY_ONLINE_GRACE_MS` after (`offlineForSharing`), and this draws again when that is up.
 */
function useOnlineFor(offline: boolean): number | null {
  const [since, setSince] = useState<number | null>(() => (offline ? null : Date.now()));
  useEffect(() => { setSince(offline ? null : Date.now()); }, [offline]);
  const [, redraw] = useState(0);
  useEffect(() => {
    if (since === null) return;
    const left = since + NEARBY_ONLINE_GRACE_MS - Date.now();
    if (left <= 0) return;
    const timer = setTimeout(() => redraw((n) => n + 1), left + 50);
    return () => clearTimeout(timer);
  }, [since]);
  return since === null ? null : Date.now() - since;
}

// ---- rests, per language, so a remount (a moment online, a language switch) does not end one ----

const restsUntil = new Map<string, number>();
const restKey = (orgId: string, languageId: string) => `${orgId}/${languageId}`;

// ---- the radio timing where the last run left it, per language, for the next run to carry on from (`timingCarriesOn`) ----

const timingKept = new Map<string, NearbyCadenceState>();

// ---- when Find failing was last recorded, per language and code (`findRecordDue`) ---------------

const findsRecorded = new Map<string, number>();

// ---- the screen kept on through a tapped share, and under the switch while it shares or a card waits, up to `NEARBY_OPEN_AWAKE_MS` (`sharingKeptAwake`) ----

const KEEP_AWAKE = 'nearby-open';
let keptAwake = false;

function keepAwake(on: boolean): void {
  if (keptAwake === on) return;
  keptAwake = on;
  if (on) activateKeepAwakeAsync(KEEP_AWAKE).catch((e: unknown) => noteExpected('nearby: open keep awake', e));
  else deactivateKeepAwake(KEEP_AWAKE).catch((e: unknown) => noteExpected('nearby: open keep awake', e));
}

// ---- what it reads --------------------------------------------------------------------------

/**
 * LangQuest is in front. An iPhone's system dialogs (Bluetooth, Local Network, a Wi-Fi join) and Control Center leave it
 * `inactive`, still on screen, and only `background` is leaving; Android never says `inactive`. Nor is a permission's
 * question or a meeting's Wi-Fi join on Android leaving, as on Share nearby before (5.8).
 */
function useAppActive(): boolean {
  const [active, setActive] = useState(() => AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') { setActive(true); return; }
      if (state === 'inactive') return;
      if (askingForNearby() || askingLocalNetwork()) return;
      // Nor is the microphone's, the first time somebody records (2026-12-29). Recording holds the room by then, and the
      // room starts finding afresh after it, so the radios Android turned off for the question come back.
      if (microphonePromptOpen()) return;
      const radio = nearbyRadio();
      if (radio?.joiningHotspot()) {
        // The dialog's background is not leaving, but a person may leave while it is up: looked at again once the join ends.
        void radio.whenJoinsEnd().then(() => { if (AppState.currentState === 'background') setActive(false); });
        return;
      }
      setActive(false);
    });
    return () => sub.remove();
  }, []);
  return active;
}

const busyNow = () => isRecording() || anythingPlaying();
/** How long the phone is quiet after playing or recording before a held room finds again (review P2). */
const NEARBY_AUDIO_QUIET_MS = 15_000;
function onBusy(hear: () => void): () => void {
  const offRecording = onRecordingChange(hear);
  const offPlaying = subscribeNowPlaying(hear);
  return () => { offRecording(); offPlaying(); };
}

/** Be told when what the phone keeps for nearby sync may have changed: the flag as last heard, or the switch. */
function useHeld(): number {
  const [heard, setHeard] = useState(0);
  useEffect(() => onNearbyHeld(() => setHeard((n) => n + 1)), []);
  return heard;
}

/**
 * Whether sharing is on for this person here, from what costs nothing to read: the organization's `nearby` as the
 * phone last heard it, the switch, and no cover. Read again when the switch or the kept organizations change, and when
 * the language goes on or offline.
 */
function useWhileOpenOn(ctx: Ctx): boolean {
  const { actorId, readOnly } = ctx.session;
  const { orgId, languageId } = ctx.language;
  const { worn } = useAppCovered();
  const offline = isOffline(ctx.language.online);
  const held = useHeld();
  const [kept, setKept] = useState<{ actorId: string; orgs: ReadonlySet<string>; on: boolean } | null>(null);
  useEffect(() => {
    if (!actorId || readOnly || nearbyRadio() === null) return;
    let live = true;
    Promise.all([nearbyOpenOrgs(actorId), nearbyOpenSwitch()])
      .then(([orgs, on]) => { if (live) setKept({ actorId, orgs, on }); })
      .catch((e: unknown) => noteExpected('nearby: open', e));
    return () => { live = false; };
  }, [actorId, readOnly, held, offline]);
  // The switch off drops the radio timing here too: the room, unmounted by this answer before it read its own, kept it, so
  // the switch turned on again began no meetup (2026-12-23).
  const switchedOff = !!kept && kept.actorId === actorId && !kept.on;
  useEffect(() => { if (switchedOff) timingKept.delete(restKey(orgId, languageId)); }, [switchedOff, orgId, languageId]);
  return !!kept && kept.actorId === actorId && !readOnly && kept.on && kept.orgs.has(orgId) && !worn;
}

/**
 * Whether the quiet mode may be wanted here at all: on (`useWhileOpenOn`) and the language offline,
 * or online a moment with the room already running (`offlineForSharing`). Only then does the
 * room's own hook read the radios and permissions.
 */
export function useWhileOpenWanted(ctx: Ctx): boolean {
  const on = useWhileOpenOn(ctx);
  const offline = useOfflineForSharing(isOffline(ctx.language.online));
  // A tapped share ends with the internet back, as the room does; its own end is read again as each session ends (2026-12-21).
  const share = useShareRun();
  useEffect(() => { shareRunOnline(offline); }, [offline, share]);
  return on && offline;
}

/** The gate's `offline`: offline, or online a moment while the room runs or is in a session. */
function useOfflineForSharing(offline: boolean): boolean {
  const running = useWhileOpenNow();
  const session = useSharingRun().current !== null;
  const onlineForMs = useOnlineFor(offline);
  return offlineForSharing({ running, session, onlineForMs });
}

/**
 * A phone with a cover keeps no day it met a teammate on Share nearby (`nearbyMet`, decision 230
 * as amended), nor when it last finished a session with each one (`nearbyLast`, 2026-11-30): they
 * say who was together and when. They go the moment a cover is on, and at every start while it is.
 */
export function useNoMetUnderCover(): void {
  const { worn } = useAppCovered();
  useEffect(() => {
    if (!worn) return;
    getStore().then((store) => store.clearMeta('nearbyMet:')).catch((e: unknown) => noteExpected('nearby: met under cover', e));
    // Nor when it last finished a session with each teammate (`nearbyLast`, 2026-11-30), for the same reason.
    getStore().then((store) => store.clearMeta('nearbyLast:')).catch((e: unknown) => noteExpected('nearby: last under cover', e));
  }, [worn]);
}

// ---- the room ---------------------------------------------------------------------------------

export function useNearbyWhileOpen(ctx: Ctx): void {
  const radio = nearbyRadio();
  const { language, org } = ctx;
  const { actorId } = ctx.session;
  const { orgId, languageId } = language;
  const { worn } = useAppCovered();
  const { offered, whyNot } = useNearbyOffered(ctx);
  const active = useAppActive();
  const offline = useOfflineForSharing(isOffline(language.online));
  const busy = useSyncExternalStore(onBusy, busyNow);
  const recording = useSyncExternalStore(onRecordingChange, isRecording);
  const screenOpen = useSyncExternalStore(nearbyOwner.subscribe, nearbyOwner.claimed);
  // The app lock stands in front of every screen and keeps them running: the mode waits behind it (decision 253).
  const locked = showsLock(useAppLock());
  const held = useHeld();
  // A permission answered on Share nearby's page, which holds no radios: its question was no reason to read again (2026-12-08).
  const answered = useSyncExternalStore(onPromptAnswered, promptsAnswered);
  const share = useShareRun();
  const [kept, setKept] = useState<{ orgs: ReadonlySet<string>; on: boolean } | null>(null);
  const [answers, setAnswers] = useState<PermissionAnswers | null>(null);
  const [facts, setFacts] = useState<NativeCapabilities | null>(null);
  const resting = restKey(orgId, languageId);
  const restingKey = useRef(resting);
  restingKey.current = resting;
  const [restUntil, setRestUntil] = useState(() => restsUntil.get(resting) ?? 0);
  useEffect(() => { setRestUntil(restsUntil.get(resting) ?? 0); }, [resting]);
  const { os, sdk } = phoneSystem();

  // Read again on coming to the front, after a nearby screen closes and once a permission is answered, where the person may
  // have granted or turned something on.
  useEffect(() => {
    if (!radio || !active || screenOpen) return;
    let live = true;
    Promise.all([nearbyOpenOrgs(actorId), nearbyOpenSwitch()])
      .then(([orgs, on]) => { if (live) setKept({ orgs, on }); })
      .catch((e: unknown) => noteExpected('nearby: open', e));
    checkNearbyPermissions().then((a) => { if (live) setAnswers(a); }).catch((e: unknown) => noteExpected('nearby: permissions', e));
    radio.facts().then((f) => { if (live) setFacts(f); }).catch((e: unknown) => noteExpected('nearby: capabilities', e));
    return () => { live = false; };
  }, [radio, actorId, active, screenOpen, held, answered]);
  // A radio turned on from Android's quick settings leaves the app in front: read again while one is off (2026-12-01).
  useRadiosRecheck(radio, facts, os, active && !screenOpen, setFacts);
  // A tapped share whose time ran out while LangQuest was away ends as it comes back.
  useEffect(() => { if (active) checkShareRun(); }, [active]);

  // A rest ends by itself.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (restUntil <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), restUntil - now);
    return () => clearTimeout(timer);
  }, [restUntil, now]);
  // Why the mode waited (2026-11-25): told of each rest's cause, and of what holds the room below.
  const waits = useRef(new OpenWaitTally());
  const rest = useCallback((cause: OpenRest, why?: OpenPiecesWhy) => {
    waits.current.rest(cause, why);
    const at = Date.now();
    restsUntil.set(resting, at + NEARBY_OPEN_REST_MS);
    setRestUntil(at + NEARBY_OPEN_REST_MS);
    setNow(at);
  }, [resting]);

  const state = answers ? permissionsStateOf(sdk, answers, os) : null;
  const holding = useRef<{ room: NearbyRoom; mode: SharingMode; ticker: ReturnType<typeof setInterval> | null; forget: () => void; sharingSince: number | null } | null>(null);
  const inputs: OpenGate = {
    feature: !!kept?.orgs.has(orgId), switchOn: !!kept?.on, granted: state === 'granted' || state === 'none',
    // Audio keeps a room from starting; one already running is held instead (below), not stopped (review P2).
    radiosOn: facts !== null && radiosOffOf(facts, os).length === 0, offered: offered && whyNot === null, worn, locked, active, offline, busy: busy && !holding.current, screenOpen,
    resting: restUntil > now, ready: org.state !== null && language.state !== null
  };
  const mayRun = openMayRun(inputs);
  const gate = useRef(mayRun);
  gate.current = mayRun;
  // A tapped share's room or the switch's: the one asked for, except that a session under way keeps the room it began in,
  // so a share starting or ending never cuts one. The room changes as the session ends.
  const session = useSharingRun().current !== null;
  const wanted: SharingMode = share !== null ? 'run' : 'open';
  const mode: SharingMode = session && holding.current ? holding.current.mode : wanted;

  // The radio timing carries on from run to run while the switch stays on and the language offline (2026-11-30): coming
  // back to LangQuest begins no meetup. The switch off or the internet back drops it, once the switch is known.
  const carriesOn = timingCarriesOn({ switchOn: !!kept?.on, offline: isOffline(language.online) });
  const keepTiming = useRef(carriesOn);
  keepTiming.current = carriesOn;
  const known = kept !== null;
  useEffect(() => { if (known && !carriesOn) timingKept.delete(resting); }, [known, carriesOn, resting]);

  // A wait of a minute or more with the app in front and the radios its own writes one record as it ends (`openWaitModel`):
  // a phone let in offline shared nothing for 21 minutes and nothing said why (2026-11-25).
  const running = useWhileOpenNow();
  const waitHeld = openHeldOf(inputs, running)?.join(',') ?? null;
  useEffect(() => { setHeldNow(waitHeld); }, [waitHeld]);
  useEffect(() => () => { setHeldNow(null); }, []);
  useEffect(() => {
    const record = waits.current.note(Date.now(), waitHeld === null ? null : (waitHeld.split(',') as OpenHeld[]));
    if (record) nearbyDiagFor(orgId, languageId)(record);
  }, [waitHeld, orgId, languageId]);
  // Leaving ends a wait, and so does another language. One a cover ended writes nothing: the record would date the cover.
  useEffect(() => () => {
    if (wornNow()) { waits.current.drop(); return; }
    const record = waits.current.note(Date.now(), null);
    if (record) nearbyDiagFor(orgId, languageId)(record);
  }, [orgId, languageId]);

  const attempt = useRef(0);

  const stop = useCallback(async () => {
    attempt.current += 1;
    const h = holding.current;
    holding.current = null;
    setRunningNow(false);
    keepAwake(false);
    sharingTapper(null);
    sharingDid('stopped');
    // A session cut by the stop is over for the tapped share too.
    shareRunHeard({ t: 'stopped' });
    // Nobody is heard now, so the Map offers nothing; a save under way waits for the room to run again.
    nearbySaveRoomStopped();
    if (!h) return;
    // Where its timing stood, for the next run, unless the switch went off or the internet came back.
    const timing = h.room.cadenceState;
    if (timing && keepTiming.current) timingKept.set(restingKey.current, timing);
    else timingKept.delete(restingKey.current);
    h.forget();
    if (h.ticker) clearInterval(h.ticker);
    // A stop because a rest began says so in the room's record (decision 235 as amended).
    const why = (restsUntil.get(restingKey.current) ?? 0) > Date.now() ? 'rest' : 'asked';
    await nearbyOwner.turn(() => h.room.stop(why)).catch((e: unknown) => noteExpected('nearby: open stop', e));
  }, []);

  // A radio's error stops this room and rests, only while it is the one running. Its code goes in the room's record, and in a
  // `find` record at most once an hour for each code here, since it fails again after each rest (2026-12-04); none under a cover.
  useEffect(() => radio?.onFindError((code) => {
    const h = holding.current;
    if (!h) return;
    h.room.findFailed(code);
    if (!wornNow() && findRecordDue(findsRecorded, `${resting}|${code}`, Date.now())) nearbyDiagFor(orgId, languageId)({ t: { event: 'find', code, mode: 'open' } });
    rest('radio');
  }), [radio, rest, resting, orgId, languageId]);

  // Read when a start needs them: the folds and the language's handle change with every revision, which must not restart the radios.
  const orgState = useRef(org.state);
  orgState.current = org.state;
  const inspectOrg = useRef(org.inspect);
  inspectOrg.current = org.inspect;
  const orgClient = useRef(org.client);
  orgClient.current = org.client;
  const nearbyLanguage = language.nearby;
  const start = useCallback(async (mode: SharingMode) => {
    const mine = ++attempt.current;
    const still = () => mine === attempt.current && gate.current && !nearbyOwner.claimed();
    const open = nearbyLanguage();
    const fold = orgState.current;
    if (!radio || !open || !fold || holding.current) return;
    try {
      const got = await nearbyPiecesFor({ actorId, orgId, languageId, org: fold, inspectOrg: () => inspectOrg.current() });
      // A person let in offline whose copy is missing, short or lost to an update takes one quietly too (2026-11-24, review items 6, 26).
      const takeCopy = await roomCopyTargetFor({ actorId, orgId, languageId, language: open.client, org: orgClient.current() });
      if (!still()) return;
      if (!got.ok) { rest('pieces', got.why); return; }
      // Two iPhones use Apple's direct Wi-Fi here once Local Network was asked, looked at again here, so an answer changed in
      // Settings is seen (2026-12-08). The room waits for the answer, on Share nearby's page or here: a session begun
      // before it leaves recordings behind, which nothing then brings but a tap (2026-12-22).
      const localNet = await settleLocalNetwork({ recheck: true }).catch(() => null);
      if (localNet) cardsLocalNet(localNet);
      // A tapped share notes the day it meets each teammate it was for, where the switch is on, the only thing that reads those days (15.8).
      const [openOrgs, switchOn] = await Promise.all([nearbyOpenOrgs(actorId), nearbyOpenSwitch()]);
      const notesMet = mode === 'run' && notesMetOf({ feature: openOrgs.has(orgId), switchOn, worn: false });
      if (!still()) return;
      let room: NearbyRoom | null = null;
      // Who is who, for the switch's line: read again after each session, as Share nearby does.
      let names = await nearbyNamesOf(open, orgId);
      let lastProgress = 0;
      // The window's line for each teammate, for the Keep sharing cards: read as the room starts and after each session.
      const readQuiet = () => quietFactsOf(open, actorId, orgId, languageId).then((facts) => {
        const at = Date.now();
        const lines = new Map<string, QuietLine>();
        for (const [profileId, until] of quietUntilOf(facts)) {
          const line = quietLineOf(until, at);
          if (line) lines.set(profileId, line);
        }
        cardsQuiet(lines);
      }).catch((x: unknown) => noteExpected('nearby: quiet until', x));
      void readQuiet();
      // What this room adds to its record as it stops (2026-12-08): under the switch, the cards it showed, each once, and the
      // minutes it kept the screen on for them; a tapped share, the card that started it and whether it was for everyone here.
      const shown = new Set<string>();
      const tally = { cardsRecordings: 0, cardsKeep: 0, cardsConnect: 0, cardsSettings: 0 };
      let awakeWorkMs = 0;
      let workSince: number | null = null;
      let lastTick = Date.now();
      const runCard = mode === 'run' ? shareRunNow() : null;
      const roomExtras = (): { n?: Record<string, number>; t?: Record<string, string> } => {
        const t: Record<string, string> = localNet ? { localNet } : {};
        if (mode === 'run' && runCard) Object.assign(t, { card: runCard.card, aim: runCard.card === 'all' ? 'all' : 'one' });
        return mode === 'run' ? { t } : { n: { ...tally, awakeWorkMin: Math.round(awakeWorkMs / 60_000) }, t };
      };
      // The cards now, for the record and the screen: whether one waits on this person, and since when.
      const lookAtCards = (at: number) => {
        const cards = cardsOf({ ...cardsNow(), now: at, teammates: sharingRunNow().teammates, run: shareRunNow(), tapCoversAll: os === 'ios' });
        for (const card of cards) {
          const id = cardId(card);
          if (shown.has(id)) continue;
          shown.add(id);
          tally[cardKindOf(card)] += 1;
        }
        workSince = needsYouOf(cards) ? workSince ?? at : null;
      };
      const awakeFacts = (sharingSince: number | null, at: number): AwakeFacts => {
        const battery = nearbyBatteryLastHeard();
        return { sharingSince, workSince, battery: battery.level === null ? null : { level: battery.level, plugged: battery.plugged }, now: at };
      };
      const report = (e: NearbyRoomEvent) => {
        // The radios' state for the header's button, whichever room says it (radiosNow.ts).
        if (e.t === 'radios') radiosReported(e.on);
        if (room && holding.current?.room === room) {
          // The screen stays on through a tapped share, and under the switch while it shares, up to `NEARBY_OPEN_AWAKE_MS`.
          if (e.t === 'session' || e.t === 'ended') {
            holding.current.sharingSince = e.t === 'session' ? Date.now() : null;
            keepAwake(sharingKeptAwake(holding.current.mode, awakeFacts(holding.current.sharingSince, Date.now())));
            // A tapped share stays on through a session, and ends once it is up to date, or quiet, or old (`runUntil`).
            shareRunHeard(e.t === 'session' ? { t: 'session' } : {
              t: 'ended', key: e.report.peer?.installKey ?? null, moved: movedAnything(e.report), workDone: e.report.workDone === true
            });
          }
          if (e.t === 'level') shareRunHeard({ t: 'level' });
          // What a session left waiting, and who is in range, for Share nearby's cards (2026-12-08).
          if (e.t === 'ended') {
            cardsSessionEnded(e.report);
            void readQuiet();
          }
          if (e.t === 'teammates') cardsHeard(e.seen.flatMap((x) => (x.key ? [x.key] : [])));
          sharingDid({ t: 'room', report: e, worn: false, names });
          if (e.t === 'level') sharingNoted();
          // Who is in range and what they hold, for saving from a teammate's phone on the Map (2026-11-30).
          nearbySaveHeard(e, names, open, orgId, languageId).catch((x: unknown) => noteExpected('nearby save: facts', x));
        }
        if (e.t === 'ended') void nearbyNamesOf(open, orgId).then((n) => { names = n; }).catch(() => undefined);
        // Someone let in offline, met before the server knows them: their chain names them (14.1, 5).
        // And whoever else a checked chain named, on a batch or a holdings entry this phone took (review item 12).
        if (e.t === 'ended' && (e.report.peer?.name || e.report.names.length > 0)) {
          const named = [...(e.report.peer?.name ? [{ profileId: e.report.peer.profileId, name: e.report.peer.name }] : []), ...e.report.names];
          void noteChainNames(actorId, named).catch((x: unknown) => noteExpected('nearby: chain name', x));
        }
        // How the session ended, for the teammate's row on Share nearby (`nearbyLast`, 2026-11-30): a quiet one counts too. Never under a cover.
        // Share nearby's page reads its teammates' lines again once it is noted.
        if (e.t === 'ended' && !wornNow()) {
          void noteLastSession(open, orgId, languageId, e.report).catch((x: unknown) => noteExpected('nearby: last session', x)).finally(sharingNoted);
        }
        // A phone whose chain did not check: nothing more from the air for a while (15.8). A teammate whose window ran out is only passed over.
        if (e.t === 'ended' && turnedAwayUnwelcome(e.report)) rest('unwelcome');
        // A stop of its own (waiting too long, no key): it rests rather than start again at once.
        if (e.t === 'stopped' && e.why !== 'asked' && e.why !== 'rest' && room && holding.current?.room === room) rest('stopped');
      };
      // A starting copy, to a teammate let in offline whose copy is short or lost (review items 6, 26): only an Android
      // phone gives one, and only to a phone that asks.
      const copy = copySourceOf({ actorId, language: open.client, org: orgClient.current() });
      // A tapped share's room at full speed (`run`), taking those it was for whatever their certificate's age; the switch's quiet one.
      room = nearbyRoomOf({
        radio, pieces: got.pieces, language: open, actorId, orgId, languageId, worn: false, mode, directWifi: directWifiMayRun(localNet), report, roomExtras,
        ...(mode === 'run' ? { tappedFor: (key: string) => runTakes(shareRunNow(), key) } : {}),
        progress: (r) => {
          if (!room || holding.current?.room !== room) return;
          // Each file that comes, for the Map's line on a book still waiting for its files (2026-11-30): it changes only when one does.
          nearbySaveProgress(r);
          const at = Date.now();
          if (at - lastProgress < NEARBY_PROGRESS_MS) return;
          lastProgress = at;
          sharingDid({ t: 'progress', report: r });
        },
        freshWithinMs: NEARBY_OPEN_FRESH_MS, silent: wornNow,
        // The library documents the language uses go between teammates here too (14.1, 2026-11-24).
        library: nearbyLibraryOf({ language: open.client, org: () => orgState.current }),
        ...(copy ? { copy } : {}), ...(takeCopy ? { takeCopy: takeCopy.target } : {}),
        ...(notesMet ? { notesMetForMs: NEARBY_OPEN_FRESH_MS } : {})
      });
      const starting = room;
      const held = { room, mode, ticker: null as ReturnType<typeof setInterval> | null, forget: () => undefined as void, sharingSince: null as number | null };
      holding.current = held;
      const started = await nearbyOwner.turn(async () => {
        // A screen may have claimed the radios while this waited its turn.
        if (!still()) return false;
        held.forget = nearbyOwner.quiet(() => starting.stop());
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          // Carrying on from the last run's timing where it was kept; a meetup otherwise.
          const from = timingKept.get(restingKey.current);
          timingKept.delete(restingKey.current);
          await startWithin(starting.start(Date.now(), from), new Promise<void>((done) => { timer = setTimeout(done, NEARBY_START_MS); }), () => starting.startingAt);
        } finally {
          clearTimeout(timer);
        }
        return true;
      });
      if (!started || !still() || holding.current !== held) {
        if (holding.current === held) holding.current = null;
        held.forget();
        await nearbyOwner.turn(() => starting.stop());
        return;
      }
      if (!starting.isRunning) { holding.current = null; held.forget(); return; }
      setRunningNow(true);
      sharingDid({ t: 'started' });
      // Connect, from Share nearby's card ("A teammate may be nearby"): either room offers it (2026-12-08).
      sharingTapper((tag) => starting.tap(tag));
      lookAtCards(Date.now());
      keepAwake(sharingKeptAwake(mode, awakeFacts(null, Date.now())));
      nearbySaveRoomStarted({ ask: (key) => starting.ask(key), letGo: (key) => starting.letGo(key) }, open, orgId, languageId)
        .catch((x: unknown) => noteExpected('nearby save: facts', x));
      held.ticker = setInterval(() => {
        const at = Date.now();
        void starting.tick(at).catch((e: unknown) => noteExpected('nearby: open tick', e));
        lookAtCards(at);
        // Under the switch, a session or a card past `NEARBY_OPEN_AWAKE_MS`, or a low battery, lets the screen sleep again.
        if (holding.current === held) {
          const awake = sharingKeptAwake(held.mode, awakeFacts(held.sharingSince, at));
          // The minutes kept on for a card alone, for the record: what the awake rule costs.
          if (awake && held.mode === 'open' && held.sharingSince === null && workSince !== null && at - workSince < NEARBY_OPEN_AWAKE_MS) awakeWorkMs += at - lastTick;
          keepAwake(awake);
        }
        lastTick = at;
        // A tapped share whose time is up ends here too, should its own timer be late.
        checkShareRun();
      }, NEARBY_TICK_MS);
    } catch (e) {
      noteExpected('nearby: open start', e, e instanceof NearbyStartHeld ? e.at : undefined);
      const failed = mine === attempt.current;
      await stop();
      if (failed) rest('start');
    }
  }, [radio, nearbyLanguage, actorId, orgId, languageId, rest, stop, os]);

  // Runs while the gate is open, and stops when it closes, when the language, the person or the mode changes, and on leaving.
  useEffect(() => {
    if (!mayRun) return;
    void start(mode);
    return () => { void stop(); };
  }, [mayRun, mode, start, stop]);

  // Playing or recording holds a running room rather than stopping it, and recording cuts its session; after a quiet
  // spell it finds again (2026-11-24 review, P2). A reviewer plays clip after clip: each used to stop the room, cut its
  // session and write a diagnostic, and build it all again after.
  useEffect(() => {
    const room = holding.current?.room;
    if (!room) return;
    if (busy) {
      void room.hold(recording).catch((e: unknown) => noteExpected('nearby: open hold', e));
      return;
    }
    if (!room.held) return;
    const timer = setTimeout(() => { void room.release().catch((e: unknown) => noteExpected('nearby: open hold', e)); }, NEARBY_AUDIO_QUIET_MS);
    return () => clearTimeout(timer);
  }, [busy, recording]);
}
