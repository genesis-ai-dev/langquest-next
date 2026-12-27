// Playing a passage of a source (sources/player.ts), across its chapters'
// files, on the app's playback core (audio/useClip.ts `usePlayback`): it
// stops the other players once the microphone has paused, and its plays,
// failures and waits for sound go on the language's `audio` tally
// (audioTally.ts, playWait.ts), as the recordings' players' do.
import { createAudioPlayer } from 'expo-audio';
import { useEffect, useInsertionEffect, useRef, useState } from 'react';
import { LISTEN_PLAYER } from '../audio/audioSession';
import type { AudioLanguage } from '../audio/audioTally';
import { PlayWait } from '../audio/playWait';
import { usePlayback } from '../audio/useClip';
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
  const [loading, setLoading] = useState(false);
  const [part, setPart] = useState(0);
  const [ms, setMs] = useState(0);
  const [started, setStarted] = useState(false);
  const playerPart = useRef(-1);
  const live = useRef({ c, part: 0, ms: 0 });
  useInsertionEffect(() => { live.current = { c, part, ms }; });
  /** The current part reached its end; later status updates from its player are ignored. */
  const ended = useRef(false);
  const pb = usePlayback({ language: c.language, listen: c.listen, disabled: c.disabled, afterMic: true, onHalt: () => setLoading(false) });

  const drop = () => {
    pb.drop();
    playerPart.current = -1;
  };

  useEffect(() => {
    playerPart.current = -1;
    setPart(0); setMs(c.plan?.parts[0]?.fromMs ?? 0); setStarted(false); setLoading(false);
    pb.reset();
    return pb.release;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the signature is the source: a new c for the same source does not start over
  }, [c.signature]);

  /** Play part `at` from `fromMs`; `tap` when someone pressed Play (or a verse) while it was not playing: a play, and a wait for sound. */
  async function start(at: number, fromMs: number, tap = false) {
    const plan = live.current.c.plan;
    const target = plan?.parts[at];
    if (!plan || !target || live.current.c.disabled) return;
    const run = pb.start(tap ? { wait: new PlayWait() } : null);
    ended.current = false;
    setPart(at);
    setMs(fromMs);
    if (!started) { setStarted(true); live.current.c.onPlayed?.(); }
    try {
      if (!(await pb.ready(run))) return;
      const loaded = pb.player.current;
      if (loaded && playerPart.current === at) {
        await loaded.seekTo(fromMs / 1000);
        if (pb.current(run)) pb.play(loaded);
        return;
      }
      drop();
      setLoading(true);
      let uri: string;
      try {
        // A link asked for (Bible Brain's, a library file's address) is the wait's link time.
        const job = live.current.c.resolve(at);
        uri = await (live.current.c.local?.(at) ? job : pb.link(job));
      } catch (e) {
        if (pb.current(run)) resolveFailed(e, at);
        return;
      }
      if (!pb.current(run)) return;
      const p = createAudioPlayer({ uri }, { updateInterval: 250, ...LISTEN_PLAYER });
      pb.player.current = p;
      playerPart.current = at;
      p.addListener('playbackStatusUpdate', (st) => {
        if (pb.player.current !== p || ended.current) return;
        if (st.error) { pb.countLoad('source player: load', st); fail(t('common.audioCouldNotLoad')); return; } // i18n-ignore: log label
        if (st.playing) pb.heard();
        if (st.isLoaded) setLoading(false);
        const now = Math.round(st.currentTime * 1000);
        setMs(now);
        const end = live.current.c.plan?.parts[at]?.toMs;
        if (st.didJustFinish || (end != null && now >= end && st.playing)) { ended.current = true; next(at); }
      });
      if (fromMs > 0) await p.seekTo(fromMs / 1000);
      if (pb.current(run)) pb.play(p);
    } catch (e) {
      noteExpected('source player', e);
      if (pb.current(run)) { pb.count('playFail'); fail(e instanceof PlayError && e.message ? e.message : t('sources.player.couldNotPlay')); }
    }
  }

  /**
   * The part's file or link could not be had: not on this device (a
   * library recording never downloaded), the link not given (offline,
   * Bible Brain's answer), or something else. Noted by its code (PlayError).
   */
  function resolveFailed(e: unknown, at: number) {
    const code = e instanceof PlayError ? e.code : undefined;
    noteExpected('source player', e, code);
    if (code === 'not_here' || code === 'no_audio') pb.count('playNotHere');
    else if (!live.current.c.local?.(at)) pb.count('streamFail');
    else pb.count('playFail');
    fail(e instanceof PlayError && e.message ? e.message : t('sources.player.couldNotPlay'));
  }

  function fail(message: string) {
    drop();
    pb.halt();
    pb.setError(message);
  }

  /** The passage plays on into the next chapter's file, and stops at its end. */
  function next(at: number) {
    const plan = live.current.c.plan;
    const following = plan?.parts[at + 1];
    if (!following) {
      pb.halt();
      // Back to the start, so Play plays the passage again.
      setPart(0); setMs(plan?.parts[0]?.fromMs ?? 0);
      return;
    }
    void start(at + 1, following.fromMs);
  }

  const toggle = () => {
    if (pb.playing) { pb.halt(); return; }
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
    void start(t.part, t.ms, !pb.wants());
    return true;
  };

  const skip = (seconds: number) => {
    const plan = live.current.c.plan;
    const p = plan?.parts[part];
    if (!plan || !p) return;
    const to = ms + seconds * 1000;
    if (p.toMs != null && to >= p.toMs) { if (plan.parts[part + 1]) void start(part + 1, plan.parts[part + 1]!.fromMs, !pb.wants()); return; }
    if (to < p.fromMs && part > 0) { const prev = plan.parts[part - 1]!; void start(part - 1, Math.max(prev.fromMs, (prev.toMs ?? to) - 10_000), !pb.wants()); return; }
    const clamped = Math.max(p.fromMs, to);
    const loaded = pb.player.current;
    if (pb.playing && loaded && playerPart.current === part) {
      setMs(clamped);
      loaded.seekTo(clamped / 1000).catch((e: unknown) => noteExpected('source player: seek', e));
    } else setMs(clamped);
  };

  const current = started && c.plan && c.rows ? rowAt(c.plan, part, ms, c.rows) : undefined;
  return { playing: pb.playing, loading, part, ms, started, current, error: pb.error, toggle, pause: pb.halt, playFrom, skip };
}
