import type { SupabaseClient } from '@supabase/supabase-js';
import { Directory, File, Paths, UploadType } from 'expo-file-system';
import { Platform } from 'react-native';
import type { BlobStore } from '../sync/blobs';
import { hashOf, mimeOf, type StoredFile } from '../storage/storedFile';
import { timedTransfer, type TransferTimings } from '../diagnostics/diagnostics';
import { accessToken } from './accessToken';
import { limitedFetch } from './sessionSafeFetch';
import { hasSavedSignIn, supabase } from './supabase';

/**
 * Blob transfers through the app's Worker, which keeps them in Cloudflare R2
 * (decisions.md 69, apps/web/worker/blobs.ts). Upload is an idempotent PUT
 * of a content-addressed object (rule 2); R2 refuses bytes that do not hash
 * to their name, and the Worker appends v1.BlobStored before it answers, so
 * the device learns of it through the normal pull.
 */

/** The Worker's address. The web app is served by it, so there it is the page's own; a phone build without one cannot move files. */
const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '') || (Platform.OS === 'web' ? '' : null);

function api(): string {
  if (apiUrl === null) throw new Error('No file server is set up for this build (EXPO_PUBLIC_API_URL).');
  return apiUrl;
}

/** `<org>/<stream>/<hash>.<ext>`: a recording belongs to its language's stream, so the stream is the language id. */
function objectPath(orgId: string, streamId: string, ref: StoredFile): string {
  return [orgId, streamId, `${ref.hash}.${ref.format}`].map(encodeURIComponent).join('/');
}

/** The token to send as: offline, not "Not signed in", while a saved sign-in waits to renew (accessToken.ts). */
function tokenOf(client: SupabaseClient): Promise<string> {
  return accessToken(client, () => hasSavedSignIn(client));
}

/**
 * Native streaming upload: the file never enters the JS heap. `as` is the
 * session to send under: a hand-over sends a signed-out person's recordings
 * as them (handOver.ts).
 */
export async function uploadBlob(orgId: string, streamId: string, ref: StoredFile & { namedBy?: string }, store: BlobStore, timings: TransferTimings = {}, as: SupabaseClient = supabase): Promise<void> {
  const url = `${api()}/api/blobs/${objectPath(orgId, streamId, ref)}`;
  // A teammate's file put up by someone who only views names the accepted event naming it (docs/nearby-sync-plan.md section 6).
  const headers = { Authorization: `Bearer ${await tokenOf(as)}`, 'Content-Type': mimeOf(ref.format), ...(ref.namedBy ? { 'x-named-by': ref.namedBy } : {}) };
  const sent = Date.now();
  // Web keeps blobs in the browser's file storage (webFiles.ts): the same request, from those bytes.
  const res = Platform.OS === 'web'
    ? await uploadFromWeb(url, headers, ref, store)
    : await uploadFromDisk(url, headers, ref, store);
  timings.fetchMs = Date.now() - sent;
  if (res.status < 200 || res.status >= 300) throw new UploadError(res.status, res.body.slice(0, 200));
}

/** The server answered and did not take the file; `refused` means trying again will not help. */
export class UploadError extends Error {
  // i18n-ignore: the error's message, for logs and diagnostics; screens say what failed in their own words
  constructor(readonly status: number, body: string) { super(`Upload failed (${status}): ${body}`); }
  get refused(): boolean { return this.status >= 400 && this.status < 500 && this.status !== 408 && this.status !== 429; }
}

/**
 * A link to play a file the server has without keeping it on this phone:
 * audio of a passage outside the offline scope plays while connected
 * (decisions.md 61), asked for at play time. Tallied for field diagnostics
 * as a `stream` transfer of no bytes: how long the link took, and why it
 * would not come.
 */
export async function streamUrl(orgId: string, streamId: string, ref: StoredFile): Promise<string> {
  const { url } = await timedTransfer('down', { orgId, streamId, src: 'stream' }, async (timings) => {
    const started = Date.now();
    const signed = await signedUrl(orgId, streamId, ref);
    timings.signMs = Date.now() - started;
    return { bytes: 0, url: signed };
  });
  return url;
}

/** Files an iPhone fetched whole to play (`wholeFileUri`), by hash; the oldest go past HEARD_KEEP_BYTES. */
const HEARD_DIR = Platform.OS === 'web' ? null : new Directory(Paths.cache, 'heard');
const HEARD_KEEP_BYTES = 50 * 1024 * 1024;
/** A fetch under way, so the part a run plays next and a tap on it share one request. */
const fetching = new Map<string, Promise<string>>();

/**
 * A file the server has, fetched whole in one request with the person's own
 * token and kept in the phone's cache, for an iPhone to play (LAN-323).
 * Given a link, an iPhone's player reads a file in four or more requests,
 * one after another (two bytes, then a read it drops, then the rest), and
 * each waits for the server: streamed parts waited 5 and 7 seconds for
 * sound, where a phone with Android waits under 1.5. Not kept as the
 * language's file (it is outside what this phone keeps offline): the cache
 * keeps it for the next play, and the phone may clear it. Tallied as a
 * `stream` transfer of its bytes.
 */
