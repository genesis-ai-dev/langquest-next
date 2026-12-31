import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { B2Error, b2SignIn, b2Store } from '../../../server/b2';
import { errorClassOf } from '../../../server/jobRuns';
import { askSecondCopy, copyRecordings, countsOf, emptyReport, outcomeOf, pool, restoreRecordings, sideBySide, type FirstCopy } from '../../../server/secondCopyJob';
import { BUCKET, CAPABILITIES, makeSecondCopyKey } from '../../../scripts/second-copy-key';

/**
 * The second copy of the recordings (server/secondCopyJob.ts, server/b2.ts) against a stand-in for Backblaze that
 * answers as its documentation says, over the same HTTP calls. Why: it is the copy a team's work comes back from, so a
 * file left out without a word, a wrong byte, or a key that can delete would show only on the day it is needed.
 */

const sha = (b: Uint8Array, kind = 'sha256') => createHash(kind).update(b).digest('hex');
const bytesOf = (text: string) => new TextEncoder().encode(text);
const keyOf = (stream: string, text: string, ext = 'm4a') => `org/${stream}/${sha(bytesOf(text))}.${ext}`;
const byName = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b));

/** Backblaze: accounts' keys, buckets and files, with the refusals it makes. */
class FakeB2 {
  keys = new Map([['master', { key: 'mk', capabilities: ['writeBuckets', 'writeKeys', 'listBuckets', 'listFiles', 'readFiles', 'writeFiles', 'deleteFiles'], bucketIds: null as string[] | null }]]);
  buckets = new Map<string, { name: string; type: string; files: Map<string, Uint8Array> }>();
  /** Answers to give to the next uploads instead of storing them. */
  uploadAnswers: { status: number; code: string }[] = [];
  /** A key made with these besides what was asked, as a fault would. */
  extra: string[] = [];
  usedAddresses: string[] = [];
  private n = 0;
  private json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  private no = (status: number, code: string) => this.json(status, { status, code, message: code });

  fetcher = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const h = new Headers(init.headers);
    const auth = h.get('authorization') ?? '';
    const op = url.pathname.split('/').at(-1)!;
    if (op === 'b2_authorize_account') {
      const [id, key] = Buffer.from(auth.replace('Basic ', ''), 'base64').toString().split(':');
      const k = this.keys.get(id!);
      if (!k || k.key !== key) return this.no(401, 'unauthorized');
      return this.json(200, {
        accountId: 'acc', authorizationToken: `t:${id}`,
        apiInfo: { storageApi: { apiUrl: 'https://api005.test', downloadUrl: 'https://f005.test', s3ApiUrl: 'https://s3.us-east-005.backblazeb2.com',
          allowed: { buckets: k.bucketIds?.map((b) => ({ id: b, name: this.buckets.get(b)!.name })) ?? null, capabilities: k.capabilities } } }
      });
    }
    if (url.pathname.startsWith('/up/')) {
      this.usedAddresses.push(url.pathname);
      const answer = this.uploadAnswers.shift();
      if (answer) return this.no(answer.status, answer.code);
      const bytes = new Uint8Array(init.body as Uint8Array);
      if (sha(bytes, 'sha1') !== h.get('x-bz-content-sha1')) return this.no(400, 'bad_request');
      this.buckets.get(url.pathname.split('/')[2]!)!.files.set(decodeURIComponent(h.get('x-bz-file-name')!), bytes);
      return this.json(200, {});
    }
    const k = this.keys.get(auth.replace('t:', ''));
    if (!k) return this.no(401, 'bad_auth_token');
    const needs = (c: string) => (k.capabilities.includes(c) ? null : this.no(401, 'unauthorized'));
    if (url.pathname.startsWith('/file/')) {
      const [, , bucket, ...rest] = url.pathname.split('/');
      const file = [...this.buckets.values()].find((b) => b.name === bucket)?.files.get(rest.map(decodeURIComponent).join('/'));
      return needs('readFiles') ?? (file ? new Response(file as BodyInit) : this.no(404, 'not_found'));
    }
    const body = JSON.parse(String(init.body)) as { bucketId: string; bucketName: string; bucketType: string; bucketIds: string[]; capabilities: string[]; prefix?: string; startFileName?: string; fileName: string };
    const files = this.buckets.get(body.bucketId)?.files ?? new Map<string, Uint8Array>();
    switch (op) {
      case 'b2_list_buckets': return needs('listBuckets') ?? this.json(200, { buckets: [...this.buckets].filter(([, b]) => b.name === body.bucketName).map(([id, b]) => ({ bucketId: id, bucketType: b.type })) });
      case 'b2_create_bucket': {
        const id = `b${(this.n += 1)}`;
        this.buckets.set(id, { name: body.bucketName, type: body.bucketType, files: new Map() });
        return needs('writeBuckets') ?? this.json(200, { bucketId: id });
      }
      case 'b2_create_key': {
        const id = `k${(this.n += 1)}`;
        this.keys.set(id, { key: `s${id}`, capabilities: [...body.capabilities, ...this.extra], bucketIds: body.bucketIds });
        return needs('writeKeys') ?? this.json(200, { applicationKeyId: id, applicationKey: `s${id}` });
      }
      case 'b2_get_upload_url': return needs('writeFiles') ?? this.json(200, { uploadUrl: `https://pod.test/up/${body.bucketId}/${(this.n += 1)}`, authorizationToken: 'up' });
      case 'b2_list_file_names': {
        const names = [...files.keys()].filter((f) => f.startsWith(body.prefix ?? '') && byName(f, body.startFileName ?? '') >= 0).sort(byName);
        // Two at a time, so a walk always crosses pages.
        return needs('listFiles') ?? this.json(200, { files: names.slice(0, 2).map((f) => ({ action: 'upload', fileName: f, fileId: `id:${f}`, contentLength: files.get(f)!.length })), nextFileName: names[2] ?? null });
      }
      case 'b2_delete_file_version': {
        const refused = needs('deleteFiles');
        // As B2 has it: the file's id says which bucket.
        if (!refused) for (const b of this.buckets.values()) b.files.delete(body.fileName);
        return refused ?? this.json(200, {});
      }
      default: return this.no(400, 'bad_request');
    }
  }) as typeof fetch;
}

