// The one playback engine of the app's players (decision 182, amended
// 2026-12-10). Starting one player stops every other (audioSession.ts); a
// tap's wait for its first sound, and every play, failure and wait, go on
// the language's `audio` tally (playWait.ts, audioTally.ts); a player with
// the recorder's listen loop pauses the microphone before it plays and tells
// the loop every time it stops.
//
// `usePlayback` is that core, knowing nothing of what plays: a source's
// passage player (sources/usePassagePlayer.ts) and a study's audio
// (study/useStudyAudio.ts) build their own flows on it. `useClip` plays the
// recordings people make, and reference recordings, on it: a passage's cards
// one after another as one recording, or one file by `uri`, and a card that
// is on the server but not on this device streams while online (an iPhone
// fetches it whole first, and the next card while one plays: LAN-323). A file on
// this device plays at even loudness (levelStore.ts, decision 182), and on
// the web through the one element a tap unlocked (recordingPlayer.web.ts).
// It says which part plays and how far into it (nowPlaying.ts), for the
// part's row to show, and while a tap waits for sound it says `loading`, for
// the button to show a spinner in place of Pause (decision 182, amended
// 2026-11-04). The players draw it and pass options: ClipPlayer
// (clipPlayer.tsx), AudioClip (audioClip.tsx), the reference recordings'
// player (passage/passageSourceAudio.tsx), the review chip
// (reviewing/reviewVoice.tsx), and the parts', words' and notes' buttons.
// Where they play differently, an option of ClipOptions says how.
import { isStored, type BlobRef } from '@langquest-next/core';
import { transferFailureCode, type AudioCounter } from '@langquest-next/sync';
import { createAudioPlayer } from 'expo-audio';
import { useEffect, useInsertionEffect, useRef, useState, type RefObject } from 'react';
import { Platform } from 'react-native';
import { t } from '../i18n';
import { noteExpected, reportError } from '../diagnostics/report';
import type { ListenHooks } from '../recording/useListenLoop';
import type { LanguageHandle } from '../sync/useLanguage';
import { audioFormat } from './audioFormat';
import { LISTEN_PLAYER, playerInRow, registerPlayback, setSessionAudioMode, stopAudioPlayback } from './audioSession';
import { countAudio, countLoadFail, noteRefused, type AudioLanguage } from './audioTally';
import { clipsAvailable } from './clipsAvailable';
import { restartIndex } from './clipPosition';
import { cardSeconds } from './clipTime';
import { playable, prepare, READY_MS } from './levelStore';
import { clearNowPlaying, pauseNowPlaying, tellNowPlaying } from './nowPlaying';
import { PlayWait } from './playWait';
import { createRecordingPlayer, unlockRecordingPlayer, type RecordingPlayer, type RecordingStatus } from './recordingPlayer';
import { useFilesHere } from './useFilesHere';

// ---- the core ---------------------------------------------------------------------------------

export interface PlaybackOptions {
  /** The language whose `audio` tally its plays, failures and waits go on. */
  language: AudioLanguage | null | undefined;
  /** The recorder's listen loop: the microphone pauses before this plays, and is told every time it stops. */
  listen?: ListenHooks | undefined;
  /** Turned off: whatever it plays stops. */
  disabled?: boolean | undefined;
  /** It plays through the recordings' player (recordingPlayer.ts): the tap unlocks the web's one element. */
  unlock?: boolean | undefined;
  /** Other players stop once the microphone has paused, not at the tap (the source players). */
  afterMic?: boolean | undefined;
  /** A pause lets go of the recording, so Play starts it over (the review chip). */
  letGo?: boolean | undefined;
  /** Done on every halt as well. */
  onHalt?: (() => void) | undefined;
}

/** A tap on Play: the wait for its first sound, and who to tell it played (the record of what was used). */
export interface Tap { wait: PlayWait; onPlay?: (() => void) | undefined }

