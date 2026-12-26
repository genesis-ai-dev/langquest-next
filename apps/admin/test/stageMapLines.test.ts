import { describe, expect, it, vi } from 'vitest';
import { arrange } from '../map/arrange';
import type { Exit, Stage } from '../map/model';
import { copyOf, enterAt, stageOf } from '../map/model';
import { lineScore, routeLines, type Edge, type Routes } from '../map/route';
import { alongSide, endOf, firstPoints, fitting, joined, junctions, kept, lineThrough, movePart, moveParts, pathOf, pointAt, selfCrossings, shapeOf, splitPart, stretched, tidy, together, touches, trunkOf, withoutLoops, withoutStep, type Box, type Point } from '../map/shape';
import { TODAY } from '../map/today';

// A map that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('../../../scripts/flow.json', () => import('../../../scripts/testFlow.json'));

/** The map as the page lays it out, without a browser: a stage is 216 wide, and each exit is one row of its box. */
function board(stages: Stage[] = copyOf(TODAY.stages)) {
  const tops: Record<string, number> = { videos: 0, issues: 890 };
  const height = (s: Stage) => 86 + s.exits.length * 26;
  const boxes = () => Object.fromEntries(stages.map((s): [string, Box] => {
    const y = s.y + 92 + tops[s.area]!;
    return [s.id, { x: s.x, y, w: 216, h: height(s), enterY: y + 36, rows: Object.fromEntries(s.exits.map((e, i) => [e.id, y + 90 + i * 26])) }];
  }));
  const edges = (): Edge[] => stages.flatMap((s) => s.exits.filter((e) => e.to).map((e) => ({
    key: `${s.id}/${e.id}`, from: s.id, exit: e.id, to: e.to, ...(e.shape ? { shape: e.shape } : {}), ...(e.enter ? { enter: e.enter } : {}), ...(e.at === undefined ? {} : { at: e.at }), ...(e.leave ? { leave: e.leave } : {})
  })));
  return { stages, tops, height, boxes, edges, route: (moving?: string) => routeLines(boxes(), edges(), tops, moving ? new Set([moving]) : undefined) };
}
function random(seed: number) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
const areaAt = (y: number) => (y < 890 ? { id: 'videos', top: 0 } : { id: 'issues', top: 890 });
const crossed = (routes: Routes) => Object.entries(routes).filter(([, r]) => selfCrossings(r.points) > 0).map(([k]) => k);

describe('lines that find their own way', () => {
  it('join every stage of today\'s map, round the stages, with no loop', () => {
    const b = board();
    const routes = b.route();
    const boxes = b.boxes();
    expect(Object.keys(routes).sort()).toEqual(b.edges().map((e) => e.key).sort());
    expect(crossed(routes)).toEqual([]);
    for (const e of b.edges()) for (const [id, box] of Object.entries(boxes)) if (id !== e.from && id !== e.to) expect(touches(routes[e.key]!.points, box, 0), `${e.key} over ${id}`).toBe(false);
    expect(lineScore(routes).together).toBeLessThan(80);
  });

  it('take the side a person chose', () => {
    const b = board();
    (stageOf({ ...TODAY, stages: b.stages }, 'who')!.exits[1] as Exit).enter = 'bottom';
    expect(b.route()['who/person']!.enter).toBe('bottom');
  });

  it('go into a stage at one place, all of them, until a person gives one line a place of its own', () => {
    const b = board();
    const oneSide = () => {
      const routes = b.route();
      const sides = new Map<string, Set<string>>();
      for (const e of b.edges()) sides.set(e.to!, (sides.get(e.to!) ?? new Set()).add(routes[e.key]!.enter));
      expect([...sides].filter(([, s]) => s.size > 1)).toEqual([]);
      expect(crossed(routes)).toEqual([]);
      return routes;
    };
    const first = oneSide();
    for (const s of b.stages) for (const e of s.exits) { const r = first[`${s.id}/${e.id}`]; if (r) e.shape = { ...shapeOf(r.points, r.leave, r.enter, areaAt), auto: true }; }
    // A person puts the end of one line on another side, as in draw.io: only that line goes there.
    const map = { ...TODAY, stages: b.stages };
    const into = b.edges().filter((e) => e.to === 'fix');
    expect(into.length).toBeGreaterThan(2);
    const [id, exit] = into[0]!.key.split('/') as [string, string];
    const line = stageOf(map, id)!.exits.find((e) => e.id === exit)!;
    Object.assign(line, { enter: 'bottom', at: 0.25 });
    delete line.shape;
    const own = b.route();
    const box = b.boxes().fix!;
    expect(own[into[0]!.key]!.points.at(-1)).toEqual([box.x + 54, box.y + box.h]);
    for (const e of into.slice(1)) { own[e.key]!.points.forEach((p, i) => expect(Math.hypot(p[0] - first[e.key]!.points[i]![0], p[1] - first[e.key]!.points[i]![1]), e.key).toBeLessThan(12)); expect(own[e.key]!.net).not.toBe(own[into[0]!.key]!.net); }
    // Claude can move all of them to one place (steps.ts set_line with `all`).
    enterAt(map, 'fix', 'bottom');
    const after = oneSide();
    for (const e of into) expect(after[e.key]!.enter, e.key).toBe('bottom');
  });
});