const wait = async () => undefined;

async function backblaze() {
  const b2 = new FakeB2();
  const secret = await makeSecondCopyKey('master:mk', () => undefined, { fetcher: b2.fetcher, wait });
  const store = b2Store(await b2SignIn(secret, { fetcher: b2.fetcher, wait }), { fetcher: b2.fetcher, wait });
  return { b2, secret, store, files: [...b2.buckets.values()][0]!.files };
}

/** R2 as the Worker gives it: pages of three, in the order of the names. */
function r2(files: Map<string, Uint8Array>): FirstCopy & { put(key: string, b: Uint8Array): Promise<void>; reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    async *pages(prefix = '') {
      const names = [...files.keys()].filter((k) => k.startsWith(prefix)).sort(byName);
      for (let i = 0; i < names.length; i += 3) yield names.slice(i, i + 3).map((key) => ({ key, size: files.get(key)!.length }));
    },
    async get(key) {
      reads.push(key);
      const b = files.get(key);
      if (!b) throw new Error(`download ${key} (404)`);
      return b;
    },
    async put(key, b) { files.set(key, b); }
  };
}

const recordings = (n: number) => new Map(Array.from({ length: n }, (_, i) => [keyOf(i % 2 ? 'L:1' : 'langue é', `part ${i}`), bytesOf(`part ${i}`)] as const));

