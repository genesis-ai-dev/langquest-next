import { DatabaseSync } from 'node:sqlite';
import { HlcClock } from '@langquest-next/core';
import {
  classifyTransferFailure,
  DIAG_TOKEN,
  Diagnostics,
  errorCode,
  nativeFailureName,
  MemoryDiagStore,
  sanitizeContext,
  sanitizeDiag,
  stackFrames,
  transferFailureCode,
  type DiagRecord,
  type DiagStore
} from '../src/diagnostics';
import { MemoryStore } from '../src/memoryStore';
import { SqliteDiagStore } from '../src/sqliteDiagStore';
import type { SqlDriver } from '../src/sqliteStore';
import { SyncClient } from '../src/syncClient';
import { FakeServer } from '../src/testing/fakeServer';

function nodeDriver(): SqlDriver {
  const db = new DatabaseSync(':memory:');
  return {
    run: async (sql, params = []) => { db.prepare(sql).run(...(params as never[])); },
    all: async <T,>(sql: string, params: unknown[] = []) => db.prepare(sql).all(...(params as never[])) as T[]
  };
}

function rec(id: string, at: number, kind: DiagRecord['kind'] = 'sync'): DiagRecord {
  return { id, kind, at, n: {}, t: {} };
}

describe('sanitizeDiag: the allowlist is the only way in', () => {
  it('keeps known fields and drops everything else', () => {
    const r = sanitizeDiag({
      id: 'r1', kind: 'sync', at: 5, orgId: 'org1', streamId: 'p1',
      n: { ms: 12.4, pulled: 3, secret: 9 },
      t: { outcome: 'ok', note: 'Maria said hello' },
      payload: { text: 'In the beginning' }
    });
    expect(r).toEqual({ id: 'r1', kind: 'sync', at: 5, orgId: 'org1', streamId: 'p1', n: { ms: 12, pulled: 3 }, t: { outcome: 'ok' } });
  });

  it('refuses tag values outside their set, and tokens that look like prose or an address', () => {
    expect(sanitizeDiag({ id: 'r', kind: 'sync', at: 1, t: { outcome: 'fine' } })?.t).toEqual({});
    expect(sanitizeDiag({ id: 'r', kind: 'error', at: 1, t: { name: 'TypeError', where: 'maria@example.org' } })?.t).toEqual({ name: 'TypeError' });
    expect(sanitizeDiag({ id: 'r', kind: 'error', at: 1, t: { where: 'He said, "no"' } })?.t).toEqual({});
  });

  it('refuses unknown kinds and malformed records', () => {
    expect(sanitizeDiag({ id: 'r', kind: 'transcript', at: 1 })).toBeNull();
    expect(sanitizeDiag({ id: 'r', kind: 'sync', at: 'now' })).toBeNull();
    expect(sanitizeDiag(null)).toBeNull();
  });

  it('keeps a stack only on errors, without its message line or paths', () => {
    const stack = 'Error: could not save "Jesus wept"\n    at save (/Users/someone/app/src/recording.ts:10:5)\n    at run (index.android.bundle:1:2345)';
    expect(stackFrames(stack)).toBe('at save (recording.ts:10:5)\nat run (index.android.bundle:1:2345)');
    expect(sanitizeDiag({ id: 'r', kind: 'sync', at: 1, stack })?.stack).toBeUndefined();
    expect(sanitizeDiag({ id: 'r', kind: 'error', at: 1, stack: 'only a message' })?.stack).toBeUndefined();
  });

  it('drops a stream id without its org, and context keys it does not know', () => {
    expect(sanitizeDiag({ id: 'r', kind: 'load', at: 1, streamId: 'p1' })?.streamId).toBeUndefined();
    expect(sanitizeContext({ os: 'android', model: 'SM-A105F', ...({ email: 'a@b.c' } as object) })).toEqual({ os: 'android', model: 'SM-A105F' });
  });

  it('keeps the update a record names when it is a token (LAN-425)', () => {
    expect(sanitizeDiag({ id: 'r', kind: 'error', at: 1, updateId: '0b1c2d3e-aaaa-bbbb-cccc-000000000001' })?.updateId).toBe('0b1c2d3e-aaaa-bbbb-cccc-000000000001');
    expect(sanitizeDiag({ id: 'r', kind: 'error', at: 1, updateId: 'a@b.c' })?.updateId).toBeUndefined();
    expect(sanitizeDiag({ id: 'r', kind: 'error', at: 1, updateId: null })?.updateId).toBeUndefined();
  });

  it('keeps the store build a phone sends as its app version, so a report names it', () => {
    expect(sanitizeContext({ os: 'ios', appVersion: '2026.1030.1319 (48)' })).toEqual({ os: 'ios', appVersion: '2026.1030.1319 (48)' });
  });
});

