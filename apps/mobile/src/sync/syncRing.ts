/**
 * The header sync ring's motion, as a pure step function so it can be tested
 * without a clock. Three rules, from progress-indicator practice (NProgress's
 * trickle, iOS's latch-and-complete):
 *
 * - Forward only. What is shown never moves back: it latches the larger of the
 *   real fraction and a pseudo trickle that eases toward a cap and slows as it
 *   nears it, so a stalled upload still looks alive but never looks finished.
 * - Laps, lighter to heavier. A lap that has crept near its cap and still has
 *   work starts the next lap on top of it, drawn heavier. The finished lap stays
 *   as a full ring underneath, so the eye sees more weight, never a reset.
 * - Complete on leave. When the queue empties the ring runs out to full fast
 *   (whatever the lap), holds a moment, then fades back to the plain icon.
 *
 * It turns only while something moves (decisions.md 165, amended 2026-12-23).
 * What waits with nothing moving, offline above all, is the number's to say:
 * the ring sat almost full over it, for hours. When what moves stops with
 * more left, the ring fades from where it is and never runs out to full.
 */

export interface RingInput {
  /** What is in flight, passages and things done waiting to upload and files coming down. */
  pending: number;
  /** Highest `pending` since the ring last rested: the real denominator. */
  peak: number;
  /** A file goes up or comes down this moment. */
  moving: boolean;
  /** The server is out of reach: what stops now has not finished. */
  offline: boolean;
  /** What waits to upload: the number drawn on the icon. */
  toUpload: number;
}

export interface RingState {
  phase: 'idle' | 'busy' | 'finishing' | 'done' | 'leaving';
  /** 0..1 within the current lap. */
  shown: number;
  /** 0 for the first lap; each further lap is drawn heavier. */
  lap: number;
  /** Seconds in the current lap, in the done hold or in the fade of one that stopped. */
  t: number;
  /** The number as drawn: falls toward `toUpload`, and rises to it at once. */
  count: number;
}

export const IDLE: RingState = { phase: 'idle', shown: 0, lap: 0, t: 0, count: 0 };

/** Where a lap's trickle levels off; real progress may still carry it to 1. */
export const CAP = 0.92;
/** Trickle time constant for the first lap; later laps are slower, so they feel heavier. */
const TAU = 1.4;
/** A lap this close to its cap, and this old, hands over to the next one. */
const LAP_AT = 0.86;
const LAP_MIN_S = 2.5;
export const MAX_LAP = 2;
/** Finishing runs the rest of the ring in about this long, regardless of lap. */
const FINISH_S = 0.22;
const HOLD_S = 0.6;
/** The counter closes this share of the gap each second (plus at least one step). */
const COUNT_RATE = 10;

/** Whether the ring turns: something is in flight, and some of it moves. */
export const turning = (input: Pick<RingInput, 'pending' | 'moving' | 'offline'>): boolean => input.pending > 0 && input.moving && !input.offline;

export function stepRing(s: RingState, dtSeconds: number, input: RingInput): RingState {
  const dt = Math.max(0, Math.min(dtSeconds, 0.25));
  const count = approach(s.count, input.toUpload, dt);

  if (turning(input)) {
    if (s.phase === 'idle' || s.phase === 'done') return { phase: 'busy', shown: 0.04, lap: 0, t: 0, count };
    // Moving again before it faded, it goes on from where it stopped; new work arriving mid-finish keeps the lap.
    const was = s.phase === 'leaving' ? 0 : s.t;
    const real = s.lap === 0 && input.peak > 0 ? (input.peak - input.pending) / input.peak : 0;
    const tau = TAU * (1 + s.lap);
    const trickled = s.shown + (CAP - s.shown) * (1 - Math.exp(-dt / tau));
    const shown = Math.min(1, Math.max(s.shown, trickled, Math.min(real, 0.99)));
    const t = was + dt;
    if (shown >= LAP_AT && t >= LAP_MIN_S && s.lap < MAX_LAP) return { phase: 'busy', shown: 0.02, lap: s.lap + 1, t: 0, count };
    return { phase: 'busy', shown, lap: s.lap, t, count };
  }

  if (s.phase === 'done') {
    const t = s.t + dt;
    return t >= HOLD_S ? { ...IDLE, count } : { ...s, t, count };
  }
  // The last of it went: in one lap or many, or as work that carries no file, which goes up too fast to turn the ring.
  if (input.pending === 0 && !input.offline && (s.phase !== 'idle' || s.count > 0)) {
    const shown = Math.min(1, s.shown + dt / FINISH_S);
    return shown >= 1 ? { ...s, phase: 'done', shown: 1, t: 0, count } : { ...s, phase: 'finishing', shown, count };
  }
  if (s.phase === 'idle') return s.count === count ? s : { ...s, count };
  // It stopped with more left, or the connection went.
  const t = (s.phase === 'leaving' ? s.t : 0) + dt;
  return t >= HOLD_S ? { ...IDLE, count } : { ...s, phase: 'leaving', t, count };
}

