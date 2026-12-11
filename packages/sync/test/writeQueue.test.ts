import { WriteQueue } from '../src/writeQueue';

/** A write that waits until the test lets it finish. */
function gate(): { promise: Promise<void>; open: () => void; fail: (e: Error) => void } {
  let open!: () => void;
  let fail!: (e: Error) => void;
  const promise = new Promise<void>((resolve, reject) => {
    open = resolve;
    fail = reject;
  });
  return { promise, open, fail };
}

describe('WriteQueue: every store write, one at a time', () => {
  it('runs writes in the order they were queued, never two at once', async () => {
    const q = new WriteQueue();
    const log: string[] = [];
    let running = 0;
    let most = 0;
    const write = (name: string, ms: number) => () =>
      new Promise<string>((resolve) => {
        running += 1;
        most = Math.max(most, running);
        log.push(`start ${name}`);
        setTimeout(() => {
          log.push(`end ${name}`);
          running -= 1;
          resolve(name);
        }, ms);
      });

    const results = await Promise.all([q.run(write('a', 15)), q.run(write('b', 1)), q.run(write('c', 5))]);

    expect(results).toEqual(['a', 'b', 'c']);
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
    expect(most).toBe(1);
  });

  it('a failed write rejects its own caller and the next write still runs', async () => {
    // Why: if one failed commit stopped the chain, every later save of a
    // person's work would wait for ever.
    const q = new WriteQueue();
    const failed = q.run(async () => {
      throw new Error('disk full');
    });
    const next = q.run(async () => 'saved');

    await expect(failed).rejects.toThrow('disk full');
    await expect(next).resolves.toBe('saved');
  });

  it('a write that throws before it returns a promise does not stop the queue', async () => {
    const q = new WriteQueue();
    const failed = q.run((() => {
      throw new Error('bad statement');
    }) as () => Promise<void>);
    await expect(failed).rejects.toThrow('bad statement');
    await expect(q.run(async () => 2)).resolves.toBe(2);
    expect(q.size).toBe(0);
  });

  it('size counts queued and running writes, and returns to 0 after a failure', async () => {
    // Why: the app shows "Saving" while size is above zero.
    const q = new WriteQueue();
    const first = gate();
    const second = gate();
    expect(q.size).toBe(0);

    const a = q.run(() => first.promise);
    const b = q.run(() => second.promise);
    expect(q.size).toBe(2);

    first.fail(new Error('constraint'));
    await expect(a).rejects.toThrow('constraint');
    expect(q.size).toBe(1);

    second.open();
    await b;
    expect(q.size).toBe(0);
  });

  it('tells listeners each size, up and down, and stops after unsubscribe', async () => {
    const q = new WriteQueue();
    const seen: number[] = [];
    const off = q.onChange((n) => seen.push(n));

    const first = gate();
    const a = q.run(() => first.promise);
    const b = q.run(async () => {
      throw new Error('no');
    });
    const bFails = expect(b).rejects.toThrow('no');
    expect(seen).toEqual([1, 2]);

    first.open();
    await a;
    await bFails;
    expect(seen).toEqual([1, 2, 1, 0]);

    off();
    await q.run(async () => undefined);
    expect(seen).toEqual([1, 2, 1, 0]);
  });
});
