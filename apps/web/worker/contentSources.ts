import { fingerprint, SourceError, type Fetched, type SourceList } from '@langquest-next/own-content';
import { serviceClient, type Env } from './env';
import { bytesUpTo, textUpTo } from './requestBody';

/**
 * An organization's own website, app or API, read for its admin (docs/own-content.md, migration
 * 20261229030000_content_sources.sql). A browser may not read another site, and must not hold the key; so the app asks
 * here for one address at a time, and all the work with what comes back is the app's (packages/own-content online.ts).
 *
 *   GET  /api/orgs/:org/content-sources/:id/get?url=   what is at an address, with the source's key when it is the
 *                                                      source's own site; what the answer said is in x-source
 *   POST /api/orgs/:org/content-sources/:id/key        { key }: tried, then kept in Vault
 *   POST /api/orgs/:org/content-sources/:id/link       a link for the person who has the key: { path, until }
 *
 * All need a bearer token of someone with Manage Reference at the organization's level. The page behind the link is
 * contentKeyPage.ts. A key goes to the origin it was given for and to no other, also when that site sends us elsewhere.
 */
export interface OpenSource { address: string; how: string | null; key: string | null }
export interface SourceDeps {
  profileOf(token: string): Promise<string | null>;
  /** `content_source_open`: null unless this person may. */
  open(orgId: string, id: string, by: string): Promise<OpenSource | null>;
  link(orgId: string, id: string, by: string, hash: string): Promise<string | null>;
  byLink(hash: string): Promise<{ address: string; orgName: string } | null>;
  putKey(k: { orgId?: string; id?: string; by?: string; hash?: string; address?: string; how: string; key: string }): Promise<boolean>;
  fetch: typeof fetch;
  /** Whether this organization, or this reader of a key page, may ask now. */
  allowed(who: string, of: 'source' | 'key'): Promise<boolean>;
  /** The local stack reads sites on this machine; the hosted Worker never does. */
  local?: boolean;
}

/** An answer at most: a file's limit (packages/core MAX_FILE_BYTES). */
const MAX_BYTES = 50 * 1024 * 1024;
const TIMEOUT_MS = 30_000, MAX_REDIRECTS = 5, MAX_KEY = 4000;

const NO_STORE = { 'cache-control': 'private, no-store' };
const json = (status: number, body: unknown) => Response.json(body, { status, headers: NO_STORE });
const bearer = (r: Request) => /^Bearer (.+)$/.exec(r.headers.get('authorization') ?? '')?.[1];
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const linkHash = async (token: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PATH = new RegExp(`^/api/orgs/([^/]+)/content-sources/(${UUID})/(get|key|link)$`);
export const isSourcePath = (path: string) => /^\/api\/orgs\/[^/]+\/content-sources\//.test(path);

/** A public website's address, or null: no address of a machine, of this network or of our own. */
export function publicUrl(address: string, local = false): URL | null {
  let u: URL;
  try { u = new URL(address); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  if (local && ['localhost', '127.0.0.1'].includes(u.hostname)) return u;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  // A last part with a letter in it: an address of numbers alone is a machine's, however it is written.
  if (!/^([a-z0-9_-]+\.)+[a-z][a-z0-9-]*$/.test(host) || (u.port && !['80', '443', '8080', '8443'].includes(u.port))) return null;
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa|onion|test|invalid)$/.test(host) || /(^|\.)langquest\.org$/.test(host)) return null;
  return u;
}

/** The request's address and headers with the key in its place ("bearer", "header:x-api-key", "query:api_key"). */
function withKey(url: URL, how: string, key: string): { url: string; headers: Record<string, string> } {
  const [where, name] = how.split(/:(.*)/s) as [string, string | undefined];
  if (where === 'query') { const u = new URL(url); u.searchParams.set(name!, key); return { url: u.href, headers: {} }; }
  if (where === 'bearer') return { url: url.href, headers: { authorization: `Bearer ${key}` } };
  if (where === 'basic') return { url: url.href, headers: { authorization: `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(key)))}` } };
  return { url: url.href, headers: { [name!]: key } };
}

export class NotPublic extends Error { constructor() { super('not a public address'); } }

/** One address, past its redirects, each looked at again; `at` is where it ended, never with a key in it. */
export async function askSource(deps: Pick<SourceDeps, 'fetch' | 'local'>, address: string, source: OpenSource): Promise<{ response: Response; at: string }> {
  const home = new URL(source.address).origin;
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let to = address;
  for (let n = 0; ; n++) {
    const url = publicUrl(to, deps.local);
    if (!url) throw new NotPublic();
    const own = source.key && source.how && url.origin === home ? withKey(url, source.how, source.key) : { url: url.href, headers: {} };
    const response = await deps.fetch(own.url, { redirect: 'manual', signal, headers: { accept: 'application/json, text/html;q=0.9, */*;q=0.8', 'user-agent': 'LangQuest (+https://langquest.org)', ...own.headers } });
    const next = [301, 302, 303, 307, 308].includes(response.status) ? response.headers.get('location') : null;
    if (!next || n >= MAX_REDIRECTS) return { response, at: url.href };
    await response.body?.cancel().catch(() => undefined);
    const then = new URL(next, url);
    // A site that sends us on with the address as it got it would hand the key back in it.
    if (source.how?.startsWith('query:')) then.searchParams.delete(source.how.slice(6));
    to = then.href;
  }
}

