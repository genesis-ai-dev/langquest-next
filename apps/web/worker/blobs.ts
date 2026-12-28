/**
 * Recordings and guide media in R2 (decisions.md 69). Objects live at
 * `<org>/<stream>/<sha256>.<ext>`, named by the hash of their bytes, so an
 * upload is an idempotent overwrite and R2 itself refuses bytes that do not
 * hash to their name. Who may use an object is the database's answer
 * (`blob_access`), the same rule the bucket policies held before.
 *
 *   PUT    /api/blobs/:key                 upload; Bearer access token or service key; x-named-by: <event id>
 *                                          lets someone who only views upload a file that accepted event names
 *   GET    /api/blob-urls/:key             a link (a path) to read it for ten minutes, for a player; Bearer access token
 *   GET    /api/blobs/:key?expires&sig     read through that link, Range supported
 *   GET    /api/blobs/:key                 read; Bearer access token (the app's downloads) or service key
 *   DELETE /api/blobs/:key                 remove; Bearer service key (the reconciler)
 *   GET    /api/blobs?prefix=&cursor=      list; Bearer service key
 *
 * A person reading a guide file (`<org>/_org/…`) that is not stored there is
 * given LangQuest's copy, or the copy of the organization that published it,
 * when they may read that too (`readableAt`).
 *
 * An upload is confirmed by appending v1.BlobStored before it answers 200,
 * so a phone learns of it through the pull it already does (decision 14).
 */

/** The bucket as this file uses it; r2.ts adapts R2's binding, tests use a map. */
import { MAX_FILE_BYTES } from '@langquest-next/core';

export interface BlobBucket {
  /** The whole object, or `range` of it; null when there is none. */
  get(key: string, range?: { offset: number; length: number }): Promise<{ size: number; body: ReadableStream } | null>;
  head(key: string): Promise<{ size: number } | null>;
  /** Throws BadDigest when the bytes do not hash to `sha256`. */
  put(key: string, body: ReadableStream | Uint8Array, length: number, sha256: string, contentType: string): Promise<{ size: number }>;
  delete(key: string): Promise<void>;
  list(prefix: string, cursor?: string): Promise<{ objects: { key: string; size: number }[]; cursor?: string }>;
}

/** R2 refused the bytes: they do not hash to the name they were sent under. */
export class BadDigest extends Error {}

export interface BlobDeps {
  bucket: BlobBucket;
  /** The profile a Supabase access token belongs to, or null when it is not valid. */
  profileOf(token: string): Promise<string | null>;
  /**
   * The profile and the session's level (`aal`), when the Worker knows it.
   * Without it a Global Viewer is refused files (decisions.md 158).
   */
  identityOf?(token: string): Promise<{ profileId: string; aal?: string | undefined } | null>;
  /** May this profile read the object, or with `write`, upload it? `aal` is the token's level, when known. */
  mayUse(key: string, profileId: string, write: boolean, aal?: string): Promise<boolean>;
  /**
   * `blob_named_by`: may someone who may not write here upload this file because an accepted
   * event names it under exactly this name (the `x-named-by` header, docs/nearby-sync-plan.md
   * section 6)? So that any phone can carry a teammate's recording. Without it the header is ignored.
   */
  namedBy?(key: string, profileId: string, eventId: string): Promise<boolean>;
  /**
   * `library_file_home`: the organization other than the one asked under that stored this guide file, when a
   * document the person may read names it. Without it only LangQuest's copy is looked for.
   */
  homeOf?(key: string, profileId: string): Promise<string | null>;
  /** Append v1.BlobStored for the object (idempotent: the event id carries hash and size). */
  record(orgId: string, streamId: string, hash: string, size: number): Promise<void>;
  /** The service-role key: scripts and the reconciler present it, and read links are signed with a key derived from it. */
  serviceKey: string;
  now?: () => number;
  /**
   * Counts the two steps an upload's 502 can come from, the R2 write and
   * `record_blob`, by the status the upload answers for each (the Worker's
   * request tally, diag.jobs `worker_requests`).
   */
  tally?(step: 'r2_put' | 'record_blob', status: number): void;
}

/** The cap Supabase Storage had (supabase/config.toml), under the Worker's 100 MB request limit. */
export const MAX_BYTES = MAX_FILE_BYTES;
/** How long a read link lasts, as the signed URLs it replaces did. */
export const URL_TTL_MS = 10 * 60 * 1000;

export const MIME: Readonly<Record<string, string>> = {
  wav: 'audio/wav', m4a: 'audio/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', aac: 'audio/aac',
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm'
};

