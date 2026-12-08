// Recordings beside the recorder: the team's own source audio and the
// recordings in reference material (passageResources.ts). Bible text and
// audio are the source reader's (sources/SourceReader.tsx).
//
// The recording screen's top pane (LAN-23) plays these while a take is
// being recorded, so its player takes the listen loop's hooks: playing first
// pauses the microphone, and stopping (pause, end, failure) lets it resume.
// It is AudioClip's player with those two hooks; AudioClip itself has no
// way to wait before switching the audio session to playback.
import { isStored } from '@langquest-next/core';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { audioFormat } from '../audio/audioFormat';
import { clipsAvailable } from '../audio/clipsAvailable';
import { LISTEN_PLAYER, registerPlayback, setSessionAudioMode, stopAudioPlayback } from '../audio/audioSession';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { getReferenceSlides } from './passageResources';
import { HelpRow } from '../helpMode/helpBadge';
import { Card, IconBtn, Ico } from '../ui/kit';
import { txt } from '../ui/textStyles';
import type { ListenHooks } from '../recording/useListenLoop';
import { classifyTransferFailure } from '@langquest-next/sync';
import { countAudio, countLoadFail } from '../audio/audioTally';
import { PlayWait } from '../audio/playWait';
import { noteExpected, reportError } from '../diagnostics/report';
import { C, space, target, TINT } from '../ui/theme';
import type { LanguageHandle } from '../sync/useLanguage';

/** The passage's reference recordings, each with its own player; nothing when there are none. */
export function ReferenceRecordings({ ctx, unitId, disabled, listen, onPlay }: {
  ctx: Ctx; unitId: string; disabled: boolean; listen?: ListenHooks; onPlay?: (id: string) => void;
}) {
  const references = ctx.language.state
    ? getReferenceSlides(ctx.language.state, unitId) : [];
  if (references.length === 0) return null;
  return <View style={{ gap: space.sm }}>
    {references.map((item) => <HelpRow key={item.id} of="source.recording"><Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Ico name="listen" size={22} color={TINT.amberText} />
        <Text style={[txt.sm, { flex: 1 }]}>{item.label}</Text>
      </View>
      <SourcePlayer language={ctx.language} hashes={[item.hash]} {...(listen ? { listen } : {})}
        label={t('sources.recordings.play', { name: item.label })} disabled={disabled} {...(onPlay ? { onPlay: () => onPlay(item.id) } : {})} />
    </Card></HelpRow>)}
  </View>;
}

function playbackFailed(where: string, err: unknown): string {
  return t('common.audioCouldNotPlay', { code: reportError(where, err) });
}

/**
 * Play/pause with ±10 seconds, for something to listen to while recording:
 * a source chapter, a reference recording, or (back translation) the version
 * being said back. With `listen`, playing waits for the microphone to pause,
 * and every way playback stops is reported so recording can resume.
 */
