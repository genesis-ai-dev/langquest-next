// Whether videos download on this phone for the open language: whether its
// admins offer videos to phones (core `contentTypeOffered`: the organization's
// switch and the language's, docs/offline-content-plan.md section 4), and then
// this person's choice (videoChoice.ts).
import { contentTypeOffered, type VideoDownloads } from '@langquest-next/core';
import { useSyncExternalStore } from 'react';
import type { Ctx } from '../shell/ctx';
import { onVideoChoice, setVideoChoice, videoChoice } from './videoChoice';
import { videosDownload } from './keptVideosModel';

export function useVideoChoice(ctx: Ctx): { admin: VideoDownloads; on: boolean; set: (on: boolean) => void } {
  const { orgId, languageId } = ctx.language;
  const mine = useSyncExternalStore(onVideoChoice, () => (orgId && languageId ? videoChoice(orgId, languageId) : null));
  // Offered, each person chooses; not offered, nobody has the switch. "Always" went with the setting this replaces.
  const admin: VideoDownloads = contentTypeOffered(ctx.org.state, ctx.language.state, 'videos') ? 'person' : 'never';
  return { admin, on: videosDownload(admin, mine), set: (on) => { if (orgId && languageId) setVideoChoice(orgId, languageId, on); } };
}
