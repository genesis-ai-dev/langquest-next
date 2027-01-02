import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { joinedBefore, joinErrorText } from './inviteText';
import { t } from '../i18n';
import { claim, deadMessage, holdScanned, learnFromPreview, nextStep, outcomeOfError, type HeldInvite, type InvitePreview } from './heldInvite';
import { writeHeld, } from './heldInviteStore';
import { FunctionError, joinByInvite, redeemInvite } from './invites';
import { errorCode, noteExpected } from '../diagnostics/report';
import { setSession } from '../server/auth';
import { listeners, readHeld } from './heldInviteStore';
import { recordAuth, recordAuthFailure, since } from '../diagnostics/authDiag';
import { OutcomeThrottle } from '../session/authOutcome';
import { inviteOutcome } from './inviteOutcome';

/** What happened to the held invite last, for the screens to say. */
type InviteStatus =
  | { kind: 'idle' }
  | { kind: 'joining' }
  /** Not reached: kept, and tried again on reconnect or when the app comes back. */
  | { kind: 'waiting' }
  /** Will never work; already let go. */
  | { kind: 'dead'; message: string };

export interface InviteHandle {
  /** The held invite; undefined until read. */
  held: HeldInvite | null | undefined;
  status: InviteStatus;
  /** Hold a scanned invite (replaces any other). */
  scan: (key: { token: string; orgId?: string }) => Promise<void>;
  /** Say who is joining: the next account to sign in here, or the one signed in. */
  choose: (who: 'next-account' | 'me') => Promise<void>;
  /**
   * Join as a new person, signed out (flow A, decisions.md 59): the server
   * makes the account and the phone signs in; the redeemer then finishes as
   * for any account (the welcome). `name` for a group invite, or one with no
   * name on it. `signedIn` runs with the new account's id (to record that
   * joining accepted the terms). Resolves to null when signed in, else why not.
   */
  joinAsNew: (name?: string, signedIn?: (actorId: string) => Promise<void>) => Promise<null | { message: string; needsName?: boolean }>;
  /** What the server said about the held invite: keep it until it expires. */
  learn: (preview: InvitePreview | null) => Promise<void>;
  /** Let it go. */
  drop: () => Promise<void>;
}

const RETRY_MS = 30_000;

/**
 * A waiting redeem is tried every 30 seconds: diagnostics hear the first
 * failure, a change, and then once an hour. Keyed by the invite in memory
 * only; no record names it.
 */
const redeemNotes = new OutcomeThrottle();

/**
 * The one redeemer (docs/invites-and-accounts.md section 4). It lives above
 * the organization, so opening the organization it joined cannot unmount
 * it, and it acts only on `nextStep`: the held invite and who is signed in.
 */