const KEY = new RegExp(`^([^/\\s?#]{1,200})/([^/\\s?#]{1,200})/([0-9a-f]{64})\\.(${Object.keys(MIME).join('|')})$`);

export interface BlobKey { key: string; orgId: string; streamId: string; hash: string; ext: string }

/** A key from a request path, or null when it is not one this bucket holds. */
export function parseKey(path: string): BlobKey | null {
  let key: string;
  try {
    key = path.split('/').map(decodeURIComponent).join('/');
  } catch {
    return null;
  }
  const m = KEY.exec(key);
  if (!m || ['.', '..'].includes(m[1]!) || ['.', '..'].includes(m[2]!)) return null;
  return { key, orgId: m[1]!, streamId: m[2]!, hash: m[3]!, ext: m[4]! };
}

const NO_STORE = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...NO_STORE } });

const bearer = (request: Request) => /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function sha256(text: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** Equal without leaking where they differ: both sides are hashed first, so lengths do not show either. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x[i]! ^ y[i]!;
  return diff === 0 && b.length > 0;
}

/** Whether a request carries the service key: a job writing to the bucket itself (tutorialVideos.ts). */
export async function fromService(request: Request, serviceKey: string): Promise<boolean> {
  const token = bearer(request);
  return !!token && sameSecret(token, serviceKey);
}

/** The link-signing key: derived from the service key, so there is no other secret to keep. */
async function urlKey(serviceKey: string): Promise<CryptoKey> {
  const raw = await sha256(`langquest blob urls v1\n${serviceKey}`);
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

const signed = (key: string, expires: number) => new TextEncoder().encode(`${key}\n${expires}`);

/**
 * `/api/blobs/<key>?expires=…&sig=…`, readable by anyone holding it until it
 * expires. A path, not a URL: the app already knows the Worker's address,
 * and the agent API adds the address its request came in on (right under
 * `wrangler dev` too, which runs without routes: scripts/web-dev-vars.ts).
 */
export async function readPath(key: string, deps: Pick<BlobDeps, 'serviceKey' | 'now'>): Promise<{ path: string; expiresAt: number }> {
  const expiresAt = (deps.now ?? Date.now)() + URL_TTL_MS;
  const sig = hex(await crypto.subtle.sign('HMAC', await urlKey(deps.serviceKey), signed(key, expiresAt)));
  const encoded = key.split('/').map(encodeURIComponent).join('/');
  return { path: `/api/blobs/${encoded}?expires=${expiresAt}&sig=${sig}`, expiresAt };
}

async function validLink(url: URL, key: string, deps: BlobDeps): Promise<boolean> {
  const expires = Number(url.searchParams.get('expires'));
  const sig = url.searchParams.get('sig') ?? '';
  if (!Number.isSafeInteger(expires) || expires < (deps.now ?? Date.now)() || !/^[0-9a-f]{64}$/.test(sig)) return false;
  const bytes = new Uint8Array(sig.match(/../g)!.map((b) => parseInt(b, 16)));
  return crypto.subtle.verify('HMAC', await urlKey(deps.serviceKey), bytes, signed(key, expires));
}

/**
 * One `bytes=` range, resolved against the object's size; null for none or
 * one this does not serve (a multi-range answer is the whole file, as HTTP
 * allows), 'unsatisfiable' for one that starts past the end.
 */
export function resolveRange(header: string | null, size: number): { offset: number; length: number } | 'unsatisfiable' | null {
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    const suffix = Math.min(Number(m[2]), size);
    return suffix === 0 ? 'unsatisfiable' : { offset: size - suffix, length: suffix };
  }
  const start = Number(m[1]);
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || end < start) return 'unsatisfiable';
  return { offset: start, length: end - start + 1 };
}

async function read(request: Request, b: BlobKey, deps: BlobDeps): Promise<Response> {
  const headers: Record<string, string> = {
    'content-type': MIME[b.ext]!,
    // Read as the type its name says, never sniffed into something a browser would run.
    'x-content-type-options': 'nosniff',
    'accept-ranges': 'bytes',
    etag: `"${b.hash}"`,
    // The name is the content: what was read once never changes.
    'cache-control': 'private, max-age=31536000, immutable'
  };
  const rangeHeader = request.headers.get('range');
  let range: { offset: number; length: number } | undefined;
  let size: number;
  if (rangeHeader) {
    const head = await deps.bucket.head(b.key);
    if (!head) return json(404, { error: 'Not stored.' });
    size = head.size;
    const r = resolveRange(rangeHeader, size);
    if (r === 'unsatisfiable') return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    if (r) range = r;
  }
  if (request.method === 'HEAD' && !range) {
    const head = await deps.bucket.head(b.key);
    if (!head) return json(404, { error: 'Not stored.' });
    return new Response(null, { status: 200, headers: { ...headers, 'content-length': String(head.size) } });
  }
  const object = await deps.bucket.get(b.key, range);
  if (!object) return json(404, { error: 'Not stored.' });
  size = object.size;
  const body = request.method === 'HEAD' ? null : object.body;
  if (!range) return new Response(body, { status: 200, headers: { ...headers, 'content-length': String(size) } });
  return new Response(body, {
    status: 206,
    headers: { ...headers, 'content-length': String(range.length), 'content-range': `bytes ${range.offset}-${range.offset + range.length - 1}/${size}` }
  });
}

