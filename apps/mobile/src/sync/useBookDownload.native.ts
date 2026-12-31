import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { noteExpected } from '../diagnostics/report';
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import {
  bookDownloadState, downloadSheetOpen, eventualDrop, onBookDownload, serverDownloadDismiss, serverDownloadOf, serverDownloadStop, serverDownloadTick,
  type BookDownloadState
} from './bookDownload';
import { downloadPartsOf, downloadStateOf, partsComplete, partsTotal, SERVER_DOWNLOAD_WORDS, type DownloadParts, type DownloadState, type ServerDownload } from './bookDownloadModel';
import type { DownloadWords } from './DownloadSheet';
import { materialOf } from './offlineText';
import { useKeptOffline } from './useKeptOffline';
import { useReferenceRevision } from './useOfflineSummary';
import { isOffline } from './uploadsModel';

/**
 * A book's download from the server, for its line and its sheet (docs/book-download-plan.md): the one under way where it
 * is this book's, with how much is here, what it says, and its buttons.
 */

export function useBookDownloadState(): BookDownloadState {
  return useSyncExternalStore(onBookDownload, bookDownloadState);
}

export interface ServerDownloadView {
  download: ServerDownload;
  parts: DownloadParts | 'checking';
  state: DownloadState;
  words: DownloadWords;
  sheet: boolean;
  open: () => void;
  hide: () => void;
  stop: () => void;
  dismiss: () => void;
}

export function useServerDownload(ctx: Ctx, what: string): ServerDownloadView | null {
  const s = useBookDownloadState();
  const download = serverDownloadOf(s, ctx.language.orgId, ctx.language.languageId, what);
  const counted = useKeptOffline(ctx);
  const parts = useMemo(() => (download ? downloadPartsOf(download.unitIds, counted, materialOf) : 'checking'), [download, counted]);
  const { keepOffline } = ctx.language.blobs;
  const stop = useCallback(() => {
    const added = serverDownloadStop();
    if (added.length > 0) void keepOffline(added, false).catch((e: unknown) => noteExpected('book download: stop', e));
  }, [keepOffline]);
  if (!download) return null;
  const state = downloadStateOf(download.phase);
  const counts = parts === 'checking' ? { here: 0, total: 0 } : partsTotal(parts);
  const w = SERVER_DOWNLOAD_WORDS[download.phase];
  const words: DownloadWords = {
    title: t(w.title, { what }),
    sub: w.sub ? t(w.sub, { what, here: counts.here, total: counts.total }) : null
  };
  return {
    download, parts, state, words, sheet: s.sheet, stop,
    open: () => downloadSheetOpen(true), hide: () => downloadSheetOpen(false), dismiss: serverDownloadDismiss
  };
}

/** Is there a book's download of this language to watch: one from the server, or one kept "Get when possible"? With none, the counts of what is kept are not followed. */
export function useBookDownloadsToWatch(ctx: Ctx): boolean {
  const { orgId, languageId } = ctx.language;
  const ours = (d: { orgId: string; languageId: string } | null) => !!d && d.orgId === orgId && d.languageId === languageId;
  const s = useBookDownloadState();
  return ours(s.server) || s.eventual.some(ours);
}

/**
 * Mounted once beside the screens while there is one to watch: the server download follows the counts and the connection (`serverDownloadNow`), and a
 * book kept "Get when possible" is said once when every file that can come is here, or forgotten once it is let go.
 */
export function useBookDownloadWatch(ctx: Ctx): void {
  const s = useBookDownloadState();
  // A passage is ready once its guide and reference audio are worked out, which is their news, not the language's: mounted
  // beside the screens, this would not be drawn again for it (a book stayed "Downloading" once all was here, 2026-12-01).
  useReferenceRevision();
  const counted = useKeptOffline(ctx);
  const { orgId, languageId } = ctx.language;
  const online = !isOffline(ctx.language.online);
  const { keptUnits } = ctx.language.blobs;
  const server = s.server && s.server.orgId === orgId && s.server.languageId === languageId ? s.server : null;
  const complete = server ? partsComplete(downloadPartsOf(server.unitIds, counted, materialOf)) : false;
  useEffect(() => {
    if (!server) return;
    serverDownloadTick(Date.now(), { complete, online });
    // A result goes after a while, which only time changes.
    const timer = setInterval(() => serverDownloadTick(Date.now(), { complete, online }), 15_000);
    return () => clearInterval(timer);
  }, [server, complete, online]);
  const toast = ctx.toast;
  useEffect(() => {
    const here = s.eventual.filter((e) => e.orgId === orgId && e.languageId === languageId);
    if (here.length === 0) return;
    const gone = here.filter((e) => !e.unitIds.some((u) => keptUnits.has(u)));
    const finished = here.filter((e) => !gone.includes(e) && partsComplete(downloadPartsOf(e.unitIds, counted, materialOf)));
    for (const e of finished) {
      const parts = downloadPartsOf(e.unitIds, counted, materialOf);
      const cannot = parts === 'checking' ? 0 : parts.cannot;
      toast(cannot > 0 ? t('offline.bookDownload.finishedCannot', { what: e.what, count: cannot }) : t('offline.bookDownload.finished', { what: e.what }));
    }
    eventualDrop([...gone, ...finished]);
  }, [s.eventual, counted, orgId, languageId, keptUnits, toast]);
}