describe('lines that a person moves', () => {
  // Why: in the trial of the map, 45 random moves left 35 loops in 6 lines, and pulling at a loop made more of them.
  it('never get a loop, whatever is moved: a placed line keeps its place, and the others stay off every stage', () => {
    const next = random(11);
    const b = board();
    let routes = b.route();
    let moved = 0;
    for (let turn = 0; turn < 80; turn += 1) {
      const edges = b.edges();
      const edge = edges[Math.floor(next() * edges.length)]!;
      const r = routes[edge.key]!;
      const boxes = b.boxes();
      if (turn % 4 === 3) {
        const s = b.stages[Math.floor(next() * b.stages.length)]!;
        s.x += Math.round((next() - 0.5) * 400);
        s.y = Math.max(0, s.y + Math.round((next() - 0.5) * 300));
      } else {
        const part = 1 + Math.floor(next() * (r.points.length - 1));
        const [p, q] = [r.points[part - 1]!, r.points[part]!];
        const at = p[1] === q[1] ? p[1] : p[0];
        const line = movePart({ from: boxes[edge.from]!, to: boxes[edge.to!]!, exit: edge.exit, leave: r.leave, enter: r.enter }, r.points, part, at + (next() - 0.5) * 500);
        moved += 1;
        const exit = b.stages.find((s) => s.id === edge.from)!.exits.find((e) => e.id === edge.exit)!;
        exit.shape = shapeOf(line, r.leave, r.enter, areaAt);
      }
      // As on the page (view.ts holdLines): a line keeps the way it found. Now and then all of them find a new one.
      for (const s of b.stages) {
        for (const e of s.exits) {
          const found = routes[`${s.id}/${e.id}`];
          if (turn % 16 === 15 && e.shape?.auto) delete e.shape;
          else if (!e.shape && found) e.shape = { ...shapeOf(found.points, found.leave, found.enter, areaAt), auto: true };
        }
      }
      routes = b.route();
      expect(crossed(routes)).toEqual([]);
      const now = b.boxes();
      for (const e of b.edges()) {
        if (e.shape && !e.shape.auto) expect(routes[e.key]!.held, e.key).toBe(true);
        else if (routes[e.key]!.held) for (const [id, box] of Object.entries(now)) if (id !== e.from && id !== e.to) expect(touches(routes[e.key]!.points, box, 0), `${e.key} over ${id}`).toBe(false);
      }
    }
    expect(moved).toBeGreaterThan(40);
    expect(Object.values(routes).filter((r) => r.held).length).toBeGreaterThan(5);
  // 6 s alone. On a GitHub machine, beside all other tests with coverage on: 33 to 50 s, and 82 s on a slow one (2026-12-26).
  }, 180_000);

  const from: Box = { x: 0, y: 0, w: 200, h: 100, enterY: 36, rows: { out: 80 } };
  const to: Box = { x: 500, y: 200, w: 200, h: 100, enterY: 236, rows: {} };
  const ends = { from, to, exit: 'out', leave: 'right', enter: 'left' } as const;

  it('keep the place a person gave a part, and the parts beside it follow', () => {
    const line = fitting(ends, [350], [from, to])!;
    expect(line).toEqual([[200, 80], [350, 80], [350, 236], [500, 236]]);
    expect(movePart(ends, line, 2, 420)).toEqual([[200, 80], [420, 80], [420, 236], [500, 236]]);
  });

  it('make a step when a person moves the part beside a stage', () => {
    const line = movePart(ends, fitting(ends, [350], [from, to])!, 1, 20);
    expect(line).toEqual([[200, 80], [216, 80], [216, 20], [350, 20], [350, 236], [500, 236]]);
  });

  // Why: Caleb Koster could not drag lines "to where they need to go" (2026-12-23): the map refused a place near a stage.
  it('go exactly where a person puts a part, whatever is there', () => {
    const line: Point[] = [[200, 80], [350, 80], [350, 236], [500, 236]];
    const has = (points: Point[], flat: boolean, at: number) => points.some((q, i) => i > 0 && (flat ? points[i - 1]![1] === at && q[1] === at : points[i - 1]![0] === at && q[0] === at));
    for (let at = -300; at <= 900; at += 7) {
      const upright = movePart(ends, line, 2, at);
      expect(has(upright, false, at), `upright at ${at}: ${JSON.stringify(upright)}`).toBe(true);
      const flat = movePart(ends, line, 1, at);
      expect(has(flat, true, at), `flat at ${at}: ${JSON.stringify(flat)}`).toBe(true);
      for (const points of [upright, flat]) {
        expect(selfCrossings(points)).toBe(0);
        expect([points[0], points.at(-1)]).toEqual([[200, 80], [500, 236]]);
      }
    }
  });

  it('move both parts at a corner, and break a part in two', () => {
    const line: Point[] = [[200, 80], [300, 80], [300, 160], [420, 160], [420, 236], [500, 236]];
    expect(moveParts({ ends, points: line, moves: new Map([[2, 320], [3, 120]]) })).toEqual([[200, 80], [320, 80], [320, 120], [420, 120], [420, 236], [500, 236]]);
    expect(splitPart(ends, line, 3, true, 130)).toEqual([[200, 80], [300, 80], [300, 130], [360, 130], [360, 160], [420, 160], [420, 236], [500, 236]]);
    expect(splitPart(ends, line, 3, false, 190)).toEqual([[200, 80], [300, 80], [300, 160], [360, 160], [360, 190], [420, 190], [420, 236], [500, 236]]);
    expect(splitPart(ends, line, 1, false, 40)).toEqual([[200, 80], [250, 80], [250, 40], [300, 40], [300, 160], [420, 160], [420, 236], [500, 236]]);
    const level = { ...ends, to: { ...to, y: 44, enterY: 80 } };
    expect(splitPart(level, [[200, 80], [500, 80]], 1, true, 20)).toEqual([[200, 80], [216, 80], [216, 20], [350, 20], [350, 80], [500, 80]]);
  });

  // Why: Caleb Koster could not drag one part of a line "across down across" onto the other (2026-12-24): it got four more corners.
  it('lose their step when a person brings two parts level, and get no other', () => {
    const line: Point[] = [[200, 80], [350, 80], [350, 236], [500, 236]];
    // The exit is higher than the other stage, so one step must stay: beside the stage of the part that moved.
    expect(movePart(ends, line, 1, 236)).toEqual([[200, 80], [216, 80], [216, 236], [500, 236]]);
    expect(movePart(ends, line, 3, 80)).toEqual([[200, 80], [484, 80], [484, 236], [500, 236]]);
    expect(withoutStep(ends, line, 1, 236)).toBeNull();
    // A stage beside the exit: the line goes straight, and its end moves along the side.
    const beside = { ...ends, to: { ...to, y: 0, enterY: 36 } };
    const low: Point[] = [[200, 80], [350, 80], [350, 36], [500, 36]];
    expect(withoutStep(beside, low, 1, 36)).toEqual({ ends: { ...beside, at: 0.8 }, points: [[200, 80], [500, 80]] });
    expect(withoutStep(beside, low, 1, 50)).toBeNull();
    expect(withoutStep({ ...beside, to: { ...to, y: 44, enterY: 80 }, at: 0.8 }, [[200, 80], [350, 80], [350, 124], [500, 124]], 1, 124)!.ends.at).toBeUndefined();
    // In a longer line, two parts become one.
    const long: Point[] = [[200, 80], [300, 80], [300, 160], [420, 160], [420, 236], [500, 236]];
    expect(withoutStep(ends, long, 1, 160)!.points).toEqual([[200, 80], [420, 80], [420, 236], [500, 236]]);
    expect(withoutStep(ends, long, 5, 160)!.points).toEqual([[200, 80], [300, 80], [300, 236], [500, 236]]);
    expect(movePart(ends, long, 3, 80)).toEqual([[200, 80], [420, 80], [420, 236], [500, 236]]);
    expect(movePart(ends, long, 3, 236)).toEqual([[200, 80], [300, 80], [300, 236], [500, 236]]);
    expect(movePart(ends, long, 2, 420)).toEqual([[200, 80], [420, 80], [420, 236], [500, 236]]);
    expect(movePart(ends, long, 4, 300)).toEqual([[200, 80], [300, 80], [300, 236], [500, 236]]);
  });

  it('go in at any point on the outline of a stage, and stay there when the stage moves', () => {
    expect(endOf(to, 'left', 0.75)).toEqual([500, 275]);
    expect(endOf(to, 'top', 0.25)).toEqual([550, 200]);
    // Not in a round corner.
    expect(endOf(to, 'bottom', 0)).toEqual([516, 300]);
    expect([alongSide(to, 'left', 275), alongSide(to, 'left', 320), alongSide(to, 'top', 550)]).toEqual([0.75, null, 0.25]);
    const places = [350, 20];
    for (const [dx, dy] of [[0, 0], [130, 90], [-60, 240], [-420, 60], [40, -400]] as const) {
      const box = { ...to, x: to.x + dx, y: to.y + dy, enterY: to.enterY + dy };
      for (const enter of ['left', 'right', 'top', 'bottom'] as const) {
        const { points } = kept({ ...ends, to: box, enter, at: 0.25 }, places);
        expect(points.at(-1), `${enter} ${dx} ${dy}`).toEqual(endOf(box, enter, 0.25));
        expect(selfCrossings(points), `${enter} ${dx} ${dy}`).toBe(0);
      }
    }
  });

  it('do not fit any more when a stage stands on them, so that the line finds its own way', () => {
    expect(fitting(ends, [350], [from, to, { x: 300, y: 100, w: 100, h: 60, enterY: 120, rows: {} }])).toBeNull();
    expect(fitting({ ...ends, to: { ...to, x: 300 } }, [350], [from, to])).toBeNull();
  });

  it('leave out the way round of a loop', () => {
    const loop: Point[] = [[0, 0], [100, 0], [100, 50], [40, 50], [40, -50], [200, -50]];
    expect(selfCrossings(loop)).toBe(1);
    expect(withoutLoops(loop)).toEqual([[0, 0], [40, 0], [40, -50], [200, -50]]);
    expect(tidy([[0, 0], [50, 0], [20, 0], [20, 30]])).toEqual([[0, 0], [20, 0], [20, 30]]);
    expect(lineThrough(ends, [350, 100])).toBeNull();
  });

  it('give a point along the line, for the dots', () => {
    const line: Point[] = [[0, 0], [100, 0], [100, 50]];
    expect(pointAt(line, 0)).toEqual([0, 0]);
    expect(pointAt(line, 120)).toEqual([100, 20]);
    expect(pointAt(line, 900)).toEqual([100, 50]);
  });
});

