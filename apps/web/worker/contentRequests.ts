import { serviceClient, type Env } from './env';
import { BadDigest, resolveRange, type BlobBucket } from './blobs';
import { zipStream, ZIP_FILES } from './contentZip';
import { r2Bucket } from './r2';

/**
 * The files an organization sends with a request to the LangQuest team (docs/own-content.md, migration
 * 20261229001500_content_requests.sql): its originals as they are, private, under content-uploads/ in the file store
 * and never in the library.
 *
 *   PUT /api/orgs/:org/content-requests/:id/files/:sha256   one file, before the request is sent; x-crc32 (Manage Reference)
 *   GET /api/orgs/:org/content-requests/:id/files/:sha256   the same file back, for the preview (Manage Reference; range reads)
 *   GET /api/content-files/:id/zip?part=                    a request's files as a zip, by a link staff ask the ops dashboard for
 *
 * The request itself, its messages and its rules are the app's own calls to the database (content_request_*).
 * The files go 30 days after their request ends, and 2 days after an upload whose request was never sent
 * (`expireContentFiles`, on the Worker's ten-minute tick).
 */
export interface ZipContents { orgId: string; at: string; files: { path: string; hash: string; bytes: number; crc32: number }[] }

export interface ContentDeps {
  serviceKey: string;
  profileOf(token: string): Promise<string | null>;
  /** `content_file_claim`: `ok`, `stored`, `not_allowed`, `sent` or `full`. */
  claim(f: { orgId: string; requestId: string; by: string; hash: string; bytes: number; crc32: number }): Promise<string>;
  stored(requestId: string, hash: string): Promise<void>;
  mayRead(orgId: string, requestId: string, by: string, hash: string): Promise<boolean>;
  zip(requestId: string): Promise<ZipContents | null>;
  bucket: Pick<BlobBucket, 'get' | 'head' | 'put'>;
  now(): number;
}

/** A file at most, as everywhere in the store (packages/core MAX_FILE_BYTES). */
export const CONTENT_FILE_BYTES = 50 * 1024 * 1024;
/** How long a link to the zip works: a big download may begin again within it. */
export const ZIP_LINK_MS = 6 * 60 * 60_000;

export const contentKey = (orgId: string, requestId: string, hash: string) => `content-uploads/${orgId}/${requestId}/${hash}`;

const NO_STORE = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const json = (status: number, body: unknown) => Response.json(body, { status, headers: NO_STORE });
const bearer = (r: Request) => /^Bearer (.+)$/.exec(r.headers.get('authorization') ?? '')?.[1];
const bytes = (s: string) => new TextEncoder().encode(s);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const FILE = new RegExp(`^/api/orgs/([^/]+)/content-requests/(${UUID})/files/([0-9a-f]{64})$`);
const ZIP = new RegExp(`^/api/content-files/(${UUID})/zip$`);
export const isContentPath = (path: string) => /^\/api\/orgs\/[^/]+\/content-requests\//.test(path) || path.startsWith('/api/content-files/');

