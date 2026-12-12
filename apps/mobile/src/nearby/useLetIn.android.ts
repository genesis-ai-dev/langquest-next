import type { JoinPass } from '@langquest-next/core/nearby';
import { nearbyKeepOf, type NearbySession } from '@langquest-next/sync/nearby';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { NativeCapabilities } from '../../modules/nearby-link';
import { noteChainNames } from '../account/chainNames';
import { noteExpected } from '../diagnostics/report';
import type { Ctx } from '../shell/ctx';
import { useAppCovered } from '../shell/useAppCovered';
import { takeGiveHandOver } from './giveHandOver';
import { codeShown, LET_IN_START, letInCodeMs, letInBooks, letInEndOf, letInFilesSent, letInGuideFilesWent, letInReady, letInReducer, letInRoles, letInWhyNot, workSetOf, type LetInCopyReady, type LetInWhyNot } from './letInModel';
import { letInPermit } from './letInPermitModel';
import { copyReadAgain, LET_IN_COPY_READ_MS, letInDaysLeft, passesUntil, passInEffect, radiosMayRun, readCopyReady, type PassShape } from './nearbyModel';
import { letInWithPass } from './nearbyJoin.android';
import { nearbyRadio } from './nearbyLink.native';
import { nearbyFlag } from './nearbyFlag';
import { androidSdk, askingForNearby, askNearbyPermissions, checkNearbyPermissions, openNearbySettings } from './nearbyPermissions.android';
import { afterPrompt, permissionsStateOf, type PermissionAnswers } from './nearbyPermissionsModel';
import { joinPassesFor, joinPassLanguagesBesides } from './nearbyPhone.native';
import { useFocus } from './useNearby.native';
import { nearbyOwner } from './nearbyOwner';
import { useRadioClaim } from './useRadioClaim';
import { useRadiosRecheck } from './useRadiosRecheck.native';
import type { LetInHandle } from './useLetIn';

const KEEP_AWAKE = 'nearby-let-in';
/** While Give the app's handed group waits for the press: the screen sleeping would send the app to the background and end it. */
const KEEP_AWAKE_HANDED = 'nearby-let-in-handed';

/**
 * Let someone in on an Android phone (docs/nearby-sync-plan.md 14.1, 3; 5.8). Nothing runs until
 * the person chooses a role and presses Show the code, which is the press a phone that wears a
 * cover needs. The group, the code and the link run only while `radiosMayRun` holds: a blur, the
 * background or a lock takes the group down and the code away at once, and only a new press makes
 * a new one. The one tap waits on the person; a No sends nothing. Progress stays in this hook's state.
 *
 * While Give the app serves, the code runs on its group (14.5, `letInWithPass`). When Give the app's
 * Let them in handed its session here (giveHandOver.ts), this screen owns it from opening: leaving
 * before Show the code ends it, and from the press the attempt owns it and ends it with itself.
 */