describe('lines as wires in LabVIEW', () => {
  const from: Box = { x: 0, y: 0, w: 200, h: 100, enterY: 36, rows: { out: 80 } };
  const to: Box = { x: 500, y: 200, w: 200, h: 100, enterY: 236, rows: {} };
  const ends = { from, to, exit: 'out', leave: 'right', enter: 'left' } as const;

  it('stay as they are when each of them keeps its shape', () => {
    const b = board();
    const first = b.route();
    for (const s of b.stages) for (const e of s.exits) { const r = first[`${s.id}/${e.id}`]; if (r) e.shape = { ...shapeOf(r.points, r.leave, r.enter, areaAt), auto: true }; }
    const again = b.route();
    for (const [key, r] of Object.entries(again)) {
      expect(r.held, key).toBe(true);
      r.points.forEach((p, i) => expect(Math.hypot(p[0] - first[key]!.points[i]![0], p[1] - first[key]!.points[i]![1]), key).toBeLessThan(1));
    }
    // One stage moves: only its own lines change, also those that it now lies on.
    const moved = b.stages.find((s) => s.id === 'answer')!;
    moved.y += 40;
    const after = b.route('answer');
    const joins = (key: string) => key.startsWith('answer/') || b.edges().find((e) => e.key === key)!.to === 'answer';
    for (const [key, r] of Object.entries(after)) if (!joins(key)) expect(r.points, key).toEqual(again[key]!.points);
    for (const [key, r] of Object.entries(after)) if (joins(key)) expect(r.points, key).not.toEqual(again[key]!.points);
  });

  it('take their end along with a stage, and the rest stays', () => {
    expect(stretched({ ...ends, to: { ...to, y: 260, enterY: 296 } }, [350], [from])).toEqual([[200, 80], [350, 80], [350, 296], [500, 296]]);
    // The stage goes over the turn: only that turn moves.
    expect(stretched({ ...ends, to: { ...to, x: 340 } }, [350], [from])).toEqual([[200, 80], [216, 80], [216, 236], [340, 236]]);
    // A straight line gets one step.
    const level = { ...to, enterY: 80, y: 44 };
    expect(stretched({ ...ends, to: level }, [], [from])).toEqual([[200, 80], [500, 80]]);
    expect(stretched({ ...ends, to: { ...level, y: 94, enterY: 130 } }, [], [from])).toEqual([[200, 80], [350, 80], [350, 130], [500, 130]]);
  });

  it('go through the corners that a person sets', () => {
    expect(firstPoints(from, 'out', 'right')).toEqual([[200, 80], [216, 80]]);
    const line = joined(ends, [{ at: [300, 400], flatFirst: true }], true);
    expect(line).toContainEqual([300, 400]);
    expect(line[0]).toEqual([200, 80]);
    expect(selfCrossings(line)).toBe(0);
  });

  it('show a dot where they join, and none where they cross', () => {
    const a: Point[] = [[0, 0], [100, 0], [100, 50], [200, 50]];
    expect(junctions([a, [[0, 50], [200, 50]]])).toEqual([[100, 50]]);
    expect(junctions([a])).toEqual([]);
    expect(together(a, [[50, 1], [90, 1]])).toBe(40);
  });
});

