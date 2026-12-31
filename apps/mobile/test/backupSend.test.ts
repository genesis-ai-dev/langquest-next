import { createHash } from 'node:crypto';
import { t } from '../src/i18n';
import type { PickedBackup } from '../src/backup/backupRestorePhone.native';
import type { BackupUpload, BackupUploadResult } from '../src/server/backups';

/**
 * Uploading backups to the server, from the web app (src/backup/uploadBackups.ts) and from a phone that cannot open one
 * (src/backup/backupSend.ts), down to the calls themselves (src/server/backups.ts), over a small stand-in for the Worker's
 * `/api/backups` (apps/web/worker/backups.ts, which has its own tests). Why: the file is the only copy of someone's work, it
 * goes over a connection that drops, and nothing here was tested: a part left out, sent twice or cut wrong, or a backup handed
 * to the server's job before all its files are up, loses work without a word (docs/backups.md).
 */

const PART = 100;
/** The Worker, by upload: what each part held, and every call in order. */
const worker = vi.hoisted(() => ({
  uploads: new Map<string, { upload: Record<string, unknown>; parts: Map<number, Uint8Array>; head: Uint8Array }>(),
  calls: [] as string[],
  /** What a call answers in place of the Worker's own answer; 'offline' for no connection. */
  answer: null as null | ((call: string) => { status: number; body?: unknown } | 'offline' | null),
  /** Each reading of the list, as the server's job moves on; the last one stays. */
  list: [] as unknown[][],
  tokens: new Set<string>()
}));
const fake = vi.hoisted(() => ({ files: null as null | { size: number; read: (from: number, n: number) => Promise<Uint8Array> }[], reported: [] as string[], signedIn: true }));

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('../src/server/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: fake.signedIn ? { access_token: 'token-ana' } : null }, error: null }) } },
  hasSavedSignIn: async () => true
}));
vi.mock('../src/diagnostics/report', () => ({ reportError: (where: string) => { fake.reported.push(where); return 'E-0'; } }));
vi.mock('../src/backup/backupRestorePhone.native', () => ({
  filesToSend: async () => { if (!fake.files) throw new Error('the card is out'); return fake.files; }
}));

const picked = [] as unknown as PickedBackup[];
const bytesOf = (size: number, seed = 1) => new Uint8Array(size).map((_, i) => (i * 7 + seed) % 251);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const sourceOf = (name: string, bytes: Uint8Array<ArrayBuffer>) => ({ name, size: bytes.length, slice: (from: number, to: number) => bytes.slice(from, to) });

const view = (id: string, size: number, o: Partial<BackupUpload> = {}): BackupUpload => ({
  id, backupId: id, part: 1, orgIds: ['o'], sizeBytes: size, status: 'uploading', partsDone: [], partCount: Math.ceil(size / PART),
  createdAt: '2026-12-23T08:00:00Z', startedAt: null, finishedAt: null, expiresAt: '2026-12-30T08:00:00Z', result: null, error: null, ...o
});
/** An upload the Worker already has, by the file's first bytes. */
function had(bytes: Uint8Array, o: Partial<BackupUpload>, id = 'u-had') {
  const parts = new Map((o.partsDone ?? []).map((n) => [n, bytes.slice((n - 1) * PART, n * PART)]));
  worker.uploads.set(id, { upload: view(id, bytes.length, o) as never, parts, head: bytes });
}
const wholeAt = (id: string) => {
  const { parts } = worker.uploads.get(id)!;
  return new Uint8Array(Buffer.concat([...parts.keys()].sort((a, b) => a - b).map((n) => parts.get(n)!)));
};

