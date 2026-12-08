// The videos of a set of passages, loaded only where the team has a dictionary of videos
// (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md). Finding them needs the
// dictionary models (useKeptVideos.ts), which a first visit on the web does not load (decision 123): a
// small component in their own module finds them and tells the screen. Until it has, nothing is known.
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useDictionaries } from '../helps/useDictionaries';
import type { Ctx } from '../shell/ctx';
import { readModule, registerLoader } from '../shell/lazyModules';
import type { VideoFile } from './keptVideosModel';
import type * as Kept from './useKeptVideos';

export interface KeptVideos { byUnit: Map<string, VideoFile[]>; ready: boolean }

const load = () => import('./useKeptVideos');
registerLoader(load);

const NONE: KeptVideos = { byUnit: new Map(), ready: true };
const WAITING: KeptVideos = { byUnit: new Map(), ready: false };

function Finder(props: { ctx: Ctx; unitIds: readonly string[]; onChange: (v: KeptVideos) => void }) {
  const found = readModule(load).useKeptVideos(props.ctx, props.unitIds);
  const { onChange } = props;
  useEffect(() => onChange(found), [found.byUnit, found.ready, onChange]); // eslint-disable-line react-hooks/exhaustive-deps -- byUnit stays the same map while the same files are named
  return null;
}

/** The passages' videos, and the element that finds them, to be drawn by the caller. */
export function useVideosAhead(ctx: Ctx, unitIds: readonly string[], on = true): KeptVideos & { finder: ReactNode } {
  const has = useDictionaries(ctx).some((d) => d.dict.kind === 'videos');
  const want = has && on && unitIds.length > 0;
  const [seen, setSeen] = useState<KeptVideos | null>(null);
  const finder = want ? <Suspense fallback={null}><Finder ctx={ctx} unitIds={unitIds} onChange={setSeen} /></Suspense> : null;
  return { ...(want ? seen ?? WAITING : NONE), finder };
}
