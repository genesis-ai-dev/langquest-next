// The preview's documents name a file of the upload by its path
// (`hereUrl`); to show or play it the browser needs an address of its own.
// Only the files on screen are read, and their addresses are given back
// when the preview closes.
import { extOf, kindOfFile, type GivenFile } from '@langquest-next/own-content';
import { useEffect, useMemo, useRef, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import type { StudyGuide } from '../study/guides';
import { pathOfUrl } from './ownContentModel';

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', aac: 'audio/aac' };

/** The address to show each of these paths by, as they become ready; a file on a website is its own address. */
export function useHereUrls(media: ReadonlyMap<string, GivenFile>, paths: readonly string[]): (path: string | undefined) => string | undefined {
  const urls = useRef(new Map<string, string>());
  const [ready, setReady] = useState(0);
  const key = paths.join('\n');
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const path of key.split('\n')) {
        const g = media.get(path);
        if (!g || urls.current.has(path)) continue;
        try {
          const url = URL.createObjectURL(new Blob([await g.read()], { type: TYPES[extOf(path)] ?? '' }));
          urls.current.set(path, url);
          if (!live) return;
          setReady((n) => n + 1);
        } catch (e) { noteExpected('own content file', e); }
      }
    })();
    return () => { live = false; };
  }, [key, media]);
  useEffect(() => { const all = urls.current; return () => { for (const u of all.values()) URL.revokeObjectURL(u); all.clear(); }; }, [media]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new answer each time a file becomes ready, so what draws by it draws again
  return useMemo(() => (path: string | undefined) => (path ? urls.current.get(path) ?? (path.startsWith('https://') ? path : undefined) : undefined), [ready]);
}

/** A guide of the preview with its files' addresses in the browser. */
export function useShownGuide(guide: StudyGuide | null, media: ReadonlyMap<string, GivenFile>): StudyGuide | null {
  const paths = useMemo(() => (guide ? [
    ...guide.steps.map((s) => s.audio.url), ...guide.resources.flatMap((r) => (r.media ?? []).map((m) => m.url)), ...Object.values(guide.glossary ?? {}).map((g) => g.audioUrl)
  ].flatMap((u) => { const p = pathOfUrl(u); return p && kindOfFile(p) !== 'other' ? [p] : []; }) : []), [guide]);
  const at = useHereUrls(media, paths);
  return useMemo(() => {
    if (!guide) return null;
    const url = (u: string | undefined) => { const x = at(pathOfUrl(u)); return x ? { url: x } : {}; };
    return {
      ...guide,
      steps: guide.steps.map((s) => ({ ...s, audio: { seconds: s.audio.seconds, ...url(s.audio.url) } })),
      resources: guide.resources.map((r) => ({ ...r, ...(r.media ? { media: r.media.map((m) => { const { url: was, ...rest } = m; return { ...rest, ...url(was) }; }) } : {}) })),
      glossary: Object.fromEntries(Object.entries(guide.glossary ?? {}).map(([k, g]) => { const { audioUrl, ...rest } = g; const x = at(pathOfUrl(audioUrl)); return [k, { ...rest, ...(x ? { audioUrl: x } : {}) }]; }))
    };
  }, [guide, at]);
}
