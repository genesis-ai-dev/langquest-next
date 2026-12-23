/**
 * A line that a person draws now (docs/stage-map.md), as a wire in LabVIEW: it finds its own way to the pointer; each
 * corner that the person sets stays; it can end on a stage, or on a line, and then it joins that line. `A` stops and
 * starts the automatic way, the space bar changes which way the line turns, Shift and a press take a corner back.
 *
 * The end of a line goes in where the person drops it, as in draw.io: on the outline of a stage it stays at that
 * point, and in the middle of a stage the usual place is taken. A line that a person placed keeps its corners.
 */
import { lineKey, type Editor } from './editor';
import { allExits, clearLine, refusal, type Exit, type Side, type Stage } from './model';
import { routeLines, type Edge } from './route';
import { alongSide, endOf, firstPoints, isFlat, joined, kept, nearestPart, placesOf, shapeOf, tidy, throughCorners, withoutLoops, type Corner, type Point } from './shape';

/** Where a line goes into a stage: the side, and how far along it (model.ts Exit). */
interface Entry { enter: Side; at?: number }
/** Where the line would end now. */
interface Target { stage: Stage; /** Why it cannot end there, or ''. */ why: string; /** It joins this line. */ line?: string }

const SIDES: readonly Side[] = ['left', 'top', 'right', 'bottom'];

export class Drawing {
  /** Without corners, the line goes round the stages by itself. */
  findsWay = true;
  target: Target | null = null;
  private corners: Corner[] = [];
  private flatFirst = true;
  private at: Point = [0, 0];
  /** Where it joins another line now. */
  private joint: Point | null = null;
  /** What is drawn, when it can stay like this: a line that a person shaped. */
  private made: Point[] | null = null;
  /** Where it goes in now, when the person chose the point. */
  private entry: Entry | undefined;
  /** The line before, when the person placed it: it keeps its corners. */
  private readonly was: { points: readonly Point[]; places: readonly number[] } | null;
  private readonly why: Map<string, string>;

  constructor(private readonly editor: Editor, private readonly stage: Stage, private readonly exit: Exit, /** The person holds the end of a line that is there. */ private readonly end: boolean) {
    const { map, view } = editor;
    const route = view.routes[this.key];
    this.was = end && route && exit.shape && !exit.shape.auto ? { points: route.points, places: placesOf(route.points) } : null;
    this.why = new Map(map.stages.map((s) => [s.id, refusal(map, stage, exit, s)]));
    for (const [id, card] of view.cards) card.classList.add(this.why.get(id) && id !== stage.id ? 'cannot' : 'can');
    editor.selected = null;
  }

  private get key(): string { return lineKey(this.stage, this.exit); }

