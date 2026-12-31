// The files of a request to the LangQuest team, through the app's Worker
// (apps/web/worker/contentRequests.ts): each goes there before the request
// is sent, and comes back for the preview of what LangQuest made.
import { reportsServer } from '../reports/reportsServer';
import { limitedFetch } from '../server/sessionSafeFetch';

async function call(path: string, init: { method?: string; headers?: Record<string, string>; body?: Uint8Array<ArrayBuffer> } = {}): Promise<Response> {
  if (!reportsServer) throw new Error('no server'); // i18n-ignore: for logs
  const token = await reportsServer.token();
  if (!token) throw new Error('signed out'); // i18n-ignore: for logs
  return (reportsServer.fetch ?? limitedFetch)(`${reportsServer.baseUrl}${path}`, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
}
const filePath = (orgId: string, id: string, hash: string) => `/api/orgs/${encodeURIComponent(orgId)}/content-requests/${id}/files/${hash}`;

/** Put one file beside its request, before the request is sent. One that is there already is not sent twice. */
export async function sendFile(orgId: string, id: string, f: { hash: string; crc32: number; bytes: Uint8Array<ArrayBuffer> }): Promise<void> {
  const res = await call(filePath(orgId, id, f.hash), {
    method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'x-crc32': String(f.crc32) }, body: f.bytes
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`Content file not sent (${res.status}): ${body.slice(0, 200)}`); // i18n-ignore: for logs; the page says it in its own words
}

/** One of a request's files back, for the preview of what LangQuest made. */
export async function requestFile(orgId: string, id: string, hash: string): Promise<Uint8Array<ArrayBuffer>> {
  const res = await call(filePath(orgId, id, hash));
  if (!res.ok) { await res.text().catch(() => undefined); throw new Error(`Content file not received (${res.status})`); } // i18n-ignore: for logs; the page says it in its own words
  return new Uint8Array(await res.arrayBuffer());
}
