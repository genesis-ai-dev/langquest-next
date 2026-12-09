// Playing a study's audio (study/ui.tsx). Plays of a file, their failures
// and their waits for sound go on the `audio` tally (audioTally.ts,
// playWait.ts); the stand-in clock is not a play.
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { registerPlayback, setSessionAudioMode, stopAudioPlayback } from '../audio/audioSession';
import { countAudio, type AudioLanguage } from '../audio/audioTally';
import { PlaybackError, playerErrorCode } from '../audio/playerErrorModel';
import { PlayWait } from '../audio/playWait';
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
  const player = useRef<AudioPlayer | null>(null);
  /** The tap on Play waiting for sound, and where its time goes (playWait.ts). */
  const wait = useRef<PlayWait | null>(null);
  const languageRef = useRef(language);
  languageRef.current = language;
  const [playing, setPlaying] = useState(false);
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
  now.current = { time, duration };
  // Where the simulated clock started from, so a seek while playing moves it.
  const base = useRef({ at: 0, from: 0 });

  useEffect(() => registerPlayback(() => { wait.current?.end(); wait.current = null; player.current?.pause(); setPlaying(false); }), []);
  useEffect(() => {
    setFailed(false);
    setPlaying(false);
    setTime(0);
    setDuration(estimate);
    return () => { wait.current?.end(); wait.current = null; player.current?.remove(); player.current = null; };
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps -- a new source starts over; the estimate only matters until the file says its length

  useEffect(() => {
    if (!playing || !simulated) return;
    const tick = setInterval(() => {
      const end = now.current.duration;
      const at = Math.min(base.current.from + (Date.now() - base.current.at) / 1000, end);
      setTime(at);
      if (at >= end) setPlaying(false);
    }, 250);
    return () => clearInterval(tick);
  }, [playing, simulated]);

  /** The file could not load or play: stopped at `from`, and the next Play tries again. */
  const fallBack = (from = now.current.time) => {
    wait.current?.end(); wait.current = null;
    player.current?.remove();
    player.current = null;
    setTime(from);
    setPlaying(false);
    setFailed(true);
  };

  async function play() {
    stopAudioPlayback();
    if (simulated) {
      const from = now.current.time >= now.current.duration ? 0 : now.current.time;
      base.current = { at: Date.now(), from };
      setTime(from);
      setPlaying(true);
      return;
    }
    setFailed(false);
    setPlaying(true);
    // Where it plays from, for the notes: an address on the web (FIA's, which may refuse a superseded file), or a copy on this device.
    const from = /^https?:/i.test(url ?? '') ? 'web' : 'kept';
    countAudio(languageRef.current, 'plays');
    wait.current?.end();
    const waiting = new PlayWait();
    wait.current = waiting;
    // A web address streams: its link is already known, so it adds no link time.
    if (from === 'web') void waiting.link(Promise.resolve());
    try {
      await setSessionAudioMode({ allowsRecording: false, playsInSilentMode: true });
      let p = player.current;
      if (!p) {
        const created = createAudioPlayer({ uri: url! }, { updateInterval: 250 });
        p = created;
        player.current = created;
        created.addListener('playbackStatusUpdate', (st) => {
          if (player.current !== created) return;
          if (st.error) {
            countAudio(languageRef.current, 'playFail');
            noteExpected('study audio: load', new PlaybackError(playerErrorCode(st)), from);
            fallBack();
            return;
          }
          if (st.playing && wait.current) { wait.current.heard(languageRef.current); wait.current = null; }
          if (st.duration > 0) setDuration(st.duration);
          if (st.isLoaded) setTime(st.currentTime);
          if (st.didJustFinish) setPlaying(false);
        });
        if (now.current.time > 0) await created.seekTo(now.current.time);
      } else if (p.duration > 0 && p.currentTime >= p.duration - 0.1) {
        await p.seekTo(0);
      }
      wait.current?.played();
      p.play();
    } catch (e) {
      // Offline or a bad file: expected in the field, and the bar says so.
      countAudio(languageRef.current, 'playFail');
      noteExpected('study audio: play', e, from);
      fallBack();
    }
  }
  function pause() {
    wait.current?.end(); wait.current = null;
    player.current?.pause();
    setPlaying(false);
  }
  function seek(seconds: number) {
    const v = Math.max(0, Math.min(seconds, now.current.duration));
    setTime(v);
    base.current = { at: Date.now(), from: v };
    if (player.current && !simulated) {
      player.current.seekTo(v).catch((e: unknown) => {
        // The player lost its place: keep the bar where it was moved to, on the stand-in clock.
        noteExpected('study audio: seek', e);
        fallBack(v);
      });
    }
  }
  return { playing, time, duration, simulated, failed, play: () => void play(), pause, toggle: () => (playing ? pause() : void play()), seek };
}