function approach(from: number, to: number, dt: number): number {
  if (to >= from) return to;
  const step = Math.max(1, Math.ceil((from - to) * COUNT_RATE * dt));
  return Math.max(to, from - step);
}

/** Done, or stopped with more left, it fades out over the hold; everything else is fully drawn. */
export function ringOpacity(s: RingState): number {
  return s.phase === 'done' || s.phase === 'leaving' ? Math.max(0, 1 - s.t / HOLD_S) : s.phase === 'idle' ? 0 : 1;
}

/** Nothing to draw next: no ring, and the number is the one that waits. */
export const atRest = (s: RingState, input: RingInput): boolean => s.phase === 'idle' && s.count === input.toUpload && !turning(input);

// ---- the clock: when the ring is drawn, and when it looks again -----------------------
//
// Stepping the motion is cheap; drawing it is a React render. So the ring is
// drawn only when it looks different (about a point of arc, a new lap or
// count, a step of the fade), at most 20 times a second while busy, and the
// clock rests while nothing visible moves: a stalled upload hardly draws.

/** About a point of arc on the 40pt ring: less than this is not worth a draw. */
const SHOWN_STEP = 0.01;
/** A step of the done fade worth drawing. */
const FADE_STEP = 0.08;
/** While busy, at most one draw this often. */
const BUSY_DRAW_MS = 50;
/** How long the clock rests when it last saw nothing worth drawing. */
const QUIET_MS = 200;

export interface RingPace {
  /** Where the motion is. */
  ring: RingState;
  /** What is on screen. */
  drawn: RingState;
  /** Seconds since the last draw. */
  sinceDrawn: number;
  /** When to look again: 0 for the next frame, else after this many ms; -1 when there is nothing to show. */
  nextMs: number;
}

/** The clock, starting from what is on screen. */
export function startPace(drawn: RingState): RingPace {
  return { ring: drawn, drawn, sinceDrawn: 0, nextMs: 0 };
}

/** One look: step the motion, and say whether to draw it and when to look again. */
export function paceRing(p: RingPace, dtSeconds: number, input: RingInput): { pace: RingPace; draw: boolean } {
  const ring = stepRing(p.ring, dtSeconds, input);
  const since = p.sinceDrawn + dtSeconds;
  const d = p.drawn;
  const fast = ring.phase === 'finishing' || ring.phase === 'done' || ring.phase === 'leaving';
  const changed = ring.phase !== d.phase || ring.lap !== d.lap || ring.count !== d.count;
  const moved = Math.abs(ring.shown - d.shown) >= SHOWN_STEP || Math.abs(ringOpacity(ring) - ringOpacity(d)) >= FADE_STEP;
  const draw = changed || (moved && (fast || since * 1000 >= BUSY_DRAW_MS));
  const nextMs = atRest(ring, input) ? -1 : fast ? 0 : draw ? BUSY_DRAW_MS : QUIET_MS;
  return { pace: { ring, drawn: draw ? ring : d, sinceDrawn: draw ? 0 : since, nextMs }, draw };
}