describe('the second copy of the recordings', () => {
  it('copies what Backblaze does not have, once, and reads files back', async () => {
    const files = recordings(25);
    const { store, files: there } = await backblaze();
    const first = r2(files);
    const r = await copyRecordings(first, store, { samples: 5 });
    expect(countsOf(r)).toMatchObject({ objects: 25, there: 0, copied: 25, left: 0, failed: 0, read_back: 5, read_back_bad: 0 });
    expect(new Map([...there].sort())).toEqual(new Map([...files].sort()));
    expect(outcomeOf(r, undefined, false)).toBe('ok');
    // The next run reads nothing from R2 but the one new recording.
    const [key, bytes] = [keyOf('L:1', 'new'), bytesOf('new')];
    files.set(key, bytes);
    first.reads.length = 0;
    expect(await copyRecordings(first, store, { samples: 0 })).toMatchObject({ objects: 26, there: 25, copied: 1 });
    expect(first.reads).toEqual([key]);
  });

  it('leaves out what we promise to delete and what can be made again', async () => {
    const h = sha(bytesOf('x'));
    const files = new Map([`exports/org/id.zip`, `backups/me/id-1.lqb`, `content-uploads/org/req/${h}`, `tutorials/en/record/${h}.mp4`].map((k) => [k, bytesOf('x')]));
    const { store, files: there } = await backblaze();
    expect(await copyRecordings(r2(files), store)).toMatchObject({ objects: 0, copied: 0 });
    expect(there.size).toBe(0);
  });

  it('never deletes at Backblaze: a file gone from R2 stays, is counted, and a restore brings it back', async () => {
    const files = recordings(8);
    const all = new Map(files);
    const { store, files: there } = await backblaze();
    await copyRecordings(r2(files), store);
    const lost = [...files.keys()].slice(0, 3);
    for (const k of lost) files.delete(k);
    expect(await copyRecordings(r2(files), store)).toMatchObject({ objects: 5, onlyThere: 3, copied: 0 });
    expect(there.size).toBe(8);
    expect(await restoreRecordings(r2(files), store, { apply: false })).toMatchObject({ missing: 3, restored: 0 });
    expect(files.size).toBe(5);
    expect(await restoreRecordings(r2(files), store, { apply: true })).toMatchObject({ missing: 3, restored: 3, failed: 0 });
    expect(new Map([...files].sort())).toEqual(new Map([...all].sort()));
  });

  it('restores only the language asked for, and never a file whose bytes are wrong', async () => {
    const { store, files: there } = await backblaze();
    const files = recordings(6);
    await copyRecordings(r2(files), store);
    const bad = [...there.keys()].find((k) => k.startsWith('org/L:1/'))!;
    there.set(bad, bytesOf('part?'));
    const empty = new Map<string, Uint8Array>();
    expect(await restoreRecordings(r2(empty), store, { apply: true, prefix: 'org/L:1/' })).toMatchObject({ missing: 3, restored: 2, failed: 1 });
    expect([...empty.keys()].every((k) => k.startsWith('org/L:1/') && k !== bad)).toBe(true);
  });

  it('never copies bytes that do not hash to their name, and says so', async () => {
    const files = recordings(3);
    const bad = [...files.keys()][0]!;
    files.set(bad, bytesOf('part!'));
    const { store, files: there } = await backblaze();
    const r = await copyRecordings(r2(files), store);
    expect(r).toMatchObject({ copied: 2, corrupt: 1 });
    expect(there.has(bad)).toBe(false);
    expect(outcomeOf(r, undefined, false)).toBe('partial');
  });

  it('finds a second copy whose bytes went wrong when it reads it back', async () => {
    const files = recordings(3);
    const { store, files: there } = await backblaze();
    await copyRecordings(r2(files), store);
    const [key, was] = [...there][0]!;
    there.set(key, new Uint8Array(was.length));
    expect(await copyRecordings(r2(files), store)).toMatchObject({ there: 3, readBack: 3, readBackBad: 1 });
  });

  it('stops taking new files when its time is up, counts what is left, and goes on in the next run', async () => {
    const files = recordings(10);
    const { store, files: there } = await backblaze();
    let asked = 0;
    const r = await copyRecordings(r2(files), store, { timeUp: () => (asked += 1) > 4 });
    expect(r).toMatchObject({ objects: 10, copied: 4, left: 6 });
    expect(outcomeOf(r, undefined, false)).toBe('partial');
    expect(await copyRecordings(r2(files), store)).toMatchObject({ there: 4, copied: 6, left: 0 });
    expect(there.size).toBe(10);
  });

  it('goes on past a file that fails, and stops at once when the Backblaze account has a cap', async () => {
    const files = recordings(12);
    const { b2, store } = await backblaze();
    const first = r2(files);
    const gone = [...files.keys()][5]!;
    const one = await copyRecordings({ pages: first.pages, get: (k) => (k === gone ? Promise.reject(new Error('download (404)')) : first.get(k)) }, store);
    expect(one).toMatchObject({ copied: 11, failed: 1 });
    files.set(keyOf('L:1', 'later'), bytesOf('later'));
    b2.uploadAnswers = Array.from({ length: 2 }, () => ({ status: 403, code: 'cap_exceeded' }));
    const report = emptyReport();
    const error = await copyRecordings(first, store, { report, atOnce: 1 }).then(() => undefined, (e: unknown) => e);
    expect(error).toBeInstanceOf(B2Error);
    expect(errorClassOf(error)).toContain('b2_cap_exceeded');
    expect(outcomeOf(report, error, false)).toBe('error');
  });

  it('gives up when everything fails in a row, instead of trying a million files', async () => {
    const files = recordings(300);
    const { store } = await backblaze();
    const first = r2(files);
    const report = emptyReport();
    await expect(copyRecordings({ pages: first.pages, get: async () => { throw new Error('down'); } }, store, { report, atOnce: 1 })).rejects.toThrow('down');
    expect(report.failed).toBe(100);
  });

  it('takes a new upload address after a failure, and keeps a good one', async () => {
    const { b2, store, files } = await backblaze();
    b2.usedAddresses.length = 0;
    const key = keyOf('L:1', 'a');
    b2.uploadAnswers = [{ status: 503, code: 'service_unavailable' }, { status: 401, code: 'expired_auth_token' }];
    await store.put(key, bytesOf('a'), 'audio/mp4');
    await store.put(keyOf('L:1', 'b'), bytesOf('b'), 'audio/mp4');
    expect(files.get(key)).toEqual(bytesOf('a'));
    const [first, second, third, fourth] = b2.usedAddresses;
    expect(new Set([first, second, third]).size).toBe(3);
    expect(fourth).toBe(third);
  });

  it('refuses a listing that is out of order, which would leave files out without a word', async () => {
    const pages = async function* (...keys: string[]) { yield keys.map((key) => ({ key, size: 1 })); };
    const walk = async () => { for await (const f of sideBySide(pages('b', 'a'), pages('a'))) void f; };
    await expect(walk()).rejects.toThrow('out of order');
  });

  it('orders names by their bytes, as both sides list them', async () => {
    // "￿" is after "𐀀" by JavaScript's own order and before it by bytes.
    const pages = async function* (...keys: string[]) { yield keys.map((key) => ({ key, size: 1 })); };
    const seen: string[] = [];
    for await (const f of sideBySide(pages('A', 'a', '￿', '𐀀'), pages('a', '𐀀'))) seen.push(`${f.key}${f.second === null ? '-' : '+'}`);
    expect(seen).toEqual(['A-', 'a+', '￿-', '𐀀+']);
  });

  it('holds no more files or bytes in memory than it was given', async () => {
    const work = pool(3, 100);
    let now = 0, bytes = 0, most = 0, mostBytes = 0;
    for (const size of [10, 90, 20, 50, 50, 5, 5, 5, 5, 400]) {
      await work.add(size, async () => {
        now += 1; bytes += size;
        most = Math.max(most, now); if (size <= 100) mostBytes = Math.max(mostBytes, bytes);
        await new Promise((r) => setTimeout(r, 1));
        now -= 1; bytes -= size;
      });
    }
    await work.done();
    expect(most).toBe(3);
    expect(mostBytes).toBeLessThanOrEqual(100);
  });
});