async function linkKey(serviceKey: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest('SHA-256', bytes(`langquest content request files v1\n${serviceKey}`));
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** Links to a request's files, one zip for each ZIP_FILES of them; null when they are gone. */
export async function zipLinks(requestId: string, deps: Pick<ContentDeps, 'serviceKey' | 'zip' | 'now'>): Promise<string[] | null> {
  const contents = await deps.zip(requestId);
  if (!contents?.files.length) return null;
  const key = await linkKey(deps.serviceKey);
  const expires = deps.now() + ZIP_LINK_MS;
  const parts = Math.ceil(contents.files.length / ZIP_FILES);
  return Promise.all(Array.from({ length: parts }, async (_, i) => {
    const sig = hex(await crypto.subtle.sign('HMAC', key, bytes(`${requestId}\n${i + 1}\n${expires}`)));
    return `/api/content-files/${requestId}/zip?part=${i + 1}&expires=${expires}&sig=${sig}`;
  }));
}

export async function handleContentRequests(request: Request, deps: ContentDeps): Promise<Response> {
  try {
    return await answer(request, deps);
  } catch (e) {
    console.error('content requests:', e);
    return json(502, { error: 'Files are not available just now. Try again.' });
  }
}

async function answer(request: Request, deps: ContentDeps): Promise<Response> {
  const url = new URL(request.url);
  const zip = ZIP.exec(url.pathname);
  if (zip) return request.method === 'GET' ? sendZip(url, zip[1]!, deps) : json(405, { error: 'Only GET is supported.' });
  const m = FILE.exec(url.pathname);
  if (!m) return json(404, { error: 'Not found.' });
  const token = bearer(request);
  const profileId = token ? await deps.profileOf(token) : null;
  if (!profileId) return json(401, { error: 'Sign in again.' });
  let orgId: string;
  try { orgId = decodeURIComponent(m[1]!); } catch { return json(404, { error: 'Not found.' }); }
  const requestId = m[2]!, hash = m[3]!;
  if (request.method === 'PUT') return put(request, { orgId, requestId, by: profileId, hash }, deps);
  if (request.method === 'GET') return get(request, { orgId, requestId, by: profileId, hash }, deps);
  return json(405, { error: 'Only GET and PUT are supported.' });
}

interface Named { orgId: string; requestId: string; by: string; hash: string }

async function put(request: Request, f: Named, deps: ContentDeps): Promise<Response> {
  const length = Number(request.headers.get('content-length') ?? NaN);
  const crc32 = Number(request.headers.get('x-crc32') ?? NaN);
  if (!Number.isSafeInteger(length) || length < 0) return json(411, { error: 'Send the file with its length.', code: 'length' });
  if (length > CONTENT_FILE_BYTES) return json(413, { error: 'A file is at most 50 MB.', code: 'too_big' });
  if (!Number.isInteger(crc32) || crc32 < 0 || crc32 > 0xffffffff) return json(400, { error: 'Send x-crc32: the CRC-32 of the file.', code: 'crc32' });
  const may = await deps.claim({ ...f, bytes: length, crc32 });
  if (may !== 'ok') await request.body?.cancel().catch(() => undefined);
  if (may === 'stored') return json(200, { stored: true });
  if (may === 'not_allowed') return json(403, { error: 'Only someone who manages reference material may do this.', code: may });
  if (may !== 'ok') return json(409, { error: may === 'sent' ? 'This request was sent already.' : 'These files are more than one request takes: 3,000 files and 2 GB.', code: may });
  try {
    await deps.bucket.put(contentKey(f.orgId, f.requestId, f.hash), length === 0 ? new Uint8Array(0) : request.body ?? new Uint8Array(0), length, f.hash, 'application/octet-stream');
  } catch (e) {
    if (e instanceof BadDigest) return json(400, { error: 'The file did not arrive whole. Send it again.', code: 'digest' });
    throw e;
  }
  await deps.stored(f.requestId, f.hash);
  return json(200, { stored: true });
}

async function get(request: Request, f: Named, deps: ContentDeps): Promise<Response> {
  if (!(await deps.mayRead(f.orgId, f.requestId, f.by, f.hash))) return json(404, { error: 'No such file.' });
  const key = contentKey(f.orgId, f.requestId, f.hash);
  const head = await deps.bucket.head(key);
  if (!head) return json(404, { error: 'No such file.' });
  const range = resolveRange(request.headers.get('range'), head.size);
  if (range === 'unsatisfiable') return new Response(null, { status: 416, headers: { 'content-range': `bytes */${head.size}` } });
  const file = await deps.bucket.get(key, range ?? undefined);
  if (!file) return json(404, { error: 'No such file.' });
  // The organization's own bytes, never shown as a page of this site.
  const headers: Record<string, string> = { ...NO_STORE, 'content-type': 'application/octet-stream', 'content-disposition': 'attachment', 'accept-ranges': 'bytes', 'content-length': String(range ? range.length : head.size) };
  if (range) headers['content-range'] = `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`;
  return new Response(file.body, { status: range ? 206 : 200, headers });
}

async function sendZip(url: URL, requestId: string, deps: ContentDeps): Promise<Response> {
  const part = Number(url.searchParams.get('part')), expires = Number(url.searchParams.get('expires')), sig = url.searchParams.get('sig') ?? '';
  const good = Number.isSafeInteger(part) && part >= 1 && Number.isSafeInteger(expires) && expires >= deps.now() && /^[0-9a-f]{64}$/.test(sig)
    && await crypto.subtle.verify('HMAC', await linkKey(deps.serviceKey), new Uint8Array(sig.match(/../g)!.map((b) => parseInt(b, 16))), bytes(`${requestId}\n${part}\n${expires}`));
  if (!good) return json(403, { error: 'This link has expired. Ask the ops dashboard for a new one.' });
  const contents = await deps.zip(requestId);
  const files = contents?.files.slice((part - 1) * ZIP_FILES, part * ZIP_FILES) ?? [];
  if (!contents || !files.length) return json(404, { error: 'These files are gone.' });
  const open = (hash: string) => async () => {
    const file = await deps.bucket.get(contentKey(contents.orgId, requestId, hash));
    if (!file) throw new Error('a file of the request is gone');
    return file.body as ReadableStream<Uint8Array>;
  };
  // packages/own-content `unpack` knows this name, and gives the files the paths the organization gave them.
  const name = `content-${requestId.slice(0, 8)}${part > 1 ? `-${part}` : ''}.zip`;
  return new Response(zipStream(files.map((f) => ({ path: f.path, bytes: f.bytes, crc32: f.crc32, open: open(f.hash) }))), {
    headers: { ...NO_STORE, 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${name}"` }
  });
}

export interface ExpireDeps {
  due(limit: number): Promise<{ orgId: string; id: string; hashes: string[] }[]>;
  gone(requestId: string): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

/** The files whose time is over, a few requests a tick; a request whose files did not go is due again at the next. */
export async function expireContentFiles(deps: ExpireDeps): Promise<number> {
  const due = await deps.due(5);
  for (const r of due) {
    const keys = r.hashes.map((h) => contentKey(r.orgId, r.id, h));
    // R2 deletes at most 1,000 at a time.
    for (let i = 0; i < keys.length; i += 1000) await deps.remove(keys.slice(i, i + 1000));
    await deps.gone(r.id);
  }
  return due.length;
}

const rpcOf = (env: Env) => async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
  const { data, error } = await serviceClient(env).rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as unknown;
};

export function contentDeps(env: Env, profileOf: ContentDeps['profileOf']): ContentDeps {
  const rpc = rpcOf(env);
  return {
    serviceKey: env.SUPABASE_SERVICE_ROLE_KEY, profileOf, bucket: r2Bucket(env.BLOBS), now: () => Date.now(),
    claim: async (f) => String(await rpc('content_file_claim', { p_org: f.orgId, p_request: f.requestId, p_by: f.by, p_hash: f.hash, p_bytes: f.bytes, p_crc32: f.crc32 })),
    stored: async (requestId, hash) => { await rpc('content_file_stored', { p_request: requestId, p_hash: hash }); },
    mayRead: async (orgId, requestId, by, hash) => (await rpc('content_file_read', { p_org: orgId, p_request: requestId, p_by: by, p_hash: hash })) === true,
    zip: async (requestId) => (await rpc('content_request_zip', { p_request: requestId })) as ZipContents | null
  };
}

export function expireContentDeps(env: Env): ExpireDeps {
  const rpc = rpcOf(env);
  return {
    due: async (limit) => ((await rpc('content_files_due', { p_limit: limit })) ?? []) as { orgId: string; id: string; hashes: string[] }[],
    gone: async (requestId) => { await rpc('content_files_gone', { p_request: requestId }); },
    remove: async (keys) => { await env.BLOBS.delete(keys); }
  };
}
