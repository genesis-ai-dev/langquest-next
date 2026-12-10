// Whether videos download on this phone for the open language: the admin's
// choice (`v1.VideoDownloadsSet`), and where each person chooses, this
// person's (videoChoice.ts).
import { videoDownloadsOf, type VideoDownloads } from '@langquest-next/core';
import { useSyncExternalStore } from 'react';
import type { Ctx } from '../shell/ctx';
import { onVideoChoice, setVideoChoice, videoChoice } from './videoChoice';
import { videosDownload } from './keptVideosModel';

export function useVideoChoice(ctx: Ctx): { admin: VideoDownloads; on: boolean; set: (on: boolean) => void } {
  const { orgId, languageId } = ctx.language;
  const mine = useSyncExternalStore(onVideoChoice, () => (orgId && languageId ? videoChoice(orgId, languageId) : null));
  const admin = videoDownloadsOf(ctx.language.state);
  return { admin, on: videosDownload(admin, mine), set: (on) => { if (orgId && languageId) setVideoChoice(orgId, languageId, on); } };
}
