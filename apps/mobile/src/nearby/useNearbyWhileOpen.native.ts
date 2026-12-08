import type { NearbyCadenceState, NearbyRoom, NearbyRoomEvent } from '@langquest-next/sync/nearby';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { NativeCapabilities } from '../../modules/nearby-link';
import { noteChainNames } from '../account/chainNames';
import { showsLock } from '../appLock/appLockModel';
import { useAppLock } from '../appLock/useAppLock';
import { anythingPlaying, subscribeNowPlaying } from '../audio/nowPlaying';
import { noteExpected } from '../diagnostics/report';
import { isRecording, onRecordingChange } from '../recording/recorderState';
import { wornNow } from '../shell/appCovered';
import type { Ctx } from '../shell/ctx';
import { useAppCovered } from '../shell/useAppCovered';
import { getStore } from '../storage/store';
import { isOffline } from '../sync/uploadsModel';
import { nearbyOpenOrgs, nearbyOpenSwitch, onNearbyHeld } from './nearbyIdentity.native';
import { nearbyRadio } from './nearbyLink.native';
import { checkMeeting, meetingHeard } from './nearbyMeeting';
import { movedAnything } from './meetingModel';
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
import { sharingDid, sharingNoted, sharingTapper } from './sharingRunNow';
import { useMeeting, useSharingRun } from './useSharingRun';
import { awdlAnswered } from './nearbyAwdl.native';
import {
  NEARBY_OPEN_FRESH_MS, NEARBY_OPEN_REST_MS, NEARBY_PROGRESS_MS, NEARBY_START_MS, NEARBY_TICK_MS, NearbyStartHeld, sharingKeptAwake, startWithin,
  turnedAwayUnwelcome, type SharingMode
} from './nearbyRunModel';
import { useNearbyOffered } from './useNearby.native';
import { useRadiosRecheck } from './useRadiosRecheck.native';
import { radiosReported } from './radiosNow';
import { noteLastSession } from './nearbyCarry.native';

/**
 * The one sharing room for the open language (docs/nearby-sync-plan.md 15.6, 15.23), run by itself while `openMayRun`
 * says so, on whatever screen is open: what the Automatically switch turns on
 * (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md), and what a meeting runs at full speed
 * (docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md). On a phone with no cover Share nearby's page
 * runs no room of its own: it shows this one (sharingRunNow.ts), so opening it changes nothing and leaving it cuts
 * nothing. Mounted once, beside the screens (shell/NearbyWhileOpen.native.tsx), only where it may be wanted at all: the
 * organization has `nearby`, Automatically is on or a meeting is, the phone wears no cover and the language is
 * offline, or the room already running came online a moment ago or is in a session (`offlineForSharing`,
 * `useWhileOpenWanted`).
 *
 * Automatically's room (`mode: 'open'`) keeps the meetup, steady and sleep timing (`NEARBY_OPEN_CADENCE`), carried on
 * from one run to the next while the switch stays on and the language offline (`timingCarriesOn`), so coming back to
 * LangQuest begins no new meetup. It never asks for a permission, offers no tap, touches no hotspot and never has an
 * iPhone join an Android's Wi-Fi (`nearbyRoomOf` with `mode: 'open'`); two iPhones use Apple's direct Wi-Fi once a
 * link has come up on this phone (`awdlAnswered`), and a phone on power moves files with no limit. It keeps the screen
 * awake only while it shares with a teammate, up to `NEARBY_OPEN_AWAKE_MS` a session (`sharingKeptAwake`,
 * docs/decisions/2026-12-04-the-switch-and-share-nearby-differ-less.md). A meeting's room (`mode: 'screen'`) offers
 * Connect, the hotspot and an iPhone joining an Android's Wi-Fi, moves files with no limit, looks all the time, keeps
 * the screen awake from start to stop and notes the day it meets each teammate where Automatically is on (`notesMetOf`);
 * a system dialog it brings up (a Wi-Fi join) does not count as leaving LangQuest. Turning a meeting on or off changes
 * the room between the two only when no session is under way, so neither cuts one. The meeting tells nearbyMeeting.ts
 * of each session, which keeps it on ten minutes after the last that moved anything.
 *
 * A screen that runs the radios (Let someone in, Give the app, joining offline, Share nearby on a phone that wears a
 * cover) claims them (`nearbyOwner`), which stops this room first; every start and stop goes through the owner's turn,
 * so two rooms never run at once. At "Up to date" Automatically's radios run three minutes of every four
 * (`NEARBY_OPEN_PAUSE`) outside the meetup timing, and it never stops while there is anything to swap. After turning
 * away a phone whose chain did not check, a stop of the room's own or a radio error, it rests a minute
 * (`NEARBY_OPEN_REST_MS`), kept per language so a remount does not end it. It never runs behind the app lock, Hello
 * takes only a teammate whose certificate is recent (`NEARBY_OPEN_FRESH_MS`) or whom this phone met in a meeting
 * within that long (`nearbyMet`), and a room stopped because a cover went on writes no diagnostics record, which would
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
export function useWhileOpenNow(): boolean {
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

// ---- the screen kept on through a meeting, and while Automatically's room shares, up to `NEARBY_OPEN_AWAKE_MS` (`sharingKeptAwake`) ----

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
      if (askingForNearby() || nearbyRadio()?.joiningHotspot()) return;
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
 * phone last heard it, Automatically or a meeting, and no cover. Read again when the switch or the kept organizations
 * change, and when the language goes on or offline.
 */
