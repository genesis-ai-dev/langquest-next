// A film on a phone (expo-video): its tile first (VideoTile.tsx), and at the
// tap the phone's player with its own controls and full screen, from the
// copy on this phone or a stream (useVideoSource.ts). The browser has
// VideoPlayer.web.tsx. The player exists only once tapped, so a list of films
// loads none of them (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md,
// amended 2026-12-08).
import { useVideoPlayer, VideoView } from 'expo-video';
import { useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import type { FilmRef } from './filmRef';
import { useVideoSource } from './useVideoSource';
import { VideoTile } from './VideoTile';
import { videoStyles } from './videoStyles';

function Playing(props: { uri: string; title: string }) {
  const player = useVideoPlayer(props.uri, (p) => { p.play(); });
  return <VideoView player={player} nativeControls contentFit="contain" fullscreenOptions={{ enable: true }} accessibilityLabel={props.title} style={videoStyles.frame} />;
}

export function VideoPlayer(props: { orgId: string | null | undefined; film: FilmRef; title: string; streamId?: string }) {
  // `streamId` a language: a film of the language's own (a key word's video), not one of the organization's files.
  const src = useVideoSource(props.orgId, props.film, props.streamId);
  const [uri, setUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (uri) return <Playing uri={uri} title={props.title} />;
  const start = () => {
    setBusy(true);
    setFailed(false);
    src.start().then(setUri, (e: unknown) => { noteExpected('video: start', e); setFailed(true); }).finally(() => setBusy(false));
  };
  return <VideoTile title={props.title} poster={src.poster} seconds={props.film.seconds} busy={busy} failed={failed} onPress={start} />;
}
