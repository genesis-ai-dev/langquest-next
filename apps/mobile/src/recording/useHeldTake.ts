// A take recorded while record is held (useRecorder.ts): the microphone opens,
// the take runs on through the last word (LAN-82), and the file is kept.
import { RECORDING_BITRATE } from '@langquest-next/core';
import { RecordingPresets, useAudioRecorder } from 'expo-audio';
import { setSessionAudioMode, stopAudioPlayback } from '../audio/audioSession';
import * as Crypto from 'expo-crypto';
import { useCallback, useRef, useState, type RefObject } from 'react';
import { Platform } from 'react-native';
import MicrophoneEnergy from '../../modules/microphone-energy';
import { preferredRecordingType } from '../audio/audioFormat';
import { t } from '../i18n';
import { useReadOnly } from '../session/useReadOnly';
import { cachedHeardLevels } from '../mic/heardLevels';
import { storableRecording } from '../web/webAudio';
import { claimVad, MicrophoneRefused } from './recorderState';
import { deleteQuietly } from './deleteQuietly';
import type { RecorderFailure, RecorderStage } from '../diagnostics/recorderFaultModel';
import { askForMicrophone } from './askForMicrophone';
import type { useTakeDelivery } from './useTakeDelivery';

const WEB = Platform.OS === 'web';
/** A browser records MP4 when it can (audioFormat.ts); otherwise the take is converted to WAV when it stops. */
const WEB_TYPE = WEB && typeof MediaRecorder !== 'undefined' ? preferredRecordingType((t) => MediaRecorder.isTypeSupported(t)) : undefined;

/**
 * Hold-to-record takes on a browser still go through expo-audio's
 * MediaRecorder (small MP4 where it can). A phone records them with the
 * microphone module, like voice-detected parts (decisions.md 106), so a phone
 * never has two recorders open and a take starts as soon as the microphone
 * does. The choice is fixed when the app loads, so the hook order never changes.
 */
function useBrowserTakeRecorder() {
  return useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY, directory: 'document',
    ...(WEB_TYPE ? { web: { mimeType: WEB_TYPE, bitsPerSecond: RECORDING_BITRATE } } : {})
  });
}
const useTakeRecorder: () => ReturnType<typeof useAudioRecorder> | null = WEB ? useBrowserTakeRecorder : () => null;

/** A hold-to-record take starts with whatever the microphone heard since it opened, up to this. */
const TAKE_HEAD_START_MS = 500;
/** A hold-to-record take shorter than this was a tap, not speech: it is deleted unsaid. */
const SHORTEST_TAKE_MS = 200;
/**
 * Stop is tapped as the last word is said: the take runs on until the voice
 * falls back to the room, up to this long (LAN-82).
 */
const TAKE_TAIL_MAX_MS = 600;