function useWhileOpenOn(ctx: Ctx): boolean {
  const { actorId, readOnly } = ctx.session;
  const { orgId } = ctx.language;
  const { worn } = useAppCovered();
  const offline = isOffline(ctx.language.online);
  const held = useHeld();
  const meeting = useMeeting() !== null;
  const [kept, setKept] = useState<{ actorId: string; orgs: ReadonlySet<string>; on: boolean } | null>(null);
  useEffect(() => {
    if (!actorId || readOnly || nearbyRadio() === null) return;
    let live = true;
    Promise.all([nearbyOpenOrgs(actorId), nearbyOpenSwitch()])
      .then(([orgs, on]) => { if (live) setKept({ actorId, orgs, on }); })
      .catch((e: unknown) => noteExpected('nearby: open', e));
    return () => { live = false; };
  }, [actorId, readOnly, held, offline]);
  return !!kept && kept.actorId === actorId && !readOnly && (kept.on || meeting) && kept.orgs.has(orgId) && !worn;
}

/**
 * Whether the quiet mode may be wanted here at all: on (`useWhileOpenOn`) and the language offline,
 * or online a moment with the room already running (`offlineForSharing`). Only then does the
 * room's own hook read the radios and permissions.
 */
export function useWhileOpenWanted(ctx: Ctx): boolean {
  const on = useWhileOpenOn(ctx);
  const offline = useOfflineForSharing(isOffline(ctx.language.online));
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
  const meeting = useMeeting();
  // A permission answered on Share nearby's page, which holds no radios: its question was no reason to read again (2026-12-08).
  const answered = useSyncExternalStore(onPromptAnswered, promptsAnswered);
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
  // A meeting whose time ran out while LangQuest was away ends as it comes back.
  useEffect(() => { if (active) checkMeeting(); }, [active]);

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
    feature: !!kept?.orgs.has(orgId), switchOn: !!kept?.on || meeting !== null, granted: state === 'granted' || state === 'none',
    // Audio keeps a room from starting; one already running is held instead (below), not stopped (review P2).
    radiosOn: facts !== null && radiosOffOf(facts, os).length === 0, offered: offered && whyNot === null, worn, locked, active, offline, busy: busy && !holding.current, screenOpen,
    resting: restUntil > now, ready: org.state !== null && language.state !== null
  };
  const mayRun = openMayRun(inputs);
  const gate = useRef(mayRun);
  gate.current = mayRun;
  // A meeting's room or Automatically's: the one asked for, except that a session under way keeps the room it began in,
  // so turning a meeting on or off never cuts one. The room changes as the session ends.
  const session = useSharingRun().current !== null;
  const wanted: SharingMode = meeting !== null ? 'meeting' : 'open';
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
    // A session cut by the stop is over for the meeting too.
    meetingHeard({ t: 'stopped' });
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
      // Two iPhones use Apple's direct Wi-Fi here once a link came up on this phone, so it asks nothing (2026-12-04).
      const awdl = await awdlAnswered().catch(() => false);
      // A meeting notes the day it meets each teammate where Automatically is on, the only thing that reads those days (15.8).
      const [openOrgs, switchOn] = await Promise.all([nearbyOpenOrgs(actorId), nearbyOpenSwitch()]);
      const notesMet = mode === 'meeting' && notesMetOf({ feature: openOrgs.has(orgId), switchOn, worn: false });
      if (!still()) return;
      let room: NearbyRoom | null = null;
      // Who is who, for the switch's line: read again after each session, as Share nearby does.
      let names = await nearbyNamesOf(open, orgId);
      let lastProgress = 0;
      const report = (e: NearbyRoomEvent) => {
        // The radios' state for the header's button, whichever room says it (radiosNow.ts).
        if (e.t === 'radios') radiosReported(e.on);
        if (room && holding.current?.room === room) {
          // The screen stays on through a meeting, and while Automatically's room shares, up to `NEARBY_OPEN_AWAKE_MS` (2026-12-04).
          if (e.t === 'session' || e.t === 'ended') {
            holding.current.sharingSince = e.t === 'session' ? Date.now() : null;
            keepAwake(sharingKeptAwake(holding.current.mode, holding.current.sharingSince, Date.now()));
            // A meeting stays on through a session, and ten minutes after the last that moved anything.
            meetingHeard(e.t === 'session' ? { t: 'session' } : { t: 'ended', moved: movedAnything(e.report) });
          }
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
      // A meeting's room is Share nearby's at full speed (`mode: 'screen'`); Automatically's the quiet one.
      room = nearbyRoomOf({
        radio, pieces: got.pieces, language: open, actorId, orgId, languageId, worn: false, mode: mode === 'meeting' ? 'screen' : 'open', awdlAnswered: awdl, report,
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
      // Connect, from Share nearby's page: only a meeting's room offers it.
      sharingTapper((tag) => starting.tap(tag));
      keepAwake(sharingKeptAwake(mode, null, Date.now()));
      nearbySaveRoomStarted({ ask: (key) => starting.ask(key), letGo: (key) => starting.letGo(key) }, open, orgId, languageId)
        .catch((x: unknown) => noteExpected('nearby save: facts', x));
      held.ticker = setInterval(() => {
        void starting.tick(Date.now()).catch((e: unknown) => noteExpected('nearby: open tick', e));
        // A session of Automatically's past `NEARBY_OPEN_AWAKE_MS` lets the screen sleep again.
        if (holding.current === held) keepAwake(sharingKeptAwake(held.mode, held.sharingSince, Date.now()));
        // A meeting whose time is up ends here too, should its own timer be late.
        checkMeeting();
      }, NEARBY_TICK_MS);
    } catch (e) {
      noteExpected('nearby: open start', e, e instanceof NearbyStartHeld ? e.at : undefined);
      const failed = mine === attempt.current;
      await stop();
      if (failed) rest('start');
    }
  }, [radio, nearbyLanguage, actorId, orgId, languageId, rest, stop]);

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