export function useLetIn(ctx: Ctx): LetInHandle {
  const radio = nearbyRadio();
  const { actorId, readOnly, isLocal } = ctx.session;
  const { orgId, languageId } = ctx.language;
  const { covered, worn } = useAppCovered();
  const [state, dispatch] = useReducer(letInReducer, LET_IN_START);
  const [passes, setPasses] = useState<PassShape[] | undefined>(undefined);
  const [answers, setAnswers] = useState<PermissionAnswers | undefined>(undefined);
  const [facts, setFacts] = useState<NativeCapabilities | null>(null);
  const wifiOn = facts?.wifiOn;
  const [now, setNow] = useState(() => Date.now());
  /** People this phone let in under each pass (2026-11-24, review item 7), and whether it can give a whole copy (item 5). */
  const [used, setUsed] = useState<ReadonlyMap<string, number>>(() => new Map());
  /** Null until first read; undefined while the language's or organization's session is not open (`readCopyReady`). */
  const [copyReady, setCopyReady] = useState<LetInCopyReady | null | undefined>(null);
  /** The organization's other languages this phone can let people into: the screen says how to choose one. */
  const [otherLanguages, setOtherLanguages] = useState<string[]>([]);
  const nearbyLanguage = ctx.language.nearby;
  const orgClientOf = useRef(ctx.org.client);
  orgClientOf.current = ctx.org.client;

  // Before the code is shown: a phone whose own copy is not whole would let them in with nothing to give (review item 5).
  const readCopy = useCallback(() => {
    // A read that fails says nothing against the copy: the session still refuses state it cannot give, and says so.
    Promise.resolve().then(() => readCopyReady(nearbyLanguage()?.client ?? null, orgClientOf.current()))
      .then(setCopyReady)
      .catch((e: unknown) => { noteExpected('let in: copy ready', e); setCopyReady({ ok: true }); });
  }, [nearbyLanguage]);

  const refresh = useCallback(() => {
    const open = nearbyLanguage();
    const keep = open ? nearbyKeepOf(open.client, { orgId, streamId: languageId }) : null;
    joinPassesFor(actorId, orgId, languageId).then(async (p) => {
      const held = p as unknown as PassShape[];
      const counts = new Map<string, number>();
      // A count that cannot be read counts nothing: the session counts again before it grants.
      if (keep) for (const pass of held) counts.set(pass.body.passId, (await keep.letIn(pass.body.passId).catch(() => [])).length);
      setUsed(counts);
      setPasses(held);
    }).catch((e: unknown) => { noteExpected('let in: pass', e); setPasses([]); });
    joinPassLanguagesBesides(actorId, orgId, languageId).then(setOtherLanguages).catch((e: unknown) => { noteExpected('let in: other languages', e); setOtherLanguages([]); });
    checkNearbyPermissions().then(setAnswers).catch((e: unknown) => noteExpected('let in: permissions', e));
    radio?.facts().then(setFacts).catch((e: unknown) => noteExpected('let in: capabilities', e));
    readCopy();
  }, [actorId, orgId, languageId, radio, nearbyLanguage, readCopy]);
  useEffect(refresh, [refresh]);
  const focused = useFocus(refresh);
  // Read again while in view until the copy is known ready: a session opening, or this phone's fill or download going on,
  // changes the answer, which mount, focus and a session's end alone never caught (review of the fixes, 2026-11-24).
  const readAgain = copyReadAgain(copyReady);
  useEffect(() => {
    if (!focused || !readAgain) return;
    const timer = setInterval(readCopy, LET_IN_COPY_READ_MS);
    return () => clearInterval(timer);
  }, [focused, readAgain, readCopy]);
  // The quiet room of sharing while LangQuest is open steps aside while this screen is open (15.6).
  useRadioClaim(focused);
  const [onScreen, setOnScreen] = useState(() => AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      // Android's own question takes the app to the background, which is not leaving (5.8).
      if (s !== 'active' && askingForNearby()) return;
      setOnScreen(s === 'active');
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);
  // Wi-Fi turned on from Android's quick settings leaves the app in front, so none of the reads above sees it: while a
  // radio is off, read again until it is on, as Share nearby does, or "Wi-Fi is off" stayed with no button (2026-12-08).
  useRadiosRecheck(radio, facts, 'android', focused && onScreen, setFacts);

  // The pass is checked on the clock Hello and the session that signs the link check it with, which setting the date back does not move.
  const passNow = helloNow(ctx);
  const usedOf = useCallback((passId: string) => used.get(passId) ?? 0, [used]);
  const pass = passes === undefined ? undefined : passInEffect(passes, passNow, usedOf);
  const daysLeft = letInDaysLeft(passesUntil(passes ?? []), passNow);
  const roles = useMemo(() => letInRoles(pass ?? null, ctx.org.state), [pass, ctx.org.state]);
  const features = nearbyFlag(actorId).features;
  const sdk = androidSdk();
  const permitted = answers === undefined ? undefined : ['granted', 'none'].includes(permissionsStateOf(sdk, answers));
  // Asked here, as Give the app asks, except on a phone that wears a cover (letInPermit, Carl 2026-11-19).
  const permit = useMemo(() => letInPermit({ sdk, answers, worn }), [sdk, answers, worn]);
  const whyNot = letInWhyNot({
    inBuild: radio !== null, readOnly: readOnly || isLocal, pass, features: features ? features[orgId] ?? [] : null, roles, now: passNow, permitted, wifiOn,
    ...(pass ? { used: usedOf(pass.body.passId) } : {}), ...(copyReady !== undefined ? { copy: copyReady } : {})
  });
  // One role: nothing to choose.
  useEffect(() => { if (roles.length === 1 && state.roleId === null) dispatch({ t: 'role', roleId: roles[0]!.roleId }); }, [roles, state.roleId]);

  const running = state.stage.t === 'starting' || state.stage.t === 'showing' || state.stage.t === 'connected' || state.stage.t === 'asked' || state.stage.t === 'copying';
  // The press is Show the code itself: `pressed` holds while it runs.
  const mayRun = radiosMayRun({ focused, onScreen, covered, worn, pressed: running, stopped: false });
  // What the gate says once pressed: asked by every start path after each await.
  const openOnPress = radiosMayRun({ focused, onScreen, covered, worn, pressed: true, stopped: false });
  const gate = useRef(openOnPress);
  gate.current = openOnPress;
  const attempt = useRef(0);
  const session = useRef<NearbySession | null>(null);
  const answer = useRef<((yes: boolean) => void) | null>(null);
  /** Brings the current attempt's code down at once, rather than at its end. */
  const leaveCode = useRef<(() => void) | null>(null);
  /** Give the app's session, handed to this screen and not yet to an attempt. */
  const heldGive = useRef(false);

  // A countdown for the code, ticking only while one is up.
  useEffect(() => {
    if (state.stage.t !== 'showing') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state.stage.t]);

  const stop = useCallback(() => {
    attempt.current += 1;
    leaveCode.current?.();
    leaveCode.current = null;
    session.current?.stop();
    answer.current?.(false);
    answer.current = null;
  }, []);

  // The gate closing ends it: the code is gone, and only a new press makes a new one (5.8, Let someone in keeps the same rules).
  useEffect(() => {
    if (running && !mayRun) { stop(); dispatch({ t: 'ended', why: 'stopped' }); }
  }, [running, mayRun, stop]);
  useEffect(() => () => stop(), [stop]);

  // Give the app's session, when its Let them in handed it here, is this screen's to end if it is left before the press.
  const dropGive = useCallback(() => {
    if (!heldGive.current) return;
    heldGive.current = false;
    deactivateKeepAwake(KEEP_AWAKE_HANDED).catch((e: unknown) => noteExpected('let in: keep awake', e));
    radio?.stopGiveApp().catch((e: unknown) => noteExpected('let in: stop give the app', e));
  }, [radio]);
  // Taken each time the screen comes into view, not only when it mounts: opened from here, Give the
  // app's Let them in goes back to this same screen, still mounted, so its hand-over comes later
  // (review, 2026-11-20).
  useEffect(() => {
    if (!focused || heldGive.current || !takeGiveHandOver()) return;
    heldGive.current = true;
    activateKeepAwakeAsync(KEEP_AWAKE_HANDED).catch((e: unknown) => noteExpected('let in: keep awake', e));
  }, [focused]);
  useEffect(() => { if (!openOnPress) dropGive(); }, [openOnPress, dropGive]);
  useEffect(() => () => dropGive(), [dropGive]);

  const orgState = useRef(ctx.org.state);
  orgState.current = ctx.org.state;
  const show = useCallback(async () => {
    const roleId = state.roleId;
    const open = ctx.language.nearby();
    const org = orgState.current;
    // The book the new person will work on: its passages, kept offline on their phone (2026-11-25).
    const kept = state.workBook ? workSetOf(ctx.language.state, ctx.language.lines, state.workBook) : [];
    // What they will work on is chosen before the code, as the role is (2026-12-09).
    const ready = letInReady({ roleId, workChosen: state.workChosen }, letInBooks(ctx.language.state, ctx.language.lines).length > 0);
    if (!radio || !roleId || !ready || !pass || !open || !org || whyNot !== null) return;
    const mine = ++attempt.current;
    const still = () => mine === attempt.current && gate.current;
    if (!gate.current) return;
    dispatch({ t: 'host' });
    activateKeepAwakeAsync(KEEP_AWAKE).catch((e: unknown) => noteExpected('let in: keep awake', e));
    const asked: { who: { profileId: string; name: string } | null } = { who: null };
    // From here the attempt owns a handed-over Give the app session, and ends it with itself.
    const giveHandedOver = heldGive.current;
    heldGive.current = false;
    // The attempt keeps the screen awake from here (KEEP_AWAKE).
    if (giveHandedOver) deactivateKeepAwake(KEEP_AWAKE_HANDED).catch((e: unknown) => noteExpected('let in: keep awake', e));
    let left: () => void = () => undefined;
    const stopped = new Promise<void>((resolve) => { left = resolve; });
    leaveCode.current = left;
    try {
      // After the quiet room of sharing while LangQuest is open, which this screen's claim stopped, has stopped (15.6).
      await nearbyOwner.settled();
      if (!still()) return;
      const out = await letInWithPass({
        radio, actorId, orgId, languageId, roleId, pass: pass as unknown as JoinPass, org, inspectOrg: () => ctx.org.inspect(),
        language: open, orgClient: ctx.org.client(), worn, codeMs: letInCodeMs, giveHandedOver, stopped, kept,
        onSession: (s) => { session.current = s; },
        hooks: {
          showing: (uri, until, onGiveGroup) => { setNow(Date.now()); dispatch({ t: 'showing', uri, until, onGiveGroup }); },
          connected: () => dispatch({ t: 'connected' }),
          tap: (who) => new Promise<boolean>((resolve) => {
            asked.who = who;
            answer.current = resolve;
            dispatch({ t: 'asked', name: who.name, pictures: who.pictures });
          }),
          progress: (r) => {
            if (r.copyServed.parts > 0) dispatch({ t: 'copy', parts: r.copyServed.parts, progress: r.copyServed.progress ?? null, rest: r.join?.exchange === true, files: letInFilesSent(r) });
          },
          turnedAway: () => dispatch({ t: 'turned-away' }),
          still
        }
      });
      // The person just let in shows under the name they gave, until the server knows them (14.1, 5).
      // And whoever else a checked chain named in the ordinary steps after the copy (review item 12).
      const named = [...(out.report?.join?.granted && asked.who ? [{ profileId: asked.who.profileId, name: asked.who.name }] : []), ...(out.report?.names ?? [])];
      if (named.length > 0) void noteChainNames(actorId, named).catch((x: unknown) => noteExpected('let in: name', x));
      // The pass has one use fewer: read again, so the next code is not shown past its count (review item 7).
      refresh();
      if (mine !== attempt.current) return;
      if (out.why) dispatch({ t: 'ended', why: out.why });
      // The steps after a whole copy may have sent the guides' pictures and audio on this link (2026-11-24).
      else if (out.report) dispatch({ t: 'ended', why: letInEndOf(out.report), guideFilesWent: letInGuideFilesWent(out.report) });
    } catch (e) {
      noteExpected('let in', e);
      if (mine === attempt.current) dispatch({ t: 'ended', why: 'failed' });
    } finally {
      if (leaveCode.current === left) leaveCode.current = null;
      session.current = null;
      answer.current = null;
      deactivateKeepAwake(KEEP_AWAKE).catch((e: unknown) => noteExpected('let in: keep awake', e));
    }
  }, [state.roleId, state.workBook, state.workChosen, ctx.language, ctx.org, radio, pass, whyNot, actorId, orgId, languageId, worn, refresh]);

  const actions = useMemo(() => ({
    choose: (roleId: string) => dispatch({ t: 'role', roleId }),
    work: (bookId: string | null) => dispatch({ t: 'work', bookId }),
    show: () => { void show(); },
    answer: (yes: boolean) => {
      const a = answer.current;
      answer.current = null;
      dispatch({ t: 'answered', yes });
      // A No sends nothing: the session says goodbye and the link closes (14.1, 3).
      a?.(yes);
    },
    newCode: () => { stop(); dispatch({ t: 'new-code' }); },
    // Android's question for what is missing; its answers count at once, and a return from settings reads them again (refresh).
    askPermissions: () => {
      if (permit?.t !== 'explain') return;
      askNearbyPermissions(permit.permissions).then((a) => setAnswers((held) => afterPrompt(held ?? {}, a)))
        .catch((e: unknown) => noteExpected('let in: ask permissions', e));
    },
    openSettings: () => { openNearbySettings().catch((e: unknown) => noteExpected('let in: settings', e)); }
  }), [show, stop, permit]);

  const days = daysLeft?.days ?? null;
  const warn = daysLeft?.warn ?? false;
  return useMemo(() => ({
    whyNot, roles, state, code: codeShown(state.stage, now), secondsLeft: state.stage.t === 'showing' ? Math.max(0, Math.ceil((state.stage.until - now) / 1000)) : 0,
    worn, permit, actions, daysLeft: days === null ? null : { days, warn }, copyReady: copyReady ?? null, otherLanguages
  }), [whyNot, roles, state, now, worn, permit, actions, days, warn, copyReady, otherLanguages]);
}

