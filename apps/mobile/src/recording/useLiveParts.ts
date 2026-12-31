// The recording session's waveform's two hooks (LiveParts.tsx draws it): the
// fingers on it, which pinch it nearer or farther and, once stopped, take an
// edge, a box, its × or a + (useLiveGestures), and the player of one stopped
// box (useBoxPlayer).
import { useEffect, useInsertionEffect, useRef, useState } from 'react';
import { Platform, type GestureResponderEvent } from 'react-native';
import { registerPlayback, setSessionAudioMode, stopAudioPlayback } from '../audio/audioSession';
import { cutWav, deleteRecorderFile } from '../audio/wavCut';
import { playable, READY_MS } from '../audio/levelStore';
import { createRecordingPlayer, unlockRecordingPlayer, type RecordingPlayer } from '../audio/recordingPlayer';
import { PlaybackError, playerErrorCode } from '../audio/playerErrorModel';
import { noteRefused } from '../audio/audioTally';
import { noteExpected } from '../diagnostics/report';
import { recorderFaultCode } from '../diagnostics/recorderFaultModel';
import { boxKey, clampFrames, hitTest, liveClip, type AddSpot, type Hit, type LiveBox, type LiveGap, type LiveState } from './livePartsModel';
import type { RecordingSession } from './recordingSession';
import { usePanResponder } from '../ui/usePanResponder';

/** A finger that moves this far is sliding, not tapping. */
const SLOP = 6;

type Now = { current: {
  s: LiveState; session: RecordingSession | null; editing: boolean; frames: number; end: number; bw: number; size: { w: number; h: number };
  boxes: LiveBox[]; adds: AddSpot[]; silenceXs: LiveBox[]; player: ReturnType<typeof useBoxPlayer>; hint: { show: boolean; done: () => void };
  props: { onDrop?: (index: number) => void; onMoved?: (index: number) => void; onDropSilence?: (after: number) => void; onAdd?: (gap: LiveGap) => void };
} };

/**
 * Two fingers pinch nearer or farther, keeping what is under them in place.
 * Stopped, one finger takes an edge, a box (a tap plays it), its × (a tap
 * drops it), a + (a tap adds a box), or slides the window back and forth
 * over the session.
 */
export function useLiveGestures(now: Now, setFrames: (n: number) => void, setLooked: (f: number) => void) {
  const drag = useRef<{ hit: Hit; x0: number; moved: number; end0: number; edge0: number } | null>(null);
  const pinch = useRef<{ d: number; frames: number; mid: number; first: number } | null>(null);
  const spread = (e: GestureResponderEvent) => {
    const [a, b] = e.nativeEvent.touches;
    return a && b ? { d: Math.max(10, Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY)), mid: (a.locationX + b.locationX) / 2 } : null;
  };
  const startPinch = (e: GestureResponderEvent) => {
    const sp = spread(e);
    const n = now.current;
    drag.current = null;
    pinch.current = sp ? { d: sp.d, frames: n.frames, mid: sp.mid, first: n.end - n.frames } : null;
  };
  return usePanResponder(() => ({
    onStartShouldSetPanResponder: (e) => e.nativeEvent.touches.length === 2 || now.current.editing,
    onMoveShouldSetPanResponder: (e) => e.nativeEvent.touches.length === 2 || now.current.editing,
    onPanResponderGrant: (e) => {
      if (now.current.hint.show) now.current.hint.done();
      if (e.nativeEvent.touches.length >= 2) { startPinch(e); return; }
      pinch.current = null;
      const n = now.current;
      if (!n.editing) { drag.current = null; return; }
      const hit = hitTest(e.nativeEvent.locationX, e.nativeEvent.locationY, n.boxes, n.bw, n.size, n.s, n.silenceXs, n.adds);
      const p = 'index' in hit ? n.s.parts[hit.index] : undefined;
      drag.current = { hit, x0: e.nativeEvent.pageX, moved: 0, end0: n.end, edge0: hit.kind === 'edge' && p ? (hit.edge === 'from' ? p.from : p.to ?? p.from) : 0 };
    },
    onPanResponderMove: (e) => {
      const n = now.current;
      if (e.nativeEvent.touches.length >= 2) {
        if (!pinch.current) { startPinch(e); return; }
        const sp = spread(e);
        if (!sp) return;
        const frames = clampFrames(pinch.current.frames * pinch.current.d / sp.d);
        setFrames(frames);
        if (n.editing && n.size.w) {
          const anchor = pinch.current.first + (pinch.current.mid / n.size.w) * pinch.current.frames;
          setLooked(Math.round(anchor - (pinch.current.mid / n.size.w) * frames + frames));
        }
        return;
      }
      const d = drag.current;
      if (!d || !n.editing || !n.bw) return;
      const dx = e.nativeEvent.pageX - d.x0;
      d.moved = Math.max(d.moved, Math.abs(dx));
      if (d.hit.kind === 'edge') n.session?.edge(d.hit.index, d.hit.edge, d.edge0 + dx / n.bw);
      else if ((d.hit.kind === 'pan' || d.hit.kind === 'box') && d.moved > SLOP) {
        d.hit = { kind: 'pan' };
        setLooked(Math.round(d.end0 - dx / n.bw));
      }
    },
    onPanResponderRelease: () => {
      const d = drag.current;
      drag.current = null;
      pinch.current = null;
      const n = now.current;
      if (!d || !n.editing) return;
      if (d.hit.kind === 'drop' && d.moved < 8) {
        n.player.stop();
        if (d.hit.silence) n.props.onDropSilence?.(d.hit.index);
        else n.props.onDrop?.(d.hit.index);
      } else if (d.hit.kind === 'add' && d.moved < 8) n.props.onAdd?.(d.hit.gap);
      else if (d.hit.kind === 'box' && d.moved <= SLOP) n.player.play(n.s, d.hit);
      else if (d.hit.kind === 'edge') n.props.onMoved?.(d.hit.index);
    },
    onPanResponderTerminate: () => { drag.current = null; pinch.current = null; },
    onPanResponderTerminationRequest: () => false
  }));
}

