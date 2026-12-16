// A study picture on the whole screen (study/pictureZoomModel.ts): pinch keeps
// what is under the fingers in place, a drag never shows past the picture's edge,
// and two taps zoom in on that spot or back out.
import { describe, expect, it } from 'vitest';
import { ZOOM_DOUBLE_TAP, ZOOM_MAX, ZOOM_NONE, doubleTapped, dragged, fitted, kept, pinched } from '../src/study/pictureZoomModel';

const frame = { w: 400, h: 800 };
// A 500 × 375 picture (FIA's small copy) fits the 400-wide frame at 400 × 300.
const fit = fitted(frame, { w: 500, h: 375 });

describe('a picture on the whole screen', () => {
  it('fits the frame with its shape kept, or takes the frame while its size is unknown', () => {
    expect(fit).toEqual({ w: 400, h: 300 });
    expect(fitted(frame, { w: 300, h: 1200 })).toEqual({ w: 200, h: 800 });
    expect(fitted(frame, null)).toEqual(frame);
  });

  it('never goes smaller than fitted, bigger than the most, or past its own edge', () => {
    expect(kept({ scale: 0.4, x: 50, y: 50 }, frame, fit)).toEqual(ZOOM_NONE);
    expect(kept({ scale: 99, x: 0, y: 0 }, frame, fit).scale).toBe(ZOOM_MAX);
    // At 2×, 800 wide: 200 may show past each side of the 400 frame; 600 tall fits the 800 frame, so no up or down.
    expect(kept({ scale: 2, x: 999, y: 999 }, frame, fit)).toEqual({ scale: 2, x: 200, y: 0 });
  });

  it('keeps the spot under the fingers in place as they spread', () => {
    const mid = { x: 100, y: 50 };
    const z = pinched({ zoom: ZOOM_NONE, mid, spread: 100 }, mid, 200, frame, fit);
    expect(z.scale).toBe(2);
    // The spot 100 right of centre stays 100 right of centre: x = 100 - 2 × 100.
    expect(z.x).toBe(-100);
    // Up and down it cannot move: 600 tall still fits the 800 frame.
    expect(z.y).toBe(0);
  });

  it('pinched together, comes back to fitted', () => {
    const z = pinched({ zoom: { scale: 3, x: 100, y: 0 }, mid: { x: 0, y: 0 }, spread: 300 }, { x: 0, y: 0 }, 50, frame, fit);
    expect(z).toEqual(ZOOM_NONE);
  });

  it('drags only as far as the picture reaches', () => {
    expect(dragged(ZOOM_NONE, 80, 80, frame, fit)).toEqual(ZOOM_NONE);
    expect(dragged({ scale: 3, x: 0, y: 0 }, -1000, 1000, frame, fit)).toEqual({ scale: 3, x: -400, y: 50 });
  });

  it('zooms in on a double tap where it lands, and back out on the next', () => {
    const z = doubleTapped(ZOOM_NONE, { x: 40, y: 0 }, frame, fit);
    expect(z.scale).toBe(ZOOM_DOUBLE_TAP);
    expect(z.x).toBeCloseTo(40 - ZOOM_DOUBLE_TAP * 40);
    expect(doubleTapped(z, { x: 0, y: 0 }, frame, fit)).toEqual(ZOOM_NONE);
  });
});
