/**
 * A line that a person draws now (docs/stage-map.md), as a wire in LabVIEW: it finds its own way to the pointer; each
 * corner that the person sets stays; it can end on a stage, or on a line, and then it joins that line. `A` stops and
 * starts the automatic way, the space bar changes which way the line turns, Shift and a press take a corner back.
 */
import { lineKey, type Editor } from './editor';
import { allExits, clearLine, enterAt, refusal, type Exit, type Side, type Stage } from './model';
import { routeLines } from './route';
import { fitting, firstPoints, joined, nearestPart, placesOf, shapeOf, tidy, throughCorners, withoutLoops, type Corner, type Point } from './shape';

/** Where the line would end now. */
interface Target { stage: Stage; /** Why it cannot end there, or ''. */ why: string; /** It joins this line. */ line?: string }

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
  private made: { points: Point[]; enter: Side } | null = null;
  private readonly why: Map<string, string>;

  constructor(private readonly editor: Editor, private readonly stage: Stage, private readonly exit: Exit, /** The person holds the end of a line that is there. */ private readonly end: boolean) {
    const { map, view } = editor;
    this.why = new Map(map.stages.map((s) => [s.id, refusal(map, stage, exit, s)]));
    for (const [id, card] of view.cards) card.classList.add(this.why.get(id) && id !== stage.id ? 'cannot' : 'can');
    editor.selected = null;
  }

  private get key(): string { return lineKey(this.stage, this.exit); }

  /** Brings the line to the pointer. */
  follow(at: Point): void {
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
    const enter = good && !good.line && this.end ? this.sideAt(good.stage) : undefined;
    let points = good?.line ? this.intoLine(good) : null;
    if (!points && (this.corners.length || !this.findsWay || enter)) points = this.byHand(good, enter);
    points ??= this.ownWay(good);
    view.ghost = { points: points && points.length > 1 ? points : [[at[0] - 1, at[1]], at], refused: !!this.target?.why, corners: this.corners.map((c) => c.at), ...(good?.line && this.made && this.joint ? { joint: this.joint } : {}) };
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
  /** The side of a stage that a person points at, or none when they point at its middle. */
  private sideAt(stage: Stage): Side | undefined {
    const b = this.editor.view.boxes[stage.id]!;
    const [x, y] = this.at;
    const sides: [Side, number][] = [['left', x - b.x], ['right', b.x + b.w - x], ['top', y - b.y], ['bottom', b.y + b.h - y]];
    const [side, far] = sides.sort((p, q) => p[1] - q[1])[0]!;
    return far < 34 ? side : undefined;
  }

  // ---- three ways to draw it ----

  private get leave(): 'left' | 'right' {
    const box = this.editor.view.boxes[this.stage.id]!;
    return this.exit.leave ?? ((this.corners[0]?.at ?? this.at)[0] < box.x ? 'left' : 'right');
  }
  private get ends() { return { from: this.editor.view.boxes[this.stage.id]!, exit: this.exit.id, leave: this.leave }; }

  /** The way that the line finds by itself, round the stages. */
  private ownWay(good: Target | null): Point[] | null {
    const { view } = this.editor;
    const { leave } = this.exit;
    const pulled = { key: '~', from: this.stage.id, exit: this.exit.id, ...(leave ? { leave } : {}), ...(good && !good.line ? { to: good.stage.id } : { to: null, loose: this.at }) };
    return routeLines(view.boxes, [...view.edges().filter((e) => e.key !== this.key), pulled], view.tops)['~']?.points ?? null;
  }
  /** The side at which the other lines go into a stage. */
  private sideInto(stage: Stage): Side | undefined {
    const { view } = this.editor;
    const other = view.edges().find((e) => e.to === stage.id && e.key !== this.key);
    return other && view.routes[other.key]?.enter;
  }
  /** Through the corners that the person set. */
  private byHand(good: Target | null, enter?: Side): Point[] | null {
    const { boxes } = this.editor.view;
    if (good) {
      this.made = joined({ ...this.ends, to: boxes[good.stage.id]! }, this.corners, this.flatFirst, Object.values(boxes), enter ?? this.sideInto(good.stage));
      return this.made?.points ?? null;
    }
    const [start, out] = firstPoints(this.ends.from, this.exit.id, this.leave);
    return tidy([start, out, ...throughCorners(out, [...this.corners, { at: this.at, flatFirst: this.flatFirst }])]);
  }
  /** To a point on another line, and from there along that line. */
  private intoLine(good: Target): Point[] | null {
    const { view } = this.editor;
    const other = view.routes[good.line!]!;
    const { part } = nearestPart(other.points, this.at[0], this.at[1]);
    const [a, b] = [other.points[part - 1]!, other.points[part]!];
    const on: Point = Math.abs(a[1] - b[1]) < 1 ? [this.at[0], a[1]] : [a[0], this.at[1]];
    this.joint = on;
    const [start, out] = firstPoints(this.ends.from, this.exit.id, this.leave);
    const mine = this.corners.length || !this.findsWay ? [start, out, ...throughCorners(out, [...this.corners, { at: on, flatFirst: this.flatFirst }])] : this.ownWay(good);
    if (!mine) return null;
    const line = withoutLoops([...mine, on, ...other.points.slice(part)]);
    const points = fitting({ ...this.ends, to: view.boxes[good.stage.id]!, enter: other.enter }, placesOf(line), Object.values(view.boxes));
    if (!points) return null;
    this.made = { points, enter: other.enter };
    return points;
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
    const { editor, stage, exit, target, made } = this;
    const { view } = editor;
    view.ghost = null;
    if (target && !target.why) {
      const to = target.stage;
      const what = exit.to === to.id ? `Moved the line "${exit.label}"` : `Connected "${stage.name}" to "${to.name}"`;
      const shape = made && shapeOf(made.points, this.leave, made.enter, (y) => view.areaAt(y));
      editor.commit(what, (map) => {
        clearLine(exit);
        exit.to = to.id;
        if (!shape) return;
        exit.shape = shape;
        enterAt(map, to.id, shape.enter);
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
