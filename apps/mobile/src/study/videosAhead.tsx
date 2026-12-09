// The videos of a set of passages, found only where the team has a dictionary of videos
// (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md). Finding them needs the
// dictionary models (useKeptVideos.ts), which a first visit on the web does not load (decision 123): a
// small component that loads them finds them and tells the screen (VideosFinder.tsx). Until it has, none are known.
// A study guide may show films too (FIA's do), so a phone looks for a kept passage's films whether or not the team
// has a dictionary of videos; a browser keeps no study files and asks for none (no passages).
import { Suspense, useState, type ReactNode } from 'react';
import type { Ctx } from '../shell/ctx';
import type { KeptVideos } from './keptVideosModel';
import { VideosFinder } from './VideosFinder';
import type { GuidesLookedUp } from './useKeptVideos';

const NONE: KeptVideos = { byUnit: new Map(), ready: true };
const WAITING: KeptVideos = { byUnit: new Map(), ready: false };

/** The passages' videos, and the element that finds them, for the caller to draw. */
export function useVideosAhead(ctx: Ctx, unitIds: readonly string[], on = true, guides?: GuidesLookedUp): KeptVideos & { finder: ReactNode } {
  const want = on && unitIds.length > 0;
  const [seen, setSeen] = useState<KeptVideos | null>(null);
  const finder = want ? <Suspense fallback={null}><VideosFinder ctx={ctx} unitIds={unitIds} {...(guides ? { guides } : {})} onChange={setSeen} /></Suspense> : null;
  return { ...(want ? seen ?? WAITING : NONE), finder };
}