async function answer(url: string, init: RequestInit): Promise<Response> {
  const { pathname } = new URL(url);
  const call = `${init.method} ${pathname}`;
  worker.calls.push(call);
  worker.tokens.add(new Headers(init.headers).get('Authorization') ?? 'none');
  const instead = worker.answer?.(call);
  if (instead === 'offline') throw new TypeError('Network request failed');
  if (instead) return new Response(instead.body === undefined ? 'not json' : JSON.stringify(instead.body), { status: instead.status });
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  if (call === 'GET /api/backups') return json({ uploads: worker.list.length > 1 ? worker.list.shift() : worker.list[0] ?? [] });
  if (call === 'POST /api/backups') {
    const head = init.body as Uint8Array;
    const size = Number(new Headers(init.headers).get('x-backup-size'));
    const there = [...worker.uploads.values()].find((u) => sha(u.head.slice(0, head.length)) === sha(head) && u.upload['sizeBytes'] === size);
    if (there) return json({ upload: there.upload, partBytes: PART });
    const id = `u${worker.uploads.size + 1}`;
    const upload = view(id, size) as never;
    worker.uploads.set(id, { upload, parts: new Map(), head });
    return json({ upload, partBytes: PART });
  }
  const [, id, what, n] = /^\/api\/backups\/([^/]+)\/(parts|complete)(?:\/(\d+))?$/.exec(pathname)!;
  const row = worker.uploads.get(id!)!;
  if (what === 'complete') { row.upload['status'] = 'queued'; return json({ upload: row.upload }); }
  row.parts.set(Number(n), new Uint8Array(init.body as Uint8Array));
  return json({ partsDone: [...row.parts.keys()] });
}

