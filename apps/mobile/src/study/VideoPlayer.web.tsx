// A film in the browser: its tile first (VideoTile.tsx), and at the tap the
// browser's own player, from a stream of LangQuest's copy or the film's
// address (useVideoSource.ts). Phones have VideoPlayer.tsx (expo-video),
// which the web export never loads.
import { createElement, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import type { FilmRef } from './filmRef';
import { useVideoSource } from './useVideoSource';
import { VideoTile } from './VideoTile';

export function VideoPlayer(props: { orgId: string | null | undefined; film: FilmRef; title: string; streamId?: string }) {
  // `streamId` a language: a film of the language's own (a key word's video), not one of the organization's files.
  const src = useVideoSource(props.orgId, props.film, props.streamId);
  const [uri, setUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (uri) {
    return createElement('video', {
      src: uri, controls: true, autoPlay: true, playsInline: true, poster: src.poster, 'aria-label': props.title,
      style: { width: '100%', aspectRatio: '16 / 9', backgroundColor: '#000', display: 'block', borderRadius: 12 }
    });
  }
  const start = () => {
    setBusy(true);
    setFailed(false);
    src.start().then(setUri, (e: unknown) => { noteExpected('video: start', e); setFailed(true); }).finally(() => setBusy(false));
  };
  return <VideoTile title={props.title} poster={src.poster} seconds={props.film.seconds} busy={busy} failed={failed} onPress={start} />;
}
