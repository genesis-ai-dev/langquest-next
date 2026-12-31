import type { BlobRef } from '@langquest-next/core';
import { DOWNLOAD_DEFAULTS, listPace, TransferBudget, TransferWorker, UPLOAD_DEFAULTS } from '../src/transferWorker';

/** Deterministic timers and clock so backoff and grace are testable. */
function harness() {
  let now = 0;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 1;
  const setTimer = (fn: () => void, ms: number) => {
    const id = nextId++;
    timers.push({ at: now + ms, fn, id });
    return id;
  };
  const clearTimer = (id: unknown) => {
    const i = timers.findIndex((t) => t.id === id);
    if (i >= 0) timers.splice(i, 1);
  };
  /** Advance time, firing due timers in order, and let promises settle. */
  const advance = async (ms: number) => {
    const target = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > target) break;
      now = next.at;
      timers.shift();
      next.fn();
      for (let i = 0; i < 20; i++) await Promise.resolve();
    }
    now = target;
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  return { now: () => now, setTimer, clearTimer, advance };
}

function ref(h: string): BlobRef {
  return { hash: h, format: 'wav', unitId: 'u1' };
}

describe('TransferWorker (PLAN.md section 14)', () => {
  it('derives work every pass and stops listing a hash once the server confirms it', async () => {
    // Why: no persisted queue. Confirmation, not the client, ends the work.
    const h = harness();
    let unconfirmed = ['a', 'b'];
    const sent: string[] = [];
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      work: () => unconfirmed.map(ref),
      transfer: async (r) => void sent.push(r.hash),
      isOnline: () => true,
      isPulling: () => false,
      ...h
    });
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(sent.sort()).toEqual(['a', 'b']);

    // Grace: a second pass right away does not re-send.
    w.nudge();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(sent.length).toBe(2);

    // Confirmation arrives for a; b's grace expires -> only b is re-sent.
    unconfirmed = ['b'];
    await h.advance(UPLOAD_DEFAULTS.graceMs);
    w.nudge();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(sent).toEqual(['a', 'b', 'b']);
    w.stop();
  });

  it('backs off per hash, never terminally; trigger clears waits but keeps counts', async () => {
    const h = harness();
    let fail = true;
    const attempts: string[] = [];
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      work: () => [ref('x')],
      transfer: async (r) => {
        attempts.push(r.hash);
        if (fail) throw new Error('boom');
      },
      isOnline: () => true,
      isPulling: () => false,
      ...h
    });
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(attempts.length).toBe(1);

    // Nudge inside the 30 s backoff: nothing.
    w.nudge();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(attempts.length).toBe(1);

    // Trigger clears the wait: retried now, second failure -> 60 s wait.
    w.trigger();
    await h.advance(1);
    expect(attempts.length).toBe(2);
    w.nudge();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(attempts.length).toBe(2);

    // Retries ride on the next signal or tick after the wait, not on a
    // per-hash timer. After the wait, a nudge retries (third failure -> 5 m).
    await h.advance(60_000);
    w.nudge();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(attempts.length).toBe(3);

    // The periodic tick picks it up once the 5 m wait has passed.
    fail = false;
    await h.advance(300_000 + UPLOAD_DEFAULTS.tickMs);
    expect(attempts.length).toBe(4);
    w.stop();
  });

  it('attempts nothing offline or while pulling, but reports pending honestly', async () => {
    // Why: the runaway-train incident. A pull in progress means local
    // confirmation state is stale; transferring would waste a metered link.
    const h = harness();
    let online = false;
    let pulling = false;
    const sent: string[] = [];
    const counts: number[] = [];
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      work: () => ['a', 'b', 'c'].map(ref),
      transfer: async (r) => void sent.push(r.hash),
      isOnline: () => online,
      isPulling: () => pulling,
      onChange: (n) => counts.push(n),
      ...h
    });
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(sent).toEqual([]);
    expect(counts[0]).toBe(3);
    expect(await w.pending()).toBe(3);

    online = true;
    pulling = true;
    w.trigger();
    await h.advance(1);
    expect(sent).toEqual([]);

    pulling = false;
    w.trigger();
    await h.advance(1);
    expect(sent.sort()).toEqual(['a', 'b', 'c']);
    w.stop();
  });

  it('a pass held back by a pull or a recording looks again soon, not at the next tick (REC-025)', async () => {
    const h = harness();
    let recording = true;
    const sent: string[] = [];
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      work: () => (sent.includes('a') ? [] : [ref('a')]),
      transfer: async (r) => void sent.push(r.hash),
      isOnline: () => true,
      isPulling: () => false,
      isDeferred: () => recording,
      ...h
    });
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(sent).toEqual([]);
    recording = false;
    await h.advance(2000);
    expect(sent).toEqual(['a']);
    w.stop();
  });

  it('a pull starting mid-batch stops the batch before the next file', async () => {
    const h = harness();
    let pulling = false;
    const sent: string[] = [];
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      concurrency: 1,
      work: () => ['a', 'b', 'c'].map(ref),
      transfer: async (r) => {
        sent.push(r.hash);
        if (r.hash === 'a') pulling = true;
      },
      isOnline: () => true,
      isPulling: () => pulling,
      ...h
    });
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(sent).toEqual(['a']);
    w.stop();
  });

  it('a signal during a pass schedules exactly one more pass', async () => {
    const h = harness();
    let passes = 0;
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      work: () => {
        passes += 1;
        return [];
      },
      transfer: async () => {},
      isOnline: () => true,
      isPulling: () => false,
      ...h
    });
    w.start();
    w.nudge();
    w.nudge();
    w.nudge();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    // work() is called at pass start, and at its end only when a file was tried: one empty pass = 1 call.
    expect(passes).toBe(1);
    w.stop();
  });

  it('works out the list again at the end of a pass only when it tried a file', async () => {
    // Why: every minute's tick worked its list out twice, with nothing to move, on every phone
    // (docs/fleet-simulation.md, What it found, 2026-12-15). After a file moved the count must be exact.
    const h = harness();
    let lists = 0;
    let left = ['a'];
    const counts: number[] = [];
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      work: () => { lists += 1; return left.map(ref); },
      transfer: async () => { left = []; },
      isOnline: () => true,
      isPulling: () => false,
      onChange: (n) => counts.push(n),
      ...h
    });
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(lists).toBe(2);
    expect(counts).toEqual([1, 0]);
    await h.advance(UPLOAD_DEFAULTS.tickMs);
    expect(lists).toBe(3);
    w.stop();
  });

  it('offline, the tick works out no list; a change and the way back online still do', async () => {
    // Why: offline a pass attempts nothing (rule 8) and counts what the last one counted. A phone with
    // no signal worked out both lists every minute for nothing (docs/fleet-simulation.md, 2026-12-15).
    const h = harness();
    let online = false;
    let lists = 0;
    let waiting = ['a'];
    const sent: string[] = [];
    const counts: number[] = [];
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      work: () => { lists += 1; return waiting.filter((x) => !sent.includes(x)).map(ref); },
      transfer: async (r) => void sent.push(r.hash),
      isOnline: () => online,
      isPulling: () => false,
      onChange: (n) => counts.push(n),
      ...h
    });
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect([lists, counts]).toEqual([1, [1]]);
    await h.advance(UPLOAD_DEFAULTS.tickMs * 10);
    expect(lists).toBe(1);
    // A recording made offline: its file's news asks for a pass, which counts it.
    waiting = ['a', 'b'];
    w.nudge();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect([lists, counts, sent]).toEqual([2, [1, 2], []]);
    online = true;
    w.trigger();
    await h.advance(1);
    expect(sent).toEqual(['a', 'b']);
    expect(counts.at(-1)).toBe(0);
    w.stop();
  });

  it('a nudge does not delay a pass already scheduled sooner', async () => {
    // Why: recording calls trigger (now); the sync that follows calls nudge.
    // That nudge used to replace the immediate pass with a fresh debounce.
    const h = harness();
    const sent: string[] = [];
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      debounceMs: 5_000,
      work: () => (sent.includes('a') ? [] : [ref('a')]),
      transfer: async (r) => void sent.push(r.hash),
      isOnline: () => true,
      isPulling: () => false,
      ...h
    });
    w.start();
    w.trigger();
    w.nudge();
    await h.advance(1);
    expect(sent).toEqual(['a']);
    w.stop();
  });

  it('a held pass is not postponed by a later longer debounce', async () => {
    // Why: a pull holds the pass and looks again on its own timer. Sync
    // ending calls nudge; that must not move the deadline later.
    const h = harness();
    let pulling = true;
    const sent: string[] = [];
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      debounceMs: 5_000,
      work: () => (sent.includes('a') ? [] : [ref('a')]),
      transfer: async (r) => void sent.push(r.hash),
      isOnline: () => true,
      isPulling: () => pulling,
      ...h
    });
    w.start();
    await h.advance(5_000);
    expect(sent).toEqual([]);
    await h.advance(1_000);
    pulling = false;
    w.nudge();
    await h.advance(4_000);
    expect(sent).toEqual(['a']);
    w.stop();
  });
});

