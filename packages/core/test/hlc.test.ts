import fc from 'fast-check';
import { CLOCK_AHEAD_TOLERANCE_MS, HlcClock, clockCloseEnough, decodeHlc, encodeHlc, isHlc, type Hlc } from '../src/hlc';

/** A clock's wall and counter, which order it; the node id only breaks a tie between two nodes. */
const at = (hlc: Hlc) => { const { wallMs, counter } = decodeHlc(hlc); return [wallMs, counter] as const; };
const after = (a: Hlc, b: Hlc) => { const [aw, ac] = at(a); const [bw, bc] = at(b); return aw > bw || (aw === bw && ac > bc); };

describe('HlcClock.receive (causal order across phones)', () => {
  // Why: every event a phone stamps after hearing another phone's event must sort after it, or
  // last-writer-wins drops the later decision. The sync client's tests reach this through
  // nearby receipts; these hold it in core, where the clock lives (docs/testing.md, mutation).
  const step = fc.oneof(
    fc.record({ kind: fc.constant('next' as const), physical: fc.integer({ min: 0, max: 50 }) }),
    fc.record({
      kind: fc.constant('receive' as const), physical: fc.integer({ min: 0, max: 50 }),
      wall: fc.integer({ min: 0, max: 50 }), counter: fc.integer({ min: 0, max: 5 })
    })
  );

  it('each clock it holds is after every clock it emitted or received before', () => {
    fc.assert(fc.property(fc.array(step, { minLength: 1, maxLength: 30 }), (steps) => {
      let physical = 0;
      const clock = new HlcClock('dA', () => physical);
      const seen: Hlc[] = [];
      for (const s of steps) {
        physical = s.physical;
        let now: Hlc;
        if (s.kind === 'next') now = clock.next();
        else {
          const remote = encodeHlc(s.wall, s.counter, 'dB');
          clock.receive(remote);
          now = clock.last()!;
          seen.push(remote);
        }
        for (const earlier of seen) expect(after(now, earlier), `${now} after ${earlier}`).toBe(true);
        seen.push(now);
      }
    }));
  });

  it('takes the smallest counter that keeps it after both clocks', () => {
    // Hybrid logical clocks (Kulkarni et al.): the wall is the newest of the three; the counter
    // starts again at 0 on a wall neither clock had, and is one past the clocks on that wall.
    // Small ranges, so the walls often meet; the examples are the four cases, each for sure.
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 3 }), fc.integer({ min: 0, max: 3 }),
      fc.integer({ min: 1, max: 3 }), fc.integer({ min: 0, max: 3 }),
      fc.integer({ min: 0, max: 4 }),
      (localWall, localCounter, remoteWall, remoteCounter, physical) => {
        const clock = new HlcClock('dA', () => physical, encodeHlc(localWall, localCounter, 'dA'));
        clock.receive(encodeHlc(remoteWall, remoteCounter, 'dB'));
        const wall = Math.max(physical, localWall, remoteWall);
        const onWall = [[localWall, localCounter], [remoteWall, remoteCounter]].filter(([w]) => w === wall).map(([, c]) => c!);
        const counter = onWall.length ? Math.max(...onWall) + 1 : 0;
        expect(at(clock.last()!)).toEqual([wall, counter]);
      }
    ), { examples: [[2, 1, 2, 3, 0], [3, 1, 2, 3, 0], [2, 1, 3, 3, 0], [2, 1, 2, 3, 4]] });
  });

  it('a clock that has only received reports what it received, advanced', () => {
    const clock = new HlcClock('dA', () => 5);
    clock.receive(encodeHlc(9, 2, 'dB'));
    expect(clock.last()).toBe(encodeHlc(9, 3, 'dA'));
  });
});

