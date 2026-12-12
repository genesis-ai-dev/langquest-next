import type { LanguageHandle } from '../sync/useLanguage';
import { clipReachOf } from './clipsAvailable';
import type { ClipReach } from './clipReachModel';
import { useFilesHere } from './useFilesHere';

/**
 * Where a recording's parts are for this device (clipReachModel.ts), for a
 * screen that holds back what cannot be done to a recording it cannot play.
 * One of its files arriving or leaving draws the screen again, so what it holds back
 * follows the players on it; going online or offline already does, through
 * the language.
 */
export function useClipsReach(language: LanguageHandle, hashes: readonly string[]): ClipReach {
  useFilesHere(language.blobs.store, hashes);
  return clipReachOf(language, hashes);
}
