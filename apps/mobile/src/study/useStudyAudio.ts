// Playing a study's audio (study/ui.tsx), on the app's playback core
// (audio/useClip.ts `usePlayback`). Plays of a file, their failures and
// their waits for sound go on the `audio` tally (audioTally.ts,
// playWait.ts); the stand-in clock is not a play.
import { createAudioPlayer } from 'expo-audio';
import { useEffect, useInsertionEffect, useRef, useState, useSyncExternalStore } from 'react';
import { stopAudioPlayback } from '../audio/audioSession';
import type { AudioLanguage } from '../audio/audioTally';
import { PlaybackError, playerErrorCode } from '../audio/playerErrorModel';
import { PlayWait } from '../audio/playWait';
import { usePlayback } from '../audio/useClip';
import { onStudyFiles, studyRevision, studyUri } from './studyFiles';
import { studySourceNow, type StudySource } from './studyFilesModel';
import { noteExpected } from '../diagnostics/report';

export interface StudyAudio {
  playing: boolean;
  time: number;
  duration: number;
  /** No address to play from: a clock at reading pace stands in. */
  simulated: boolean;
  /** There was a file and it could not load: stopped, and the next Play tries again. */
  failed: boolean;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seek: (seconds: number) => void;
}

/**
 * Plays a real file when there is one (FIA's step and glossary audio), and a
 * simulated clock when there is no address at all. A file that cannot load
 * (offline) stops the player and says so: a clock counting over silence
 * would say it plays (UI audit, finding 36). The file is only fetched on the
 * first Play, to spare field data.
 */
export function useStudyAudio(address: string | undefined, estimate: number, language?: AudioLanguage | null): StudyAudio {
  // Told when a study file arrives, so an open guide takes up the phone's copy without being reopened.
  useSyncExternalStore(onStudyFiles, studyRevision, studyRevision);
  const pb = usePlayback({ language });
  const { playing } = pb;
  // The phone's copy when the passage is kept offline (studyFiles.ts), else the web; not switched while it plays.
  const [src, setSrc] = useState<StudySource>(() => ({ address, url: studyUri(address) }));
  const now0 = studySourceNow(src, address, studyUri(address), playing);
  if (now0 !== src) setSrc(now0);
  const url = now0.url;
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(estimate);
  const [failed, setFailed] = useState(false);
  const simulated = !url;
  const now = useRef({ time: 0, duration: estimate });
  useInsertionEffect(() => { now.current = { time, duration }; });
  // Where the simulated clock started from, so a seek while playing moves it.
  const base = useRef({ at: 0, from: 0 });

  useEffect(() => {
    setFailed(false);
    pb.reset();
    setTime(0);
    setDuration(estimate);
    return pb.release;
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps -- a new source starts over; the estimate only matters until the file says its length, and reset and release read only refs

  useEffect(() => {
    if (!playing || !simulated) return;
    const tick = setInterval(() => {
      const end = now.current.duration;
      const at = Math.min(base.current.from + (Date.now() - base.current.at) / 1000, end);
      setTime(at);
      if (at >= end) pb.stopped();
    }, 250);
    return () => clearInterval(tick);
  }, [playing, simulated]); // eslint-disable-line react-hooks/exhaustive-deps -- stopped reads only refs

  /** The file could not load or play: stopped at `from`, and the next Play tries again. */
  const fallBack = (from = now.current.time) => {
    pb.drop();
    pb.stopped();
    setTime(from);
    setFailed(true);
  };

  async function play() {
    if (simulated) {
      stopAudioPlayback();
      const from = now.current.time >= now.current.duration ? 0 : now.current.time;
      base.current = { at: Date.now(), from };
      setTime(from);
      pb.setPlaying(true);
      return;
    }
    setFailed(false);
    // Where it plays from, for the notes: an address on the web (FIA's, which may refuse a superseded file), or a copy on this device.
    const from = /^https?:/i.test(url ?? '') ? 'web' : 'kept';
    const waiting = new PlayWait();
    // A web address streams: its link is already known, so it adds no link time.
    if (from === 'web') void waiting.link(Promise.resolve());
    const run = pb.start({ wait: waiting });
    try {
      if (!(await pb.ready(run))) return;
      let p = pb.player.current;
      if (!p) {
        const created = createAudioPlayer({ uri: url! }, { updateInterval: 250 });
        p = created;
        pb.player.current = created;
        created.addListener('playbackStatusUpdate', (st) => {
          if (pb.player.current !== created) return;
          if (st.error) {
            pb.count('playFail');
            noteExpected('study audio: load', new PlaybackError(playerErrorCode(st)), from);
            fallBack();
            return;
          }
          if (st.playing) pb.heard();
          if (st.duration > 0) setDuration(st.duration);
          if (st.isLoaded) setTime(st.currentTime);
          if (st.didJustFinish) pb.stopped();
        });
        if (now.current.time > 0) await created.seekTo(now.current.time);
      } else if (p.duration > 0 && p.currentTime >= p.duration - 0.1) {
        await p.seekTo(0);
      }
      if (pb.current(run)) pb.play(p);
    } catch (e) {
      // Offline or a bad file: expected in the field, and the bar says so.
      noteExpected('study audio: play', e, from);
      // A pause, a newer tap or another source meanwhile: the player is theirs now, and so is the bar.
      if (!pb.current(run)) return;
      pb.count('playFail');
      fallBack();
    }
  }
  function seek(seconds: number) {
    const v = Math.max(0, Math.min(seconds, now.current.duration));
    setTime(v);
    base.current = { at: Date.now(), from: v };
    if (pb.player.current && !simulated) {
      pb.player.current.seekTo(v).catch((e: unknown) => {
        // The player lost its place: keep the bar where it was moved to, on the stand-in clock.
        noteExpected('study audio: seek', e);
        fallBack(v);
      });
    }
  }
  return { playing, time, duration, simulated, failed, play: () => void play(), pause: pb.halt, toggle: () => (playing ? pb.halt() : void play()), seek };
}
