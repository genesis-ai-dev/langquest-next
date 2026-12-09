// Avatar U. Local and remote playback, paused before recording starts. A
// file on this device plays at even loudness (levelStore.ts, decision 182),
// and on the web through the one element a tap unlocked (recordingPlayer.web.ts).
// Until sound comes, its button shows a spinner in place of Pause.
import { isStored } from '@langquest-next/core';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import type { LanguageHandle } from '../sync/useLanguage';
import { t } from '../i18n';
import { IconBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { noteExpected, reportError } from '../diagnostics/report';
import { classifyTransferFailure } from '@langquest-next/sync';
import { countAudio, countLoadFail, noteRefused } from './audioTally';
import { PlayWait } from './playWait';
import { C, target } from '../ui/theme';
import { playerInRow, registerPlayback, setSessionAudioMode, stopAudioPlayback } from './audioSession';
import { audioFormat } from './audioFormat';
import { clipsAvailable } from './clipsAvailable';
import { playable, prepare, READY_MS } from './levelStore';
import { createRecordingPlayer, unlockRecordingPlayer, type RecordingPlayer } from './recordingPlayer';

// A player failure is a fault (native audio): it is reported and said without its message.
export function AudioClip(props: {
  language: LanguageHandle;
  hashes: string[];
  label?: string;
  uri?: string;
  disabled?: boolean;
  seekControls?: boolean;
}) {
  const [playing, setPlaying] = useState(false);
  /** Sound has come since the last tap on Play; until then the button spins. */
  const [sounding, setSounding] = useState(false);
  /** The tap on Play waiting for sound, and where its time goes (playWait.ts). */
  const wait = useRef<PlayWait | null>(null);
  const [error, setError] = useState('');
  const [, refresh] = useState(0);
  const player = useRef<RecordingPlayer | null>(null);
  const generation = useRef(0);
  const wantsPlayback = useRef(false);
  const signature = props.uri ?? props.hashes.join(':');
  const languageRef = useRef(props.language);
  languageRef.current = props.language;
  useEffect(() => props.language.blobs.store?.onChange(() => refresh((n) => n + 1)), [props.language.blobs.store]);
  useEffect(() => registerPlayback(() => {
    generation.current++;
    wantsPlayback.current = false;
    wait.current?.end(); wait.current = null;
    player.current?.pause();
    setPlaying(false);
  }), []);
  useEffect(() => {
    if (props.disabled) {
      generation.current++;
      wantsPlayback.current = false;
      wait.current?.end(); wait.current = null;
      player.current?.pause();
      setPlaying(false);
    }
  }, [props.disabled]);
  useEffect(() => {
    setPlaying(false);
    setError('');
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, not a node: bumping it on cleanup is what stops the old play
      generation.current++;
      wantsPlayback.current = false;
      wait.current?.end(); wait.current = null;
      player.current?.remove();
      player.current = null;
    };
  }, [signature]);
  // Not on this phone (a passage outside the offline scope) but on the server: play it from there while connected.
  const available = !!props.uri || clipsAvailable(props.language, props.hashes);

  async function toggle() {
    if (props.disabled) return;
    if (wantsPlayback.current) {
      generation.current++; wantsPlayback.current = false; wait.current?.end(); wait.current = null;
      player.current?.pause(); setPlaying(false); return;
    }
    stopAudioPlayback();
    unlockRecordingPlayer();
    const run = generation.current;
    wantsPlayback.current = true;
    wait.current?.end();
    wait.current = new PlayWait();
    setSounding(false);
    setPlaying(true);
    setError('');
    countAudio(props.language, 'plays');
    try {
      await setSessionAudioMode({ allowsRecording: false, playsInSilentMode: true });
      if (generation.current !== run) return;
      if (player.current) {
        if (player.current.duration > 0 &&
            player.current.currentTime >= player.current.duration - 0.1) {
          await player.current.seekTo(0);
        }
        if (generation.current === run) { wait.current?.played(); player.current?.play(); }
        return;
      }
      const next = async (index: number) => {
        if (!wantsPlayback.current) return;
        // Each part is its own run: Play after a pause goes on from the part it was in.
        const run = generation.current;
        player.current?.remove();
        player.current = null;
        const count = props.uri ? 1 : props.hashes.length;
        if (index >= count) {
          wantsPlayback.current = false; setPlaying(false); return;
        }
        const hash = props.hashes[index]!;
        const language = languageRef.current;
        const ref = language.state ? { hash, format: audioFormat(language.state, hash) } : null;
        let uri = props.uri ?? (ref && language.blobs.uriFor(ref));
        if (!uri && ref && language.state && isStored(language.state, hash)) {
          try { uri = await (wait.current ? wait.current.link(language.blobs.streamUri(ref)) : language.blobs.streamUri(ref)); }
          catch (err) {
            noteExpected('audio clip stream', err, classifyTransferFailure(err));
            countAudio(language, 'streamFail');
            if (generation.current === run) { wantsPlayback.current = false; setPlaying(false); setError(t('common.audioCouldNotLoad')); }
            return;
          }
          if (generation.current !== run || !wantsPlayback.current) return;
        }
        if (!uri) { wantsPlayback.current = false; setPlaying(false); setError(t('recording.player.notOnDeviceYet')); countAudio(language, 'playNotHere'); return; }
        const ready = playable(props.uri ? null : hash, uri, READY_MS);
        uri = await (wait.current ? wait.current.copy(ready) : ready);
        if (generation.current !== run || !wantsPlayback.current) return;
        if (!props.uri) prepare(language, props.hashes[index + 1]);
        try {
          const p = createRecordingPlayer(uri, playerInRow(index, count));
          player.current = p;
          p.addListener('playbackStatusUpdate', (status) => {
            if (player.current !== p) return;
            if (status.error) {
              wantsPlayback.current = false;
              p.remove(); player.current = null; setPlaying(false);
              setError(t('common.audioCouldNotLoad'));
              countLoadFail(language, 'audio clip load', status); // i18n-ignore: log label
              return;
            }
            // The browser would not start it without a tap: it waits there, for Play to go on from it.
            if (status.refused) { wantsPlayback.current = false; setPlaying(false); noteRefused('audio clip refused'); return; } // i18n-ignore: log label
            if (status.playing) {
              setSounding(true);
              wait.current?.heard(language);
              wait.current = null;
            }
            if (status.didJustFinish && player.current === p) void next(index + 1);
          });
          wait.current?.played();
          p.play();
        } catch (err) {
          wantsPlayback.current = false;
          player.current?.remove(); player.current = null;
          countAudio(language, 'playFail');
          setPlaying(false); setError(t('common.audioCouldNotPlay', { code: reportError('audio clip create player', err) }));
        }
      };
      await next(0);
    } catch (err) {
      if (generation.current === run) {
        wantsPlayback.current = false;
        player.current?.remove(); player.current = null;
        countAudio(props.language, 'playFail');
        setPlaying(false); setError(t('common.audioCouldNotPlay', { code: reportError('audio clip play', err) }));
      }
    }
  }
  async function seek(delta: number) {
    const p = player.current;
    if (!p || props.disabled) return;
    try { await p.seekTo(Math.max(0, Math.min(p.duration, p.currentTime + delta))); }
    catch (err) { setError(t('common.audioCouldNotPlay', { code: reportError('audio clip seek', err) })); }
  }
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {props.seekControls ? <IconBtn name="restart" label={t('recording.player.rewindSource')} help={t('recording.player.back10Help')} size={target.min}
          bg={C.light} color={C.primary} disabled={props.disabled || !available} onPress={() => void seek(-10)} /> : null}
        <IconBtn name={available ? playing ? 'pause' : 'play' : 'download'} busy={playing && !sounding} size={target.primary} bg={C.light} color={C.primary}
          label={available ? playing ? t('common.pause') : props.label ?? t('recording.player.playAudio') : t('recording.player.notOnDevice')}
          help={t('recording.player.playHelp')} disabled={!available || props.disabled} onPress={() => void toggle()} />
        {props.seekControls ? <IconBtn name="skip" label={t('recording.player.forwardSource')} help={t('recording.player.forwardHelp')} size={target.min}
          bg={C.light} color={C.primary} disabled={props.disabled || !available} onPress={() => void seek(10)} /> : null}
      </View>
      {/* Wraps under the buttons rather than widening the clip and squeezing the words beside it. */}
      {error ? <Text accessibilityRole="alert" style={[txt.error, { maxWidth: ERROR_WIDTH }]}>{error}</Text> : null}
    </View>
  );
}

/** About two play buttons wide. */
const ERROR_WIDTH = 160;