/** `level` is the voice's last level heard, `vadBusy` whether a hands-free session has the microphone, `self` the recorder it belongs to. */
export function useHeldTake(r: { self: symbol; level: RefObject<number>; vadBusy: () => boolean; delivery: ReturnType<typeof useTakeDelivery> }) {
  const { self, level, vadBusy, delivery: { mounted, fail, count, work, deliver, said, clearProblem } } = r;
  const recorder = useTakeRecorder();
  const readOnly = useReadOnly();
  const [manualOn, setManualOn] = useState(false);
  const wanted = useRef(false);
  const active = useRef(false);
  const startedAt = useRef(0);
  const starting = useRef<Promise<void> | null>(null);
  const stopping = useRef<Promise<void> | null>(null);
  /** A phone's hold-to-record take is open in the microphone module: its file is not a voice-detected part. */
  const manualSegment = useRef(false);

  /**
   * After stop is tapped: wait while the voice is still above the room, up to
   * TAKE_TAIL_MAX_MS, so a word said as the finger lands is kept whole.
   */
  const tail = useCallback(async () => {
    const heard = cachedHeardLevels();
    const quiet = 10 ** (((heard?.room ?? -50) + 6) / 20);
    const until = Date.now() + TAKE_TAIL_MAX_MS;
    while (Date.now() < until && level.current > quiet) await new Promise((r) => setTimeout(r, 50));
  }, [level]);

  const manualDown = useCallback((): Promise<void> => {
    if (starting.current || stopping.current || active.current ||
        vadBusy() || !mounted.current) {
      return Promise.resolve();
    }
    // Nothing recorded could be kept (a Global Viewer looking in, decisions.md 158): never open the microphone.
    if (readOnly) { said(t('globalViewer.readOnly')); return Promise.resolve(); }
    wanted.current = true;
    stopAudioPlayback();
    clearProblem();
    work(1);
    const start = (async () => {
      let stage: RecorderStage = 'start';
      try {
        const permission = await askForMicrophone();
        if (!wanted.current || !mounted.current) return;
        if (!permission.granted) throw new MicrophoneRefused();
        await setSessionAudioMode({ allowsRecording: true, playsInSilentMode: true });
        if (!wanted.current || !mounted.current) return;
        await MicrophoneEnergy.startEnergyDetection();
        stage = 'segment';
        if (recorder) {
          await recorder.prepareToRecordAsync();
          if (!wanted.current || !mounted.current) return;
          recorder.record();
        } else {
          // The take is the module's own segment: it starts with the open
          // microphone, with no second recorder to prepare (decisions.md 106).
          if (!wanted.current || !mounted.current) return;
          manualSegment.current = true;
          // Its file is this recorder's: no other recorder may take it for a part.
          claimVad(self);
          await MicrophoneEnergy.startSegment({ prerollMs: TAKE_HEAD_START_MS });
        }
        active.current = true;
        startedAt.current = Date.now();
        setManualOn(true);
      } catch (e) { wanted.current = false; fail(stage, e, 'startFail'); }
      finally {
        if (!active.current) {
          await MicrophoneEnergy.stopEnergyDetection().catch((e: unknown) => fail('stop', e));
          manualSegment.current = false;
          await setSessionAudioMode({ allowsRecording: false, playsInSilentMode: true }).catch((e: unknown) => fail('stop', e));
        }
        starting.current = null;
        work(-1);
      }
    })();
    starting.current = start;
    return start;
  }, [clearProblem, fail, mounted, readOnly, recorder, said, self, vadBusy, work]);

  const manualUp = useCallback((): Promise<void> => {
    wanted.current = false;
    if (stopping.current) return stopping.current;
    const stop = (async () => {
      await starting.current;
      if (!active.current) return;
      work(1);
      let stage: RecorderStage = 'segment';
      let failed: RecorderFailure = 'stopFail';
      try {
        // The button shows stopped at once; the file runs on through the last word.
        if (mounted.current) setManualOn(false);
        await tail();
        const durationMs = Date.now() - startedAt.current;
        let uri: string | null;
        if (recorder) {
          await recorder.stop();
          uri = recorder.uri;
        } else {
          uri = await MicrophoneEnergy.stopSegment();
        }
        active.current = false;
        if (mounted.current) setManualOn(false);
        // Stopping waits for the module's last file to be complete on disk.
        await MicrophoneEnergy.stopEnergyDetection().catch((e: unknown) => fail('stop', e, 'stopFail'));
        manualSegment.current = false;
        await setSessionAudioMode({ allowsRecording: false, playsInSilentMode: true }).catch((e: unknown) => fail('stop', e));
        if (uri && durationMs >= SHORTEST_TAKE_MS) {
          stage = 'save';
          failed = 'saveFail';
          // A phone's take is the module's WAV, kept as AAC by deliver; a browser
          // records what it can, made playable everywhere first.
          const stored = WEB ? await storableRecording(uri) : { uri, format: 'wav' as const };
          await deliver({ id: Crypto.randomUUID(), ...stored, durationMs });
        } else if (uri) {
          count('tooShort');
          if (!WEB) deleteQuietly(uri);
        }
      } catch (e) { fail(stage, e, failed); }
      finally { work(-1); }
    })();
    stopping.current = stop;
    void stop.finally(() => { stopping.current = null; });
    return stop;
  }, [count, deliver, fail, mounted, recorder, tail, work]);

  return {
    manualOn, manualDown, manualUp,
    /** The take as it stands, for the session it shares the microphone with. */
    takeActive: active, takeStarting: starting, takeStopping: stopping, takeSegment: manualSegment
  };
}