describe('lines that join, when a person moves the part they share', () => {
  const shared = (routes: Routes, key: string) => new Map(Object.entries(routes).filter(([, r]) => r.net === routes[key]!.net).map(([k, r]) => [k, r.points]));

  it('hold each part that lies on it or goes on from it, and no other', () => {
    const lines = new Map<string, Point[]>([
      ['a', [[0, 0], [100, 0], [100, 60], [200, 60]]],
      ['b', [[0, 90], [100, 90], [100, 60], [200, 60]]],
      ['c', [[0, 200], [100, 200], [100, 150], [200, 150]]],
      ['d', [[0, 30], [140, 30], [140, 60], [200, 60]]],
    ]);
    expect(trunkOf(lines, 'a', 2)).toEqual({ flat: false, at: 100, lo: 0, hi: 90, on: [{ key: 'a', parts: [2] }, { key: 'b', parts: [2] }] });
    // Held where it is alone, a line goes away from the others (Caleb Koster, 2026-12-23).
    expect(trunkOf(lines, 'a', 2, 30).on).toEqual([{ key: 'a', parts: [2] }]);
    expect(trunkOf(lines, 'a', 3, 120).on.map((o) => o.key)).toEqual(['a', 'b']);
    expect(trunkOf(lines, 'a', 3, 170).on.map((o) => o.key)).toEqual(['a', 'b', 'd']);
    expect(trunkOf(lines, 'c', 2).on).toEqual([{ key: 'c', parts: [2] }]);
    expect(trunkOf(lines, 'd', 3)).toMatchObject({ flat: true, at: 60, lo: 100, hi: 200, on: [{ key: 'a' }, { key: 'b' }, { key: 'd' }] });
  });

  it('go to one place, all of them, with no loop, on the whole map', () => {
    const b = board();
    const routes = b.route();
    const next = random(11);
    const boxes = b.boxes();
    let many = 0;
    for (const key of Object.keys(routes)) for (let part = 2; part < routes[key]!.points.length - 1; part += 1) {
      const trunk = trunkOf(shared(routes, key), key, part);
      if (trunk.on.length < 2) continue;
      many += 1;
      const place = Math.round(trunk.at + (next() - 0.5) * 120);
      const moved = trunk.on.map(({ key: k, parts }) => {
        const [id, exit] = k.split('/') as [string, string];
        const r = routes[k]!;
        return moveParts({ moves: new Map(parts.map((p) => [p, place])), points: r.points, ends: { from: boxes[id]!, to: boxes[b.edges().find((e) => e.key === k)!.to!]!, exit, leave: r.leave, enter: r.enter } });
      });
      for (const points of moved) expect(selfCrossings(points), key).toBe(0);
      const axis = trunk.flat ? 1 : 0;
      // Too near to the stage for a turn, all of them turn as near to it as they can.
      const room = boxes[b.edges().find((e) => e.key === key)!.to!]!.x - 16;
      const goes = (points: Point[], at: number) => points.some((q, i) => i > 0 && Math.abs(points[i - 1]![axis] - at) < 0.6 && Math.abs(q[axis] - at) < 0.6);
      expect([place, room].some((at) => moved.every((points) => goes(points, at))), `${key} to ${place}: ${JSON.stringify(moved)}`).toBe(true);
    }
    expect(many).toBeGreaterThan(5);
  });

  it('meet in a sharp corner, so that the dot is on the lines', () => {
    const turn: Point[] = [[0, 0], [100, 0], [100, 60], [200, 60]];
    expect(pathOf(turn, 9, [[100, 60]])).toBe('M0 0L91 0Q100 0 100 9L100 60Q100 60 100 60L200 60');
  });
});