describe('TransferWorker deferral and budget', () => {
  it('attempts nothing while deferred (recording) but still reports the honest pending count', async () => {
    // Why: background work must never compete with the microphone or a local save.
    const h = harness();
    let deferred = true;
    const sent: string[] = [];
    let pending = -1;
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      work: () => ['a', 'b'].map(ref),
      transfer: async (r) => void sent.push(r.hash),
      isOnline: () => true,
      isPulling: () => false,
      isDeferred: () => deferred,
      onChange: (n) => { pending = n; },
      ...h
    });
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(sent).toEqual([]);
    expect(pending).toBe(2);
    deferred = false;
    w.nudge();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(sent.sort()).toEqual(['a', 'b']);
  });

  it('a shared budget keeps bytes in flight bounded across workers, yet never starves an oversized file', async () => {
    // Why: several large files finishing together is the peak-memory risk on a weak phone.
    const budget = new TransferBudget(100);
    let peak = 0;
    let release: (() => void)[] = [];
    const transfer = () => new Promise<void>((resolve) => {
      peak = Math.max(peak, budget.bytesInFlight());
      release.push(resolve);
    });
    const opts = (names: string[], size: number) => ({
      ...DOWNLOAD_DEFAULTS,
      concurrency: 4,
      work: () => names.map(ref),
      transfer,
      isOnline: () => true,
      isPulling: () => false,
      budget,
      sizeOf: () => size
    });
    const h = harness();
    const a = new TransferWorker({ ...opts(['a', 'b', 'c'], 60), ...h });
    const b = new TransferWorker({ ...opts(['big'], 500), ...h });
    a.start();
    b.start();
    await h.advance(DOWNLOAD_DEFAULTS.debounceMs);
    // Only one 60-byte file fits at a time under a 100-byte budget.
    expect(release).toHaveLength(1);
    expect(peak).toBe(60);
    release.splice(0).forEach((r) => r());
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(release).toHaveLength(1);
    // Drain everything; the 500-byte file goes once nothing else is in flight.
    for (let i = 0; i < 6 && release.length; i++) {
      release.splice(0).forEach((r) => r());
      for (let j = 0; j < 20; j++) await Promise.resolve();
    }
    expect(peak).toBe(500);
    expect(budget.bytesInFlight()).toBe(0);
  });
});

