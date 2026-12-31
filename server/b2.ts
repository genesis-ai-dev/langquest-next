import { createHash } from 'node:crypto';

/**
 * Backblaze B2, where the second copy of the recordings is kept (docs/blobs.md, The second copy), over its
 * native API with plain fetch: the job container installs no package beside its keys (docs/server-jobs.md).
 * Only what the copy needs: sign in, list names, add a file, read a file back. There is no delete here, and
 * the key scripts/second-copy-key.ts makes cannot delete either.
 */

/** B2's answer to a refused call: its status and its code word, never a file's name. */
export class B2Error extends Error {
  readonly status: number;
  readonly code: string;
  constructor(op: string, status: number, code: string) {
    super(`${op} (${status}): ${code}`);
    // errorClassOf (server/jobRuns.ts) keeps a code-shaped name, so a job run says `b2_cap_exceeded`.
    this.name = `b2_${code}`.replace(/[^a-z0-9_]/g, '_').slice(0, 60);
    this.status = status;
    this.code = code;
  }
  /** A cap on the Backblaze account, or no payment card: a person must act, and asking again does not help. */
  get capped(): boolean {
    return this.status === 403;
  }
}

export interface B2File { key: string; size: number }

export interface B2Store {
  /** Every file that is there, in the order of its name's bytes, a page at a time. */
  pages(prefix?: string): AsyncGenerator<B2File[]>;
  /** Adds one file; B2 checks the bytes against their SHA-1. */
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array>;
}

const API = 'https://api.backblazeb2.com';
const USER_AGENT = 'langquest-next-second-copy/1';
/** Asked again after a failure that may pass, for about two minutes in all. */
export const B2_WAITS_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000] as const;
/** A page of names; B2 answers more, and counts each thousand as one call. */
const PAGE = 1000;

export interface B2Session {
  accountId: string; token: string; apiUrl: string; downloadUrl: string;
  /** The region B2 names in its S3 address, `us-east-005`. */
  region: string;
  buckets: { id: string; name: string }[]; capabilities: string[];
}

type Fetcher = typeof fetch;
export interface B2Options { fetcher?: Fetcher; wait?: (ms: number) => Promise<void> }

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const mayPass = (status: number) => status === 408 || status === 429 || status >= 500;

async function errorOf(op: string, res: Response): Promise<B2Error> {
  const body = (await res.json().catch(() => null)) as { code?: unknown } | null;
  return new B2Error(op, res.status, typeof body?.code === 'string' ? body.code : `http${res.status}`);
}

/** Splits `<key id>:<application key>`, as the one secret holds them. */
export function splitKey(secret: string): { id: string; key: string } {
  const at = secret.indexOf(':');
  if (at < 1 || at === secret.length - 1) throw new Error('The Backblaze key is not "<key id>:<application key>".');
  return { id: secret.slice(0, at), key: secret.slice(at + 1) };
}

/** Signs in with a key. Its token lasts at most a day, longer than any run. */
export async function b2SignIn(secret: string, o: B2Options = {}): Promise<B2Session> {
  const { id, key } = splitKey(secret);
  const body = await ask('b2_authorize_account', `${API}/b2api/v4/b2_authorize_account`,
    { headers: { authorization: `Basic ${Buffer.from(`${id}:${key}`).toString('base64')}` } }, o, async (r) => (await r.json()) as {
      accountId: string; authorizationToken: string;
      apiInfo: { storageApi: { apiUrl: string; downloadUrl: string; s3ApiUrl: string; allowed: { buckets?: { id: string; name: string }[] | null; capabilities: string[] } } };
    });
  const s = body.apiInfo.storageApi;
  return {
    accountId: body.accountId, token: body.authorizationToken, apiUrl: s.apiUrl, downloadUrl: s.downloadUrl,
    region: /^https:\/\/s3\.([a-z0-9-]+)\./.exec(s.s3ApiUrl)?.[1] ?? 'unknown',
    buckets: s.allowed.buckets ?? [], capabilities: s.allowed.capabilities
  };
}