describe('classifyTransferFailure', () => {
  it('reads our own error texts', () => {
    expect(classifyTransferFailure(new Error('Network request failed'))).toBe('offline');
    expect(classifyTransferFailure(new Error('hash mismatch for abc: got def'))).toBe('hash');
    expect(classifyTransferFailure(new Error('Upload failed (503): gateway'))).toBe('http5xx');
    expect(classifyTransferFailure(new Error('Upload failed (409): conflict'))).toBe('http4xx');
    expect(classifyTransferFailure('x')).toBe('other');
  });

  it("gives the Worker's refusals their meaning, and reads the platform's own failures", () => {
    // Why: one "4xx" hid a session that ended, a file too large to ever
    // upload and a server-side hash mismatch (apps/web/worker/blobs.ts).
    expect(classifyTransferFailure(new Error('Upload failed (401): sign in again'))).toBe('auth');
    expect(classifyTransferFailure(new Error('Upload failed (403): denied'))).toBe('auth');
    expect(classifyTransferFailure(new Error('Not signed in.'))).toBe('auth');
    expect(classifyTransferFailure(new Error('Download failed (404)'))).toBe('notFound');
    expect(classifyTransferFailure(new Error('Upload failed (413): too large'))).toBe('tooLarge');
    expect(classifyTransferFailure(new Error('Upload failed (422): BadDigest'))).toBe('badDigest');
    expect(classifyTransferFailure(new Error('response has status 502'))).toBe('http5xx');
    expect(classifyTransferFailure(new Error('file abc123 is gone from this device'))).toBe('gone');
    expect(classifyTransferFailure(new Error("There isn't enough space to save the file"))).toBe('disk');
    expect(classifyTransferFailure(new Error('A server with the specified hostname could not be found.'))).toBe('offline');
    expect(classifyTransferFailure(new Error('Failed to connect to /10.0.2.2'))).toBe('offline');
    // Safari's fetch failure; our own "Download failed (404)" stays an answer.
    expect(classifyTransferFailure(new TypeError('Load failed'))).toBe('offline');
    expect(classifyTransferFailure(new Error('Download failed (500)'))).toBe('http5xx');
    // A hash in the text is not a status.
    expect(classifyTransferFailure(new Error('hash mismatch for 413abc: got 404def'))).toBe('hash');
  });

  it("reads a link the platform dropped or cancelled as offline (OkHttp, iOS)", () => {
    // Why (audit, 2026-12-04): Android's dropped links were counted as `other`, so a weak link looked like a fault.
    for (const text of ['unexpected end of stream on https://x.example/...', 'stream was reset: CANCEL', 'Socket closed', 'Canceled', 'cancelled']) {
      expect(classifyTransferFailure(new Error(text))).toBe('offline');
    }
    expect(classifyTransferFailure(new Error('Download failed (404)'))).toBe('notFound');
  });

  it('a sign-in not renewed is offline for what the app does next, and its own class for the transfer tally', async () => {
    // Why: it read as no signal while the radio was fine; but every caller that waits for the link must still wait.
    const notRenewed = new Error('Network request failed: the sign-in could not be renewed yet');
    const answered = new TypeError('Network request failed: sign-in renewal answered 503');
    expect(classifyTransferFailure(notRenewed)).toBe('offline');
    expect(classifyTransferFailure(answered)).toBe('offline');
    expect(classifyTransferFailure(notRenewed, { unrenewed: true })).toBe('unrenewed');
    expect(classifyTransferFailure(answered, { unrenewed: true })).toBe('unrenewed');
    expect(classifyTransferFailure(new Error('Network request failed'), { unrenewed: true })).toBe('offline');
    const store = new MemoryDiagStore();
    const diag = new Diagnostics({ store, newId: () => 'u' });
    diag.transfer('up', { orgId: 'o', streamId: 'p', bytes: 0, ms: 3, failure: classifyTransferFailure(notRenewed, { unrenewed: true }) });
    diag.closeTallies();
    await diag.settle();
    expect(store.records[0]!.n).toMatchObject({ count: 1, failUnrenewed: 1 });
  });

  // LAN-220: Android's OkHttp names a connection that dropped mid-answer so, and the chapter was given up as `other`
  // instead of asked for again once the connection was back.
  it("reads OkHttp's dropped connection as offline", () => {
    const rejected = "Call to function 'FileSystemFile.downloadFileAsync' has been rejected.\n→ Caused by: ";
    expect(classifyTransferFailure(new Error(`${rejected}java.io.IOException: unexpected end of stream on https://cdn.example.org/a.mp3`))).toBe('offline');
    expect(classifyTransferFailure(new Error(`${rejected}java.net.ProtocolException: unexpected end of stream`))).toBe('offline');
    expect(classifyTransferFailure(new Error(`${rejected}okhttp3.internal.http2.StreamResetException: stream was reset: INTERNAL_ERROR`))).toBe('offline');
    expect(classifyTransferFailure(new Error(`${rejected}java.io.IOException: closed`))).toBe('other');
  });
});