/** Stores a request's body under its name and records it: what was stored, or why it was not. Who may was asked before. */
export async function store(request: Request, b: BlobKey, deps: Pick<BlobDeps, 'bucket' | 'record' | 'tally'>): Promise<{ hash: string; size: number } | { status: number; error: string }> {
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (!Number.isSafeInteger(length) || length < 0) return { status: 411, error: 'Send the file with its length.' };
  if (length > MAX_BYTES) return { status: 413, error: `Files are at most ${MAX_BYTES / 1024 / 1024} MB.` };
  let stored: { size: number };
  try {
    stored = await deps.bucket.put(b.key, request.body ?? new Uint8Array(), length, b.hash, MIME[b.ext]!);
  } catch (e) {
    if (e instanceof BadDigest) {
      deps.tally?.('r2_put', 422);
      return { status: 422, error: 'The file does not match its name; it was not stored.' };
    }
    deps.tally?.('r2_put', 502);
    console.error(`blob put ${b.key}:`, e);
    return { status: 502, error: 'The file could not be stored just now. Try again.' };
  }
  deps.tally?.('r2_put', 200);
  try {
    await deps.record(b.orgId, b.streamId, b.hash, stored.size);
  } catch (e) {
    // Stored but not yet confirmed: the phone sends it again, which is harmless,
    // and the reconciler confirms it if it never does.
    deps.tally?.('record_blob', 502);
    console.error(`record_blob ${b.key}:`, e);
    return { status: 502, error: 'The file was stored but not confirmed. Try again.' };
  }
  deps.tally?.('record_blob', 200);
  return { hash: b.hash, size: stored.size };
}

async function upload(request: Request, b: BlobKey, deps: BlobDeps): Promise<Response> {
  const done = await store(request, b, deps);
  return 'status' in done ? json(done.status, { error: done.error }) : json(200, done);
}

/** Who is asking: the service, a signed-in person, or nobody. */
type Who = { service: true } | { profileId: string; aal?: string | undefined };

async function caller(request: Request, deps: BlobDeps): Promise<Who | null> {
  const token = bearer(request);
  if (!token) return null;
  if (await sameSecret(token, deps.serviceKey)) return { service: true };
  if (deps.identityOf) return deps.identityOf(token);
  const profileId = await deps.profileOf(token);
  return profileId ? { profileId } : null;
}

async function allowed(who: Who, key: string, write: boolean, deps: BlobDeps): Promise<boolean> {
  return 'service' in who || deps.mayUse(key, who.profileId, write, who.aal);
}

/** The organization that publishes FIA's guides and keeps the files they name. */
const LIBRARY_ORG = 'langquest';

/**
 * Where a person may read a file, or null when they may not: under the name asked for, or, for a
 * guide file with nothing stored there, LangQuest's copy (`langquest/_org/<hash>.<ext>`), or else the copy of
 * the organization that published it (`homeOf`). A phone asks for a followed
 * guide's file under its own organization (apps/mobile/src/study/guideFileFetch.ts), and R2 keeps
 * bytes only under their own hash, so the copy is the same file
 * (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md). The copy is
 * allowed for its own name: being a member of the organization asked under never opens LangQuest's
 * files, only a document the person may read that names the hash does (_library_media_readable).
 * The service always gets the name it asked for, so the reconciler sees what is stored where.
 *
 * Each question is a trip to R2 or the database, so a guide file's go in pairs: two steps, not four. A
 * publisher other than LangQuest is asked about last, for a file in neither place.
 */