export function wholeFileUri(orgId: string, streamId: string, ref: StoredFile): Promise<string> {
  if (!HEARD_DIR) return streamUrl(orgId, streamId, ref);
  const dir = HEARD_DIR;
  const file = new File(dir, `${ref.hash}.${ref.format}`);
  if (file.exists) return Promise.resolve(file.uri);
  const going = fetching.get(ref.hash);
  if (going) return going;
  const job = timedTransfer('down', { orgId, streamId, src: 'stream' }, async (timings) => {
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const staged = new File(dir, `${ref.hash}.${ref.format}.part`);
    if (staged.exists) staged.delete();
    const started = Date.now();
    await File.downloadFileAsync(`${api()}/api/blobs/${objectPath(orgId, streamId, ref)}`, staged, { headers: { Authorization: `Bearer ${await tokenOf(supabase)}` } });
    timings.fetchMs = Date.now() - started;
    const bytes = await staged.bytes();
    const actual = await hashOf(bytes);
    timings.verifyMs = Date.now() - started - timings.fetchMs;
    if (actual !== ref.hash) {
      staged.delete();
      throw new Error(`hash mismatch for ${ref.hash}: got ${actual}`);
    }
    if (file.exists) staged.delete(); else staged.moveSync(file);
    trimHeard(dir, file);
    return { bytes: bytes.byteLength, uri: file.uri };
  }).then((got) => got.uri).finally(() => fetching.delete(ref.hash));
  fetching.set(ref.hash, job);
  return job;
}

/** The oldest whole files go while they come to more than HEARD_KEEP_BYTES; `added` stays. */
function trimHeard(dir: Directory, added: File): void {
  const files = dir.list().filter((f): f is File => f instanceof File && !f.name.endsWith('.part'));
  let total = files.reduce((n, f) => n + (f.size ?? 0), 0);
  if (total <= HEARD_KEEP_BYTES) return;
  for (const f of files.sort((a, b) => (a.lastModified ?? 0) - (b.lastModified ?? 0))) {
    if (total <= HEARD_KEEP_BYTES * 0.8) break;
    if (f.uri === added.uri) continue;
    total -= f.size ?? 0;
    try { f.delete(); } catch { /* a file playing now goes next time */ }
  }
}

/**
 * A link to read a file the server has, valid for ten minutes. The Worker asks the database whether
 * this person may read it. Held to the time limit (`limitedFetch`), so a link that never comes
 * fails as offline and its transfer is tried again.
 */
async function signedUrl(orgId: string, streamId: string, ref: StoredFile): Promise<string> {
  const res = await limitedFetch(`${api()}/api/blob-urls/${objectPath(orgId, streamId, ref)}`, {
    headers: { Authorization: `Bearer ${await tokenOf(supabase)}` }
  });
  if (!res.ok) {
    // Read, so its limit ends now and is not counted later as a request that got no answer.
    await res.text().catch(() => undefined);
    throw new Error(`No link to the file (${res.status})`);
  }
  return `${api()}${((await res.json()) as { path: string }).path}`;
}

/**
 * Fetch a file in one request, with the person's own token: asking for a
 * link first (`signedUrl`, for players, which cannot send a token) was a
 * second trip to the server for every file, about half the wait for a short
 * recording. `timings` splits the time for field diagnostics: the network
 * fetch, and reading plus hashing on the phone, which on a slow phone can
 * outweigh the network.
 */
export async function downloadBlob(orgId: string, streamId: string, ref: StoredFile, store: BlobStore, timings: TransferTimings = {}): Promise<void> {
  const url = `${api()}/api/blobs/${objectPath(orgId, streamId, ref)}`;
  const headers = { Authorization: `Bearer ${await tokenOf(supabase)}` };
  let mark = Date.now();
  const lap = () => { const now = Date.now(); const ms = now - mark; mark = now; return ms; };
  if (Platform.OS === 'web') return downloadOnWeb(url, headers, ref, store, timings, lap);
  // Land in a staging name; only a verified hash earns the trusted name.
  const staged = store.stagingFor(ref);
  if (staged.exists) staged.delete();
  await File.downloadFileAsync(url, staged, { headers });
  timings.fetchMs = lap();
  const bytes = await staged.bytes();
  const actual = await hashOf(bytes);
  timings.verifyMs = lap();
  if (actual !== ref.hash) {
    staged.delete();
    throw new Error(`hash mismatch for ${ref.hash}: got ${actual}`);
  }
  store.commitStaged(ref, bytes.byteLength);
}

/** A recording the store has but the disk does not was lost (decisions.md 92): the store looks for others and says so. */
async function uploadFromDisk(url: string, headers: Record<string, string>, ref: StoredFile, store: BlobStore): Promise<{ status: number; body: string }> {
  const file = store.fileFor(ref);
  if (!file.exists) {
    store.recheck(true);
    throw new Error(`file ${ref.hash} is gone from this device`);
  }
  return file.upload(url, { httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, headers });
}

async function uploadFromWeb(url: string, headers: Record<string, string>, ref: StoredFile, store: BlobStore): Promise<{ status: number; body: string }> {
  const bytes = await store.readBytes(ref);
  if (!bytes) {
    store.recheck(true);
    throw new Error(`no bytes for ${ref.hash} in this browser`);
  }
  // Held to a limit that grows with the file, so an upload on a dead connection fails and is tried again (LAN-339).
  const res = await limitedFetch(url, { method: 'PUT', headers, body: bytes });
  return { status: res.status, body: await res.text() };
}

/**
 * Web: the same verification as on disk, with the bytes kept only if their hash matches. Held to the
 * time limit (`limitedFetch`), so a download on a dead connection fails, is tallied and is tried
 * again rather than waiting for ever.
 */
async function downloadOnWeb(url: string, headers: Record<string, string>, ref: StoredFile, store: BlobStore, timings: TransferTimings, lap: () => number): Promise<void> {
  const res = await limitedFetch(url, { headers });
  if (!res.ok) {
    // Read, so its limit ends now and is not counted later as a request that got no answer.
    await res.text().catch(() => undefined);
    throw new Error(`Download failed (${res.status})`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  timings.fetchMs = lap();
  const actual = await hashOf(bytes);
  timings.verifyMs = lap();
  if (actual !== ref.hash) throw new Error(`hash mismatch for ${ref.hash}: got ${actual}`);
  await store.putVerified(ref, bytes);
}
