// The simple screens' small players (a part, a voice note, a version in
// Earlier, "Your word"): the clip player of clipPlayer.tsx without its card,
// so each screen draws the control the design shows. It plays a passage's
// cards one after another as one recording, or one file by `uri`, follows
// audioSession.ts (starting one player stops every other), and streams a
// card that is on the server but not on this device while online. A file
// on this device plays at even loudness (levelStore.ts, decision 182), and
// on the web through the one element a tap unlocked (recordingPlayer.web.ts).
// It says which part plays and how far into it (nowPlaying.ts), for the
// part's row to show, and while a tap waits for sound it says `loading`, for
// the button to show a spinner in place of Pause (decision 182, amended
// 2026-11-04).
import { isStored } from '@langquest-next/core';
import { useEffect, useRef, useState } from 'react';
import { audioFormat } from './audioFormat';
import { clipsAvailable } from './clipsAvailable';
import { playerInRow, registerPlayback, setSessionAudioMode, stopAudioPlayback } from './audioSession';
import { t } from '../i18n';
import { noteExpected, reportError } from '../diagnostics/report';
import { classifyTransferFailure } from '@langquest-next/sync';
import { countAudio, countLoadFail, noteRefused } from './audioTally';
import { PlayWait } from './playWait';
import type { LanguageHandle } from '../sync/useLanguage';
import { cardSeconds } from './clipTime';
import { playable, prepare, READY_MS } from './levelStore';
import { createRecordingPlayer, unlockRecordingPlayer, type RecordingPlayer } from './recordingPlayer';
import { clearNowPlaying, pauseNowPlaying, tellNowPlaying } from './nowPlaying';
import type { ListenHooks } from '../recording/useListenLoop';

export interface Clip {
  playing: boolean;
  /** Played, and no sound yet: its file is being got ready. */
  loading: boolean;
  /** On this device, or on the server while online. */
  available: boolean;
  error: string;
  /** Seconds into the whole recording, and its length (0 when unknown). */
  elapsed: number;
  total: number;
  toggle: () => void;
  /**
   * Play, as toggle does, with the wait the tap already started: for a file
   * fetched on the tap before it can play (another language's word,
   * helps.tsx), so the link's time is part of the play's wait.
   */
  playWaited: (wait: PlayWait) => void;
  stop: () => void;
  seekTo: (seconds: number) => void;
  back10: () => void;
}