describe('nativeFailureName', () => {
  // LAN-220: two Android phones each lost two chapters of reference audio to a failure counted only as `other`.
  it("names the native exception an Android rejection carries, by its short class name", () => {
    expect(nativeFailureName(new Error('java.net.SocketTimeoutException: timeout'))).toBe('SocketTimeoutException');
    expect(nativeFailureName(new Error("Call to function 'FileSystemFile.downloadFileAsync' has been rejected.\n→ Caused by: okhttp3.internal.http2.StreamResetException: stream was reset: INTERNAL_ERROR"))).toBe('StreamResetException');
    expect(nativeFailureName(new Error('java.io.IOException: unexpected end of stream on https://cdn.example.org/a/b.mp3?sig=x'))).toBe('IOException');
    // Expo's wrapper is passed over for the exception it wraps.
    expect(nativeFailureName(new Error('expo.modules.kotlin.exception.CodedException$Unexpected: kotlin.KotlinNullPointerException'))).toBe('KotlinNullPointerException');
  });

  it('takes nothing from a message that names no native class, nor from a link or a path', () => {
    expect(nativeFailureName(new Error('Download failed (404)'))).toBeNull();
    expect(nativeFailureName(new Error('stream was reset: CANCEL'))).toBeNull();
    expect(nativeFailureName(new Error('could not open https://x.example.org/files/a.MyError'))).toBeNull();
    expect(nativeFailureName(new Error('could not open https://x.example.org/a?file=org.example.TrackError&sig=1'))).toBeNull();
    expect(nativeFailureName('java.io.IOException')).toBeNull();
    expect(nativeFailureName(undefined)).toBeNull();
  });

  it('answers a name a diagnostics tag keeps, and none longer', () => {
    const longest = nativeFailureName(new Error(`java.lang.${'A'.repeat(61)}Exception: x`));
    expect(longest).toBe(`${'A'.repeat(61)}Exception`);
    expect(DIAG_TOKEN.test(longest!)).toBe(true);
    expect(nativeFailureName(new Error(`java.lang.${'A'.repeat(62)}Exception: x`))).toBeNull();
  });
});

describe('transferFailureCode', () => {
  const coded = (message: string, code: string) => Object.assign(new Error(message), { code });

  it('counts a failure by its class, and one no class places by the most the error says of itself', () => {
    expect(transferFailureCode(new Error('Download failed (404)'))).toBe('notFound');
    expect(transferFailureCode(new Error('java.net.SocketTimeoutException: timeout'))).toBe('offline');
    // Expo's code for a native exception goes behind the exception's own name.
    expect(transferFailureCode(coded('→ Caused by: java.io.IOException: closed', 'ERR_UNEXPECTED'))).toBe('IOException');
    expect(transferFailureCode(coded('Unable to download a file: the destination file already exists', 'ERR_DESTINATION_ALREADY_EXISTS'))).toBe('ERR_DESTINATION_ALREADY_EXISTS');
    expect(transferFailureCode(Object.assign(new Error('refused'), { status: 409 }))).toBe('http409');
    expect(transferFailureCode(new Error('something else'))).toBe('other');
    expect(transferFailureCode('x')).toBe('other');
  });

  it('takes an error code only when it is a code', () => {
    expect(errorCode(coded('x', 'PGRST301'))).toBe('PGRST301');
    expect(errorCode(coded('x', 'not a code: it has words'))).toBeUndefined();
    expect(errorCode(Object.assign(new Error('x'), { status: 503 }))).toBe('http503');
    expect(errorCode(null)).toBeUndefined();
  });
});