export interface Playback {
  playing: boolean;
  /** Sound has come since the last start. */
  sounding: boolean;
  error: string;
  setError: (message: string) => void;
  /** Shows it playing or not, and tells the listen loop when that changes (a clock standing in for a file). */
  setPlaying: (on: boolean) => void;
  /** The player of what plays now, made by the flow on top. */
  player: RefObject<RecordingPlayer | null>;
  /** Run `run` is the newest: nothing stopped or replaced it. */
  current: (run: number) => boolean;
  /** Run `run` is the newest and still wanted: no end or failure let it go. */
  wanted: (run: number) => boolean;
  /** Something is wanted to play: a run between its start and its end, pause or failure. */
  wants: () => boolean;
  /** The newest run: a part that ends goes on in the run playing then. */
  run: () => number;
  /** A tap on Play (`tap`), or a jump or the next part (null): stops the others, shows playing, and gives the new run. */
  start: (tap: Tap | null) => number;
  /** The microphone has paused and the session plays: false when something else took over meanwhile. Throws what they threw. */
  ready: (run: number) => Promise<boolean>;
  /** A jump within what plays: a new run, wanted, and nothing else of a tap. */
  move: () => number;
  /** Stop: a pause, another player starting, the player turned off. */
  halt: () => void;
  /** It stopped by itself (its end, a failure): nothing is wanted, no wait goes on, and `message` says why when there is one. */
  stopped: (message?: string) => void;
  /** The player goes. */
  drop: () => void;
  /** The first sound since the tap: the spinner goes, and the wait goes on the tally. */
  heard: () => void;
  /** Getting the server's link to a file, as part of the tap's wait. */
  link: <T>(job: Promise<T>) => Promise<T>;
  /** Waiting for the even-loudness copy, as part of the tap's wait. */
  copy: <T>(job: Promise<T>) => Promise<T>;
  /** Plays `p`: from now the wait is the player loading. */
  play: (p: RecordingPlayer) => void;
  count: (counter: AudioCounter) => void;
  /** A player's status said it could not play: `playFail`, and why under `where`. */
  countLoad: (where: string, status: Pick<RecordingStatus, 'error' | 'errorCode'>) => void;
  /** A new recording shows stopped with no error, and the listen loop hears that what it paused for is gone. */
  reset: () => void;
  /** The old recording goes: nothing of it plays on, or is waited for. */
  release: () => void;
}