export function SourcePlayer(props: {
  language: LanguageHandle;
  hashes: string[];
  uri?: string;
  label: string;
  disabled?: boolean;
  listen?: ListenHooks;
  /** Called when it starts playing (the record of what was used). */
  onPlay?: () => void;
}) {
  const [playing, setPlayingState] = useState(false);
  const [error, setError] = useState('');
  const [, refresh] = useState(0);
  const player = useRef<AudioPlayer | null>(null);
  /** The tap on Play waiting for sound, and where its time goes (playWait.ts). */
  const wait = useRef<PlayWait | null>(null);
  const generation = useRef(0);
  const wants = useRef(false);
  const signature = props.uri ?? props.hashes.join(':');
  const languageRef = useRef(props.language);
  languageRef.current = props.language;
  const listenRef = useRef(props.listen);
  listenRef.current = props.listen;
  // Report only real changes, so a stop that was already stopped never resumes recording twice.
  const reported = useRef(false);
  const setPlaying = (on: boolean) => {
    setPlayingState(on);
    if (reported.current !== on) { reported.current = on; listenRef.current?.onPlaying(on); }
  };
  const self = useRef(false);
  /** No sound is coming for the tap: nothing is tallied. */
  const endWait = () => { wait.current?.end(); wait.current = null; };
  const halt = () => {
    if (self.current) return;
    generation.current++;
    wants.current = false;
    endWait();
    player.current?.pause();
    setPlaying(false);
  };
  useEffect(() => props.language.blobs.store?.onChange(() => refresh((n) => n + 1)), [props.language.blobs.store]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- halt reads only refs, so the first draw's copy stops whatever plays
  useEffect(() => registerPlayback(halt), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- halt reads only refs; this runs when the player is turned off, not on every draw
  useEffect(() => { if (props.disabled) halt(); }, [props.disabled]);
  useEffect(() => {
    setPlayingState(false);
    setError('');
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, not a node: bumping it on cleanup is what stops the old play
      generation.current++;
      wants.current = false;
      wait.current?.end(); wait.current = null;
      player.current?.remove();
      player.current = null;
    };
  }, [signature]);
  // As AudioClip: what the server has plays from there while connected.
  const available = !!props.uri || clipsAvailable(props.language, props.hashes);

  async function toggle() {
    if (props.disabled) return;
    if (wants.current) { halt(); return; }
    const run = ++generation.current;
    wants.current = true;
    wait.current?.end();
    wait.current = new PlayWait();
    setPlaying(true);
    setError('');
    props.onPlay?.();
    countAudio(props.language, 'plays');
    try {
      // The microphone first: nothing of the source may land in a take.
      await listenRef.current?.beforePlay();
      if (generation.current !== run) return;
      // Stop every other player, not this one.
      self.current = true;
      try { stopAudioPlayback(); } finally { self.current = false; }
      await setSessionAudioMode({ allowsRecording: false, playsInSilentMode: true });
      if (generation.current !== run) return;
      if (player.current) {
        if (player.current.duration > 0 && player.current.currentTime >= player.current.duration - 0.1) await player.current.seekTo(0);
        if (generation.current === run) { wait.current?.played(); player.current?.play(); }
        return;
      }
      const next = async (index: number) => {
        if (!wants.current || generation.current !== run) return;
        player.current?.remove();
        player.current = null;
        if (index >= (props.uri ? 1 : props.hashes.length)) { wants.current = false; setPlaying(false); return; }
        const language = languageRef.current;
        const hash = props.hashes[index];
        const ref = hash && language.state ? { hash, format: audioFormat(language.state, hash) } : null;
        let uri = props.uri ?? (ref ? language.blobs.uriFor(ref) : null);
        if (!uri && ref && language.state && isStored(language.state, ref.hash)) {
          try { uri = await (wait.current ? wait.current.link(language.blobs.streamUri(ref)) : language.blobs.streamUri(ref)); }
          catch (err) {
            noteExpected('source player stream', err, classifyTransferFailure(err));
            countAudio(language, 'streamFail');
            if (generation.current === run) { wants.current = false; endWait(); setPlaying(false); setError(t('common.audioCouldNotLoad')); }
            return;
          }
          if (!wants.current || generation.current !== run) return;
        }
        if (!uri) { wants.current = false; endWait(); setPlaying(false); setError(t('sources.recordings.notHere')); countAudio(language, 'playNotHere'); return; }
        try {
          const p = createAudioPlayer({ uri }, LISTEN_PLAYER);
          player.current = p;
          p.addListener('playbackStatusUpdate', (status) => {
            if (player.current !== p) return;
            if (status.error) {
              wants.current = false; endWait();
              p.remove(); player.current = null; setPlaying(false);
              setError(t('common.audioCouldNotLoad'));
              countLoadFail(language, 'source player load', status); // i18n-ignore: log label
              return;
            }
            if (status.playing && wait.current) { wait.current.heard(language); wait.current = null; }
            if (status.didJustFinish) void next(index + 1);
          });
          wait.current?.played();
          p.play();
        } catch (err) {
          wants.current = false; endWait();
          player.current?.remove(); player.current = null;
          countAudio(language, 'playFail');
          setPlaying(false); setError(playbackFailed('source player create', err)); // i18n-ignore: log label
        }
      };
      await next(0);
    } catch (err) {
      if (generation.current === run) {
        wants.current = false; endWait();
        player.current?.remove(); player.current = null;
        countAudio(props.language, 'playFail');
        setPlaying(false); setError(playbackFailed('source player play', err)); // i18n-ignore: log label
      }
    }
  }
  async function seek(delta: number) {
    const p = player.current;
    if (!p || props.disabled) return;
    try { await p.seekTo(Math.max(0, Math.min(p.duration, p.currentTime + delta))); }
    catch (err) { setError(playbackFailed('source player seek', err)); } // i18n-ignore: log label
  }
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <IconBtn name="restart" label={t('sources.recordings.rewind')} help={t('recording.player.back10Help')} size={target.min}
          bg={C.light} color={C.primary} disabled={props.disabled || !available} onPress={() => void seek(-10)} />
        <IconBtn name={available ? playing ? 'pause' : 'play' : 'download'} size={target.primary} bg={C.light} color={C.primary}
          label={available ? playing ? t('sources.recordings.pause') : props.label : t('sources.recordings.notHereLabel')}
          help={props.listen ? t('sources.recordings.playListenHelp') : t('recording.player.playHelp')} disabled={!available || props.disabled} onPress={() => void toggle()} />
        <IconBtn name="skip" label={t('sources.recordings.forward')} help={t('recording.player.forwardHelp')} size={target.min}
          bg={C.light} color={C.primary} disabled={props.disabled || !available} onPress={() => void seek(10)} />
      </View>
      {error ? <Text accessibilityRole="alert" style={txt.error}>{error}</Text> : null}
    </View>
  );
}
