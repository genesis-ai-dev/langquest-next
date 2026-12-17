// A list word's meaning read aloud (decision 172). A recording the list names
// by hash plays from the blob store: it is there already when a kept
// passage's download took it along (the words linked to its chapters,
// wordFilesModel.ts, since 2026-12-11), else it is fetched on the first tap;
// FIA's address beside it stands in
// only when that copy cannot come, since FIA moves its files when it
// publishes a new version
// (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md).
// One named only by address plays from it, as guide audio does
// (study/useStudyAudio.ts).
// Its length is the document's own `seconds`, else what the recording says
// once it has loaded; nothing until then, never a guess.
import type { MediaRef } from '@langquest-next/core';
import { useEffect, useRef, useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { mediaFile } from '../study/guideMatch';
import { useStudyAudio } from '../study/useStudyAudio';
import { useStudyFileUri } from '../study/useStudyFileUri';

export function useKeyWordAudio(ctx: Ctx, audio: MediaRef | undefined): {
  /** The word has a recording. */
  has: boolean;
  playing: boolean;
  /** Seconds played. */
  time: number;
  /** Seconds long, once known. */
  length: number | null;
  /** It could not be played (offline, or the file is gone). */
  failed: boolean;
  /** Fetching the file after the first tap. */
  waiting: boolean;
  toggle: () => void;
  pause: () => void;
  /** Back to the start, as a stopped word is. */
  rewind: () => void;
} {
  const [asked, setAsked] = useState(false);
  // From the blob store when the list names it by hash: a copy already here at once, else fetched once asked for.
  const file = mediaFile(audio, 'audio', false);
  const { uri, waiting, failed: notHere } = useStudyFileUri(ctx.language.orgId, file, audio?.url, { fetch: asked });
  const player = useStudyAudio(uri, 0, ctx.language);
  const pending = useRef(false);
  const play = player.play;
  useEffect(() => {
    if (!pending.current || !uri) return;
    pending.current = false;
    play();
  }, [uri, play]);
  const pause = player.pause;
  useEffect(() => () => pause(), []); // eslint-disable-line react-hooks/exhaustive-deps -- pause reads only refs, so the first draw's copy is enough on unmount
  const toggle = () => {
    setAsked(true);
    // Not here yet: it plays once it comes, or once the address stands in for it.
    if (!uri && file) { pending.current = true; return; }
    player.toggle();
  };
  const length = audio?.seconds ?? (!player.simulated && player.duration > 0 ? player.duration : null);
  return {
    has: !!(audio?.url || audio?.hash), playing: player.playing, time: player.time, length,
    failed: player.failed || notHere, waiting: asked && waiting, toggle, pause, rewind: () => player.seek(0)
  };
}