  /** Brings the line to the pointer. `free`: the end goes exactly to the pointer, and to no usual place near it. */
  follow(at: Point, free = false): void {
    const { editor } = this;
    const { view } = editor;
    const last = this.corners[this.corners.length - 1]?.at;
    // The first way that the person moves from a corner is the way the line leaves it.
    if (last && Math.hypot(at[0] - last[0], at[1] - last[1]) < 16) this.flatFirst = Math.abs(at[0] - last[0]) >= Math.abs(at[1] - last[1]);
    this.at = at;
    const was = this.target?.stage;
    this.target = this.targetAt(at);
    const good = this.target && !this.target.why ? this.target : null;
    if (this.target?.why && this.target.stage !== was) editor.say(this.target.why);
    for (const [id, card] of view.cards) card.classList.toggle('aim', id === good?.stage.id);
    this.made = null;
    this.entry = good?.line ? this.entryOf(good.line) : good ? this.entryAt(good.stage, free) : undefined;
    let points = good?.line ? this.intoLine(good) : null;
    if (!points && (this.corners.length || !this.findsWay || this.was)) points = this.byHand(good);
    points ??= this.ownWay(good);
    const box = good && !good.line ? view.boxes[good.stage.id]! : null;
    view.ghost = {
      points: points && points.length > 1 ? points : [[at[0] - 1, at[1]], at], refused: !!this.target?.why, corners: this.corners.map((c) => c.at),
      ...(good?.line && this.made && this.joint ? { joint: this.joint } : {}),
      ...(box ? { ports: SIDES.map((side) => endOf(box, side)), plug: this.entry && endOf(box, this.entry.enter, this.entry.at) } : {})
    };
    view.classLine(this.key, 'off');
    view.paintOver();
  }
  private targetAt([x, y]: Point): Target | null {
    const { editor, stage } = this;
    const over = editor.view.stageAt(x, y, 14);
    if (over) return over === stage ? null : { stage: over, why: this.why.get(over.id) ?? '' };
    if (this.end) return null;
    const near = 9 / editor.view.camera.k;
    for (const { stage: from, exit } of allExits(editor.map)) {
      const line = lineKey(from, exit);
      const route = editor.view.routes[line];
      const to = editor.stage(exit.to);
      if (!route || !to || line === this.key || to === stage || nearestPart(route.points, x, y).distance > near) continue;
      return { stage: to, why: this.why.get(to.id) ?? '', line };
    }
    return null;
  }
  /** Where another line goes in, so that this one can join it. */
  private entryOf(line: string): Entry {
    const { editor } = this;
    const at = editor.lineOf(line)?.exit.at;
    return { enter: editor.view.routes[line]!.enter, ...(at === undefined ? {} : { at }) };
  }
  /** The point on the outline of a stage that a person points at, or none when they point at its middle. */
  private entryAt(stage: Stage, free: boolean): Entry | undefined {
    const { editor } = this;
    const { view } = editor;
    const { k } = view.camera;
    const b = view.boxes[stage.id]!;
    const [x, y] = this.at;
    const far: Record<Side, number> = { left: Math.abs(x - b.x), right: Math.abs(b.x + b.w - x), top: Math.abs(y - b.y), bottom: Math.abs(b.y + b.h - y) };
    const enter = [...SIDES].sort((p, q) => far[p] - far[q])[0]!;
    const flat = enter === 'left' || enter === 'right';
    if (far[enter] > Math.min((flat ? b.w : b.h) * 0.3, Math.max(16, 12 / k))) return undefined;
    const place = flat ? y : x;
    // Near the usual place of this side, or the end of another line, it goes there.
    const others = editor.linesOfShown().filter(({ key, exit }) => key !== this.key && exit.to === stage.id && view.routes[key]?.enter === enter).map(({ exit }) => exit.at);
    const away = (at: number | undefined) => { const p = endOf(b, enter, at); return Math.abs((flat ? p[1] : p[0]) - place); };
    const near = [undefined, ...others].sort((p, q) => away(p) - away(q))[0];
    if (!free && away(near) < Math.max(8, 9 / k)) return near === undefined ? { enter } : { enter, at: near };
    return { enter, at: alongSide(b, enter, place) ?? (place < (flat ? b.y + b.h / 2 : b.x + b.w / 2) ? 0 : 1) };
  }

  // ---- three ways to draw it ----

  private get leave(): 'left' | 'right' {
    const box = this.editor.view.boxes[this.stage.id]!;
    return this.exit.leave ?? ((this.corners[0]?.at ?? this.at)[0] < box.x ? 'left' : 'right');
  }
  private get start() { return { from: this.editor.view.boxes[this.stage.id]!, exit: this.exit.id, leave: this.leave }; }