/**
 * Plays one stopped box: the part (or silence) cut from its chunk where the
 * box is now, so what is heard is what leaving would keep. One at a time,
 * like every other player (audioSession.ts); the cut copy goes when it stops.
 * `at` is where it is playing: the box, the frame it starts on, and how far in.
 */
export function useBoxPlayer(editing: boolean) {
  const [at, setAt] = useState<{ key: string; from: number; ms: number } | null>(null);
  const current = useRef<{ player: RecordingPlayer; uri: string } | null>(null);
  const run = useRef(0);
  const stop = () => {
    run.current++;
    const c = current.current;
    current.current = null;
    if (c) {
      c.player.remove();
      try { deleteRecorderFile(c.uri); } catch (e) { noteExpected('live parts: delete heard copy', e); }
    }
    setAt(null);
  };
  const stopRef = useRef(stop);
  useInsertionEffect(() => { stopRef.current = stop; });
  useEffect(() => registerPlayback(() => stopRef.current()), []);
  useEffect(() => { if (!editing) stopRef.current(); }, [editing]);
  useEffect(() => () => stopRef.current(), []);
  const play = (s: LiveState, box: Pick<LiveBox, 'index' | 'silence'>) => {
    const clip = liveClip(s, box);
    if (!clip) return;
    const key = boxKey(box);
    const was = at?.key;
    stopAudioPlayback();
    if (was === key) return; // a second tap stops it
    unlockRecordingPlayer();
    const mine = ++run.current;
    // A phone's chunk is its file; the web's is a blob once written.
    const from = clip.uri ?? (Platform.OS === 'web' ? null : clip.chunk);
    if (!from) return;
    void (async () => {
      let uri: string | null = null;
      try {
        uri = await cutWav(from, clip.fromMs, clip.toMs);
        if (run.current !== mine) { deleteRecorderFile(uri); return; }
        // At even loudness, as the part will play once kept (levelStore.ts, decision 182).
        const heard = await playable(null, uri, READY_MS);
        if (run.current !== mine) { deleteRecorderFile(uri); return; }
        await setSessionAudioMode({ allowsRecording: false, playsInSilentMode: true });
        // A stop, another tap or leaving while the mode was set: nothing may start after it.
        if (run.current !== mine) { deleteRecorderFile(uri); return; }
        const player = createRecordingPlayer(heard, { updateInterval: 50 });
        current.current = { player, uri };
        player.addListener('playbackStatusUpdate', (status) => {
          if (current.current?.player !== player) return;
          // The web's player may stop at the end without saying it just finished.
          const atEnd = status.duration > 0 && status.currentTime >= status.duration - 0.03 && !status.playing;
          if (status.error) { const code = playerErrorCode(status); noteExpected('live parts: box load', new PlaybackError(code), code); }
          else if (status.refused) noteRefused('live parts: box refused'); // i18n-ignore: log label
          if (status.didJustFinish || status.error || status.refused || atEnd) { stopRef.current(); return; }
          setAt({ key, from: clip.from, ms: status.currentTime * 1000 });
        });
        setAt({ key, from: clip.from, ms: 0 });
        player.play();
      } catch (e) {
        noteExpected('live parts: play a box', e, recorderFaultCode(e));
        // The mode or the player failed before a player held the cut copy: stop would not delete it.
        if (uri && current.current?.uri !== uri) {
          try { deleteRecorderFile(uri); } catch (d) { noteExpected('live parts: delete heard copy', d); }
        }
        if (run.current === mine) stopRef.current();
      }
    })();
  };
  return { at, play, stop };
}