export function useHeldInvite(actorId: string | null, joined: (orgId: string) => Promise<void>): InviteHandle {
  const held = useHeld();
  const [status, setStatus] = useState<InviteStatus>({ kind: 'idle' });
  const busy = useRef(false);
  const [tick, setTick] = useState(0);
  // Tries at redeeming the held invite, for diagnostics; a new invite starts again.
  const tries = useRef<{ token: string; n: number }>({ token: '', n: 0 });

  useEffect(() => {
    if (held === undefined || busy.current) return;
    const step = nextStep(held, actorId, Date.now());
    if (step.step === 'drop') { void writeHeld(null); return; }
    if (step.step !== 'redeem' || !actorId) return;
    busy.current = true;
    setStatus({ kind: 'joining' });
    void (async () => {
      try {
        // Bound to this account before anything else, so a crash or a
        // sign-out mid-way cannot hand it to someone else.
        await writeHeld(step.held);
        let orgId: string;
        const token = step.held.token;
        if (tries.current.token !== token) tries.current = { token, n: 0 };
        const attempt = ++tries.current.n;
        const started = Date.now();
        try {
          orgId = (await redeemInvite(token)).orgId;
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          noteExpected('redeem invite', e);
          // The real outcome, with its code: a refusal (42501), a busy server
          // or a rate limit is kept and tried again like no signal, but it is
          // not the same thing (outcomeOfError says only dead or retry).
          const code = errorCode(e);
          if (redeemNotes.shouldRecord(token, `${inviteOutcome(e, code)}:${code ?? ''}`, Date.now())) {
            recordAuthFailure('redeem', e, { attempt, ms: since(started) }, inviteOutcome);
          }
          const outcome = outcomeOfError(message);
          if (outcome.kind === 'dead') {
            redeemNotes.forget(token);
            await writeHeld(null);
            setStatus({ kind: 'dead', message: deadMessage(outcome.reason) });
          } else {
            setStatus({ kind: 'waiting' });
          }
          return;
        }
        redeemNotes.forget(token);
        recordAuth('redeem', 'ok', { n: { attempt, ms: since(started) } });
        // The welcome is for joining, even for an account welcomed before (ADR-022).
        await AsyncStorage.setItem(`joined:${actorId}`, '1');
        await writeHeld(null);
        setStatus({ kind: 'idle' });
        await joined(orgId);
      } finally {
        busy.current = false;
      }
    })();
  }, [held, actorId, tick, joined]);

  // Waiting for a connection: try again when the app comes back and now and then.
  useEffect(() => {
    if (status.kind !== 'waiting') return;
    const timer = setInterval(() => setTick((n) => n + 1), RETRY_MS);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setTick((n) => n + 1); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [status.kind]);

  const scan = useCallback(async (key: { token: string; orgId?: string }) => {
    setStatus({ kind: 'idle' });
    await writeHeld(holdScanned(held ?? null, key, Date.now()));
  }, [held]);
  const choose = useCallback(async (who: 'next-account' | 'me') => {
    if (!held) return;
    if (who === 'me' && !actorId) return;
    await writeHeld(claim(held, who === 'me' ? { actorId: actorId! } : 'next-account'));
  }, [held, actorId]);
  const joinAsNew = useCallback(async (name?: string, signedIn?: (actorId: string) => Promise<void>) => {
    if (!held) return { message: t('entry.invite.scanAgain') };
    // One id per invite, saved first, so a retry after a lost reply makes no second account.
    // Claimed for the account this makes: once signed in, the redeemer
    // finishes (redeeming again changes nothing) and opens the welcome.
    const bound = { ...claim(held, 'next-account'), joinId: held.joinId ?? Crypto.randomUUID() };
    await writeHeld(bound);
    setStatus({ kind: 'joining' });
    const started = Date.now();
    try {
      const joined = await joinByInvite(bound.token, bound.joinId, name);
      const { data, error } = await setSession(joined.session);
      if (error) throw error;
      recordAuth('join', 'ok', { n: { ms: since(started) } });
      if (data.user && signedIn) await signedIn(data.user.id).catch((e: unknown) => { noteExpected('after join', e); });
      return null;
    } catch (e) {
      noteExpected('join by invite', e);
      recordAuthFailure('join', e, { ms: since(started) }, inviteOutcome);
      const message = e instanceof Error ? e.message : String(e);
      const outcome = outcomeOfError(message);
      if (outcome.kind === 'dead') {
        // "Already used" by this phone's own join is not "used by someone else": a new invite would make a second account.
        const why = joinedBefore(message) ? joinErrorText(message) : deadMessage(outcome.reason);
        await writeHeld(null);
        setStatus({ kind: 'dead', message: why });
        return { message: why };
      }
      setStatus({ kind: 'idle' });
      // The function's reply is English: say it in the language showing.
      if (e instanceof FunctionError && e.needsName) return { message: joinErrorText(message), needsName: true };
      return { message: joinErrorText(message) };
    }
  }, [held]);
  const learn = useCallback(async (preview: InvitePreview | null) => {
    if (!held) return;
    const next = learnFromPreview(held, preview);
    if (next.expiresAt !== held.expiresAt) await writeHeld(next);
  }, [held]);
  const drop = useCallback(async () => { setStatus({ kind: 'idle' }); await writeHeld(null); }, []);
  return { held, status, scan, choose, joinAsNew, learn, drop };
}

/** The held invite, kept current for a screen. `undefined` until read. */
function useHeld(): HeldInvite | null | undefined {
  const [held, setHeld] = useState<HeldInvite | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    void readHeld().then((h) => { if (active) setHeld(h); });
    const l = (h: HeldInvite | null) => setHeld(h);
    listeners.add(l);
    return () => { active = false; listeners.delete(l); };
  }, []);
  return held;
}