describe('a file R2 lost, asked for at Backblaze by the nightly check (server/reconcileJob.ts)', () => {
  /** Two recordings, both at Backblaze; R2 has lost them. */
  async function lost() {
    const files = recordings(2);
    const all = new Map(files);
    const b = await backblaze();
    await copyRecordings(r2(files), b.store);
    files.clear();
    const lines: string[] = [];
    const calls = { signIns: 0 };
    const ask = askSecondCopy(r2(files), async () => { calls.signIns += 1; return b.store; }, (line) => lines.push(line));
    const of = (key: string) => {
      const [orgId, streamId, name] = key.split('/') as [string, string, string];
      const [hash, format] = name.split('.') as [string, string];
      return { orgId, streamId, hash, format };
    };
    return { ...b, r2files: files, all, keys: [...all.keys()], lines, calls, ask, of };
  }
  const down = async () => { throw new B2Error('b2_list_file_names', 503, 'service_unavailable'); };

  it('puts it back into R2 under its name, signing in once, and says how large it is', async () => {
    const l = await lost();
    expect(l.calls.signIns).toBe(0);
    for (const key of l.keys) expect(await l.ask(l.of(key))).toEqual({ size: l.all.get(key)!.length });
    expect(new Map([...l.r2files].sort())).toEqual(new Map([...l.all].sort()));
    expect(l.calls.signIns).toBe(1);
  });

  it('puts it under the format the log names when Backblaze has the same bytes under another, or as it is there when the log names none', async () => {
    const l = await lost();
    const [key] = l.keys as [string];
    expect(await l.ask({ ...l.of(key), format: 'wav' })).toEqual({ size: l.all.get(key)!.length });
    expect([...l.r2files.keys()]).toEqual([key.replace('.m4a', '.wav')]);
    l.r2files.clear();
    expect(await l.ask({ ...l.of(key), format: undefined })).toEqual({ size: l.all.get(key)!.length });
    expect([...l.r2files.keys()]).toEqual([key]);
  });

  it('says there is none only when Backblaze lists none, or its bytes are wrong', async () => {
    const l = await lost();
    expect(await l.ask(l.of(keyOf('L:1', 'never copied')))).toBe('none');
    // The same recording in another language is another file.
    expect(await l.ask({ ...l.of(l.keys[0]!), streamId: 'L:9' })).toBe('none');
    l.files.set(l.keys[1]!, bytesOf('part?'));
    expect(await l.ask(l.of(l.keys[1]!))).toBe('none');
    expect(l.r2files.size).toBe(0);
    expect(l.lines).toEqual([]);
  });

  it('gives no answer while Backblaze fails, and asks no more that night after three in a row', async () => {
    // Why: each failure waits about two minutes (server/b2.ts). A thousand of them would take the night.
    const l = await lost();
    let calls = 0;
    const ask = askSecondCopy(r2(l.r2files), async () => ({ ...l.store, async *pages() { calls += 1; await down(); } }), (line) => l.lines.push(line));
    for (let i = 0; i < 6; i += 1) expect(await ask(l.of(l.keys[0]!))).toBe('no answer');
    expect(calls).toBe(3);
    // It says why, and names no file.
    expect(l.lines.join('\n')).toContain('b2_service_unavailable');
    expect(l.lines.join('\n')).not.toContain(l.of(l.keys[0]!).hash);
  });

  it('goes on after one file that fails, and stops at once at a cap on the account', async () => {
    const l = await lost();
    let answers: B2Error[] = [new B2Error('b2_download_file', 503, 'service_unavailable'), new B2Error('b2_download_file', 404, 'not_found')];
    let calls = 0;
    const get = async (key: string) => { calls += 1; const no = answers.shift(); if (no) throw no; return l.store.get(key); };
    const ask = askSecondCopy(r2(l.r2files), async () => ({ ...l.store, get }), () => undefined);
    // Listed and then not found is no plain word that it is not there.
    for (const answer of ['no answer', 'no answer']) expect(await ask(l.of(l.keys[0]!))).toBe(answer);
    expect(await ask(l.of(l.keys[0]!))).toMatchObject({ size: expect.any(Number) });
    answers = [new B2Error('b2_download_file', 403, 'download_cap_exceeded')];
    calls = 0;
    for (let i = 0; i < 3; i += 1) expect(await ask(l.of(l.keys[1]!))).toBe('no answer');
    expect(calls).toBe(1);
  });

  it('gives no answer when the key is refused, or R2 does not take the file', async () => {
    const l = await lost();
    const refused = askSecondCopy(r2(l.r2files), () => b2SignIn('k:wrong', { fetcher: l.b2.fetcher, wait }).then(b2Store), () => undefined);
    expect(await refused(l.of(l.keys[0]!))).toBe('no answer');
    const full = { ...r2(l.r2files), put: async () => { throw new Error('upload (502)'); } };
    expect(await askSecondCopy(full, async () => l.store, () => undefined)(l.of(l.keys[0]!))).toBe('no answer');
  });
});

