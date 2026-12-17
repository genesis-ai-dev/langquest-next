// i18n-ignore-file: a request to our own server, never shown.
import type { LinkVideo } from '@langquest-next/core';
import { limitedFetch } from './sessionSafeFetch';

/**
 * The tutorial videos chosen for a language, and which show each screen, from the app's own server
 * (LAN-244, docs/decisions/2026-11-17-help-page-tutorial-video-links.md). Null when there is no address to ask, or
 * nothing answered: the help page then shows no link. Held to the time limit (`limitedFetch`): the app keeps a
 * language's answer for the run, and one that never came left the help page without links until a restart.
 */
/** A language's videos, and each screen's videos best first. */
export interface TutorialList { videos: LinkVideo[]; screens: Readonly<Record<string, readonly string[]>> }

export async function tutorialVideos(origin: string | null, language: string): Promise<TutorialList | null> {
  if (!origin) return null;
  try {
    const res = await limitedFetch(`${origin}/api/tutorial-links?lang=${encodeURIComponent(language)}`);
    if (!res.ok) {
      // Read, so its limit ends now and is not counted later as a request that got no answer.
      await res.text();
      return null;
    }
    const body = (await res.json()) as { videos?: LinkVideo[]; screens?: Record<string, readonly string[]> };
    if (!Array.isArray(body.videos) || !body.screens || typeof body.screens !== 'object') return null;
    return { videos: body.videos.filter((v) => typeof v?.title === 'string'), screens: body.screens };
  } catch {
    return null;
  }
}
