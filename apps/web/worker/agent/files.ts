import { MAX_BYTES, MIME, parseKey, store, type BlobDeps } from '../blobs';
import { fail, json, type AgentDeps } from './http';
import type { Grant } from './tokens';

/**
 * `PUT /api/v1/files/{sha256}.{ext}`: a picture, a video or audio for the
 * library's documents to name
 * (docs/decisions/2026-12-28-the-api-takes-files-and-whole-sets.md). The file
 * is one of the organization's guide files, `<org>/_org/<sha256>.<ext>`, as
 * the app's guide editor stores one, and who may add it is the same question
 * to the database (`blob_access`).
 *
 * The caller names the file by its SHA-256, so the body goes straight to R2,
 * which refuses bytes that do not match: a Worker that had to read a 50 MB
 * video to name it would hold it in memory. Sending a file again is harmless.
 */

export type FileStore = Pick<BlobDeps, 'bucket' | 'record' | 'mayUse' | 'tally'>;

/** The endings a file's name may have, their media types, and the most a file may be: what openapi.ts says of them. */
export const FILE_FORMATS: readonly string[] = Object.keys(MIME);
export const FILE_TYPES: readonly string[] = [...new Set(Object.values(MIME))];
export const FILE_MAX_MB = MAX_BYTES / 1024 / 1024;

const CODES: Readonly<Record<number, string>> = { 411: 'no_length', 413: 'too_large', 422: 'wrong_hash' };

export async function fileRoute(request: Request, parts: string[], grant: Grant, deps: AgentDeps): Promise<Response> {
  if (parts.length !== 1) return fail(404, 'not_found', 'Not found. PUT /api/v1/files/{sha256}.{ext} stores a file.');
  if (request.method !== 'PUT') return fail(405, 'method', 'Use PUT to store a file.');
  if (!grant.scopes.includes('manage:reference')) return fail(403, 'scope', 'This needs the manage:reference scope, which this token was not given.');
  if (grant.languageIds !== null) return fail(403, 'reach', 'The library\'s files are the whole organization\'s, so this needs a token that reaches every language.');
  if (!deps.files) return fail(503, 'unavailable', 'File storage is not set up here.');
  const at = parseKey(`${encodeURIComponent(grant.orgId)}/_org/${encodeURIComponent(parts[0]!)}`);
  if (!at) return fail(400, 'bad_file_name', `Name the file by the SHA-256 of its bytes, in lowercase hex, and its format: {sha256}.{ext}, where ext is one of ${FILE_FORMATS.join(', ')}.`);
  if (request.headers.get('content-length') === '0') return fail(400, 'bad_request', 'Send the file\'s bytes as the body.');
  if (!(await deps.files.mayUse(at.key, grant.profileId, true))) {
    return fail(403, 'privilege', 'The person this token belongs to cannot add files to the library in the app, so the token cannot.');
  }
  if (!(await deps.org(grant.orgId).spendFile(grant.tokenId))) return fail(429, 'rate_limited', 'This token has uploaded its files for this hour. Try again later.');
  const done = await store(request, at, deps.files);
  if ('status' in done) return fail(done.status, CODES[done.status] ?? 'unavailable', done.error);
  return json(200, { file: { hash: done.hash, format: at.ext, bytes: done.size } });
}