export function useClip(language: LanguageHandle, hashes: string[], opts?: {
  uri?: string; onPlaying?: (on: boolean) => void; disabled?: boolean;
  /** The recorder's listen loop: the microphone pauses before this plays, and resumes when it stops (as ClipPlayer's `listen`). */
  listen?: ListenHooks;
}): Clip {
  const uriProp = opts?.uri;
  const [playing, setPlayingState] = useState(false);
  /** Sound has come since the last tap on Play. */
  const [sounding, setSounding] = useState(false);
  /** The tap on Play waiting for sound, and where its time goes (null once sound came, or nothing waits). */
  const wait = useRef<PlayWait | null>(null);
  const [error, setError] = useState('');
  const [index, setIndex] = useState(0);
  const [at, setAt] = useState(0);
  const [clipLength, setClipLength] = useState(0);
  const [, refresh] = useState(0);
  /** Who says what plays (nowPlaying.ts): this clip, the same object while it is on screen. */
  const [owner] = useState(() => ({}));
  const player = useRef<RecordingPlayer | null>(null);
  const generation = useRef(0);
  const wants = useRef(false);
  const indexRef = useRef(0);
  const signature = uriProp ?? hashes.join(':');
  const live = useRef({ language, hashes, uri: uriProp, onPlaying: opts?.onPlaying });
  live.current = { language, hashes, uri: uriProp, onPlaying: opts?.onPlaying };
  const listenRef = useRef(opts?.listen);
  listenRef.current = opts?.listen;
  // Report only real changes, so a stop that was already stopped never resumes recording twice.
  const reported = useRef(false);
  const setPlaying = (on: boolean) => {
    setPlayingState(on);
    live.current.onPlaying?.(on);
    if (reported.current !== on) { reported.current = on; listenRef.current?.onPlaying(on); }
  };
  const halt = () => {
    generation.current++;
    wants.current = false;
    wait.current?.end(); wait.current = null;
    player.current?.pause();
    pauseNowPlaying(owner);
    setPlaying(false);
  };
  useEffect(() => language.blobs.store?.onChange(() => refresh((n) => n + 1)), [language.blobs.store]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- halt reads only refs, so the first draw's copy stops whatever plays
  useEffect(() => registerPlayback(halt), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- halt reads only refs; this runs when the player is turned off, not on every draw
  useEffect(() => { if (opts?.disabled) halt(); }, [opts?.disabled]);
  useEffect(() => {
    setPlayingState(false);
    setError('');
    setIndex(0); indexRef.current = 0;
    setAt(0);
    setClipLength(0);
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, not a node: bumping it on cleanup is what stops the old play
      generation.current++;
      wants.current = false;
      wait.current?.end(); wait.current = null;
      player.current?.remove();
      player.current = null;
      clearNowPlaying(owner);
    };
  }, [signature, owner]);

  const count = uriProp ? 1 : hashes.length;
  const lengths = uriProp ? [clipLength] : cardSeconds(language, hashes);
  if (!uriProp && clipLength > 0 && index < lengths.length) lengths[index] = clipLength;
  const total = lengths.reduce((a, b) => a + b, 0);
  const elapsed = lengths.slice(0, index).reduce((a, b) => a + b, 0) + at;
  const available = !!uriProp || clipsAvailable(language, hashes);

  async function playFrom(i: number, from: number, run: number) {
    if (!wants.current || generation.current !== run) return;
    player.current?.remove();
    player.current = null;
    if (i >= count) { wants.current = false; setPlaying(false); setIndex(0); indexRef.current = 0; setAt(0); clearNowPlaying(owner); return; }
    setIndex(i); indexRef.current = i;
    const lang = live.current.language;
    let uri = live.current.uri;
    const hash = uri ? null : live.current.hashes[i]!;
    if (hash) {
      const ref = lang.state ? { hash, format: audioFormat(lang.state, hash) } : null;
      uri = (ref && lang.blobs.uriFor(ref)) || undefined;
      if (!uri && ref && lang.state && isStored(lang.state, hash)) {
        try { uri = await (wait.current ? wait.current.link(lang.blobs.streamUri(ref)) : lang.blobs.streamUri(ref)); } catch (err) {
          noteExpected('simple clip stream', err, classifyTransferFailure(err));
          countAudio(lang, 'streamFail');
          if (generation.current === run) { wants.current = false; setPlaying(false); setError(t('common.audioCouldNotLoad')); }
          return;
        }
        if (generation.current !== run || !wants.current) return;
      }
    }
    if (!uri) { wants.current = false; setPlaying(false); setError(t('recording.player.notOnDeviceYet')); countAudio(lang, 'playNotHere'); return; }
    uri = await (wait.current ? wait.current.copy(playable(hash, uri, READY_MS)) : playable(hash, uri, READY_MS));
    if (generation.current !== run || !wants.current) return;
    prepare(lang, live.current.hashes[i + 1]);
    try {
      const p = createRecordingPlayer(uri, playerInRow(i, count));
      player.current = p;
      p.addListener('playbackStatusUpdate', (status) => {
        if (player.current !== p) return;
        if (status.error) {
          wants.current = false; p.remove(); player.current = null; setPlaying(false); clearNowPlaying(owner);
          setError(t('common.audioCouldNotLoad'));
          countLoadFail(lang, 'simple clip load', status); // i18n-ignore: log label
          return;
        }
        // The browser would not start it without a tap: it waits there, for Play to go on from it.
        if (status.refused) { wants.current = false; setPlaying(false); tellNowPlaying(owner, hash, { ...status, playing: false }); noteRefused('simple clip refused'); return; } // i18n-ignore: log label
        if (status.playing) heard(lang);
        if (status.duration > 0) setClipLength(status.duration);
        setAt(status.currentTime);
        tellNowPlaying(owner, hash, status);
        // On with the run playing now: Play after a pause started a run of its own, and the next part is part of it.
        if (status.didJustFinish && player.current === p) void playFrom(i + 1, 0, generation.current);
      });
      if (from > 0) await p.seekTo(from);
      if (generation.current === run && wants.current) { wait.current?.played(); p.play(); }
    } catch (err) {
      wants.current = false; player.current?.remove(); player.current = null; setPlaying(false); clearNowPlaying(owner);
      countAudio(lang, 'playFail');
      setError(t('common.audioCouldNotPlay', { code: reportError('simple clip create', err) }));
    }
  }

  async function toggle(handed?: PlayWait) {
    if (opts?.disabled || !available) { handed?.end(); return; }
    if (wants.current) { handed?.end(); halt(); return; }
    stopAudioPlayback();
    unlockRecordingPlayer();
    const run = ++generation.current;
    wants.current = true;
    wait.current?.end();
    wait.current = handed ?? new PlayWait();
    setSounding(false);
    setPlaying(true);
    setError('');
    countAudio(language, 'plays');
    try {
      // The microphone first: nothing of this may land in a take.
      await listenRef.current?.beforePlay();
      if (generation.current !== run) return;
      await setSessionAudioMode({ allowsRecording: false, playsInSilentMode: true });
      if (generation.current !== run) return;
      const p = player.current;
      if (p && p.duration > 0 && p.currentTime < p.duration - 0.1) { wait.current?.played(); p.play(); return; }
      await playFrom(p ? indexRef.current : 0, 0, run);
    } catch (err) {
      if (generation.current === run) {
        halt();
        countAudio(language, 'playFail');
        setError(t('common.audioCouldNotPlay', { code: reportError('simple clip play', err) }));
      }
    }
  }

  async function seekTo(seconds: number) {
    if (opts?.disabled || !available) return;
    const target = Math.max(0, Math.min(total > 0 ? total - 0.05 : seconds, seconds));
    let i = 0;
    let start = 0;
    while (i < lengths.length - 1 && start + (lengths[i] ?? 0) <= target) { start += lengths[i] ?? 0; i++; }
    const within = target - start;
    const p = player.current;
    if (p && i === indexRef.current) {
      try { await p.seekTo(within); setAt(within); } catch (err) { setError(t('recording.player.couldNotSeek', { code: reportError('simple clip seek', err) })); }
      return;
    }
    const was = wants.current;
    const run = ++generation.current;
    wants.current = true;
    if (!was) {
      await playFrom(i, within, run);
      halt();
      setIndex(i); indexRef.current = i; setAt(within);
      return;
    }
    await playFrom(i, within, run);
  }

  /** The first sound since the tap: the spinner goes, and how long it took is tallied. */
  function heard(lang: LanguageHandle) {
    setSounding(true);
    wait.current?.heard(lang);
    wait.current = null;
  }

  return {
    playing, loading: playing && !sounding, available, error, elapsed, total,
    toggle: () => void toggle(), playWaited: (w) => void toggle(w), stop: halt, seekTo: (s) => void seekTo(s), back10: () => void seekTo(elapsed - 10)
  };
}