/** What an answer said of itself, for `Fetched` (online.ts). */
function saidOf(response: Response, at: string): Omit<Fetched, 'bytes'> {
  const total = Number(['x-wp-total', 'x-total-count', 'x-total'].map((h) => response.headers.get(h)).find((v) => v && /^\d+$/.test(v)) ?? NaN);
  const next = /<([^>]+)>\s*;[^,]*\brel="?next"?/i.exec(response.headers.get('link') ?? '')?.[1];
  return { url: at, status: response.status, type: response.headers.get('content-type') ?? '', ...(Number.isFinite(total) ? { total } : {}), ...(next ? { next } : {}) };
}

/** The ways a key is given, the common ones first. A person may paste the header whole ("X-Api-Key: 12ab", "Bearer 12ab"). */
function ways(pasted: string): { how: string; key: string }[] {
  const header = /^([A-Za-z][A-Za-z0-9-]{0,39}):\s+(\S.*)$/.exec(pasted) ?? /^((?:x-)?(?:api-?key|auth-?token|access-?token|authorization)):(.+)$/i.exec(pasted);
  if (header) return [{ how: `header:${header[1]!.toLowerCase()}`, key: header[2]!.trim() }];
  if (/^(bearer|basic|token|apikey) \S+$/i.test(pasted)) return [{ how: 'header:authorization', key: pasted }];
  const h = ['bearer', ...(pasted.includes(':') ? ['basic'] : []), 'header:x-api-key', 'header:api-key', 'header:apikey', 'header:authorization', 'header:x-auth-token', 'query:api_key', 'query:apikey', 'query:key', 'query:access_token', 'query:token'];
  return h.map((how) => ({ how, key: pasted }));
}

export type Tried = { how: string; key: string } | 'refused' | 'unreachable' | 'bad';

/** How this address takes this key. One that opens without a key takes it as most do. */
export async function tryKey(deps: Pick<SourceDeps, 'fetch' | 'local'>, address: string, pasted: string): Promise<Tried> {
  const key = pasted.trim();
  // What a header cannot hold is no key.
  if (!key || key.length > MAX_KEY || !/^[\x20-\x7e]+$/.test(key) || !publicUrl(address, deps.local)) return 'bad';
  for (const w of ways(key)) {
    let status: number;
    try {
      const { response } = await askSource(deps, address, { address, ...w });
      status = response.status;
      await response.body?.cancel().catch(() => undefined);
    } catch { return 'unreachable'; }
    if (status >= 500) return 'unreachable';
    // Some answer a key they do not know with 400 or 429 rather than 401.
    if (![400, 401, 403, 429].includes(status)) return w;
  }
  return 'refused';
}

export async function handleContentSources(request: Request, deps: SourceDeps): Promise<Response> {
  const url = new URL(request.url);
  const m = PATH.exec(url.pathname);
  if (!m) return json(404, { error: 'Not found.' });
  const token = bearer(request);
  const by = token ? await deps.profileOf(token) : null;
  if (!by) return json(401, { error: 'Sign in again.' });
  let orgId: string;
  try { orgId = decodeURIComponent(m[1]!); } catch { return json(404, { error: 'Not found.' }); }
  const id = m[2]!, what = m[3]!;
  if (request.method !== (what === 'get' ? 'GET' : 'POST')) return json(405, { error: 'Not supported here.' });
  try {
    const source = await deps.open(orgId, id, by);
    if (!source) return json(403, { error: 'Only someone who manages reference material may do this.' });
    if (!(await deps.allowed(orgId, 'source'))) return json(429, { error: 'busy' });
    if (what === 'get') return await get(url.searchParams.get('url') ?? '', source, deps);
    if (what === 'link') {
      const secret = hex(crypto.getRandomValues(new Uint8Array(16)));
      const until = await deps.link(orgId, id, by, await linkHash(secret));
      return until ? json(200, { path: `/content-key/${secret}`, until }) : json(403, { error: 'Not allowed.' });
    }
    const body = JSON.parse(await textUpTo(request, 20_000) ?? 'null') as { key?: unknown } | null;
    const tried = await tryKey(deps, source.address, typeof body?.key === 'string' ? body.key : '');
    if (typeof tried === 'string') return json(400, { error: tried });
    return await deps.putKey({ orgId, id, by, ...tried }) ? json(200, { saved: true }) : json(403, { error: 'Not allowed.' });
  } catch (e) {
    // The address may have a key of somebody's in it, so only what kind of failure it was.
    console.error('content sources:', e instanceof Error ? e.name : 'failed');
    return json(502, { error: 'unreachable' });
  }
}