export function usePlayback(o: PlaybackOptions): Playback {
  const [playing, setPlayingState] = useState(false);
  const [sounding, setSounding] = useState(false);
  const [error, setError] = useState('');
  const player = useRef<RecordingPlayer | null>(null);
  /** Bumped by every start and stop, so a play still waiting for its file is let go. */
  const generation = useRef(0);
  const wanting = useRef(false);
  /** The tap on Play waiting for sound, and where its time goes (null once sound came, or nothing waits). */
  const wait = useRef<PlayWait | null>(null);
  /** It is stopping the others itself: its own halt sits that out. */
  const self = useRef(false);
  // Report only real changes, so a stop that was already stopped never resumes recording twice.
  const reported = useRef(false);
  const opts = useRef(o);
  useInsertionEffect(() => { opts.current = o; });

  const setPlaying = (on: boolean) => {
    setPlayingState(on);
    if (reported.current !== on) { reported.current = on; opts.current.listen?.onPlaying(on); }
  };
  const endWait = () => { wait.current?.end(); wait.current = null; };
  const drop = () => { player.current?.remove(); player.current = null; };
  const count = (counter: AudioCounter) => countAudio(opts.current.language, counter);
  const halt = () => {
    if (self.current) return;
    generation.current++;
    wanting.current = false;
    endWait();
    if (opts.current.letGo) drop(); else player.current?.pause();
    opts.current.onHalt?.();
    setPlaying(false);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- halt reads only refs, so the first draw's copy stops whatever plays
  useEffect(() => registerPlayback(halt), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- halt reads only refs; this runs when the player is turned off, not on every draw
  useEffect(() => { if (o.disabled) halt(); }, [o.disabled]);

  function start(tap: Tap | null): number {
    const { afterMic, unlock } = opts.current;
    if (!afterMic) stopAudioPlayback();
    if (unlock) unlockRecordingPlayer();
    const run = ++generation.current;
    wanting.current = true;
    if (tap) { endWait(); wait.current = tap.wait; }
    setSounding(false);
    setPlaying(true);
    setError('');
    if (tap) { tap.onPlay?.(); count('plays'); }
    return run;
  }

  async function ready(run: number): Promise<boolean> {
    // The microphone first: nothing of this may land in a take.
    await opts.current.listen?.beforePlay();
    if (generation.current !== run) return false;
    if (opts.current.afterMic) {
      // Stop every other player, not this one.
      self.current = true;
      try { stopAudioPlayback(); } finally { self.current = false; }
    }
    await setSessionAudioMode({ allowsRecording: false, playsInSilentMode: true });
    return generation.current === run;
  }

  return {
    playing, sounding, error, setError, setPlaying, player,
    current: (run) => generation.current === run,
    wanted: (run) => generation.current === run && wanting.current,
    wants: () => wanting.current,
    run: () => generation.current,
    start, ready,
    move: () => { wanting.current = true; return ++generation.current; },
    halt,
    stopped: (message) => {
      wanting.current = false;
      endWait();
      if (opts.current.letGo) drop();
      setPlaying(false);
      if (message !== undefined) setError(message);
    },
    drop,
    heard: () => { setSounding(true); wait.current?.heard(opts.current.language); wait.current = null; },
    link: (job) => (wait.current ? wait.current.link(job) : job),
    copy: (job) => (wait.current ? wait.current.copy(job) : job),
    play: (p) => { wait.current?.played(); p.play(); },
    count,
    countLoad: (where, status) => countLoadFail(opts.current.language, where, status),
    reset: () => {
      if (reported.current) { reported.current = false; opts.current.listen?.onPlaying(false); }
      setPlayingState(false);
      setError('');
    },
    release: () => { generation.current++; wanting.current = false; endWait(); drop(); }
  };
}

// ---- the recordings ---------------------------------------------------------------------------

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
  /** Each card's length in seconds as the record has it, which every screen shows; its file's where the record has none (0 while unknown). */
  lengths: number[];
  toggle: () => void;
  /**
   * Play, as toggle does, with the wait the tap already started: for a file
   * fetched on the tap before it can play (another language's word,
   * helps.tsx), so the link's time is part of the play's wait.
   */
  playWaited: (wait: PlayWait) => void;
  stop: () => void;
  /** Jump to a moment in the whole recording; one not playing loads there paused. */
  seekTo: (seconds: number) => void;
  back10: () => void;
  /** Move within the card loaded now; nothing when none is (the reference recordings' ten seconds back and on). */
  skip: (seconds: number) => void;
}

export interface ClipOptions {
  /** A file to play instead of the cards. */
  uri?: string | undefined;
  disabled?: boolean | undefined;
  /** The recorder's listen loop: the microphone pauses before this plays, and resumes when it stops. */
  listen?: ListenHooks | undefined;
  /** Called each time it starts playing (the record of what was used). */
  onPlay?: (() => void) | undefined;
  /** Where its failures are noted (docs/diagnostics.md): `<where> stream`, `load`, `refused`, `create`, `play` and `seek`. */
  where?: string | undefined;
  /** The label of a player that could not be made, where it is not `<where> create`. */
  whereCreate?: string | undefined;
  /** What it says when a card is neither here nor on the server. */
  notHere?: string | undefined;
  /**
   * Says which part plays and how far into it, for the parts' rows
   * (nowPlaying.ts, decision 197). False for the round buttons of notes and
   * feedback (AudioClip), the review chip and the reference recordings.
   */
  rows?: boolean | undefined;
  /**
   * Every card's player keeps the audio session active when it pauses or
   * ends, as a listening player's must (ClipPlayer, the reference
   * recordings); otherwise only a card with another after it (playerInRow).
   */
  holdSession?: boolean | undefined;
  /**
   * Reference material: played as published, through expo-audio's own
   * player with no even-loudness copy (decision 182), and the other players
   * stop once the microphone has paused, not at the tap.
   */
  published?: boolean | undefined;
  /** The cards' format, where the record may not name it yet (an answer just recorded). */
  format?: BlobRef['format'] | undefined;
  /** Only a file on this device plays: nothing streams, and a tap with none says `notHere` at once (the review chip). */
  hereOnly?: boolean | undefined;
  /** A pause lets go of the recording, so Play starts it over (the review chip). */
  letGo?: boolean | undefined;
}

const NO_FILES: readonly string[] = [];

/**
 * An iPhone fetches a streamed recording whole before it plays it
 * (`wholeUri`, LAN-323): its player reads a link in four or more requests
 * one after another, and streamed parts waited 5 and 7 seconds for sound.
 * Reference material still streams: it is published, and can be long.
 */
const WHOLE_BEFORE_PLAY = Platform.OS === 'ios';

/** On an iPhone, the next card of a run that is on the server and not here starts coming while this one plays. */
function fetchAhead(lang: LanguageHandle, hash: string | undefined, format: BlobRef['format'] | undefined): void {
  if (!WHOLE_BEFORE_PLAY || !hash || !lang.state || !isStored(lang.state, hash)) return;
  const f = format ?? audioFormat(lang.state, hash);
  if (!f || lang.blobs.uriFor({ hash, format: f })) return;
  lang.blobs.wholeUri({ hash, format: f }).catch(() => undefined);
}

export function useClip(language: LanguageHandle, hashes: string[], opts: ClipOptions = {}): Clip {
  const uriProp = opts.uri;
  const where = opts.where ?? 'simple clip'; // i18n-ignore: log label
  const rows = opts.rows !== false;
  const [index, setIndex] = useState(0);
  const [at, setAt] = useState(0);
  const [clipLength, setClipLength] = useState(0);
  /** Who says what plays (nowPlaying.ts): this clip, the same object while it is on screen. */
  const [owner] = useState(() => ({}));
  const indexRef = useRef(0);
  /** The run in which a seek loads a clip it will leave paused: wanted, but nothing is meant to be playing. */
  const pausedRun = useRef<number | null>(null);
  const signature = uriProp ?? hashes.join(':');
  const live = useRef({ language, hashes, opts });
  live.current = { language, hashes, opts };
  const pb = usePlayback({
    language, listen: opts.listen, disabled: opts.disabled, unlock: !opts.published, afterMic: opts.published, letGo: opts.letGo,
    onHalt: () => pauseNowPlaying(owner)
  });
  /** Only while that run is the newest: a later jump or Play is a run of its own. */
  const loadingPaused = () => pausedRun.current !== null && pb.current(pausedRun.current);
  useFilesHere(language.blobs.store, uriProp ? NO_FILES : hashes);
  useEffect(() => {
    pb.reset();
    setIndex(0); indexRef.current = 0;
    setAt(0);
    setClipLength(0);
    return () => { pb.release(); clearNowPlaying(owner); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset and release read only refs: a new recording starts over, not a new draw
  }, [signature, owner]);

  const count = uriProp ? 1 : hashes.length;
  const recorded = uriProp ? [clipLength] : cardSeconds(language, hashes);
  const lengths = [...recorded];
  // The clip playing knows its own length once loaded; the others come from the record.
  if (!uriProp && clipLength > 0 && index < lengths.length) lengths[index] = clipLength;
  const total = lengths.reduce((a, b) => a + b, 0);
  const elapsed = lengths.slice(0, index).reduce((a, b) => a + b, 0) + at;
  const available = !!uriProp || clipsAvailable(language, hashes);

  /** Card `hash` as a file this device can name, with its format from `format` or the record. */
  function refOf(lang: LanguageHandle, hash: string, format: BlobRef['format'] | undefined): { hash: string; format: BlobRef['format'] } | null {
    const f = format ?? (lang.state ? audioFormat(lang.state, hash) : null);
    return f ? { hash, format: f } : null;
  }
  /** The first card is a file on this device now (or it plays a file by its address). */
  function hereNow(): boolean {
    const ref = hashes[0] ? refOf(language, hashes[0], opts.format) : null;
    return !!uriProp || !!(ref && language.blobs.uriFor(ref));
  }

  /** Load clip `i` and play it from `from` seconds; on its end, the next one. */
  async function playFrom(i: number, from: number, run: number) {
    if (!pb.wanted(run)) return;
    pb.drop();
    if (i >= count) { pb.stopped(); setIndex(0); indexRef.current = 0; setAt(0); clearNowPlaying(owner); return; }
    setIndex(i); indexRef.current = i;
    const { language: lang, hashes: cards, opts: o } = live.current;
    let uri = o.uri;
    const hash = uri ? null : cards[i]!;
    if (hash) {
      const ref = refOf(lang, hash, o.format);
      uri = (ref && lang.blobs.uriFor(ref)) || undefined;
      if (!uri && ref && !o.hereOnly && lang.state && isStored(lang.state, hash)) {
        try { uri = await pb.link(WHOLE_BEFORE_PLAY && !o.published ? lang.blobs.wholeUri(ref) : lang.blobs.streamUri(ref)); } catch (err) {
          noteExpected(`${where} stream`, err, transferFailureCode(err));
          pb.count('streamFail');
          if (pb.current(run)) pb.stopped(t('common.audioCouldNotLoad'));
          return;
        }
        if (!pb.wanted(run)) return;
      }
    }
    if (!uri) { pb.stopped(o.notHere ?? t('recording.player.notOnDeviceYet')); pb.count('playNotHere'); return; }
    if (!o.published) {
      uri = await pb.copy(playable(hash, uri, READY_MS));
      if (!pb.wanted(run)) return;
      prepare(lang, cards[i + 1]);
      fetchAhead(lang, cards[i + 1], o.format);
    }
    try {
      const options = o.holdSession ? LISTEN_PLAYER : playerInRow(i, count);
      const p: RecordingPlayer = o.published ? createAudioPlayer({ uri }, options) : createRecordingPlayer(uri, options);
      pb.player.current = p;
      p.addListener('playbackStatusUpdate', (status) => {
        if (pb.player.current !== p) return;
        if (status.error) {
          pb.drop(); clearNowPlaying(owner);
          pb.stopped(t('common.audioCouldNotLoad'));
          pb.countLoad(`${where} load`, status);
          return;
        }
        // The browser would not start it without a tap: it waits there, for Play to go on from it.
        if (status.refused) {
          pb.stopped();
          if (rows) tellNowPlaying(owner, hash, { ...status, playing: false });
          noteRefused(`${where} refused`);
          return;
        }
        if (status.playing) pb.heard();
        if (status.duration > 0) setClipLength(status.duration);
        setAt(status.currentTime);
        if (rows) tellNowPlaying(owner, hash, status);
        // On with the run playing now: Play after a pause started a run of its own, and the next part is part of it.
        if (status.didJustFinish && pb.player.current === p) void playFrom(i + 1, 0, pb.run());
      });
      if (from > 0) await p.seekTo(from);
      if (pb.wanted(run)) pb.play(p);
    } catch (err) {
      pb.drop(); clearNowPlaying(owner);
      pb.stopped();
      pb.count('playFail');
      pb.setError(t('common.audioCouldNotPlay', { code: reportError(o.whereCreate ?? `${where} create`, err) }));
    }
  }

  async function toggle(handed?: PlayWait) {
    if (opts.disabled || (!available && !opts.hereOnly)) { handed?.end(); return; }
    if (pb.wants() && !loadingPaused()) { handed?.end(); pb.halt(); return; }
    if (opts.hereOnly && !hereNow()) {
      // Said at once, before anything shows as playing.
      stopAudioPlayback();
      unlockRecordingPlayer();
      pb.count('plays');
      pb.count('playNotHere');
      pb.setError(opts.notHere ?? t('recording.player.notOnDeviceYet'));
      handed?.end();
      return;
    }
    const run = pb.start({ wait: handed ?? new PlayWait(), onPlay: opts.onPlay });
    try {
      if (!(await pb.ready(run))) return;
      const p = pb.player.current;
      if (p && p.duration > 0 && p.currentTime < p.duration - 0.1) { pb.play(p); return; }
      // At the very end (a seek there, or a listener who let it finish and pressed Play) it starts again from the top.
      const atEnd = !!p && p.duration > 0 && p.currentTime >= p.duration - 0.1;
      await playFrom(restartIndex(p ? { index: indexRef.current, atEnd } : null, count), 0, run);
    } catch (err) {
      if (pb.current(run)) {
        pb.halt();
        pb.count('playFail');
        pb.setError(t('common.audioCouldNotPlay', { code: reportError(`${where} play`, err) }));
      }
    }
  }

  async function seekTo(seconds: number) {
    if (opts.disabled || !available) return;
    const target = Math.max(0, Math.min(total > 0 ? total - 0.05 : seconds, seconds));
    let i = 0;
    let start = 0;
    while (i < lengths.length - 1 && start + (lengths[i] ?? 0) <= target) { start += lengths[i] ?? 0; i++; }
    const within = target - start;
    const p = pb.player.current;
    if (p && i === indexRef.current) {
      try { await p.seekTo(within); setAt(within); } catch (err) { pb.setError(t('recording.player.couldNotSeek', { code: reportError(`${where} seek`, err) })); }
      return;
    }
    // Another clip: load it there, playing only if it was playing. One tap on the bar jumps twice (as the finger
    // touches and as it lifts), so an earlier jump may still be loading paused: that is not playing.
    const was = pb.wants() && !loadingPaused();
    const run = pb.move();
    if (!was) {
      // Load paused: play then pause once it is ready. Play pressed meanwhile starts a run of its own
      // (toggle) and this one must not stop it (A11Y-015: a key press right after a seek).
      pausedRun.current = run;
      try { await playFrom(i, within, run); } finally { if (pausedRun.current === run) pausedRun.current = null; }
      if (!pb.current(run)) return;
      pb.halt();
      setIndex(i); indexRef.current = i; setAt(within);
      return;
    }
    await playFrom(i, within, run);
  }

  async function skip(seconds: number) {
    const p = pb.player.current;
    if (!p || opts.disabled) return;
    try { await p.seekTo(Math.max(0, Math.min(p.duration, p.currentTime + seconds))); }
    catch (err) { pb.setError(t('common.audioCouldNotPlay', { code: reportError(`${where} seek`, err) })); }
  }

  return {
    playing: pb.playing, loading: pb.playing && !pb.sounding, available, error: pb.error, elapsed, total, lengths: recorded.map((l, i) => l || lengths[i]!),
    toggle: () => void toggle(), playWaited: (w) => void toggle(w), stop: pb.halt, seekTo: (s) => void seekTo(s), back10: () => void seekTo(elapsed - 10),
    skip: (s) => void skip(s)
  };
}