/** One request, asked again while B2 fails for a moment, and after the wait B2 asks for. */
async function ask<T>(op: string, url: string, init: RequestInit, o: B2Options, read: (res: Response) => Promise<T>): Promise<T> {
  const headers = { 'user-agent': USER_AGENT, ...(init.headers as Record<string, string> | undefined) };
  for (let attempt = 0; ; attempt += 1) {
    const last = attempt >= B2_WAITS_MS.length;
    let waitMs: number = B2_WAITS_MS[attempt] ?? 0;
    try {
      const res = await (o.fetcher ?? fetch)(url, { ...init, headers });
      if (res.ok) return await read(res);
      const error = await errorOf(op, res);
      if (!mayPass(res.status) || last) throw error;
      waitMs = Math.max(waitMs, (Number(res.headers.get('retry-after')) || 0) * 1000);
    } catch (e) {
      if (e instanceof B2Error || last) throw e;
    }
    await (o.wait ?? sleep)(waitMs);
  }
}

/** A call of B2's storage API. */
export const b2Call = <T>(s: B2Session, op: string, body: Record<string, unknown>, o: B2Options = {}): Promise<T> =>
  ask(op, `${s.apiUrl}/b2api/v4/${op}`, { method: 'POST', headers: { authorization: s.token, 'content-type': 'application/json' }, body: JSON.stringify(body) }, o,
    async (r) => (await r.json()) as T);

/** B2 takes a file's name percent-encoded, with its slashes as they are. */
const encoded = (key: string) => key.split('/').map(encodeURIComponent).join('/');

/** The one bucket the key may use. A key for every bucket of the account is refused: it is not the one the script makes. */
export function b2Store(s: B2Session, o: B2Options = {}): B2Store {
  const bucket = s.buckets[0];
  if (!bucket || s.buckets.length !== 1) throw new Error('The Backblaze key must be limited to one bucket (scripts/second-copy-key.ts makes it).');
  // An upload address serves one upload at a time, and is thrown away after a failure (Backblaze's integration checklist).
  const free: { uploadUrl: string; authorizationToken: string }[] = [];
  return {
    async *pages(prefix = '') {
      let start: string | null = null;
      do {
        const page: { files: { action: string; fileName: string; contentLength: number }[]; nextFileName: string | null } =
          await b2Call(s, 'b2_list_file_names', { bucketId: bucket.id, maxFileCount: PAGE, prefix, ...(start ? { startFileName: start } : {}) }, o);
        yield page.files.filter((f) => f.action === 'upload').map((f) => ({ key: f.fileName, size: f.contentLength }));
        start = page.nextFileName;
      } while (start);
    },
    async put(key, bytes, contentType) {
      const sha1 = createHash('sha1').update(bytes).digest('hex');
      for (let attempt = 0; ; attempt += 1) {
        const to = free.pop() ?? await b2Call<{ uploadUrl: string; authorizationToken: string }>(s, 'b2_get_upload_url', { bucketId: bucket.id }, o);
        let error: unknown;
        let waitMs: number = B2_WAITS_MS[attempt] ?? 0;
        try {
          const res = await (o.fetcher ?? fetch)(to.uploadUrl, {
            method: 'POST', body: bytes as BodyInit,
            headers: { authorization: to.authorizationToken, 'user-agent': USER_AGENT, 'x-bz-file-name': encoded(key), 'content-type': contentType, 'x-bz-content-sha1': sha1 }
          });
          if (res.ok) {
            await res.body?.cancel();
            free.push(to);
            return;
          }
          error = await errorOf('b2_upload_file', res);
          // 401 here is the upload address's own token, which a new address replaces.
          if (!mayPass(res.status) && res.status !== 401) throw error;
          waitMs = Math.max(waitMs, (Number(res.headers.get('retry-after')) || 0) * 1000);
        } catch (e) {
          if (e instanceof B2Error && e === error && !mayPass(e.status) && e.status !== 401) throw e;
          error = e;
        }
        if (attempt >= B2_WAITS_MS.length) throw error;
        // A busy address is common and a new one works at once: only from the second failure is there a wait.
        if (attempt > 0) await (o.wait ?? sleep)(waitMs);
      }
    },
    get: (key) => ask('b2_download_file', `${s.downloadUrl}/file/${encodeURIComponent(bucket.name)}/${encoded(key)}`, { headers: { authorization: s.token } }, o,
      async (r) => new Uint8Array(await r.arrayBuffer()))
  };
}