let uploadBackups: typeof import('../src/backup/uploadBackups').uploadBackups;
let sendBackups: typeof import('../src/backup/backupSend').sendBackups;
let server: typeof import('../src/server/backups');
beforeAll(async () => {
  vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://worker.test/');
  server = await import('../src/server/backups');
  ({ uploadBackups } = await import('../src/backup/uploadBackups'));
  ({ sendBackups } = await import('../src/backup/backupSend'));
});
beforeEach(() => {
  worker.uploads.clear();
  worker.tokens.clear();
  Object.assign(worker, { calls: [], answer: null, list: [] });
  Object.assign(fake, { files: null, reported: [], signedIn: true });
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => answer(url, init));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
afterAll(() => { vi.unstubAllEnvs(); });

describe('uploading backups', () => {
  it('sends a file whole, in parts, the last one shorter, as the person signed in', async () => {
    const bytes = bytesOf(250);
    const seen: number[] = [];
    expect(await uploadBackups([sourceOf('a.lqbackup', bytes)], (p) => { expect(p).toMatchObject({ name: 'a.lqbackup', total: 250 }); seen.push(p.done); })).toEqual(['u1']);
    expect(worker.calls).toEqual(['POST /api/backups', 'PUT /api/backups/u1/parts/1', 'PUT /api/backups/u1/parts/2', 'PUT /api/backups/u1/parts/3', 'POST /api/backups/u1/complete']);
    expect(seen).toEqual([0, 100, 200, 250]);
    expect(sha(wholeAt('u1'))).toBe(sha(bytes));
    expect([...worker.tokens]).toEqual(['Bearer token-ana']);
  });

  it('sends no more of the start than the Worker reads to check a file', async () => {
    const bytes = bytesOf(server.BACKUP_HEAD_BYTES + 500);
    const asked: [number, number][] = [];
    const source = sourceOf('big', bytes);
    had(bytes, { partCount: 1, partsDone: [1] });
    await uploadBackups([{ ...source, slice: (from, to) => { asked.push([from, to]); return source.slice(from, to); } }], () => undefined);
    expect(asked[0]).toEqual([0, server.BACKUP_HEAD_BYTES]);
  });

  it('goes on where an upload stopped: only the parts the Worker lacks are read and sent', async () => {
    const bytes = bytesOf(430);
    had(bytes, { partsDone: [1, 3] });
    const seen: number[] = [];
    await uploadBackups([sourceOf('a', bytes)], (p) => { seen.push(p.done); });
    expect(worker.calls.filter((c) => c.startsWith('PUT'))).toEqual(['PUT /api/backups/u-had/parts/2', 'PUT /api/backups/u-had/parts/4', 'PUT /api/backups/u-had/parts/5']);
    // The bar starts from what is there, and ends at the whole file.
    expect(seen).toEqual([200, 300, 400, 430]);
    expect(sha(wholeAt('u-had'))).toBe(sha(bytes));
  });

  it('counts a short last part the Worker has at its own length, not a whole part', async () => {
    const bytes = bytesOf(230);
    had(bytes, { partsDone: [3] });
    const seen: number[] = [];
    await uploadBackups([sourceOf('a', bytes)], (p) => { seen.push(p.done); });
    expect(seen).toEqual([30, 130, 230]);
  });

  it('hands no file to the server\'s job until every file is up, since the job opens a backup\'s parts together', async () => {
    await uploadBackups([sourceOf('a', bytesOf(150, 1)), sourceOf('b', bytesOf(120, 2))], () => undefined);
    const firstDone = worker.calls.findIndex((c) => c.endsWith('/complete'));
    expect(worker.calls.slice(firstDone)).toEqual(['POST /api/backups/u1/complete', 'POST /api/backups/u2/complete']);
    expect(worker.calls.slice(0, firstDone).filter((c) => c.startsWith('PUT'))).toHaveLength(4);
  });

  it('hands over again one that waits, and leaves alone one the server is opening or has opened', async () => {
    const files = (['queued', 'opening', 'done'] as const).map((status, i) => {
      const bytes = bytesOf(100, i + 1);
      had(bytes, { status, partsDone: [1] }, `u-${status}`);
      return sourceOf(status, bytes);
    });
    expect(await uploadBackups(files, () => { throw new Error('nothing is left to send'); })).toEqual(['u-queued', 'u-opening', 'u-done']);
    expect(worker.calls.filter((c) => !c.endsWith('/api/backups'))).toEqual(['POST /api/backups/u-queued/complete']);
  });

  it('stops between two parts when told, hands nothing over, and the same file goes on from there', async () => {
    const bytes = bytesOf(300);
    await expect(uploadBackups([sourceOf('a', bytes)], (p) => { if (p.done === 100) throw new Error('stopped'); })).rejects.toThrow('stopped');
    expect(worker.calls.at(-1)).toBe('PUT /api/backups/u1/parts/1');
    worker.uploads.get('u1')!.upload['partsDone'] = [1];
    worker.calls = [];
    await uploadBackups([sourceOf('a', bytes)], () => undefined);
    expect(worker.calls.filter((c) => c.startsWith('PUT'))).toEqual(['PUT /api/backups/u1/parts/2', 'PUT /api/backups/u1/parts/3']);
    expect(sha(wholeAt('u1'))).toBe(sha(bytes));
  });
});

describe('the calls to the Worker', () => {
  it('a lost connection is offline, and a refusal keeps the Worker\'s own code', async () => {
    worker.answer = () => 'offline';
    await expect(server.listBackupUploads()).rejects.toMatchObject({ name: 'OfflineError' });
    worker.answer = () => ({ status: 403, body: { code: 'not-allowed' } });
    await expect(server.beginBackupUpload(10, bytesOf(10))).rejects.toMatchObject({ name: 'BackupCallError', status: 403, code: 'not-allowed' });
    // Something between the phone and the Worker answered a page, not JSON.
    worker.answer = () => ({ status: 502 });
    await expect(server.completeBackupUpload('u1')).rejects.toMatchObject({ name: 'BackupCallError', status: 502, code: undefined });
  });

  it('asks nothing while the sign-in cannot be renewed', async () => {
    fake.signedIn = false;
    await expect(server.listBackupUploads()).rejects.toBeInstanceOf(TypeError);
    expect(worker.calls).toEqual([]);
  });
});

const RESULT: BackupUploadResult = {
  byAuthor: [{ orgId: 'o', streamId: 'L1', actorId: 'ana', delivered: 3, already: 0, refused: {}, waiting: 0 }],
  files: { stored: 2, already: 0, waiting: 0, damaged: 0 }, damaged: 0
};
/** A phone's picked backup, in two files, as filesToSend reads them. */
function twoFiles() {
  const files = [bytesOf(150, 1), bytesOf(70, 2)];
  fake.files = files.map((b) => ({ size: b.length, read: async (from, n) => b.slice(from, from + n) }));
  return files;
}
const watching = (stopped = () => false) => {
  const seen = { bar: [] as [number, number][], sent: 0 };
  return { seen, o: { progress: (done: number, total: number) => { seen.bar.push([done, total]); }, sent: () => { seen.sent += 1; }, stopped } };
};

describe('sending a picked backup from a phone', () => {
  it('sends its files behind one bar, and says what the server did with them', async () => {
    const files = twoFiles();
    worker.list = [[view('u1', 150, { status: 'done', result: RESULT }), view('u2', 70, { status: 'done', result: RESULT }), view('someone-elses', 9, { status: 'opening' })]];
    const { seen, o } = watching();
    expect(await sendBackups(picked, o)).toEqual({ sent: [t('backup.upload.delivered', { count: 3 }), t('backup.upload.files', { count: 2 })] });
    expect(seen).toEqual({ bar: [[0, 220], [100, 220], [150, 220], [150, 220], [220, 220]], sent: 1 });
    expect(files.map(sha)).toEqual(['u1', 'u2'].map((id) => sha(wholeAt(id))));
  });

  it('waits while the server opens them, and says why it could not open one', async () => {
    vi.useFakeTimers();
    twoFiles();
    const done = view('u1', 150, { status: 'done' });
    worker.list = [
      [done],
      [done, view('u2', 70, { status: 'opening' })],
      [done, view('u2', 70, { status: 'failed', error: 'damaged' })]
    ];
    const going = sendBackups(picked, watching().o);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await going).toEqual({ sent: [t('backup.upload.done'), t('backup.outcome.damaged')] });
    expect(worker.calls.filter((c) => c === 'GET /api/backups')).toHaveLength(3);
  });

  it('says the server will finish it when it has not within the wait, a list that does not come included', async () => {
    vi.useFakeTimers();
    twoFiles();
    worker.answer = (call) => (call === 'GET /api/backups' ? 'offline' : null);
    const { seen, o } = watching();
    const going = sendBackups(picked, o);
    await vi.advanceTimersByTimeAsync(95_000);
    // The files are up: nothing after that is a failure to send.
    expect(await going).toEqual({ sent: [t('backup.send.later')] });
    expect(seen.sent).toBe(1);
    expect(fake.reported).toEqual([]);
  });

  it('stops when the person stops it, before anything is handed to the server', async () => {
    twoFiles();
    let stopped = false;
    const { seen, o } = watching(() => stopped);
    expect(await sendBackups(picked, { ...o, progress: (d, all) => { o.progress(d, all); if (d === 100) stopped = true; } })).toEqual({ stopped: true });
    expect(seen.sent).toBe(0);
    expect(worker.calls.some((c) => c.endsWith('/complete'))).toBe(false);
  });

  it('names each way it can fail: the card out, no connection, the Worker\'s refusal, and anything else reported', async () => {
    expect(await sendBackups(picked, watching().o)).toEqual({ problem: t('backup.outcome.gone') });
    expect(worker.calls).toEqual([]);
    twoFiles();
    worker.answer = (call) => (call.startsWith('PUT') ? 'offline' : null);
    expect(await sendBackups(picked, watching().o)).toEqual({ problem: t('backup.send.offline') });
    worker.answer = () => ({ status: 403, body: { code: 'not-allowed' } });
    expect(await sendBackups(picked, watching().o)).toEqual({ problem: t('backup.upload.notAllowed') });
    expect(fake.reported).toEqual([]);
    // The card came out half way: the read fails.
    worker.answer = null;
    fake.files = [{ size: 150, read: async (from) => { if (from > 0) throw new Error('EIO'); return bytesOf(150); } }];
    expect(await sendBackups(picked, watching().o)).toEqual({ problem: t('backup.outcome.gone') });
    expect(fake.reported).toEqual(['backup: send']);
  });
});
