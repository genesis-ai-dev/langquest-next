// How a picture opened on the whole screen moves under the fingers (PictureZoom.tsx):
// two fingers pinch it nearer or farther, keeping what is under them in place; one
// finger drags it once it is bigger than the screen; two taps zoom in where they
// land, or back out. Pure, so the sums are tested without a phone.

/** The picture's place: `scale` times its fitted size, moved by `x`, `y` from the centre. */
export type Zoom = { scale: number; x: number; y: number };
export type Size = { w: number; h: number };
export type Point = { x: number; y: number };

export const ZOOM_NONE: Zoom = { scale: 1, x: 0, y: 0 };
export const ZOOM_MAX = 5;
/** Two taps on a picture at its fitted size zoom in this far. */
export const ZOOM_DOUBLE_TAP = 2.5;
/** Two taps this close together, in milliseconds and points, are one double tap. */
export const DOUBLE_TAP_MS = 300;
export const DOUBLE_TAP_SLOP = 24;

/** The size the whole picture takes in the frame: as big as fits, its shape kept. Unknown, the frame. */
export function fitted(frame: Size, picture: Size | null): Size {
  if (!picture || picture.w <= 0 || picture.h <= 0 || frame.w <= 0 || frame.h <= 0) return frame;
  const k = Math.min(frame.w / picture.w, frame.h / picture.h);
  return { w: picture.w * k, h: picture.h * k };
}

/** Kept in bounds: never smaller than fitted or bigger than ZOOM_MAX, and an edge never comes in past the frame's. */
export function kept(z: Zoom, frame: Size, fit: Size): Zoom {
  const scale = Math.min(ZOOM_MAX, Math.max(1, z.scale));
  const mx = Math.max(0, (fit.w * scale - frame.w) / 2);
  const my = Math.max(0, (fit.h * scale - frame.h) / 2);
  return { scale, x: clamp(z.x, mx), y: clamp(z.y, my) };
}

/**
 * Two fingers moved: `from` is the zoom and the fingers' middle and spread when
 * they came down, `mid` and `spread` where they are now. Points are from the
 * frame's centre. What was under the middle stays under it.
 */
export function pinched(from: { zoom: Zoom; mid: Point; spread: number }, mid: Point, spread: number, frame: Size, fit: Size): Zoom {
  const scale = Math.min(ZOOM_MAX, Math.max(1, from.zoom.scale * spread / Math.max(1, from.spread)));
  const cx = (from.mid.x - from.zoom.x) / from.zoom.scale;
  const cy = (from.mid.y - from.zoom.y) / from.zoom.scale;
  return kept({ scale, x: mid.x - scale * cx, y: mid.y - scale * cy }, frame, fit);
}

/** One finger moved by `dx`, `dy` since it came down on the picture at `from`. */
export function dragged(from: Zoom, dx: number, dy: number, frame: Size, fit: Size): Zoom {
  return kept({ scale: from.scale, x: from.x + dx, y: from.y + dy }, frame, fit);
}

/** Two taps at `at` (from the frame's centre): zoomed in, back to fitted; else in, on that spot. */
export function doubleTapped(z: Zoom, at: Point, frame: Size, fit: Size): Zoom {
  if (z.scale > 1.05) return ZOOM_NONE;
  const cx = (at.x - z.x) / z.scale;
  const cy = (at.y - z.y) / z.scale;
  return kept({ scale: ZOOM_DOUBLE_TAP, x: at.x - ZOOM_DOUBLE_TAP * cx, y: at.y - ZOOM_DOUBLE_TAP * cy }, frame, fit);
}

function clamp(v: number, m: number): number {
  return Math.min(m, Math.max(-m, v)) + 0; // + 0: never -0
}
