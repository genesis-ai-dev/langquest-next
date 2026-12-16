import type { Ctx } from '../shell/ctx';
import { useBookDownloadsToWatch, useBookDownloadWatch } from './useBookDownload';

/**
 * Book downloads, followed whatever screen is open (docs/book-download-plan.md): a download from the server moves on as
 * its files come and the connection goes and returns, and a book kept "Get when possible" is said once when it
 * finished. Draws nothing.
 */
export function BookDownloadWatch(props: { ctx: Ctx }) {
  return useBookDownloadsToWatch(props.ctx) ? <Watch ctx={props.ctx} /> : null;
}

function Watch(props: { ctx: Ctx }) {
  useBookDownloadWatch(props.ctx);
  return null;
}
