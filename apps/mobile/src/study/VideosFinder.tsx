// Finds a set of passages' videos with the dictionary models, which load only when a team has a dictionary of
// videos (videosAhead.ts says why), and tells the screen what it found. It draws nothing.
import { useEffect } from 'react';
import type { Ctx } from '../shell/ctx';
import { readModule, registerLoader } from '../shell/lazyModules';
import type { KeptVideos } from './keptVideosModel';
import type { GuidesLookedUp } from './useKeptVideos';

const load = () => import('./useKeptVideos');
registerLoader(load);

export function VideosFinder(props: { ctx: Ctx; unitIds: readonly string[]; guides?: GuidesLookedUp; onChange: (v: KeptVideos) => void }) {
  const found = readModule(load).useKeptVideos(props.ctx, props.unitIds, true, props.guides);
  const { onChange } = props;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- byUnit stays the same map while the same files are named
  useEffect(() => onChange(found), [found.byUnit, found.ready, onChange]);
  return null;
}
