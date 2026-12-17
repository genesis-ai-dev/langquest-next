// The Digital Bible Library's calls to the Worker (apps/web/worker/dbl.ts,
// docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md):
// give the organization's key, and list the Bibles it opens. The Worker
// checks that the person manages reference material, and checks the key with
// DBL; nothing here does. The key goes to LangQuest's server only, and never
// comes back.
import { reportsServer } from '../reports/reportsServer';
import { limitedFetch } from '../server/sessionSafeFetch';
import type { DblBible } from './dblModel';

/** Whether the app can reach the server that talks to DBL. */
export const canUseDbl = reportsServer !== null;

export type KeyAnswer = { ok: true; keyEnd: string } | { ok: false; reason: 'refused' | 'bad_key' | 'not_allowed' | 'offline' };
export type BiblesAnswer = { ok: true; bibles: DblBible[]; recordings: DblBible[] } | { ok: false; reason: 'refused' | 'no_key' | 'not_allowed' | 'offline' };

/** Held to the time limit (`limitedFetch`): on a dead connection a call says offline, where it waited for ever. */
async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Response> {
  if (!reportsServer) throw new Error('no server');
  const token = await reportsServer.token();
  if (!token) throw new Error('signed out');
  return (reportsServer.fetch ?? limitedFetch)(`${reportsServer.baseUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

/** The Worker's error word. Every refusal's body is read, so its limit ends now and is not counted later as a request that got no answer. */
const errorOf = async (res: Response): Promise<string> => String(((await res.json().catch(() => ({}))) as { error?: unknown }).error ?? '');

/** Give the organization's key: LangQuest checks it with DBL and keeps it. */
export async function saveDblKey(orgId: string, token: string, secret: string): Promise<KeyAnswer> {
  try {
    const res = await call('POST', `/api/orgs/${encodeURIComponent(orgId)}/dbl/key`, { token, secret });
    if (res.ok) return { ok: true, keyEnd: String(((await res.json()) as { keyEnd?: unknown }).keyEnd ?? '') };
    const error = await errorOf(res);
    if (res.status === 403) return { ok: false, reason: 'not_allowed' };
    return { ok: false, reason: error === 'refused' || error === 'bad_key' ? error : 'offline' };
  } catch {
    return { ok: false, reason: 'offline' };
  }
}

/** The text Bibles and the recordings the organization's key opens, licensed ones first. */
export async function dblBibles(orgId: string): Promise<BiblesAnswer> {
  try {
    const res = await call('GET', `/api/orgs/${encodeURIComponent(orgId)}/dbl/bibles`);
    if (res.ok) {
      const body = (await res.json()) as { bibles: DblBible[]; recordings?: DblBible[] };
      return { ok: true, bibles: body.bibles, recordings: body.recordings ?? [] };
    }
    const error = await errorOf(res);
    if (res.status === 403) return { ok: false, reason: 'not_allowed' };
    return { ok: false, reason: error === 'refused' || error === 'no_key' ? error : 'offline' };
  } catch {
    return { ok: false, reason: 'offline' };
  }
}
