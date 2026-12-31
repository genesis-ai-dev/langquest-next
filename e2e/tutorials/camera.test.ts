import { cameraPath, chapterShows, shotOf, titleShows, viewExpression, ZOOM_MOST, type Move } from './camera';

/** Where a tutorial video's camera looks (camera.ts, compose.ts). */

const page = { width: 1920, height: 1080 };
// A phone's screen beside the title, as compose.ts places it.
const phone = { x: 1174, y: 50, width: 452, height: 980 };

/** An ffmpeg expression run in JavaScript: its st/ld memory, clip, and `;` as the comma operator. */
function evaluate(expression: string, it: number): number {
  const memory: number[] = [];
  const st = (i: number, v: number) => (memory[i] = v);
  const ld = (i: number) => memory[i]!;
  const clip = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  return new Function('it', 'st', 'ld', 'clip', `return (${expression.replaceAll(';', ',')});`)(it, st, ld, clip) as number;
}

describe('the camera', () => {
  it('goes in on a small part as far as it goes, and keeps the phone in the middle of the shot', () => {
    const button = { x: 1190, y: 950, width: 420, height: 60 };
    const shot = shotOf(button, page, phone);
    expect(shot.width).toBeCloseTo(page.width / ZOOM_MOST);
    // The phone (narrower than the shot) stays in its middle; the shot stops a little past the bottom of its screen.
    expect(shot.x + shot.width / 2).toBeCloseTo(phone.x + phone.width / 2);
    const bottom = shot.y + (shot.width * page.height) / page.width;
    expect(bottom).toBeGreaterThan(phone.y + phone.height);
    expect(bottom).toBeLessThan(page.height);
    // A tall part is shown less close, whole; one that would take most of the screen's height into the shot, and
    // nothing lit, show the whole page (with the title, not an empty page beside the phone).
    const list = shotOf({ x: 1190, y: 200, width: 420, height: 450 }, page, phone);
    expect(list.width).toBeGreaterThan(shot.width);
    expect(list.width).toBeLessThan(page.width);
    expect(list.y).toBeLessThanOrEqual(200);
    expect(list.y + (list.width * page.height) / page.width).toBeGreaterThanOrEqual(650);
    expect(shotOf({ x: 1190, y: 200, width: 420, height: 600 }, page, phone)).toEqual({ x: 0, y: 0, width: page.width });
    expect(shotOf(null, page, phone)).toEqual({ x: 0, y: 0, width: page.width });
  });

  it('never films an empty screen: a tab under a short page is shown from further out, with the page', () => {
    const tab = { x: 1290, y: 960, width: 110, height: 66 };
    // The page's heading and card at the top, the tabs at the bottom, nothing between.
    const short: [number, number][] = [[60, 360], [960, 1026]];
    const close = shotOf(tab, page, phone);
    const shot = shotOf(tab, page, phone, short);
    // Here that is the whole page: a shot that would still cut a little off the top shows the screen whole.
    expect(shot).toEqual({ x: 0, y: 0, width: page.width });
    expect(close.y).toBeGreaterThan(360);
    // A tab under a full page is shown as close as ever.
    expect(shotOf(tab, page, phone, [[60, 1026]])).toEqual(close);
  });

  it('holds the title first, moves to each part as it is lit, and goes back out at the end', () => {
    const top = { x: 1190, y: 100, width: 420, height: 80 };
    const bottom = { x: 1190, y: 900, width: 420, height: 80 };
    const moves = cameraPath([{ t: 0.9, box: top }, { t: 6, box: bottom }, { t: 12, box: null }, { t: 16, box: bottom }], 22, page, phone);
    expect(moves.map((m) => m.at)).toEqual([1.2, 6 - 0.35, 12 - 0.35, 16 - 0.35, 22 - 1.6]);
    expect(moves.at(-1)!.to).toEqual({ x: 0, y: 0, width: page.width });
    // Moves never overlap, so each starts from where the last one left the camera.
    for (const [i, m] of moves.slice(1).entries()) expect(m.at).toBeGreaterThanOrEqual(moves[i]!.at + moves[i]!.for);
  });

  it('shows the title whenever it is out on the whole page, in the middle as at the start and the end', () => {
    const close = { x: 1100, y: 300, width: page.width / 2 };
    const whole = { x: 0, y: 0, width: page.width };
    const moves: Move[] = [
      { at: 1.2, for: 0.8, to: close }, { at: 6, for: 0.8, to: { ...close, y: 500 } }, { at: 12, for: 0.8, to: whole },
      { at: 15, for: 0.8, to: close }, { at: 20, for: 0.8, to: whole }
    ];
    expect(titleShows(moves, page)).toEqual([
      { from: 0, in: 0, to: 1.2 }, { from: 12, in: 0.8, to: 15 }, { from: 20, in: 0.8, to: null }
    ]);
    // A video the camera never moves in on keeps its title throughout.
    expect(titleShows([], page)).toEqual([{ from: 0, in: 0, to: null }]);
  });

  it("shows each part's title from where the part starts, in a video made in parts", () => {
    const shows = [{ from: 0, in: 0, to: 5 }, { from: 20, in: 0.8, to: 25 }, { from: 30, in: 0.8, to: null }];
    // No parts: the video's own title throughout.
    expect(chapterShows(shows, []).map((s) => s.title)).toEqual([0, 0, 0]);
    // The first part starts as the camera goes out; the second in the middle of a stretch, where the titles change over.
    expect(chapterShows(shows, [{ t: 19.9 }, { t: 40 }])).toEqual([
      { from: 0, in: 0, to: 5, title: 0 }, { from: 20, in: 0.8, to: 25, title: 1 },
      { from: 30, in: 0.8, to: 40, title: 1 }, { from: 40.5, in: 0.5, to: null, title: 2 }
    ]);
  });

  it('holds still for a part already in the shot, and leaves out a shot too short to see', () => {
    const card = { x: 1190, y: 400, width: 420, height: 80 };
    const below = { x: 1190, y: 500, width: 420, height: 60 };
    const far = { x: 1190, y: 950, width: 420, height: 60 };
    const moves = cameraPath([{ t: 2, box: card }, { t: 5, box: below }, { t: 8, box: null }, { t: 8.4, box: far }], 14, page, phone);
    expect(moves.map((m) => m.at)).toEqual([2 - 0.35, 8.4 - 0.35, 14 - 1.6]);
    // A video that lights nothing never moves.
    expect(cameraPath([{ t: 1, box: null }], 10, page, phone)).toEqual([]);
  });

  it('is the same path in ffmpeg: whole at first, eased halfway at a move\'s middle, there at its end', () => {
    const moves: Move[] = [{ at: 2, for: 0.8, to: { x: 1000, y: 500, width: 800 } }, { at: 5, for: 0.8, to: { x: 0, y: 0, width: 1920 } }];
    const side = (s: 'x' | 'y' | 'width', t: number) => Math.round(evaluate(viewExpression(moves, s, page), t) * 1000) / 1000;
    const at = (t: number) => ({ x: side('x', t), y: side('y', t), width: side('width', t) });
    expect(at(1)).toEqual({ x: 0, y: 0, width: 1920 });
    expect(at(2.4)).toEqual({ x: 500, y: 250, width: 1360 });
    expect(at(3)).toEqual({ x: 1000, y: 500, width: 800 });
    expect(at(9)).toEqual({ x: 0, y: 0, width: 1920 });
    // Quoted in the filter graph, it needs no ':' and no quote of its own.
    expect(viewExpression(moves, 'x', page)).not.toMatch(/[:'"]/);
  });
});