  /** The way that the line finds by itself, round the stages. */
  private ownWay(good: Target | null): Point[] | null {
    const { view } = this.editor;
    const { leave } = this.exit;
    const pulled: Edge = { key: '~', from: this.stage.id, exit: this.exit.id, ...(leave ? { leave } : {}), ...(good && !good.line ? { to: good.stage.id, ...this.entry } : { to: null, loose: this.at }) };
    return routeLines(view.boxes, [...view.edges().filter((e) => e.key !== this.key), pulled], view.tops)['~']?.points ?? null;
  }
  /** With the corners that the person set, or those that the line had. */
  private byHand(good: Target | null): Point[] {
    const { boxes } = this.editor.view;
    if (good) {
      const ends = { ...this.start, to: boxes[good.stage.id]!, enter: 'left' as const, ...this.entry };
      this.made = this.was ? kept(ends, this.was.places).points : joined(ends, this.corners, this.flatFirst);
      return this.made;
    }
    const [start, out] = firstPoints(this.start.from, this.exit.id, this.leave);
    if (!this.was || this.was.points.length < 3) return tidy([start, out, ...throughCorners(out, [...this.corners, { at: this.at, flatFirst: this.flatFirst }])]);
    const line = this.was.points.slice(0, -2);
    const [before, turn] = this.was.points.slice(-3) as [Point, Point];
    return withoutLoops([...line, isFlat(before, turn) ? [this.at[0], turn[1]] : [turn[0], this.at[1]], this.at]);
  }
  /** To a point on another line, and from there along that line. */
  private intoLine(good: Target): Point[] | null {
    const { view } = this.editor;
    const other = view.routes[good.line!]!;
    const { part } = nearestPart(other.points, this.at[0], this.at[1]);
    const [a, b] = [other.points[part - 1]!, other.points[part]!];
    const on: Point = Math.abs(a[1] - b[1]) < 1 ? [this.at[0], a[1]] : [a[0], this.at[1]];
    this.joint = on;
    const [start, out] = firstPoints(this.start.from, this.exit.id, this.leave);
    const mine = this.corners.length || !this.findsWay ? [start, out, ...throughCorners(out, [...this.corners, { at: on, flatFirst: this.flatFirst }])] : this.ownWay(good);
    if (!mine) return null;
    const line = withoutLoops([...mine, on, ...other.points.slice(part)]);
    this.made = kept({ ...this.start, to: view.boxes[good.stage.id]!, enter: other.enter, ...this.entry }, placesOf(line)).points;
    return this.made;
  }

  // ---- corners ----

  setCorner(at: Point): void {
    this.corners.push({ at, flatFirst: this.flatFirst });
    this.follow(at);
  }
  dropCorner(): void { this.corners.pop(); }
  isAtCorner([x, y]: Point): boolean {
    const last = this.corners[this.corners.length - 1]?.at;
    return !!last && Math.hypot(last[0] - x, last[1] - y) * this.editor.view.camera.k < 6;
  }
  turn(): void { this.flatFirst = !this.flatFirst; }

  // ---- the end ----

  /** Ends the line: on a stage, or with a list of what can come at its end. */
  finish(ev: { clientX: number; clientY: number }): void {
    const { editor, stage, exit, target, made, entry } = this;
    const { view } = editor;
    view.ghost = null;
    if (target && !target.why) {
      const to = target.stage;
      const what = exit.to === to.id ? `Moved the line "${exit.label}"` : `Connected "${stage.name}" to "${to.name}"`;
      const shape = made && shapeOf(made, this.leave, entry?.enter ?? 'left', (y) => view.areaAt(y));
      // With all joined lines selected, their ends go to the same place.
      const joins = this.end && editor.wholeWire && exit.to === to.id ? editor.linesOfShown().filter(({ key }) => view.routes[key]?.net === view.routes[this.key]?.net) : [];
      const { leave } = exit;
      editor.commit(joins.length > 1 ? `Moved the ends of ${joins.length} lines` : what, () => {
        clearLine(exit);
        exit.to = to.id;
        if (leave && this.end) exit.leave = leave;
        if (shape) exit.shape = shape;
        for (const line of [exit, ...joins.map((j) => j.exit)]) {
          if (line.shape?.auto) delete line.shape;
          delete line.at;
          if (entry || line.shape) line.enter = entry?.enter ?? 'left'; else delete line.enter;
          if (entry?.at !== undefined) line.at = entry.at;
        }
      });
      if (this.end) editor.selectLine(this.key, this.at);
      return;
    }
    view.draw();
    if (target) editor.say(target.why);
    else if (this.end) editor.say('Drop the end on a stage. To remove the line, press Delete.');
    else editor.menus.fromExit(ev.clientX, ev.clientY, stage, exit, this.at);
  }
}