describe('HlcClock persistence', () => {
  it('a seeded clock reports its seed before it emits anything', () => {
    // Why: the sync client persists last() and seeds the next session from it; a null here
    // would persist nothing and lose the history the seed carries.
    const seed = encodeHlc(2_000_000, 3, 'dA');
    expect(new HlcClock('dA', () => 500, seed).last()).toBe(seed);
  });

  it('reads the device clock when it is given none', () => {
    const before = Date.now();
    const [wall] = at(new HlcClock('dA').next());
    expect(wall).toBeGreaterThanOrEqual(before);
    expect(wall).toBeLessThanOrEqual(Date.now());
  });

  it('a clock seeded from its last value never goes backwards when wall time does', () => {
    // Why: field phones lose their clock (dead battery) or get corrected
    // from years ahead. A user's newer decision must still sort after their
    // older one, or LWW silently discards it.
    const last = encodeHlc(2_000_000, 3, 'dA');
    const clock = new HlcClock('dA', () => 500, last);
    const next = clock.next();
    expect(next > last).toBe(true);
    expect(clock.last()).toBe(next);
  });

  it('last() reports the newest clock emitted or received', () => {
    const clock = new HlcClock('dA', () => 10);
    expect(clock.last()).toBeNull();
    const a = clock.next();
    expect(clock.last()).toBe(a);
    clock.receive(encodeHlc(999, 0, 'dB'));
    expect(clock.last()! > a).toBe(true);
  });
});

describe('isHlc', () => {
  it('takes what encodeHlc makes, and nothing that would throw or read as NaN', () => {
    expect(isHlc(encodeHlc(1_700_000_000_000, 3, 'dA'))).toBe(true);
    expect(isHlc(encodeHlc(0, 0, 'a-b_c'))).toBe(true);
    for (const bad of ['123', 'x1:y:z', '', ':', '000000000000001:000000:', '000000000000001:000000:a:b', '1:000000:dA', '000000000000001:0:dA',
      ' 000000000000001:000000:dA', 'NaN:000000:dA', null, undefined, 7, {},
      // Not a string, though it reads as a good clock when made one.
      ['000000000000001:000000:dA'], { toString: () => '000000000000001:000000:dA' }]) {
      expect(isHlc(bad), String(bad)).toBe(false);
    }
  });
});

describe('decodeHlc', () => {
  it('reads what encodeHlc wrote, and throws on a clock with a part missing', () => {
    expect(decodeHlc(encodeHlc(1_700_000_000_000, 3, 'dA'))).toEqual({ wallMs: 1_700_000_000_000, counter: 3, nodeId: 'dA' });
    for (const bad of ['123', '000000000000001:000000', '']) expect(() => decodeHlc(bad), bad).toThrow(`Malformed HLC: ${bad}`);
  });
});

describe('clockCloseEnough', () => {
  const now = 1_700_000_000_000;

  it('takes a clock up to five minutes ahead, as the server does, and none past it', () => {
    expect(CLOCK_AHEAD_TOLERANCE_MS).toBe(300000);
    expect(clockCloseEnough(encodeHlc(now, 0, 'dA'), now)).toBe(true);
    expect(clockCloseEnough(encodeHlc(now + CLOCK_AHEAD_TOLERANCE_MS, 9, 'dA'), now)).toBe(true);
    expect(clockCloseEnough(encodeHlc(now + CLOCK_AHEAD_TOLERANCE_MS + 1, 0, 'dA'), now)).toBe(false);
  });

  it('takes a clock behind this one, however far, since taking it changes nothing here', () => {
    expect(clockCloseEnough(encodeHlc(1, 0, 'dA'), now)).toBe(true);
  });

  it('says no to a malformed clock, and to a NaN on either side', () => {
    // Why: `clockMeta` would persist a NaN, and every later stamp on that phone would carry it.
    for (const bad of ['123', 'x1:y:z', '', null, undefined, 7]) expect(clockCloseEnough(bad, now)).toBe(false);
    expect(clockCloseEnough(encodeHlc(now, 0, 'dA'), NaN)).toBe(false);
    expect(clockCloseEnough('NaN:000000:dA', now)).toBe(false);
  });
});
