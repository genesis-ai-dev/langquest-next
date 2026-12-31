// The parts of an open recording session (LAN-82, useRecorder.ts): boxes on
// the waveform to add, drop or keep, journaled as they are said, then cut from
// their chunks and saved when the session is left, or thrown away with it.
import * as Crypto from 'expo-crypto';
import { useCallback, useRef, type RefObject } from 'react';
import { Platform } from 'react-native';
import { getRecordingJournal, heldTakes, liveParts } from './recordingJournal';
import type { RecordingSession } from './recordingSession';
import { liveKept, type LiveGap } from './livePartsModel';
import { cutWav, deleteRecorderFile } from '../audio/wavCut';
import { deleteQuietly } from './deleteQuietly';
import { barsFromLevels } from '../audio/barsModel';
import { noteExpected } from '../diagnostics/report';
import { recorderFaultCode } from '../diagnostics/recorderFaultModel';
import type { useTakeDelivery, PendingFile } from './useTakeDelivery';

const WEB = Platform.OS === 'web';

/** `closed` says the session is over; `stopVad` ends the listening first. */
export function useSessionParts(r: {
  session: RefObject<RecordingSession | null>; closed: () => void; stopVad: () => Promise<void>; delivery: ReturnType<typeof useTakeDelivery>;
}) {
  const { session, closed, stopVad, delivery: { queue, targetRef, placeRef, fail, work, deliver } } = r;
  const ending = useRef<Promise<void> | null>(null);

  /** A part's box as it stands, written down so a crash before the session is left loses nothing said (phones, a passage's or a back translation's parts). */
  const notePart = useCallback((index: number) => {
    const p = session.current?.snapshot().parts[index];
    const target = targetRef.current;
    const place = placeRef.current;
    if (WEB || !(target || place) || !p?.id || !p.chunk || p.fromMs === undefined || p.toMs === undefined) return;
    liveParts.add(p.id);
    getRecordingJournal().put({ id: p.id, uri: p.chunk, format: 'wav', durationMs: Math.round(p.toMs - p.fromMs), stage: 'recorded', ...(target ? { target } : { place }), range: { fromMs: p.fromMs, toMs: p.toMs } })
      .catch((e: unknown) => noteExpected('recorder: journal part', e, recorderFaultCode(e)));
  }, [placeRef, session, targetRef]);

  /** The × on a silence's box (LAN-199): it goes alone. A silence has no journal entry. */
  const dropSilence = useCallback((after: number) => { session.current?.dropSilence(after); }, [session]);

  /** A + in room no box covers (LAN-199): a box over it, journalled like a part said. */
  const addPart = useCallback((gap: LiveGap) => {
    const s = session.current;
    if (!s) return;
    const before = s.snapshot().parts.length;
    s.add(gap, Crypto.randomUUID());
    if (s.snapshot().parts.length > before) notePart(before);
  }, [notePart, session]);

  /** A part no longer kept leaves the journal. */
  const forget = useCallback((id: string | undefined) => {
    if (id) { liveParts.delete(id); getRecordingJournal().remove(id).catch((e: unknown) => noteExpected('recorder: journal drop', e)); }
  }, []);

  /** The × on a part's box: it goes, its place and number stay for what is said next. */
  const dropPart = useCallback((index: number) => {
    const s = session.current;
    const id = s?.snapshot().parts[index]?.id;
    s?.drop(index);
    forget(id);
  }, [forget, session]);

  /** A chunk's file is written. Where the phone filled before its end, the journal follows the parts it cut short or lost (liveChunkDone). */
  const chunkDone = useCallback((chunk: string, uri: string, ms: number) => {
    const s = session.current;
    if (!s) return;
    const before = s.snapshot().parts;
    s.chunkDone(chunk, uri, ms);
    s.snapshot().parts.forEach((p, index) => {
      if (p === before[index]) return;
      if (p.dropped) forget(p.id); else notePart(index);
    });
  }, [forget, notePart, session]);

  /**
   * Leave the session: recording stops, and each part not dropped is cut
   * from its chunk where its box is and saved, in order (Caleb, 2026-10-16:
   * the boxes as they stand when the session is left are the parts). The
   * chunks go once every part is cut; a part that cannot be cut stays in the
   * journal with its chunk, for the next launch.
   */
  const endSession = useCallback((): Promise<void> => {
    if (ending.current) return ending.current;
    const place = placeRef.current;
    const run = (async () => {
      await stopVad();
      const s = session.current;
      if (!s) return;
      closed();
      work(1);
      try {
        const state = s.snapshot();
        const journal = getRecordingJournal();
        const cut: PendingFile[] = [];
        let failed = false;
        for (const k of liveKept(state)) {
          const id = k.id ?? Crypto.randomUUID();
          // A phone's chunk is its file; the web's is a blob once written.
          const from = k.uri ?? (WEB ? null : k.chunk);
          try {
            if (!from) throw new Error('the part\'s chunk was never written');
            const uri = await cutWav(from, k.fromMs, k.toMs);
            const durationMs = k.toMs - k.fromMs;
            const target = targetRef.current;
            if (!WEB && (target || place)) {
              try { await journal.put({ id, uri, format: 'wav', durationMs: Math.round(durationMs), stage: 'recorded', ...(target ? { target } : { place }) }); }
              // The journal still has it in its chunk: nothing would find this copy again, and a full phone needs its room.
              catch (e) { deleteQuietly(uri); throw e; }
            }
            if (place) heldTakes.add(id);
            liveParts.delete(id);
            // A silence's bars are read from its file (deliver), as its room's own level: the meter's loudest samples would stand it a fifth of the way up.
            cut.push({ id, uri, format: 'wav', durationMs, bars: k.silence ? null : barsFromLevels(k.levels), ...(place ? { place } : {}) });
          } catch (e) {
            failed = true;
            liveParts.delete(id);
            fail('save', e, 'saveFail');
          }
        }
        if (!failed) {
          for (const [chunk, c] of Object.entries(state.chunks)) {
            const uri = c.uri ?? (WEB ? null : chunk);
            if (uri) { try { deleteRecorderFile(uri); } catch (e) { noteExpected('recorder: delete chunk', e, recorderFaultCode(e)); } }
          }
        }
        for (const file of cut) void deliver(file);
        await queue.current;
      } finally { work(-1); }
    })();
    ending.current = run;
    void run.finally(() => { ending.current = null; });
    return run;
  }, [closed, deliver, fail, placeRef, queue, session, stopVad, targetRef, work]);

  /**
   * Throw the session away (the red view's ✕, after asking): recording
   * stops, and nothing said in it is saved. Its chunks and journal entries go.
   */
  const discardSession = useCallback(async (): Promise<void> => {
    await stopVad();
    const s = session.current;
    if (!s) return;
    closed();
    const state = s.snapshot();
    const journal = getRecordingJournal();
    for (const p of state.parts) {
      if (!p.id) continue;
      liveParts.delete(p.id);
      await journal.remove(p.id).catch((e: unknown) => noteExpected('recorder: journal discard', e));
    }
    for (const [chunk, c] of Object.entries(state.chunks)) {
      const uri = c.uri ?? (WEB ? null : chunk);
      if (uri) { try { deleteRecorderFile(uri); } catch (e) { noteExpected('recorder: delete chunk', e, recorderFaultCode(e)); } }
    }
  }, [closed, session, stopVad]);

  return { notePart, chunkDone, dropSilence, addPart, dropPart, endSession, discardSession };
}