describe('today\'s map', () => {
  it('goes from left to right: each line leaves at the right and goes in at the left, and the usual way is a row', () => {
    const b = board();
    for (const [key, r] of Object.entries(b.route())) expect([r.leave, r.enter], key).toEqual(['right', 'left']);
    const at = (id: string) => b.stages.find((s) => s.id === id)!;
    for (const row of [['film', 'right', 'tube', 'youtube'], ['look', 'change', 'testfilm', 'passed', 'vmerge'], ['who', 'fix', 'tests', 'may', 'merge', 'live', 'gone', 'closed']]) {
      expect(new Set(row.map((id) => at(id).y)).size, row.join(' ')).toBe(1);
      row.slice(1).forEach((id, i) => expect(at(id).x).toBeGreaterThan(at(row[i]!).x));
    }
    // Only a way back goes left: a retry, or work that a person sends back.
    const back = b.edges().filter((e) => at(e.from).area === at(e.to!).area && at(e.to!).x <= at(e.from).x).map((e) => e.key);
    expect(back.sort()).toEqual(['answer/ok', 'gone/no', 'passed/no', 'tests/no', 'vmerge/out', 'vperson/ok', 'yes/again', 'yes/ok']);
  });
});

describe('arrange', () => {
  it('puts no stage on another, and each after the one that sends work to it', () => {
    const b = board();
    for (const area of ['videos', 'issues']) {
      const mine = b.stages.filter((s) => s.area === area);
      const at = arrange(mine, Object.fromEntries(mine.map((s) => [s.id, b.height(s)])));
      for (const s of mine) for (const o of mine) {
        if (s.id < o.id && at[s.id]!.x === at[o.id]!.x) expect(Math.abs(at[s.id]!.y - at[o.id]!.y), `${s.id} ${o.id}`).toBeGreaterThanOrEqual(Math.min(b.height(s), b.height(o)) + 40);
      }
      expect(Math.min(...mine.map((s) => at[s.id]!.y))).toBe(0);
    }
    const videos = arrange(b.stages.filter((s) => s.area === 'videos'), {});
    expect(videos.right!.x).toBeGreaterThan(videos.film!.x);
    expect(videos.tube!.x).toBeGreaterThan(videos.right!.x);
  });
});