for (const [name, make] of [
  ['memory', async () => new MemoryDiagStore()],
  ['sqlite', async () => SqliteDiagStore.open(nodeDriver())]
] as [string, () => Promise<DiagStore>][]) {
  describe(`DiagStore contract (${name})`, () => {
    it('is bounded, drops the oldest first, and keeps errors longest', async () => {
      // Why: weeks offline must not fill the phone, and a crash is the one record we cannot do without.
      const store = await make();
      await store.addDiag(rec('e', 1, 'error'), 3);
      let dropped = 0;
      for (let i = 2; i <= 6; i++) dropped += await store.addDiag(rec(`s${i}`, i), 3);
      expect((await store.diagBatch(10)).map((r) => r.id)).toEqual(['e', 's5', 's6']);
      expect(dropped).toBe(3);
      expect(await store.diagCount()).toBe(3);
    });

    it('never deletes when under the cap, and ignores a repeated id', async () => {
      const store = await make();
      await store.addDiag(rec('a', 1), 10);
      await store.addDiag(rec('a', 1), 10);
      await store.addDiag(rec('b', 2), 10);
      expect(await store.diagCount()).toBe(2);
      await store.removeDiag(['a']);
      expect((await store.diagBatch(10)).map((r) => r.id)).toEqual(['b']);
    });
  });
}