describe('the key for the second copy (scripts/second-copy-key.ts)', () => {
  it('makes a private bucket once and a key for it alone that cannot delete, and leaves no test file', async () => {
    const { b2, secret, files } = await backblaze();
    expect([...b2.buckets.values()]).toEqual([expect.objectContaining({ name: BUCKET, type: 'allPrivate' })]);
    const made = b2.keys.get(secret.split(':')[0]!)!;
    expect(made).toMatchObject({ capabilities: CAPABILITIES, bucketIds: [...b2.buckets.keys()] });
    expect(made.capabilities.filter((c) => /delete|bypass|writeBuckets|writeKeys/i.test(c))).toEqual([]);
    expect(files.size).toBe(0);
    await makeSecondCopyKey('master:mk', () => undefined, { fetcher: b2.fetcher, wait });
    expect(b2.buckets.size).toBe(1);
  });

  it('hands over no key that can delete, and refuses a key that is not the master key', async () => {
    const b2 = new FakeB2();
    b2.extra = ['deleteFiles'];
    await expect(makeSecondCopyKey('master:mk', () => undefined, { fetcher: b2.fetcher, wait })).rejects.toThrow('could delete');
    const { b2: other, secret } = await backblaze();
    await expect(makeSecondCopyKey(secret, () => undefined, { fetcher: other.fetcher, wait })).rejects.toThrow('master application key');
    await expect(makeSecondCopyKey('master:wrong', () => undefined, { fetcher: other.fetcher, wait })).rejects.toMatchObject({ status: 401 });
  });

  it('is refused by the job when it is good for every bucket of the account', async () => {
    const b2 = new FakeB2();
    const session = await b2SignIn('master:mk', { fetcher: b2.fetcher });
    expect(() => b2Store(session)).toThrow('one bucket');
  });
});
