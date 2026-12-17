/**
 * Hybrid logical clock encoded as a lexically sortable string:
 *   <wall ms, 15 digits>:<counter, 6 digits>:<nodeId>
 *
 * Comparing two HLC strings with `<` orders events causally when they are
 * related and by wall time otherwise. The node id breaks the final tie so two
 * devices never produce an equal clock.
 */
export type Hlc = string;

const WALL_WIDTH = 15;
const COUNTER_WIDTH = 6;

export function encodeHlc(wallMs: number, counter: number, nodeId: string): Hlc {
  return `${String(wallMs).padStart(WALL_WIDTH, '0')}:${String(counter).padStart(COUNTER_WIDTH, '0')}:${nodeId}`;
}

/**
 * Is this a clock `encodeHlc` could have made? `decodeHlc` throws on too few
 * parts and reads `x1:y:z` as NaN, so a clock from outside this phone is
 * checked before it reaches `HlcClock`. The twin is `events_hlc_format` in SQL.
 */
export function isHlc(hlc: unknown): hlc is Hlc {
  return typeof hlc === 'string' && /^\d{15}:\d{6}:[^:]+$/.test(hlc);
}

/**
 * How far ahead of the server's clock an event may be stamped: the server's
 * `clock_ahead_tolerance_ms`, and the rule for a nearby phone's clock, which no
 * server has bounded.
 */
export const CLOCK_AHEAD_TOLERANCE_MS = 300000;

/**
 * May this phone take on a clock from a nearby phone (`HlcClock.receive`)? Field
 * phones often have wrong dates, and one bad clock taken on would spread to the
 * whole team. Only ahead matters, since a clock behind this one changes nothing
 * here. Written so that NaN, either way, says no.
 */
export function clockCloseEnough(hlc: unknown, nowMs: number): boolean {
  return isHlc(hlc) && decodeHlc(hlc).wallMs - nowMs <= CLOCK_AHEAD_TOLERANCE_MS;
}

export function decodeHlc(hlc: Hlc): { wallMs: number; counter: number; nodeId: string } {
  const [wall, counter, nodeId] = hlc.split(':');
  // split always gives a first part, and a clock without its counter has no node id either, so only
  // the last test can decide; the others say what a clock needs, for the reader.
  if (wall === undefined || counter === undefined || nodeId === undefined) {
    throw new Error(`Malformed HLC: ${hlc}`);
  }
  return { wallMs: Number(wall), counter: Number(counter), nodeId };
}

export class HlcClock {
  private wallMs = 0;
  private counter = 0;

  /**
   * @param seed the last clock this node emitted or received, persisted by
   * the caller across restarts. Without it a device whose wall clock went
   * backwards would emit clocks older than its own history.
   */
  constructor(
    private readonly nodeId: string,
    private readonly now: () => number = () => Date.now(),
    seed?: Hlc | null
  ) {
    if (seed) {
      const { wallMs, counter } = decodeHlc(seed);
      this.wallMs = wallMs;
      this.counter = counter;
      this.seeded = true;
    }
  }

  private seeded = false;

  /** Newest clock emitted or received, or null if nothing yet. */
  last(): Hlc | null {
    return this.seeded ? encodeHlc(this.wallMs, this.counter, this.nodeId) : null;
  }

  /** Produce a clock for a locally generated event. */
  next(): Hlc {
    const physical = this.now();
    if (physical > this.wallMs) {
      this.wallMs = physical;
      this.counter = 0;
    } else {
      this.counter += 1;
    }
    this.seeded = true;
    return encodeHlc(this.wallMs, this.counter, this.nodeId);
  }

  /** Advance past a clock received from another node. */
  receive(remote: Hlc): void {
    const { wallMs, counter } = decodeHlc(remote);
    const physical = this.now();
    const maxWall = Math.max(physical, wallMs, this.wallMs);
    if (maxWall === this.wallMs && maxWall === wallMs) {
      this.counter = Math.max(this.counter, counter) + 1;
    } else if (maxWall === this.wallMs) {
      this.counter += 1;
    } else if (maxWall === wallMs) {
      this.counter = counter + 1;
    } else {
      this.counter = 0;
    }
    this.wallMs = maxWall;
    this.seeded = true;
  }
}
