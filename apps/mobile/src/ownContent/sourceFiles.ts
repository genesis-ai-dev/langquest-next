// An organization's own website, app or API, read through the app's Worker
// (apps/web/worker/contentSources.ts): a browser may not read another site,
// and the key never comes here once it is saved.
import type { Fetched, Get } from '@langquest-next/own-content';
import { reportsServer } from '../reports/reportsServer';
import { limitedFetch } from '../server/sessionSafeFetch';

async function call(orgId: string, id: string, what: string, body?: unknown): Promise<Response> {
  if (!reportsServer) throw new Error('no server'); // i18n-ignore: for logs
  const token = await reportsServer.token();
  if (!token) throw new Error('signed out'); // i18n-ignore: for logs
  return (reportsServer.fetch ?? limitedFetch)(`${reportsServer.baseUrl}/api/orgs/${encodeURIComponent(orgId)}/content-sources/${id}/${what}`, {
    method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const TRIES = 4;

/** One address of a source at a time, again after a while when the site or our Worker asks for a rest or drops the connection. */
export function sourceGet(orgId: string, id: string): Get {
  return async (url) => {
    for (let n = 1; ; n++) {
      const res = await call(orgId, id, `get?url=${encodeURIComponent(url)}`).catch((e: unknown) => { if (n >= TRIES) throw e; return null; });
      const said = res?.headers.get('x-source');
      if (res && said) {
        const f = JSON.parse(decodeURIComponent(said)) as Omit<Fetched, 'bytes'>;
        if (![429, 503].includes(f.status) || n >= TRIES) return { ...f, bytes: new Uint8Array(await res.arrayBuffer()) };
      }
      await res?.text().catch(() => undefined);
      if (res && !said && (n >= TRIES || ![429, 502, 503].includes(res.status))) throw new Error(`Content address not read (${res.status})`); // i18n-ignore: for logs; the page says it in its own words
      await wait(res?.status === 429 ? 10_000 : 1500 * n);
    }
  };
}

/** Try a key at the source's address and keep it: `refused` when it does not open it. */
export async function saveKey(orgId: string, id: string, key: string): Promise<'saved' | 'refused' | 'unreachable'> {
  const res = await call(orgId, id, 'key', { key });
  const body = await res.json().catch(() => null) as { error?: string } | null;
  if (res.ok) return 'saved';
  return body?.error === 'refused' || body?.error === 'bad' ? 'refused' : 'unreachable';
}

/** A link for the person who has the key; it takes the place of the one before. */
export async function keyLink(orgId: string, id: string): Promise<{ link: string; until: string }> {
  const res = await call(orgId, id, 'link', {});
  const body = await res.json().catch(() => null) as { path?: string; until?: string } | null;
  if (!res.ok || !body?.path || !body.until) throw new Error(`Key link not made (${res.status})`); // i18n-ignore: for logs; the page says it in its own words
  return { link: `${reportsServer!.baseUrl || window.location.origin}${body.path}`, until: body.until };
}