async function readableAt(who: Who, b: BlobKey, deps: BlobDeps): Promise<BlobKey | null> {
  if ('service' in who) return b;
  if (b.streamId !== '_org' || b.orgId === LIBRARY_ORG) return (await allowed(who, b.key, false, deps)) ? b : null;
  const [may, stored] = await Promise.all([allowed(who, b.key, false, deps), deps.bucket.head(b.key)]);
  if (!may) return null;
  if (stored) return b;
  const copy: BlobKey = { key: `${LIBRARY_ORG}/_org/${b.hash}.${b.ext}`, orgId: LIBRARY_ORG, streamId: '_org', hash: b.hash, ext: b.ext };
  const [copied, mayCopy] = await Promise.all([deps.bucket.head(copy.key), allowed(who, copy.key, false, deps)]);
  if (copied && mayCopy) return copy;
  const home = await publisherOf(b.key, who.profileId, deps);
  const theirs = home === null ? null : parseKey(`${home}/_org/${b.hash}.${b.ext}`);
  return theirs && (await deps.bucket.head(theirs.key)) ? theirs : b;
}

/** `homeOf`, or null when it cannot answer: the file is then not found, as it is without it. */
async function publisherOf(key: string, profileId: string, deps: BlobDeps): Promise<string | null> {
  try {
    return (await deps.homeOf?.(key, profileId)) ?? null;
  } catch (e) {
    console.error(`library_file_home ${key}:`, e);
    return null;
  }
}

/** The event a PUT names with `x-named-by`, and whether it lets this person upload this file. R2 still checks the bytes against the name. */
async function namedByEvent(request: Request, who: Who, b: BlobKey, deps: BlobDeps): Promise<boolean> {
  const eventId = request.headers.get('x-named-by');
  if (!deps.namedBy || 'service' in who || !eventId || eventId.length > 256 || /[\u0000-\u001f\u007f]/.test(eventId)) return false;
  return deps.namedBy(b.key, who.profileId, eventId);
}

export async function handleBlobs(request: Request, deps: BlobDeps): Promise<Response> {
  try {
    return await answer(request, deps);
  } catch (e) {
    console.error('blobs:', e);
    return json(502, { error: 'Files are not available just now. Try again.' });
  }
}

async function answer(request: Request, deps: BlobDeps): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method;

  if (url.pathname.startsWith('/api/blob-urls/')) {
    if (method !== 'GET') return json(405, { error: 'Only GET is supported.' });
    const b = parseKey(url.pathname.slice('/api/blob-urls/'.length));
    if (!b) return json(404, { error: 'Not a stored file name.' });
    const who = await caller(request, deps);
    if (!who) return json(401, { error: 'Sign in again.' });
    const at = await readableAt(who, b, deps);
    if (!at) return json(403, { error: 'You may not open this file.' });
    return json(200, await readPath(at.key, deps));
  }

  if (url.pathname === '/api/blobs' || url.pathname === '/api/blobs/') {
    if (method !== 'GET') return json(405, { error: 'Only GET is supported.' });
    const who = await caller(request, deps);
    if (!who || !('service' in who)) return json(403, { error: 'Only the service may list files.' });
    const prefix = url.searchParams.get('prefix') ?? '';
    const page = await deps.bucket.list(prefix, url.searchParams.get('cursor') ?? undefined);
    return json(200, { objects: page.objects, cursor: page.cursor ?? null });
  }

  if (!url.pathname.startsWith('/api/blobs/')) return json(404, { error: 'Not found.' });
  const b = parseKey(url.pathname.slice('/api/blobs/'.length));
  if (!b) return json(404, { error: 'Not a stored file name.' });

  if (method === 'GET' || method === 'HEAD') {
    if (url.searchParams.has('sig')) {
      return (await validLink(url, b.key, deps)) ? read(request, b, deps) : json(403, { error: 'This link has expired.' });
    }
    const who = await caller(request, deps);
    if (!who) return json(401, { error: 'Sign in again.' });
    const at = await readableAt(who, b, deps);
    if (!at) return json(403, { error: 'You may not open this file.' });
    const res = await read(request, at, deps);
    // Who may read it was asked of this token: a browser another person uses next must not answer from what it kept.
    res.headers.set('cache-control', NO_STORE['cache-control']);
    return res;
  }
  if (method === 'PUT') {
    const who = await caller(request, deps);
    if (!who) return json(401, { error: 'Sign in again.' });
    if (!(await allowed(who, b.key, true, deps)) && !(await namedByEvent(request, who, b, deps))) return json(403, { error: 'You may not add files here.' });
    return upload(request, b, deps);
  }
  if (method === 'DELETE') {
    const who = await caller(request, deps);
    if (!who || !('service' in who)) return json(403, { error: 'Only the service may remove files.' });
    await deps.bucket.delete(b.key);
    return new Response(null, { status: 204 });
  }
  return json(405, { error: 'Not supported.' });
}