async function get(address: string, source: OpenSource, deps: SourceDeps): Promise<Response> {
  let got: Awaited<ReturnType<typeof askSource>>;
  try { got = await askSource(deps, address, source); } catch (e) {
    return e instanceof NotPublic ? json(400, { error: 'not_public' }) : json(502, { error: 'unreachable' });
  }
  const { response, at } = got;
  const tooBig = Number(response.headers.get('content-length') ?? 0) > MAX_BYTES;
  if (tooBig) await response.body?.cancel().catch(() => undefined);
  let size = 0;
  const upTo = new TransformStream<Uint8Array, Uint8Array>({
    transform(piece, out) { size += piece.byteLength; if (size > MAX_BYTES) out.error(new Error('too big')); else out.enqueue(piece); }
  });
  return new Response(tooBig ? null : response.body?.pipeThrough(upTo) ?? null, {
    headers: {
      // Somebody else's bytes, never shown as a page of this site; a picture read for the preview is there again when it is published.
      'content-type': 'application/octet-stream', 'content-disposition': 'attachment', 'x-content-type-options': 'nosniff',
      'cache-control': response.ok && /^(image|audio|video)\//.test(response.headers.get('content-type') ?? '') ? 'private, max-age=3600' : 'private, no-store',
      'x-source': encodeURIComponent(JSON.stringify(saidOf(response, at)))
    }
  });
}

// ---- the look each day --------------------------------------------------------------------------

export interface LookDeps extends Pick<SourceDeps, 'fetch' | 'local'> {
  due(limit: number): Promise<(OpenSource & { id: string; lists: SourceList[] })[]>;
  seen(id: string, print: string): Promise<boolean>;
}

/** The sources whose day it is: what they say now, and whether that is new. A site that does not answer waits for tomorrow. */
export async function lookAtSources(deps: LookDeps): Promise<{ looked: number; changed: number; missed: number }> {
  const n = { looked: 0, changed: 0, missed: 0 };
  for (const s of await deps.due(5)) {
    const read = async (url: string): Promise<Fetched> => {
      const { response, at } = await askSource(deps, url, s);
      // A list, not a film: a few megabytes at most.
      const bytes = await bytesUpTo(new Request('https://x/', { method: 'POST', body: response.body, duplex: 'half' } as RequestInit), 8 * 1024 * 1024);
      if (!bytes) throw new SourceError(413);
      return { ...saidOf(response, at), bytes: new Uint8Array(bytes) };
    };
    try {
      if (await deps.seen(s.id, await fingerprint(read, s.lists))) n.changed++;
      n.looked++;
    } catch (e) {
      n.missed++;
      console.error(JSON.stringify({ event: 'content_source_look_missed', source: s.id, status: e instanceof SourceError ? e.status : 0 }));
    }
  }
  return n;
}

const rpc = async (env: Env, name: string, args: Record<string, unknown>): Promise<unknown> => {
  const { data, error } = await serviceClient(env).rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
};
const local = (env: Env) => (env.CONTENT_SOURCES_LOCAL === 'true' ? { local: true } : {});

export function sourceDeps(env: Env, profileOf: SourceDeps['profileOf']): SourceDeps {
  return {
    profileOf, ...local(env),
    fetch: (input, init) => fetch(input, init),
    open: (orgId, id, by) => rpc(env, 'content_source_open', { p_org: orgId, p_id: id, p_by: by }) as Promise<OpenSource | null>,
    link: (orgId, id, by, hash) => rpc(env, 'content_source_link', { p_org: orgId, p_id: id, p_by: by, p_hash: hash }) as Promise<string | null>,
    byLink: (hash) => rpc(env, 'content_source_by_link', { p_hash: hash }) as Promise<{ address: string; orgName: string } | null>,
    putKey: async (k) => (await rpc(env, 'content_source_key_put', { p_org: k.orgId ?? null, p_id: k.id ?? null, p_by: k.by ?? null, p_hash: k.hash ?? null, p_address: k.address ?? null, p_how: k.how, p_key: k.key })) === true,
    allowed: async (who, of) => {
      const limit = of === 'source' ? env.SOURCE_RATE_LIMIT : env.LINK_RATE_LIMIT;
      return !limit || (await limit.limit({ key: `${of}:${who}` })).success;
    }
  };
}

export const lookDeps = (env: Env): LookDeps => ({
  ...local(env), fetch: (input, init) => fetch(input, init),
  due: async (limit) => (await rpc(env, 'content_sources_due', { p_limit: limit }) ?? []) as Awaited<ReturnType<LookDeps['due']>>,
  seen: async (id, print) => (await rpc(env, 'content_source_seen', { p_id: id, p_seen: print })) === true
});