describe('TransferWorker: what diagnostics may wait for', () => {
  it('a file counts as tried once it failed or went, and the longest wait is kept until it is done', async () => {
    // Why: diagnostics waited for every upload to finish, and uploads retry
    // forever, so one file that always failed stopped every delivery.
    const h = harness();
    let work = ['bad', 'good'];
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      work: () => work.map(ref),
      transfer: async (r) => { if (r.hash === 'bad') throw new Error('http 500'); },
      isOnline: () => true,
      isPulling: () => false,
      ...h
    });
    expect(await w.hasUntried()).toBe(true);
    expect(w.oldestWaitingMs()).toBeNull();
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(await w.hasUntried()).toBe(false);
    // First seen by the first pass, after the debounce.
    expect(w.waitingSince('bad')).toBe(UPLOAD_DEFAULTS.debounceMs);
    await h.advance(10 * 60_000);
    expect(w.oldestWaitingMs()).toBe(10 * 60_000);

    // A new file has not had its turn; once 'good' is confirmed it no longer waits.
    work = ['bad', 'new'];
    expect(await w.hasUntried()).toBe(true);
    w.nudge();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(await w.hasUntried()).toBe(false);
    expect(w.waitingSince('good')).toBeUndefined();
    w.stop();
  });
});

describe('TransferWorker: a pile of thousands (docs/blobs.md rule 13)', () => {
  /** A worker whose uploads take a second, with a pull that starts after each of them. */
  function pile(n: number, relistMs: number) {
    const h = harness();
    const s = { waiting: Array.from({ length: n }, (_, i) => `f${i}`), lists: 0, sent: [] as string[], pulling: false, online: true, published: [] as number[] };
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      work: () => { s.lists += 1; return s.waiting.map(ref); },
      transfer: async (r) => { s.sent.push(r.hash); s.pulling = true; },
      isOnline: () => s.online,
      isPulling: () => s.pulling,
      relistMs: () => relistMs,
      onChange: (left) => { s.published.push(left); },
      ...h
    });
    /** The pull ends, and the file it confirmed leaves the list. */
    const pulled = async () => {
      s.pulling = false;
      s.waiting = s.waiting.filter((x) => !s.sent.includes(x));
      await h.advance(2_000);
    };
    return { h, s, w, pulled };
  }

  it('goes on with its list after a pull stopped it, and lists again when the time is up', async () => {
    // Why: each file that went up brought a pull, and each pull had every file still waiting listed again.
    const { h, s, w, pulled } = pile(20, 10_000);
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(s.lists).toBe(1);
    for (let i = 0; i < 3; i += 1) await pulled();
    expect(s.sent).toEqual(['f0', 'f1', 'f2', 'f3']);
    expect(s.lists).toBe(1);
    expect(s.published.at(-1), 'the count goes down without a new list').toBe(16);
    for (let i = 0; i < 16; i += 1) await pulled();
    expect(new Set(s.sent).size).toBe(20);
    expect(s.sent).toHaveLength(20);
    expect(s.lists).toBeLessThan(8);
    w.stop();
  });

  it('lists at once for trigger() and relist(), and a nudge too soon is not lost', async () => {
    // Why: a passage a person just kept, or a part just recorded, must not wait for the time to be up.
    const { h, s, w } = pile(0, 60_000);
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    s.waiting = ['kept'];
    w.relist();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(s.sent).toEqual(['kept']);
    s.pulling = false;
    s.waiting = ['recorded'];
    w.trigger();
    await h.advance(0);
    expect(s.sent).toEqual(['kept', 'recorded']);
    s.pulling = false;
    s.waiting = ['later'];
    w.nudge();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(s.sent).toHaveLength(2);
    await h.advance(60_000);
    expect(s.sent).toEqual(['kept', 'recorded', 'later']);
    w.stop();
  });

  it('answers whether a file has not had its turn without a new list each time', async () => {
    const { h, s, w } = pile(3, 10_000);
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(await w.hasUntried()).toBe(true);
    expect(s.lists).toBe(1);
    w.stop();
  });

  it('leaves a small pile as it was: every pass lists', () => {
    expect(listPace(499)).toBe(0);
    expect(listPace(50_000)).toBe(10_000);
  });
});