describe('Diagnostics', () => {
  function make(now = { t: 1000 }) {
    const store = new MemoryDiagStore();
    let n = 0;
    const diag = new Diagnostics({ store, newId: () => `d${++n}`, now: () => now.t, tallyMaxCount: 3 });
    return { store, diag, now };
  }

  it('removes a batch only after it was delivered', async () => {
    const { store, diag } = make();
    diag.record('load', { n: { ms: 5 } });
    await expect(diag.flush(async () => { throw new Error('offline'); })).rejects.toThrow();
    expect(store.records).toHaveLength(1);
    const got: DiagRecord[] = [];
    expect(await diag.flush(async (b) => { got.push(...b); })).toBe(1);
    expect(got[0]?.n).toEqual({ ms: 5 });
    expect(store.records).toHaveLength(0);
  });

  it('tallies transfers into one record per window, separating failures from bytes', async () => {
    const { store, diag } = make();
    const base = { orgId: 'o', streamId: 'p' };
    diag.transfer('down', { ...base, bytes: 1000, ms: 100, fetchMs: 60, verifyMs: 40 });
    diag.transfer('down', { ...base, bytes: 500, ms: 900, failure: 'offline' });
    expect(store.records).toHaveLength(0);
    diag.transfer('down', { ...base, bytes: 2000, ms: 300, fetchMs: 100, verifyMs: 200 });
    await diag.settle();
    expect(store.records).toHaveLength(1);
    expect(store.records[0]).toMatchObject({
      kind: 'transfer', orgId: 'o', streamId: 'p', t: { dir: 'down' },
      n: { count: 3, bytes: 3000, ms: 1300, maxMs: 900, fetchMs: 160, verifyMs: 240, failOffline: 1 }
    });
  });

  it('records nothing when switched off', async () => {
    const { store, diag } = make();
    diag.setEnabled(false);
    diag.record('load', { n: { ms: 1 } });
    diag.transfer('up', { orgId: 'o', streamId: 'p', bytes: 1, ms: 1 });
    diag.closeTallies();
    await diag.settle();
    expect(store.records).toHaveLength(0);
  });

  it('keeps transfers from different sources in different tallies', async () => {
    // Why: guide media, hand-over and source audio failing must not hide inside the language's own downloads.
    const { store, diag } = make();
    diag.transfer('down', { orgId: 'o', streamId: 'p', bytes: 10, ms: 1 });
    diag.transfer('down', { orgId: 'o', streamId: 'p', bytes: 0, ms: 1, src: 'source', failure: 'notFound' });
    diag.closeTallies();
    await diag.settle();
    expect(store.records.map((r) => [r.t.src, r.n.count, r.n.failNotFound])).toEqual([['lang', 1, undefined], ['source', 1, 1]]);
  });

  it('tallies audio and expected failures per hour, one record per key', async () => {
    // Why: a refused microphone or a failing invite check on every tap must
    // show as a count, not as thousands of records.
    const { store, diag, now } = make();
    for (let i = 0; i < 5; i++) diag.expected('held invite', 'Error', '42501');
    diag.expected('held invite', 'Error', 'PGRST301');
    diag.audio({ orgId: 'o', streamId: 'p' }, 'takes');
    diag.audio({ orgId: 'o', streamId: 'p' }, 'takeMs', 4200);
    diag.audio({ orgId: 'o', streamId: 'p' }, 'micRefused');
    await diag.settle();
    expect(store.records).toHaveLength(0);
    now.t += 3_600_000;
    diag.expected('held invite', 'Error', '42501');
    await diag.settle();
    // The hour is over: its five close, stamped when it began, and the sixth starts the next hour's.
    expect(store.records).toHaveLength(1);
    expect(store.records[0]).toMatchObject({ kind: 'expected', at: 1000, t: { where: 'held invite', name: 'Error', code: '42501' }, n: { count: 5 } });
    diag.closeTallies();
    await diag.settle();
    expect(store.records.find((r) => r.kind === 'audio')).toMatchObject({ orgId: 'o', streamId: 'p', n: { takes: 1, takeMs: 4200, micRefused: 1 } });
    expect(store.records.find((r) => r.kind === 'expected' && r.t.code === 'PGRST301')?.n.count).toBe(1);
    expect(store.records.filter((r) => r.kind === 'expected' && r.t.code === '42501').map((r) => [r.at, r.n.count])).toEqual([[1000, 5], [1000 + 3_600_000, 1]]);
  });

  it('closes a tally past its window before adding to it, so a sample hours later is not counted in an old hour', async () => {
    // Why (audit, 2026-12-04): a tally closed only on its next sample, after adding it, and was stamped with that
    // moment: an hour opened at 09:00 and next touched at 15:00 said 15:00 and held the 15:00 failure.
    const { store, diag, now } = make();
    diag.audio({ orgId: 'o', streamId: 'p' }, 'plays');
    diag.transfer('down', { orgId: 'o', streamId: 'p', bytes: 10, ms: 5 });
    now.t += 6 * 3_600_000;
    diag.audio({ orgId: 'o', streamId: 'p' }, 'playFail');
    diag.transfer('down', { orgId: 'o', streamId: 'p', bytes: 20, ms: 5, failure: 'offline' });
    await diag.settle();
    expect(store.records.map((r) => [r.kind, r.at, r.n])).toEqual([
      ['audio', 1000, { plays: 1 }],
      ['transfer', 1000, { count: 1, ms: 5, maxMs: 5, bytes: 10 }]
    ]);
    diag.closeTallies();
    await diag.settle();
    const late = 1000 + 6 * 3_600_000;
    expect(store.records.slice(2).map((r) => [r.kind, r.at, r.n])).toEqual([
      ['audio', late, { playFail: 1 }],
      ['transfer', late, { count: 1, ms: 5, maxMs: 5, failOffline: 1 }]
    ]);
  });

  it('closes a quiet tally on a timer at the end of its window', async () => {
    // Why: a tally lived in memory until the next sample or delivery, so an app killed meanwhile lost it.
    vi.useFakeTimers();
    try {
      const store = new MemoryDiagStore();
      let n = 0;
      const diag = new Diagnostics({ store, newId: () => `d${++n}`, tallyWindowMs: 60_000, hourlyWindowMs: 3_600_000 });
      const opened = Date.now();
      diag.transfer('up', { orgId: 'o', streamId: 'p', bytes: 1, ms: 1 });
      diag.expected('held invite', 'Error', '42501');
      await vi.advanceTimersByTimeAsync(59_999);
      await diag.settle();
      expect(store.records).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      await diag.settle();
      expect(store.records.map((r) => [r.kind, r.at])).toEqual([['transfer', opened]]);
      await vi.advanceTimersByTimeAsync(3_600_000);
      await diag.settle();
      expect(store.records.map((r) => [r.kind, r.at])).toEqual([['transfer', opened], ['expected', opened]]);
      // A tally closed by hand leaves no timer behind to write it twice.
      diag.audio({}, 'plays');
      diag.closeTallies();
      await vi.advanceTimersByTimeAsync(3_600_000);
      await diag.settle();
      expect(store.records.filter((r) => r.kind === 'audio')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('tallies expected failures by language when given one, and keeps the old call as it was', async () => {
    // Why: `sync request` / `no_answer` said a request went unanswered, never in which language.
    const { store, diag } = make();
    diag.expected('sync request', 'pull', 'no_answer', { orgId: 'o', streamId: 'p' });
    diag.expected('sync request', 'pull', 'no_answer', { orgId: 'o', streamId: 'q' });
    diag.expected('sync request', 'pull', 'no_answer', { orgId: 'o', streamId: 'p' });
    diag.expected('held invite', 'Error');
    diag.closeTallies();
    await diag.settle();
    expect(store.records.map((r) => [r.orgId, r.streamId, r.t.where, r.n.count])).toEqual([
      ['o', 'p', 'sync request', 2], ['o', 'q', 'sync request', 1], [undefined, undefined, 'held invite', 1]
    ]);
  });

  it('adds how long plays waited for sound to the audio tally: how many, in all, and the longest', async () => {
    const { store, diag } = make();
    diag.audio({ orgId: 'o', streamId: 'p' }, 'plays', 3);
    diag.audioWait({ orgId: 'o', streamId: 'p' }, 400.4);
    diag.audioWait({ orgId: 'o', streamId: 'p' }, 9000);
    diag.audioWait({ orgId: 'o', streamId: 'p' }, 1200);
    diag.audioWait({ orgId: 'o', streamId: 'p' }, Number.NaN);
    diag.audioWait({ orgId: 'o', streamId: 'p' }, -5);
    diag.closeTallies();
    await diag.settle();
    expect(store.records.find((r) => r.kind === 'audio')).toMatchObject({ n: { plays: 3, waits: 3, waitMs: 10_600, maxWaitMs: 9000 } });
  });

  it('keeps where the longest wait went, and counts streamed plays (LAN-323)', async () => {
    // Why: a web play waited 4.2 s and only the total was kept, so nobody could say if the network or the page took it.
    const { store, diag } = make();
    const where = { orgId: 'o', streamId: 'p' };
    diag.audioWait(where, 900, { linkMs: 100, copyMs: 0, loadMs: 700, busyMs: 20, streamed: false });
    diag.audioWait(where, 4240, { linkMs: 939, copyMs: 0, loadMs: 3200.6, busyMs: 9000, streamed: true });
    diag.audioWait(where, 1200, { linkMs: 300, copyMs: 500, loadMs: 300, busyMs: 0, streamed: true });
    diag.closeTallies();
    await diag.settle();
    const n = store.records.find((r) => r.kind === 'audio')!.n;
    expect(n).toMatchObject({ waits: 3, waitMs: 6340, maxWaitMs: 4240, streamWaits: 2, streamWaitMs: 5440,
      maxWaitLinkMs: 939, maxWaitCopyMs: 0, maxWaitLoadMs: 3201, maxWaitStreamed: 1 });
    // A part is never longer than the wait itself.
    expect(n.maxWaitBusyMs).toBe(4240);
  });

  it('counts records dropped to stay in bounds, once', async () => {
    // Why: weeks offline past 3000 records lost history silently.
    const store = new MemoryDiagStore();
    let n = 0;
    const diag = new Diagnostics({ store, newId: () => `d${++n}`, maxRecords: 2 });
    for (let i = 0; i < 5; i++) diag.record('load', { n: { ms: i } });
    await diag.settle();
    expect(diag.takeDropped()).toBe(3);
    expect(diag.takeDropped()).toBe(0);
  });

  it('survives a store that fails, and counts what it lost', async () => {
    // Why: a full disk lost records without a trace; `diagDropped` is how support learns the history has a hole.
    class FullDisk extends MemoryDiagStore {
      override async addDiag(): Promise<number> { throw new Error('disk full'); }
    }
    const diag = new Diagnostics({ store: new FullDisk(), newId: () => 'x' });
    expect(() => diag.record('load', {})).not.toThrow();
    diag.record('load', {});
    await diag.settle();
    expect(diag.takeDropped()).toBe(2);
  });

  it('stamps each record with the update it was made on, which a restart into another update keeps (LAN-425)', async () => {
    // Why: a fatal error is recorded just before the app dies and goes out on the next launch. The
    // delivery's context names the update that sends it, so the dashboard counted the crash against it.
    const db = nodeDriver();
    let n = 0;
    const before = new Diagnostics({ store: await SqliteDiagStore.open(db), newId: () => `d${++n}`, updateId: () => 'update-a' });
    before.record('error', { t: { name: 'TypeError', fatal: 'yes' } });
    before.audio({ orgId: 'o', streamId: 'p' }, 'plays');
    before.closeTallies();
    await before.settle();
    // The next launch runs another update; what waited on the phone keeps its own.
    const after = new Diagnostics({ store: await SqliteDiagStore.open(db), newId: () => `d${++n}`, updateId: () => 'update-b' });
    after.record('load', {});
    const sent: DiagRecord[] = [];
    await after.flush(async (records) => { sent.push(...records); });
    expect(sent.map((r) => [r.kind, r.updateId])).toEqual([['error', 'update-a'], ['audio', 'update-a'], ['load', 'update-b']]);
  });

  it('names no update when the app has none (the web), and never fails a record over it', async () => {
    const store = new MemoryDiagStore();
    const none = new Diagnostics({ store, newId: () => 'w', updateId: () => null });
    none.record('load', {});
    const broken = new Diagnostics({ store, newId: () => 'x', updateId: () => { throw new Error('no updates module'); } });
    broken.record('load', {});
    await Promise.all([none.settle(), broken.settle()]);
    expect(store.records.map((r) => r.updateId)).toEqual([undefined, undefined]);
  });
});

describe('SyncClient diagnostics', () => {
  function device(server: FakeServer, wall: { t: number }) {
    const store = new MemoryDiagStore();
    let n = 0;
    const diag = new Diagnostics({ store, newId: () => `d${++n}`, now: () => wall.t });
    let e = 0;
    const client = new SyncClient({
      orgId: 'org1', streamId: 'p1', actorId: 'lead', deviceId: 'dA',
      store: new MemoryStore(), transport: server.transportFor(),
      clock: new HlcClock('dA', () => (wall.t += 1)), now: () => wall.t,
      newId: () => `e${++e}`, diag
    });
    return { client, store, diag };
  }

  it('records load, a sync that moved events, and not a quiet one', async () => {
    const server = new FakeServer();
    const wall = { t: 0 };
    const { client, store, diag } = device(server, wall);
    await client.load();
    await client.append('v1.UnitAdded', { unitId: 'u1', parentUnitId: null, kind: 'passage', label: 'Luke 1', order: 'a1' });
    await client.append('v1.UnitAdded', { unitId: 'u2', parentUnitId: null, kind: 'passage', label: 'Luke 2', order: 'a2' });
    await client.sync();
    await client.sync();
    await diag.settle();
    const syncs = store.records.filter((r) => r.kind === 'sync');
    expect(store.records.some((r) => r.kind === 'load' && r.orgId === 'org1' && r.streamId === 'p1')).toBe(true);
    expect(syncs).toHaveLength(1);
    expect(syncs[0]).toMatchObject({ t: { outcome: 'ok' }, n: { pushed: 2, pending: 0 } });
    expect(syncs[0]!.n.pages).toBeGreaterThan(0);
  });

  it('records a spell offline once an hour, and how long it lasted when it ends', async () => {
    // Why: a phone polling a dead radio for a month must not fill its buffer with identical records.
    const server = new FakeServer();
    const wall = { t: 0 };
    const { client, store, diag } = device(server, wall);
    await client.load();
    server.offline = true;
    for (let i = 0; i < 10; i++) { wall.t += 5 * 60_000; await client.sync(); }
    await diag.settle();
    expect(store.records.filter((r) => r.t.outcome === 'offline')).toHaveLength(1);
    wall.t += 60 * 60_000;
    await client.sync();
    server.offline = false;
    wall.t += 60_000;
    await client.sync();
    await diag.settle();
    const syncs = store.records.filter((r) => r.kind === 'sync');
    expect(syncs.map((r) => r.t.outcome)).toEqual(['offline', 'offline', 'ok']);
    expect(syncs[2]!.n.offlineMs).toBeGreaterThan(60 * 60_000);
  });
});
