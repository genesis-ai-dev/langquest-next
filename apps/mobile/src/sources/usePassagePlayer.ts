// Playing a passage of a source (sources/player.ts). Its plays, failures
// and waits for sound go on the language's `audio` tally (audioTally.ts,
// playWait.ts), as the recordings' players' do.
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { LISTEN_PLAYER, registerPlayback, setSessionAudioMode, stopAudioPlayback } from '../audio/audioSession';
import { countAudio, countLoadFail, type AudioLanguage } from '../audio/audioTally';
import { PlayWait } from '../audio/playWait';
import { t } from '../i18n';
import type { ListenHooks } from '../recording/useListenLoop';
import { noteExpected } from '../diagnostics/report';
import { rowAt, seekTargetFor, type PlayPlan, type VerseRow } from './model';
import { PlayError, type PassagePlayer } from './player';

export function usePassagePlayer(c: {
  plan: PlayPlan | null;
  rows: VerseRow[] | null;
  resolve: (part: number) => Promise<string>;
  /** The part's file is on this device: resolving it asks no server for a link. */
  local?: (part: number) => boolean;
  /** The language whose tally its plays go on. */
  language?: AudioLanguage | null;
  /** A new source or passage starts over. */
  signature: string;
  listen?: ListenHooks;
  disabled?: boolean;
  /** Called the first time it plays (the record of what was used). */
  onPlayed?: () => void;
}): PassagePlayer {
  const [playing, setPlayingState] = useState(false);
  const [loading, setLoading] = useState(false);
  const [part, setPart] = useState(0);
  const [ms, setMs] = useState(0);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState('');
  const player = useRef<AudioPlayer | null>(null);
  const playerPart = useRef(-1);
  const generation = useRef(0);
  const live = useRef({ c, part: 0, ms: 0 });
  live.current = { c, part, ms };
  const reported = useRef(false);
  const self = useRef(false);
  /** The current part reached its end; later status updates from its player are ignored. */
  const ended = useRef(false);
  /** The tap on Play waiting for sound, and where its time goes (playWait.ts). */
  const wait = useRef<PlayWait | null>(null);
  const endWait = () => { wait.current?.end(); wait.current = null; };

  const setPlaying = (on: boolean) => {
    setPlayingState(on);
    if (reported.current !== on) { reported.current = on; live.current.c.listen?.onPlaying(on); }
  };
  const drop = () => {
    player.current?.remove();
    player.current = null;
    playerPart.current = -1;
  };
  const halt = () => {
    if (self.current) return;
    generation.current++;
    endWait();
    player.current?.pause();
    setLoading(false);
    setPlaying(false);
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps -- halt reads only refs, so the first draw's copy stops whatever plays
  useEffect(() => registerPlayback(halt), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- halt reads only refs; this runs when the player is turned off, not on every draw
  useEffect(() => { if (c.disabled) halt(); }, [c.disabled]);
  useEffect(() => {
    generation.current++;
    drop();
    setPart(0); setMs(c.plan?.parts[0]?.fromMs ?? 0); setStarted(false); setError(''); setLoading(false);
    if (reported.current) { reported.current = false; live.current.c.listen?.onPlaying(false); }
    setPlayingState(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, not a node: bumping it on cleanup is what stops the old play
    return () => { generation.current++; endWait(); drop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the signature is the source: a new c for the same source does not start over
  }, [c.signature]);

  /** Play part `at` from `fromMs`; `tap` when someone pressed Play (or a verse) while it was not playing: a play, and a wait for sound. */
  async function start(at: number, fromMs: number, tap = false) {
    const plan = live.current.c.plan;
    const target = plan?.parts[at];
    if (!plan || !target || live.current.c.disabled) return;
    const run = ++generation.current;
    const language = live.current.c.language;
    if (tap) { countAudio(language, 'plays'); endWait(); wait.current = new PlayWait(); }
    ended.current = false;
    setPlaying(true);
    setError('');
    setPart(at);
    setMs(fromMs);
    if (!started) { setStarted(true); live.current.c.onPlayed?.(); }
    try {
      // The microphone first: nothing of the source may land in a take.
      await live.current.c.listen?.beforePlay();
      if (generation.current !== run) return;
      self.current = true;
      try { stopAudioPlayback(); } finally { self.current = false; }
      await setSessionAudioMode({ allowsRecording: false, playsInSilentMode: true });
      if (generation.current !== run) return;
      if (player.current && playerPart.current === at) {
        await player.current.seekTo(fromMs / 1000);
        if (generation.current === run) { wait.current?.played(); player.current.play(); }
        return;
      }
      drop();
      setLoading(true);
      let uri: string;
      try {
        // A link asked for (Bible Brain's, a library file's address) is the wait's link time.
        const job = live.current.c.resolve(at);
        uri = await (wait.current && !live.current.c.local?.(at) ? wait.current.link(job) : job);
      } catch (e) {
        if (generation.current === run) resolveFailed(e, at, language);
        return;
      }
      if (generation.current !== run) return;
      const p = createAudioPlayer({ uri }, { updateInterval: 250, ...LISTEN_PLAYER });
      player.current = p;
      playerPart.current = at;
      p.addListener('playbackStatusUpdate', (st) => {
        if (player.current !== p || ended.current) return;
        if (st.error) { countLoadFail(language, 'source player: load', st); fail(t('common.audioCouldNotLoad')); return; } // i18n-ignore: log label
        if (st.playing && wait.current) { wait.current.heard(language); wait.current = null; }
        if (st.isLoaded) setLoading(false);
        const now = Math.round(st.currentTime * 1000);
        setMs(now);
        const end = live.current.c.plan?.parts[at]?.toMs;
        if (st.didJustFinish || (end != null && now >= end && st.playing)) { ended.current = true; next(at); }
      });
      if (fromMs > 0) await p.seekTo(fromMs / 1000);
      if (generation.current === run) { wait.current?.played(); p.play(); }
    } catch (e) {
      noteExpected('source player', e);
      if (generation.current === run) { countAudio(language, 'playFail'); fail(e instanceof PlayError && e.message ? e.message : t('sources.player.couldNotPlay')); }
    }
  }

  /**
   * The part's file or link could not be had: not on this device (a
   * library recording never downloaded), the link not given (offline,
   * Bible Brain's answer), or something else. Noted by its code (PlayError).
   */
  function resolveFailed(e: unknown, at: number, language: AudioLanguage | null | undefined) {
    const code = e instanceof PlayError ? e.code : undefined;
    noteExpected('source player', e, code);
    if (code === 'not_here' || code === 'no_audio') countAudio(language, 'playNotHere');
    else if (!live.current.c.local?.(at)) countAudio(language, 'streamFail');
    else countAudio(language, 'playFail');
    fail(e instanceof PlayError && e.message ? e.message : t('sources.player.couldNotPlay'));
  }

  function fail(message: string) {
    generation.current++;
    endWait();
    drop();
    setLoading(false);
    setPlaying(false);
    setError(message);
  }

  /** The passage plays on into the next chapter's file, and stops at its end. */
  function next(at: number) {
    const plan = live.current.c.plan;
    const following = plan?.parts[at + 1];
    if (!following) {
      player.current?.pause();
      generation.current++;
      setPlaying(false);
      // Back to the start, so Play plays the passage again.
      setPart(0); setMs(plan?.parts[0]?.fromMs ?? 0);
      return;
    }
    void start(at + 1, following.fromMs);
  }

  const toggle = () => {
    if (playing) { halt(); return; }
    const plan = live.current.c.plan;
    if (!plan || plan.parts.length === 0) return;
    const p = plan.parts[part];
    const atEnd = !p || (p.toMs != null && ms >= p.toMs);
    void start(atEnd ? 0 : part, atEnd ? plan.parts[0]!.fromMs : Math.max(p.fromMs, ms), true);
  };

  const playFrom = (row: VerseRow) => {
    const plan = live.current.c.plan;
    if (!plan) return false;
    const t = seekTargetFor(plan, row);
    if (!t) return false;
    // A verse tapped while nothing plays is a play; while it plays, a jump.
    void start(t.part, t.ms, !reported.current);
    return true;
  };

  const skip = (seconds: number) => {
    const plan = live.current.c.plan;
    const p = plan?.parts[part];
    if (!plan || !p) return;
    const to = ms + seconds * 1000;
    if (p.toMs != null && to >= p.toMs) { if (plan.parts[part + 1]) void start(part + 1, plan.parts[part + 1]!.fromMs, !reported.current); return; }
    if (to < p.fromMs && part > 0) { const prev = plan.parts[part - 1]!; void start(part - 1, Math.max(prev.fromMs, (prev.toMs ?? to) - 10_000), !reported.current); return; }
    const clamped = Math.max(p.fromMs, to);
    if (playing && player.current && playerPart.current === part) {
      setMs(clamped);
      player.current.seekTo(clamped / 1000).catch((e: unknown) => noteExpected('source player: seek', e));
    } else setMs(clamped);
  };

  const current = started && c.plan && c.rows ? rowAt(c.plan, part, ms, c.rows) : undefined;
  return { playing, loading, part, ms, started, current, error, toggle, pause: halt, playFrom, skip };
}
