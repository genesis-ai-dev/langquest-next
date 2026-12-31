import { askUntilAnswered, directWifiMayRun, LOCAL_NET_ASK_MS, LOCAL_NET_LOOK_MS, localNetOf, type LocalNetAnswer } from '../src/nearby/localNetModel';

/**
 * An iPhone's Local Network question (docs/decisions/2026-12-08-share-nearby-is-one-switch.md as amended 2026-12-22):
 * what the phone keeps, when two iPhones may use Apple's direct Wi-Fi under the switch, and how long it looks for an answer.
 */

/** A phone whose looks answer in turn, each taking its whole time unless it hears something; the question is up until `upUntil`. */
function phone(answers: LocalNetAnswer[], upUntil = 0) {
  let now = 0;
  const looks: number[] = [];
  return {
    looks,
    at: () => now,
    deps: (first: boolean) => ({
      look: async (ms: number) => {
        looks.push(ms);
        const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
        now += answer === 'unknown' ? ms : 100;
        return answer;
      },
      questionUp: () => now < upUntil, now: () => now, first
    })
  };
}

describe("what an iPhone keeps of Local Network's answer", () => {
  it('is what the last look heard, and never asked is not the same as not known', () => {
    expect(localNetOf(undefined, false)).toBeNull();
    expect(localNetOf('unknown', false)).toBe('unknown');
    expect(localNetOf('granted', false)).toBe('granted');
    expect(localNetOf('denied', false)).toBe('denied');
    expect(localNetOf('something else', false)).toBeNull();
  });

  it('a direct Wi-Fi link that came up before says yes, but not over a refusal heard since', () => {
    expect(localNetOf(undefined, true)).toBe('granted');
    expect(localNetOf('unknown', true)).toBe('granted');
    expect(localNetOf('denied', true)).toBe('denied');
  });
});

describe('whether two iPhones may use direct Wi-Fi under the switch', () => {
  it('once asked, unless refused: not known no longer waits for a tap (2026-12-22)', () => {
    expect(directWifiMayRun('granted')).toBe(true);
    expect(directWifiMayRun('unknown')).toBe(true);
    expect(directWifiMayRun('denied')).toBe(false);
    // Never asked: a link would bring iOS's question up in the middle of a session.
    expect(directWifiMayRun(null)).toBe(false);
  });
});

describe('looking for the answer', () => {
  it.each(['granted', 'denied'] as const)('stops at the first %s', async (answer) => {
    const p = phone([answer]);
    expect(await askUntilAnswered(p.deps(true))).toBe(answer);
    expect(p.looks).toEqual([LOCAL_NET_LOOK_MS]);
  });

  it('goes on while the person reads the question', async () => {
    const p = phone(['unknown', 'unknown', 'granted'], 60_000);
    expect(await askUntilAnswered(p.deps(true))).toBe('granted');
    expect(p.looks).toHaveLength(3);
  });

  it('the first time, looks once more after the question went, since it may have been allowed as a look ended', async () => {
    const p = phone(['unknown', 'granted'], LOCAL_NET_LOOK_MS - 1);
    expect(await askUntilAnswered(p.deps(true))).toBe('granted');
    expect(p.looks).toHaveLength(2);
  });

  it('with Wi-Fi off it is not known after two looks, and after one from then on, so sharing starts soon', async () => {
    const first = phone(['unknown']);
    expect(await askUntilAnswered(first.deps(true))).toBe('unknown');
    expect(first.at()).toBe(2 * LOCAL_NET_LOOK_MS);
    const later = phone(['unknown']);
    expect(await askUntilAnswered(later.deps(false))).toBe('unknown');
    expect(later.at()).toBe(LOCAL_NET_LOOK_MS);
  });

  it('gives up on a question left up, within one look of its limit', async () => {
    const p = phone(['unknown'], Number.POSITIVE_INFINITY);
    expect(await askUntilAnswered(p.deps(true))).toBe('unknown');
    expect(p.at()).toBeGreaterThanOrEqual(LOCAL_NET_ASK_MS);
    expect(p.at()).toBeLessThanOrEqual(LOCAL_NET_ASK_MS + LOCAL_NET_LOOK_MS);
  });
});