/** What Hello checks a certificate and a pass against (`nearbyHelloNow`): the open language's clock, or the wall's before it is open. */
function helloNow(ctx: Ctx): number {
  return ctx.language.nearby()?.client.nearbyHelloNow ?? Date.now();
}

/** Whether Share nearby offers Let someone in, or why not, from the pass and the flag alone; starts nothing. */
export function useLetInOffered(ctx: Ctx): LetInWhyNot | null {
  const { actorId, readOnly, isLocal } = ctx.session;
  const { orgId, languageId } = ctx.language;
  const [passes, setPasses] = useState<PassShape[] | undefined>(undefined);
  useEffect(() => {
    let live = true;
    joinPassesFor(actorId, orgId, languageId).then((p) => { if (live) setPasses(p as unknown as PassShape[]); }).catch((e: unknown) => { noteExpected('let in: pass', e); if (live) setPasses([]); });
    return () => { live = false; };
  }, [actorId, orgId, languageId]);
  const now = helloNow(ctx);
  const pass = passes === undefined ? undefined : passInEffect(passes, now);
  const roles = useMemo(() => letInRoles(pass ?? null, ctx.org.state), [pass, ctx.org.state]);
  const features = nearbyFlag(actorId).features;
  return letInWhyNot({ inBuild: nearbyRadio() !== null, readOnly: readOnly || isLocal, pass, features: features ? features[orgId] ?? [] : null, roles, now });
}