describe('TransferWorker sending several files at once', () => {
  /** Files that take what `took` says, on a simulated clock; `most` is how many were on their way at once. */
  function pile(count: number, took: (n: number) => number | Error, o: Partial<ConstructorParameters<typeof TransferWorker>[0]> = {}) {
    const h = harness();
    const left = new Set(Array.from({ length: count }, (_, i) => `f${i}`));
    const seen = { now: 0, most: 0, widths: [] as number[], started: [] as string[] };
    const w = new TransferWorker({
      ...UPLOAD_DEFAULTS,
      work: () => [...left].map(ref),
      transfer: async (r) => {
        const n = seen.started.push(r.hash);
        seen.now += 1;
        seen.most = Math.max(seen.most, seen.now);
        seen.widths.push(seen.now);
        const ms = took(n);
        await new Promise<void>((resolve) => { h.setTimer(resolve, typeof ms === 'number' ? ms : 1000); });
        seen.now -= 1;
        if (typeof ms !== 'number') throw ms;
        left.delete(r.hash);
      },
      isOnline: () => true,
      isPulling: () => false,
      ...h,
      ...o
    });
    return { h, w, seen, left };
  }

  it('goes from one file to five at once while each goes quickly, and sends each once', async () => {
    // Why: most of a small file's time is waiting for the server's answer, so 50,000 one after another
    // took more than 10 hours on a good connection (LAN-58).
    const { h, w, seen, left } = pile(60, () => 800);
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs);
    expect(seen.now).toBe(1);
    await h.advance(20_000);
    expect(seen.most).toBe(5);
    expect(left.size).toBe(0);
    expect(new Set(seen.started).size).toBe(60);
    expect(seen.started).toHaveLength(60);
    w.stop();
  });

  it('sends one at a time on a connection where a file takes long, and goes back to one when it turns poor', async () => {
    // Why: several files only share a poor connection, and a drop loses all of them part-way.
    const poor = pile(6, () => 12_000);
    poor.w.start();
    await poor.h.advance(80_000);
    expect(poor.seen.most).toBe(1);
    expect(poor.left.size).toBe(0);
    poor.w.stop();

    const worse = pile(60, (n) => (n < 30 ? 800 : 12_000));
    worse.w.start();
    await worse.h.advance(300_000);
    expect(worse.seen.most).toBe(5);
    expect(worse.seen.widths.slice(-8).every((n) => n === 1)).toBe(true);
    worse.w.stop();
  });

  it('halves after a failure', async () => {
    const { h, w, seen } = pile(200, (n) => (n > 20 && n <= 25 ? new Error('lost') : 800));
    w.start();
    // The fourth and fifth start together from the twentieth on: five fail at the same moment.
    while (seen.started.length <= 25) await h.advance(100);
    expect(seen.now).toBe(1);
    w.stop();
  });

  it('with the connection gone, tries a few files of the pile and not all, and goes on soon after it is back', async () => {
    // Why: each file failed in milliseconds, so the whole pile was tried and then waited out its
    // backoff: uploads stood still for up to half an hour with the connection back (LAN-58).
    let gone = false;
    const { h, w, seen, left } = pile(400, () => (gone ? new Error('no route') : 800), {});
    w.start();
    await h.advance(10_000);
    gone = true;
    const before = seen.started.length;
    await h.advance(120_000);
    expect(seen.started.length - before).toBeLessThan(15);
    gone = false;
    const waiting = left.size;
    await h.advance(60_000 + 10_000);
    expect(waiting - left.size).toBeGreaterThan(30);
    w.stop();
  });

  it('Sync now, and the way back online, end the pause at once', async () => {
    let gone = true;
    const { h, w, seen, left } = pile(40, () => (gone ? new Error('no route') : 800));
    w.start();
    await h.advance(60_000);
    gone = false;
    const before = seen.started.length;
    w.trigger();
    await h.advance(1000);
    expect(seen.started.length).toBeGreaterThan(before);
    await h.advance(20_000);
    expect(left.size).toBe(0);
    w.stop();
  });

  it('files the server refuses do not hold up the others', async () => {
    class Refused extends Error { readonly refused = true; }
    const { h, w, left } = pile(60, (n) => (n <= 20 ? new Refused('403') : 800), { refused: (e) => e instanceof Refused });
    w.start();
    // Twenty refused one after another, then forty sent, five at once.
    await h.advance(UPLOAD_DEFAULTS.debounceMs + 20 * 1000 + 12_000);
    expect(left.size).toBe(20);
    w.stop();
  });

  it('goes on after a pull without waiting for the slowest file on its way', async () => {
    let pulling = false;
    const { h, w, seen } = pile(40, (n) => (n === 12 ? 60_000 : 800), { isPulling: () => pulling });
    w.start();
    while (seen.started.length < 14) await h.advance(100);
    pulling = true;
    await h.advance(3000);
    const held = seen.started.length;
    await h.advance(3000);
    expect(seen.started.length).toBe(held);
    pulling = false;
    w.nudge(0);
    await h.advance(1000);
    expect(seen.started.length).toBeGreaterThan(held);
    w.stop();
  });

  it('a list made while files are on their way does not send them again', async () => {
    const { h, w, seen } = pile(5, () => 3000);
    w.start();
    await h.advance(UPLOAD_DEFAULTS.debounceMs + 100);
    w.trigger();
    await h.advance(100);
    w.trigger();
    await h.advance(30_000);
    expect(seen.started.sort()).toEqual(['f0', 'f1', 'f2', 'f3', 'f4']);
    w.stop();
  });
});
