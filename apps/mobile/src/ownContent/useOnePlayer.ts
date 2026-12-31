// Hearing the files of an upload from the computer, one at a time, before
// any of them is published. Web only, as pickFiles.ts is.
import type { GivenFile } from '@langquest-next/own-content';
import { useCallback, useEffect, useRef, useState } from 'react';
import { noteExpected } from '../diagnostics/report';

export function useOnePlayer(files: ReadonlyMap<string, GivenFile>, onFail: (e: unknown) => void) {
  const [playing, setPlaying] = useState<string | null>(null);
  const now = useRef<{ audio: HTMLAudioElement; url: string } | null>(null);
  const turn = useRef(0);
  const stop = useCallback(() => {
    turn.current++;
    if (now.current) { now.current.audio.pause(); URL.revokeObjectURL(now.current.url); now.current = null; }
    setPlaying(null);
  }, []);
  useEffect(() => stop, [stop]);

  /** Play these in order; the one that sounds is `playing`. */
  const play = useCallback((paths: readonly string[]) => {
    stop();
    const mine = turn.current;
    const next = async (i: number): Promise<void> => {
      const g = files.get(paths[i] ?? '');
      if (turn.current !== mine) return;
      if (!g) { stop(); return; }
      const url = URL.createObjectURL(g.blob ?? new Blob([await g.read()]));
      if (turn.current !== mine) { URL.revokeObjectURL(url); return; }
      if (now.current) URL.revokeObjectURL(now.current.url);
      const audio = new Audio(url);
      now.current = { audio, url };
      setPlaying(g.path);
      audio.onended = () => void next(i + 1);
      await audio.play();
    };
    next(0).catch((e: unknown) => { if (turn.current !== mine) return; noteExpected('own recordings play', e); stop(); onFail(e); });
  }, [files, stop, onFail]);
  return { playing, play, stop };
}
