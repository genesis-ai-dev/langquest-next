import { useSyncExternalStore } from 'react';
import type { Ctx } from '../shell/ctx';
import { bookDownloadState, onBookDownload, type BookDownloadState } from './bookDownload';
import type { ServerDownloadView } from './useBookDownload.native';

/**
 * A book's download as one thing to watch is a phone's (useBookDownload.native.ts, docs/book-download-plan.md): on the
 * web no download is followed, so its book keeps its own progress bar, and nothing is watched.
 */

export function useBookDownloadState(): BookDownloadState {
  return useSyncExternalStore(onBookDownload, bookDownloadState);
}

export function useServerDownload(_ctx: Ctx, _what: string): ServerDownloadView | null {
  return null;
}

export function useBookDownloadsToWatch(_ctx: Ctx): boolean {
  return false;
}

export function useBookDownloadWatch(_ctx: Ctx): void {}
