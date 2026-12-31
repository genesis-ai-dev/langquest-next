// What happens to a recording once the microphone has written it: encoded,
// kept in this phone's store, journaled at every stage (recordingJournalModel.ts)
// and handed to the screen, one at a time and in order. What fails is said,
// counted and kept to try again. useRecorder.ts is the microphone's side.
import type { BlobRef } from '@langquest-next/core';
import { getBlobStore, type RecordingFile } from '../sync/blobs';
import { useCallback, useEffect, useInsertionEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import MicrophoneEnergy from '../../modules/microphone-energy';
import { getRecordingJournal, heldTakes } from './recordingJournal';
import { barsOfFile } from '../audio/barsOfFile';
import { rememberBars } from '../audio/barsStore';
import { loudnessOfFile } from '../audio/loudnessOfFile';
import { rememberSound } from '../audio/loudnessStore';
import { noteExpected } from '../diagnostics/report';
import type { JournalPlace, JournalTarget } from './recordingJournalModel';
import { recorderProblem } from './recorderState';
import { deleteQuietly } from './deleteQuietly';
import { recorderFaultCode, type RecorderFailure, type RecorderStage } from '../diagnostics/recorderFaultModel';
import { countAudio, type AudioLanguage } from '../audio/audioTally';

const WEB = Platform.OS === 'web';

export interface RecordedCard {
  /** Stable id chosen before any save step; the handler's recordingId is this id named for whoever is signed in. */
  id: string;
  ref: RecordingFile;
  durationMs: number;
  size: number;
  /** The draft it was made for, as that was when it was said. */
  place?: JournalPlace;
}
/** Keeps a recording. `false`: the screen has it, and the phone could not write it down: the journal goes on holding it, for the next launch. */
export type RecorderCardHandler = (card: RecordedCard) => void | false | Promise<void | false>;
export interface PendingFile {
  id: string;
  uri: string;
  format: BlobRef['format'];
  durationMs: number;
  /** Its bars, when the session's levels gave them (barsFromLevels); otherwise they are read from the WAV. */
  bars?: number[] | null;
  /** The draft it belongs to; the recorder's own when it is first delivered, so a retry keeps it. */
  place?: JournalPlace;
  card?: RecordedCard;
  /** What its first failed save said: a retry that fails again says it again, and is neither counted nor reported a second time. */
  failed?: string;
}

/** `target`, `language` and `place` as useRecorder has them. */
export function useTakeDelivery(onCard: RecorderCardHandler, target: JournalTarget | undefined, language: AudioLanguage | null | undefined, place?: JournalPlace) {
  const [error, setError] = useState('');
  /** The last failure was the microphone refused: shown with a way to turn it on (MicRefused). */
  const [micRefused, setMicRefused] = useState(false);
  const [working, setWorking] = useState(0);
  const [failureCount, setFailureCount] = useState(0);
  const mounted = useRef(true);
  const handler = useRef(onCard);
  useInsertionEffect(() => { handler.current = onCard; });
  const targetRef = useRef(target);
  useInsertionEffect(() => { targetRef.current = target; });
  const placeRef = useRef(place);
  useInsertionEffect(() => { placeRef.current = place; });
  const languageRef = useRef<AudioLanguage | null>(null);
  useInsertionEffect(() => { languageRef.current = target ? { orgId: target.orgId, languageId: target.languageId } : language ?? null; });
  const queue = useRef<Promise<void>>(Promise.resolve());
  const failures = useRef<PendingFile[]>([]);
  // What still waits when the screen goes is for the next one that opens there.
  useEffect(() => () => { for (const f of failures.current) heldTakes.delete(f.id); }, []);
  /** Say a failure, count and report it (recorderProblem); answers what it said. */
  const fail = useCallback((stage: RecorderStage, e: unknown, failed: RecorderFailure = null): string => {
    const said = recorderProblem(stage, e, failed, languageRef.current);
    if (mounted.current) { setError(said); setMicRefused(recorderFaultCode(e) === 'perm'); }
    return said;
  }, []);
  const clearProblem = useCallback(() => { setError(''); setMicRefused(false); }, []);
  const count = useCallback((counter: Parameters<typeof countAudio>[1], by = 1) => countAudio(languageRef.current, counter, by), []);
  const work = useCallback((delta: number) => {
    if (mounted.current) setWorking((n) => Math.max(0, n + delta));
  }, []);

  const deliver = useCallback((file: PendingFile) => {
    work(1);
    file.place ??= placeRef.current;
    if (file.place) heldTakes.add(file.id);
    queue.current = queue.current.then(async () => {
      const journal = getRecordingJournal();
      const entry = () => ({ id: file.id, uri: file.uri, format: file.format,
        durationMs: Math.round(file.durationMs), target: targetRef.current,
        ...(file.place ? { place: file.place } : {}) });
      try {
        if (!file.card) {
          const store = await getBlobStore();
          const previous = (await journal.all()).find((e) => e.id === file.id);
          if (previous?.hash && store.exists({ hash: previous.hash, format: file.format })) {
            file.card = { id: file.id, ref: { hash: previous.hash, format: file.format },
              size: previous.size ?? store.storedSize({ hash: previous.hash, format: file.format }),
              durationMs: entry().durationMs };
          } else {
            let wavKept = false;
            await journal.put(previous ?? { ...entry(), stage: 'recorded' });
            // Its bars for the list of parts: a session's part brings them from the levels it showed; a
            // take, or a part found again after a restart, reads them from the WAV before a phone encodes it (barsStore.ts).
            const bars = file.bars ?? (file.format === 'wav' ? await barsOfFile(file.uri, 'wav').catch(() => null) : null);
            // Its loudness and the room between its words, read from the WAV while a phone encodes it (loudnessStore.ts, decision 181).
            const measuring = file.format === 'wav' ? loudnessOfFile(file.uri, 'wav').catch(() => null) : Promise.resolve(null);
            // A phone keeps AAC, about a fifth of the WAV (decisions.md 106). The
            // journal names the AAC copy before the WAV goes, so a restart finds
            // one of them; if encoding fails, the WAV is kept as it is.
            if (!WEB && file.format === 'wav') {
              try {
                const wav = file.uri;
                file.uri = await MicrophoneEnergy.encodeAac(wav);
                file.format = 'm4a';
                await journal.put({ ...entry(), stage: 'recorded' });
                await measuring;
                deleteQuietly(wav);
              } catch (e) {
                const code = recorderFaultCode(e) === 'nospace' ? 'nospace' : 'encode';
                noteExpected('recorder: aac', e, code);
                count('encodeFail');
                wavKept = true;
              }
            }
            const { ref, size } = await store.ingest(file.uri, file.format, (ref, size) =>
              journal.put({ ...entry(), stage: 'recorded', hash: ref.hash, size }));
            if (wavKept) count('wavKept');
            if (bars) rememberBars(ref.hash, bars);
            const sound = await measuring;
            if (sound) rememberSound(ref.hash, sound);
            file.card = { id: file.id, ref, size, durationMs: entry().durationMs };
          }
        }
        await journal.put({ ...entry(), stage: 'ingested',
          hash: file.card.ref.hash, size: file.card.size });
        const kept = await handler.current(file.place ? { ...file.card, place: file.place } : file.card);
        count('takes');
        count('takeMs', file.card.durationMs);
        if (kept === false) return;
        await journal.remove(file.id);
        heldTakes.delete(file.id);
      } catch (e) {
        failures.current.push(file);
        if (!mounted.current) heldTakes.delete(file.id);
        if (mounted.current) setFailureCount(failures.current.length);
        // One take that will not save is one failure, however often Retry is tapped.
        if (file.failed) { if (mounted.current) setError(file.failed); }
        else file.failed = fail('save', e, 'saveFail');
      } finally { work(-1); }
    });
    return queue.current;
  }, [count, fail, work]);

  const retryFailed = useCallback(async () => {
    const files = failures.current.splice(0);
    setFailureCount(0);
    clearProblem();
    for (const file of files) await deliver(file);
  }, [clearProblem, deliver]);

  /** What failed here is not needed any more: another was said in its place. */
  const dropFailed = useCallback(() => {
    for (const f of failures.current.splice(0)) heldTakes.delete(f.id);
    setFailureCount(0);
  }, []);

  return {
    /** The screen is still there: set by useRecorder as it comes and goes. */
    mounted,
    /** Every delivery so far, for a stop that waits until all are kept. */
    queue, targetRef, placeRef, fail, count, work, deliver, retryFailed, dropFailed, failureCount, busy: working > 0, error, micRefused,
    /** Say something that is not a failure. */
    said: setError, clearProblem
  };
}
