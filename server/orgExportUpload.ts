/**
 * The organization export job's requests that put the zip in R2 through the
 * Worker (`POST /api/org-exports/:id/upload`, apps/web/worker/orgExports.ts):
 * create the upload, send each part, complete it, or abort it. Apart from
 * server/orgExport.ts, which runs as soon as it is imported, so the tests can
 * reach it.
 */
import { BLOB_WAITS_MS } from '@langquest-next/sync/server';

/** One upload step for the export `id`: `query` names the action (`action=part&n=3&uploadId=...`). */
export type UploadStep = (id: string, query: string, init?: RequestInit) => Promise<Response>;

/** A status that says the Worker or R2 failed for a moment, so the same request can work again. */
const mayWorkAgain = (status: number) => status === 429 || status >= 500;

/**
 * The steps asked again after a failure that may pass, with the waits a file's read has
 * (BLOB_WAITS_MS, LAN-345): one 5xx while a 32 MiB part went up ended an export that had run for
 * hours. Each is safe to send twice. A part sent again under its number takes the place of the
 * first, and only the etag that came back is completed. A second create leaves the first upload
 * empty, and R2 aborts an upload left unfinished after 7 days. A complete sends the same parts,
 * so it makes the same file; one whose answer was lost fails the second time, and the export
 * fails as it did before. An abort is asked once: the job ignores its failure, and R2 removes
 * the parts after 7 days.
 */
const ASKED_AGAIN = new Set(['create', 'part', 'complete']);

/** The upload steps on the Worker at `apiUrl`, sent with the service key. */
export function exportUploads(apiUrl: string, key: string, opts: { wait?: (ms: number) => Promise<void> } = {}): UploadStep {
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const base = apiUrl.replace(/\/$/, '');
  return async (id, query, init = {}) => {
    const again = ASKED_AGAIN.has(new URLSearchParams(query).get('action') ?? '');
    for (let attempt = 0; ; attempt++) {
      const last = !again || attempt >= BLOB_WAITS_MS.length;
      const res = await fetch(`${base}/api/org-exports/${id}/upload?${query}`, { method: 'POST', ...init, headers: { authorization: `Bearer ${key}`, ...(init.headers ?? {}) } })
        .catch((e: unknown) => {
          if (last) throw e;
          return null;
        });
      if (res?.ok) return res;
      if (res && (!mayWorkAgain(res.status) || last)) throw new Error(`export upload ${query.split('&')[0]} (${res.status}): ${(await res.text()).slice(0, 200)}`);
      if (res) await res.body?.cancel();
      await wait(BLOB_WAITS_MS[attempt]!);
    }
  };
}
