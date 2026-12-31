// The microphone, for a screen that records: hold to record a take, or a
// hands-free session whose parts are split by what it hears. Starting and
// stopping are here; what goes with it is in useTakeDelivery (saving, in
// order), useSessionParts (the session's boxes) and useMicrophoneUpkeep.
import { holdMicrophone, setSessionAudioMode, stopAudioPlayback } from '../audio/audioSession';
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import MicrophoneEnergy from '../../modules/microphone-energy';
import { t } from '../i18n';
import { useReadOnly } from '../session/useReadOnly';
import { RecordingSession } from './recordingSession';
import { keepRoomNow, liveKeptCount, liveNext } from './livePartsModel';
import { keepSilenceParts, loadSilenceParts, silencePartsOn } from './silenceSetting';
import { noteExpected } from '../diagnostics/report';
import { cachedHeardLevels, keepHeardLevels, loadHeardLevels } from '../mic/heardLevels';
import type { JournalPlace, JournalTarget } from './recordingJournalModel';
import { claimVad, MicrophoneRefused, vadOwner } from './recorderState';
import { recorderFaultCode, soundLost, type RecorderStage } from '../diagnostics/recorderFaultModel';
import type { AudioLanguage } from '../audio/audioTally';
import { askForMicrophone, microphonePromptOpen } from './askForMicrophone';
import { useTakeDelivery, type RecorderCardHandler } from './useTakeDelivery';
import { useMicrophoneUpkeep } from './useMicrophoneUpkeep';
import { useSessionParts } from './useSessionParts';
import { useHeldTake } from './useHeldTake';
import { useWaitingTakes } from './useWaitingTakes';

const WEB = Platform.OS === 'web';

/**
 * Serializes microphone startup, release and durable file delivery.
 * `target` names the passage a delivered card belongs to; with it, a save
 * interrupted at any stage is journaled and finished on the next launch
 * (see recordingJournalModel.ts). Without it the journal still protects the
 * file until the handler returns, and with `place`, the draft it belongs to,
 * the screen of that draft takes it back when it opens (`takeWaiting`). Takes and failures are counted for field
 * diagnostics under the target's language, else under `language` when the
 * screen has one open.
 */
export function useRecorder(onCard: RecorderCardHandler, target?: JournalTarget, language?: AudioLanguage | null, place?: JournalPlace) {
  const readOnly = useReadOnly();
  const delivery = useTakeDelivery(onCard, target, language, place);
  const { takeWaiting, letGo } = useWaitingTakes(delivery);
  const { mounted, queue, fail, count, work, deliver, said, clearProblem, busy, error, micRefused, failureCount, retryFailed } = delivery;
  const [vadOn, setVadOn] = useState(false);
  const [vadPaused, setVadPaused] = useState(false);
  const [vadCapturing, setVadCapturing] = useState(false);
  const [self] = useState(() => Symbol('recorder'));
  const vadActive = useRef(false);
  const vadPausedRef = useRef(false);
  const vadStarting = useRef<Promise<void> | null>(null);
  const vadStopping = useRef<Promise<void> | null>(null);
  const vadBusy = useCallback(() => vadActive.current || !!vadStarting.current, []);
  /** The voice's last level seen, for ending a tapped take once it falls back to the room. */
  const level = useRef(0);
  /**
   * The recording session open now (LAN-82): from the first tap of record
   * until it is left, through every stop and carry on. Its parts are boxes
   * on the waveform until then; leaving cuts each from its chunk as its box
   * stands, and only then are they saved (endSession).
   */
  const session = useRef<RecordingSession | null>(null);
  /** The same session, for the screen to draw: null while none is open. */
  const [shownSession, setShownSession] = useState<RecordingSession | null>(null);
  const sessionOpen = shownSession !== null;
  const closeSession = useCallback(() => { session.current = null; if (mounted.current) setShownSession(null); }, [mounted]);
  /** The silence switch (decision 194): the silence between parts boxed as parts of its own. The phone keeps it (silenceSetting.ts). */
  const [silence, setSilenceShown] = useState(silencePartsOn);
  const silenceRef = useRef(silence);
  /** What the microphone was last told of keeping the room (chunks.ts keepRoom), and when the last part ended (null while one is said). */
  const roomKept = useRef(true);
  const lastEnded = useRef<number | null>(null);
  /** Bumped when the session's parts change, so the screen redraws its count and the next part's number. */
  const [, setPartsSeen] = useState(0);
  // Parts split by what the microphone hears, the room and the voice (LAN-82): nothing to set.
  // The device's last levels let a session's first words be judged before it has heard for itself.
  // The module keeps the room between parts whole (chunks.ts keepRoom): with the silence switch on for its silences,
  // and off for boxes to stretch over it or be added in it, until a pause passes ROOM_KEPT_MS (keepRoomNow; LAN-199).
  const vadConfig = useCallback(async () => {
    const heard = cachedHeardLevels() ?? await loadHeardLevels();
    roomKept.current = true;
    lastEnded.current = null;
    return { ...(heard ? { heard } : {}), keepRoom: true };
  }, []);

  /** Tell a listening microphone to keep the room, or to stop keeping it from the next frame. */
  const keepRoom = useCallback((on: boolean) => {
    if (roomKept.current === on || !vadActive.current) return;
    roomKept.current = on;
    MicrophoneEnergy.configureVAD({ keepRoom: on }).catch((e: unknown) => fail('vad', e));
  }, [fail]);

  /** The silence switch: the boxes change at once, and the microphone keeps the room from now on. */
  const setSilence = useCallback((on: boolean) => {
    silenceRef.current = on;
    setSilenceShown(on);
    keepSilenceParts(on);
    session.current?.setSilence(on);
    if (on) keepRoom(true);
  }, [keepRoom]);

  const { manualOn, manualDown, manualUp, takeActive, takeStarting, takeStopping, takeSegment } = useHeldTake({ self, level, vadBusy, delivery });

  const stopVad = useCallback((): Promise<void> => {
    if (vadStopping.current) return vadStopping.current;
    const stop = (async () => {
      await vadStarting.current;
      if (!vadActive.current) return;
      work(1);
      try {
        await MicrophoneEnergy.disableVAD();
        await MicrophoneEnergy.stopEnergyDetection();
        vadActive.current = false;
        vadPausedRef.current = false;
        holdMicrophone(false);
        await setSessionAudioMode({ allowsRecording: false, playsInSilentMode: true });
        if (mounted.current) { setVadOn(false); setVadPaused(false); setVadCapturing(false); }
        await queue.current;
      } catch (e) { fail('stop', e, 'stopFail'); }
      finally { work(-1); }
    })();
    vadStopping.current = stop;
    void stop.finally(() => { vadStopping.current = null; });
    return stop;
  }, [fail, mounted, queue, work]);

  /**
   * The source is about to play: the detector stops (an open part is kept,
   * untrimmed) but the microphone stays open, so picking up again is instant
   * (decisions.md 106). What it hears meanwhile is never kept.
   */
  const pauseVad = useCallback(async (): Promise<void> => {
    await vadStarting.current;
    if (!vadActive.current || vadPausedRef.current || vadStopping.current) return;
    vadPausedRef.current = true;
    if (mounted.current) { setVadPaused(true); setVadCapturing(false); }
    try { await MicrophoneEnergy.disableVAD(); } catch (e) { fail('vad', e); }
  }, [fail, mounted]);

  /** The source stopped: listen for the next part straight away. */
  const resumeVad = useCallback(async (): Promise<void> => {
    if (!vadActive.current || !vadPausedRef.current || vadStopping.current) return;
    vadPausedRef.current = false;
    if (mounted.current) setVadPaused(false);
    session.current?.seam();
    try {
      await MicrophoneEnergy.configureVAD(await vadConfig());
      claimVad(self);
      await MicrophoneEnergy.enableVAD();
    } catch (e) { fail('vad', e); }
  }, [fail, mounted, self, vadConfig]);

  const toggleVad = useCallback((): Promise<void> => {
    if (vadActive.current || vadStarting.current) return stopVad();
    if (takeStarting.current || takeStopping.current || takeActive.current ||
        vadStopping.current || !mounted.current) return Promise.resolve();
    if (readOnly) { said(t('globalViewer.readOnly')); return Promise.resolve(); }
    stopAudioPlayback();
    clearProblem();
    work(1);
    // The session carries on where it stopped; a new one starts with the first tap.
    if (session.current) session.current.seam();
    else {
      session.current = new RecordingSession(1, () => { if (mounted.current) setPartsSeen((n) => n + 1); }, silenceRef.current);
      setShownSession(session.current);
    }
    const start = (async () => {
      let stage: RecorderStage = 'start';
      try {
        const permission = await askForMicrophone();
        if (!mounted.current) return;
        if (!permission.granted) throw new MicrophoneRefused();
        stage = 'configure';
        await MicrophoneEnergy.configureVAD(await vadConfig());
        stage = 'start';
        await setSessionAudioMode({ allowsRecording: true, playsInSilentMode: true });
        if (!mounted.current) {
          // Left while the mode was set: back to playing only, as manualDown's finally does.
          await setSessionAudioMode({ allowsRecording: false, playsInSilentMode: true }).catch((err: unknown) => fail('stop', err));
          return;
        }
        await MicrophoneEnergy.startEnergyDetection();
        claimVad(self);
        stage = 'vad';
        await MicrophoneEnergy.enableVAD();
        vadActive.current = true;
        vadPausedRef.current = false;
        // Playback during the session leaves the microphone's mode alone (audioSession.ts).
        holdMicrophone(true);
        if (mounted.current) { setVadOn(true); setVadPaused(false); }
      } catch (e) {
        fail(stage, e, 'startFail');
        await MicrophoneEnergy.stopEnergyDetection().catch((err: unknown) => fail('stop', err));
        await setSessionAudioMode({ allowsRecording: false, playsInSilentMode: true }).catch((err: unknown) => fail('stop', err));
        // A session that never heard a part is nothing to leave.
        if (session.current && session.current.snapshot().parts.length === 0) closeSession();
      } finally { vadStarting.current = null; work(-1); }
    })();
    vadStarting.current = start;
    return start;
  }, [clearProblem, closeSession, fail, mounted, readOnly, said, self, stopVad, takeActive, takeStarting, takeStopping, vadConfig, work]);

  const { notePart, chunkDone, dropSilence, addPart, dropPart, endSession, discardSession } = useSessionParts({ session, closed: closeSession, stopVad, delivery });

  // The switch as this phone left it: read once, before record is likely tapped.
  useEffect(() => {
    void loadSilenceParts().then((on) => {
      if (!mounted.current || session.current || silenceRef.current === on) return;
      silenceRef.current = on;
      setSilenceShown(on);
    });
  }, [mounted]);

  useEffect(() => {
    mounted.current = true;
    // The speech model (decision 135) loads while the screen is looked at, not when record is tapped.
    MicrophoneEnergy.prepareSpeech().catch((e: unknown) => noteExpected('recorder: speech model', e));
    const stopAll = () => { void manualUp(); void stopVad(); };
    const subscriptions = [
      // The module's own report, from its threads (a part's file that could not be written).
      // Every recorder hears it; only the one whose session it is says, counts and reports it
      // (a browser's hold-to-record take claims no session: the recorder recording it then).
      MicrophoneEnergy.addListener('onError', (e) => {
        if (vadOwner !== self && !(vadOwner === null && takeActive.current)) return;
        const problem = new Error(e.message);
        fail('native', problem, 'native');
        // The file takes no more sound (a full phone): stop, so nobody goes on speaking for nothing. What it holds is kept.
        if (soundLost(recorderFaultCode(problem))) stopAll();
      }),
      MicrophoneEnergy.addListener('onSegmentStart', (e) => {
        if (vadOwner !== self) return;
        setVadCapturing(true);
        if (takeSegment.current) return;
        lastEnded.current = null;
        keepRoom(true);
        session.current?.partStart(e.headMs);
      }),
      MicrophoneEnergy.addListener('onEnergyResult', (e) => {
        level.current = e.energy;
        if (vadOwner !== self || takeSegment.current) return;
        session.current?.frame(e.energy, e.quiet, e.timestamp);
        if (roomKept.current && !keepRoomNow(silenceRef.current, lastEnded.current === null ? null : Date.now() - lastEnded.current)) keepRoom(false);
      }),
      MicrophoneEnergy.addListener('onSegmentComplete', (e) => {
        if (e.heard) keepHeardLevels(e.heard);
        // A hold-to-record take is delivered by manualUp, not here.
        if (vadOwner !== self || takeSegment.current) return;
        setVadCapturing(false);
        lastEnded.current = Date.now();
        const s = session.current;
        // A session's part is a box in its chunk until the session is left (endSession).
        if (e.chunk && e.fromMs !== undefined && e.toMs !== undefined) {
          s?.partEnd({ id: Crypto.randomUUID(), chunk: e.chunk, fromMs: e.fromMs, toMs: e.toMs });
          if (s) notePart(s.snapshot().parts.length - 1);
          return;
        }
        s?.partEnd(null);
        // An empty uri was a tap or a bump, not speech (splitter.ts): nothing said is lost, so nothing is said; it is still counted.
        if (!e.uri && vadActive.current && mounted.current) count('tooShort');
      }),
      MicrophoneEnergy.addListener('onChunkComplete', (e) => { if (vadOwner === self) chunkDone(e.chunk, e.uri, e.duration); })
    ];
    // A phone stops recording when the app leaves the screen. A browser tab
    // keeps the microphone while another tab is in front, so the web stops
    // only when the page itself goes. The microphone permission prompt is
    // not leaving the screen.
    const appState = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && !WEB && !microphonePromptOpen()) {
        // Once per recording cut short (iOS passes `inactive` on its way to `background`).
        if ((takeActive.current && !takeStopping.current) || (vadActive.current && !vadStopping.current)) count('interrupted');
        stopAll();
      }
    });
    if (WEB) window.addEventListener('pagehide', stopAll);
    return () => {
      mounted.current = false;
      appState.remove();
      if (WEB) window.removeEventListener('pagehide', stopAll);
      // Keep native listeners through the final part and chunk emitted by stop; leaving the screen leaves the session.
      void Promise.all([manualUp(), endSession()]).finally(() => {
        subscriptions.forEach((subscription) => subscription.remove());
      });
    };
  }, [chunkDone, count, deliver, endSession, fail, keepRoom, manualUp, mounted, notePart, self, stopVad, takeActive, takeSegment, takeStopping]);

  useMicrophoneUpkeep({ listening: manualOn || vadOn, sessionOpen, delivery });

  const snap = shownSession?.snapshot();
  return {
    vadOn, vadPaused, vadCapturing, manualOn, error, micRefused,
    busy, failureCount, retryFailed, takeWaiting, letGo,
    toggleVad, stopVad, pauseVad, resumeVad, manualDown, manualUp,
    /** A session is open: recording, or stopped with its parts still boxes to hear, move or drop. */
    sessionOpen,
    session: shownSession,
    /** The number the next part of the session takes, and how many it keeps so far. */
    sessionNext: snap ? liveNext(snap, vadOn && !vadPaused) : null,
    sessionKept: snap ? liveKeptCount(snap) : 0,
    endSession, discardSession, dropPart, notePart, dropSilence, addPart,
    /** The silence switch, as the phone keeps it, and the way to flip it. */
    silence, setSilence
  };
}
