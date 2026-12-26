/**
 * The hand on the map (docs/stage-map.md): moving the map, stages, lines and their parts, with a mouse, a finger or
 * the keyboard. A drag changes `editor.map` as it goes, and becomes one change when it ends (editor.ts commit).
 *
 * Lines answer as wires do in LabVIEW. One press selects a part of a line, two the line, three every line that joins
 * it. A part moves across its own direction, with the mouse or the arrow keys. A line that a person draws finds its
 * way; each press on the map sets a corner, and the space bar changes the way it turns (drawing.ts).
 *
 * A drag on an empty place draws a box that selects stages (group.ts). Two fingers, the wheel, the space bar with a drag,
 * or the middle button of the mouse move the map; on a touch screen one finger does.
 *
 * What a person places stays there, as in draw.io: a part, a corner or half of a part goes where they drag it, also
 * under a stage, and an end goes in at any point on the outline of a stage. Near a straight way it goes straight; with
 * the Alt key it goes exactly to the pointer.
 */
import { isPhone } from './dom';
import { lineKey, type Editor, type Line } from './editor';
import type { HeldGroup } from './group';
import { allExits, clearLine, copyOf, forgetWays, freshId, hasLocked, newStage, placed, refusal, stageOf, takeOut, type Exit, type Stage, type StageMap } from './model';
import { Drawing } from './drawing';
import { alongSide, endOf, hasPart, isFlat, moveParts, nearestPart, shapeOf, splitPart, touches, withoutStep, type Ends, type Point } from './shape';
import { COLUMN } from './steps';
import { STAGE_WIDTH } from './view';

interface Base { startX: number; startY: number; moved?: boolean; /** The map before the drag, to go back to. */ before: string }
interface Pan extends Base { kind: 'pan'; x: number; y: number }
interface Pinch extends Base { kind: 'pinch' }
/** A box that selects stages. `and`: those that were selected before, with the Shift key. */
interface DrawBox extends Base { kind: 'box'; from: Point; and: ReadonlySet<string> }
interface MoveGroup extends Base { kind: 'group'; stage: Stage; from: Point; by: Point; held?: HeldGroup }
interface MoveStage extends Base {
  kind: 'stage';
  stage: Stage;
  /** Where in the stage the pointer holds it. */
  dx: number;
  dy: number;
  /** A new stage, pulled from the bar. */
  fresh?: boolean;
  /** No line comes to it or leaves it, so it can go into one: `into` is that line. */
  loose?: boolean;
  into?: string | null;
}
interface NewStage extends Base { kind: 'new'; of: string }
interface PullLine extends Base { kind: 'pull'; stage: Stage; exit: Exit; /** The person holds the end of a line that is there already. */ end: boolean }
interface MoveStart extends Base { kind: 'start'; stage: Stage; exit: Exit; /** Why it cannot start where the pointer is, or ''. */ why: string }
/** A line as it was before a person moved a part of it. */
interface HeldLine { exit: Exit; points: Point[]; ends: Ends }
/** A part that a person moves: its place, and the parts of the lines that join it. They stay together. */
interface HeldPart { flat: boolean; at: number; on: { key: string; parts: number[] }[] }
/** One part, the two parts at a corner, or half of a part, that a person moves. */
interface MovePart extends Base { kind: 'part'; key: string; exit: Exit; part: number; at: Point; held: HeldPart[]; lines: Map<string, HeldLine>; /** Only this half of the part. */ half?: 'first' | 'second'; /** It is level with the part at the other stage now. */ level?: boolean }
/** An exit that a person moves up or down in its stage. `others`: the other exits, from the top, and their heights. */
interface MoveRow extends Base { kind: 'row'; stage: Stage; exit: Exit; top: number; others: { exit: Exit; h: number }[] }
type Drag = MoveRow | Pan | DrawBox | MoveGroup | Pinch | MoveStage | NewStage | PullLine | MoveStart | MovePart;

/** How far a mouse or a finger goes before a press is a drag. */
const SLIP = { mouse: 3, touch: 7 };

export class Hand {
  private drag: Drag | null = null;
  private readonly pointers = new Map<number, PointerEvent>();
  private last: PointerEvent | null = null;
  private frame = 0;
  private hoverTimer: ReturnType<typeof setTimeout> | undefined;
  /** The line that a person draws now: by a drag, or press by press. */
  private drawing: Drawing | null = null;
  /** The last press on a line, to know a second and a third one. */
  private pressed = { key: '', at: 0, times: 0 };
  /** The space bar is down: a drag moves the map. */
  private space = false;

  constructor(private readonly editor: Editor) {
    const page = editor.el('map');
    const stage = editor.el('stage');
    stage.addEventListener('pointerdown', (ev) => this.press(ev));
    page.addEventListener('pointermove', (ev) => this.move(ev));
    page.addEventListener('pointerup', (ev) => (ev.pointerType === 'touch' ? setTimeout(() => this.release(ev), 0) : this.release(ev)));
    page.addEventListener('pointercancel', (ev) => this.release(ev));
    page.addEventListener('keydown', (ev) => this.key(ev));
    page.addEventListener('keyup', (ev) => { if (ev.key === ' ') this.holdSpace(false); });
    addEventListener('blur', () => this.holdSpace(false));
    stage.addEventListener('contextmenu', (ev) => this.secondButton(ev));
    stage.addEventListener('wheel', (ev) => this.wheel(ev), { passive: false });
    editor.el('bar').addEventListener('pointerdown', (ev) => {
      const of = (ev.target as Element).closest<HTMLElement>('[data-add]')?.dataset.add;
      if (of && !ev.button) this.drag = { kind: 'new', of, startX: ev.clientX, startY: ev.clientY, before: '' };
    });
  }

  private holdSpace(down: boolean): void {
    this.space = down;
    this.editor.el('stage').classList.toggle('grab', down);
  }
  get dragging(): boolean { return !!this.drag?.moved || !!this.drawing; }

  // ---- press, move, release ----

  private press(ev: PointerEvent): void {
    const { editor } = this;
    const at = ev.target as HTMLElement | SVGElement;
    if (ev.button > 1 || at.closest('.bar, #ltool, #walk, #look, #toast, #replay, .run')) return;
    editor.menus.close();
    if (ev.button === 1) ev.preventDefault();
    else if (this.drawing) { this.pressWhileDrawing(ev, this.drawing); return; }
    editor.leaveField();
    editor.view.stopFlight();
    if (isPhone(editor.el('map').clientWidth)) editor.el('say').blur();
    this.pointers.set(ev.pointerId, ev);
    if (this.pointers.size === 2) {
      this.cancel();
      this.drag = { kind: 'pinch', startX: 0, startY: 0, before: '' };
      return;
    }
    if (this.pointers.size > 2) return;
    this.drag = this.dragFrom(ev, at);
  }

  /** What a press at this place moves. */
  private dragFrom(ev: PointerEvent, at: HTMLElement | SVGElement): Drag {
    const { editor } = this;
    const base = { startX: ev.clientX, startY: ev.clientY, before: JSON.stringify(editor.map) };
    const card = at.closest<HTMLElement>('.n');
    const pan: Pan = { ...base, kind: 'pan', x: editor.view.camera.x, y: editor.view.camera.y };
    if (ev.button === 1 || this.space) return pan;
    if (editor.free) {
      const port = card && at.closest('.port');
      const beside = port ? this.lineBeside(port, ev) : null;
      if (port && !beside) {
        const line = editor.lineOf(`${card.dataset.id}/${at.closest<HTMLElement>('li')!.dataset.e}`);
        if (line) return { ...base, kind: 'pull', stage: line.stage, exit: line.exit, end: false };
      }
      const held = editor.lineOf(editor.line);
      const { end, part: bar, half, turn } = at.closest<SVGElement>('.knob')?.dataset ?? {};
      if (end && held) return end === 'end' ? { ...base, kind: 'pull', stage: held.stage, exit: held.exit, end: true } : { ...base, kind: 'start', stage: held.stage, exit: held.exit, why: '' };
      const point = editor.view.toMap(ev);
      const key = bar || turn ? editor.line : beside ?? (card ? null : this.lineNear(ev));
      const line = editor.lineOf(key);
      const route = key ? editor.view.routes[key] : undefined;
      if (key && line && route) {
        if (key !== editor.line) editor.alone = false;
        const part = Number(bar ?? turn ?? nearestPart(route.points, point[0], point[1]).part);
        return { ...base, kind: 'part', key, exit: line.exit, part, at: point, ...this.hold(key, turn ? [part, part + 1] : [part], point), ...(half ? { half: half === '1' ? 'first' : 'second' } : {}) };
      }
      const stage = stageOf(editor.map, card?.dataset.id);
      if (stage && editor.group.has(stage.id)) return { ...base, kind: 'group', stage, from: point, by: [0, 0] };
      const row = at.closest<HTMLElement>('.n li');
      if (stage && row && stage.exits.length > 1 && (ev.pointerType !== 'touch' || editor.selected === stage.id)) return { ...base, ...this.heldRow(stage, card!, row) };
      // On a touch screen a stage moves only after it is selected, so that a finger can move the map from any place.
      if (stage && (ev.pointerType !== 'touch' || editor.selected === stage.id)) return this.holdStage(base, stage, editor.view.toMap(ev));
      if (!stage && ev.pointerType !== 'touch') return { ...base, kind: 'box', from: point, and: new Set(ev.shiftKey ? [...editor.group.ids, ...(editor.selected ? [editor.selected] : [])] : []) };
    }
    return pan;
  }
  private holdStage(base: Base, stage: Stage, [x, y]: Point): MoveStage {
    return { ...base, kind: 'stage', stage, dx: x - stage.x, dy: y - stage.y - this.editor.view.tops[stage.area]! };
  }

  private move(ev: PointerEvent): void {
    const { editor, drag } = this;
    const before = this.pointers.get(ev.pointerId);
    if (this.drawing && !drag) { this.last = ev; this.nextFrame(); return; }
    if (!before && drag?.kind !== 'new') { if (!this.pointers.size) this.hover(ev); return; }
    if (!drag) return;
    if (drag.kind === 'pinch') { if (before) this.pinch(ev, before); return; }
    if (before) this.pointers.set(ev.pointerId, ev);
    if (!drag.moved && Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY) < (ev.pointerType === 'touch' ? SLIP.touch : SLIP.mouse)) return;
    if (!drag.moved) this.begin(drag, ev);
    editor.el('ltool').hidden = true;
    if (drag.kind === 'pan') {
      editor.el('stage').classList.add('pan');
      editor.view.moveTo(drag.x + ev.clientX - drag.startX, drag.y + ev.clientY - drag.startY);
      return;
    }
    this.last = ev;
    this.nextFrame();
  }
  private nextFrame(): void {
    if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.follow(); });
  }
  /** The press becomes a drag. Every line keeps its shape from here on. */
  private begin(drag: Drag, ev: PointerEvent): void {
    const { editor } = this;
    editor.el('stage').setPointerCapture(ev.pointerId);
    drag.moved = true;
    if (drag.kind === 'pan' || drag.kind === 'pinch') return;
    if (drag.kind === 'box') { editor.view.hot = null; editor.select(null); return; }
    editor.view.holdLines();
    drag.before = JSON.stringify(editor.map);
    if (drag.kind === 'group') drag.held = editor.group.hold();
    if (drag.kind === 'pull') this.drawing = new Drawing(editor, drag.stage, drag.exit, drag.end);
    if (drag.kind === 'row') { editor.view.heldRow = lineKey(drag.stage, drag.exit); editor.view.draw(); }
  }
  /** Moves what the person holds to where the pointer is. */
  private follow(): void {
    const { drag, last } = this;
    if (last && this.drawing) { this.drawing.follow(this.editor.view.toMap(last), last.altKey); return; }
    if (!drag || !last) return;
    if (drag.kind === 'new') this.pullNew(drag, last);
    if (drag.kind === 'box') this.editor.group.box(drag.from, this.editor.view.toMap(last), drag.and);
    if (drag.kind === 'group') this.moveGroup(drag, last);
    if (drag.kind === 'stage') this.moveStage(drag, last);
    if (drag.kind === 'start') this.moveStart(drag, last);
    if (drag.kind === 'part') this.moveLinePart(drag, last);
    if (drag.kind === 'row') this.moveRow(drag, last);
  }

  private pinch(ev: PointerEvent, before: PointerEvent): void {
    const apart = () => { const [a, b] = [...this.pointers.values()]; return Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY); };
    const was = apart();
    this.pointers.set(ev.pointerId, ev);
    const now = apart();
    const { view } = this.editor;
    view.moveBy((ev.clientX - before.clientX) / 2, (ev.clientY - before.clientY) / 2);
    const [a, b] = [...this.pointers.values()];
    const r = view.stageArea.getBoundingClientRect();
    if (was) view.zoom(now / was, [(a!.clientX + b!.clientX) / 2 - r.left, (a!.clientY + b!.clientY) / 2 - r.top]);
  }

  private release(ev: PointerEvent): void {
    const { editor, drag } = this;
    if (!this.pointers.delete(ev.pointerId) && drag?.kind !== 'new') return;
    if (drag?.kind === 'pinch') { if (!this.pointers.size) this.drag = null; return; }
    editor.el('stage').classList.remove('pan');
    if (!drag) return;
    if (ev.type === 'pointercancel') { this.cancel(); return; }
    if (this.frame) { cancelAnimationFrame(this.frame); this.frame = 0; this.last = ev; this.follow(); }
    const held = this.drag ?? drag;
    this.drag = null;
    if (held.kind === 'stage') editor.view.cards.get(held.stage.id)?.classList.remove('lift');
    if (held.moved) this.drop(held, ev); else this.tap(held, ev);
  }
  private secondButton(ev: MouseEvent): void {
    const { editor } = this;
    const at = ev.target as Element;
    if (at.closest('.bar, #ltool, #walk, #look, #replay')) return;
    ev.preventDefault();
    if (this.drawing) { this.cancel(); return; }
    if (!editor.free) return;
    const key = at.closest('.n') ? null : this.lineNear(ev);
    if (key) { editor.selectLine(key, editor.view.toMap(ev)); return; }
    const port = at.closest('.port');
    const line = port ? editor.lineOf(`${port.closest<HTMLElement>('.n')!.dataset.id}/${port.closest<HTMLElement>('li')!.dataset.e}`) : undefined;
    if (line) editor.menus.fromExit(ev.clientX, ev.clientY, line.stage, line.exit);
  }

  /** A press that moved nothing selects. */
  private tap(drag: Drag, ev: PointerEvent): void {
    const { editor } = this;
    if (drag.kind === 'new') editor.menus.addStage(drag.of);
    else if (drag.kind === 'pull') this.tapExit(drag, ev);
    else if (drag.kind === 'part') this.tapLine(drag, ev);
    else if (drag.kind === 'stage' || drag.kind === 'row' || drag.kind === 'group') { if (ev.shiftKey) editor.group.toggle(drag.stage.id); else editor.select(drag.stage.id); }
    else if (drag.kind === 'box') { if (!ev.shiftKey) editor.select(null); }
    else if (drag.kind === 'pan') editor.select((ev.target as Element).closest?.<HTMLElement>('.n')?.dataset.id ?? null);
  }
  /** One press selects a part, two the line, three every line that joins it. */
  private tapLine(drag: MovePart, ev: PointerEvent): void {
    const again = this.pressed.key === drag.key && ev.timeStamp - this.pressed.at < 450;
    this.pressed = { key: drag.key, at: ev.timeStamp, times: again ? this.pressed.times + 1 : 1 };
    const { times } = this.pressed;
    this.editor.selectLine(drag.key, drag.at, times === 1 ? drag.part : null, times > 2);
  }
  /** A press on an exit starts a line that follows the mouse. A finger has no place between presses, so it gets a list. */
  private tapExit(drag: PullLine, ev: PointerEvent): void {
    const { editor } = this;
    if (drag.end) return;
    if (ev.pointerType === 'touch') { editor.menus.fromExit(ev.clientX, ev.clientY, drag.stage, drag.exit); return; }
    editor.view.holdLines();
    this.drawing = new Drawing(editor, drag.stage, drag.exit, false);
    this.drawing.follow(editor.view.toMap(ev));
    editor.el('ltool').hidden = true;
    editor.say('Press a stage or a line to connect. Press the map to set a corner. Space: turn the other way. Esc: stop.');
  }
  private pressWhileDrawing(ev: PointerEvent, drawing: Drawing): void {
    const at = this.editor.view.toMap(ev);
    drawing.follow(at);
    if (ev.shiftKey) { drawing.dropCorner(); drawing.follow(at); return; }
    if (drawing.target) { this.drawing = null; drawing.finish(ev); return; }
    // A second press on the same place ends the line there: a list says what comes at its end.
    if (drawing.isAtCorner(at)) { this.drawing = null; drawing.finish(ev); return; }
    drawing.setCorner(at);
  }

  private drop(drag: Drag, ev: PointerEvent): void {
    if (drag.kind === 'stage') this.dropStage(drag);
    if (drag.kind === 'box') { this.editor.group.endBox(); this.editor.group.select(this.editor.group.ids); }
    if (drag.kind === 'group' && drag.held) this.editor.group.drop(drag.held, drag.by, drag.before);
    if (drag.kind === 'pull') { const { drawing } = this; this.drawing = null; drawing?.follow(this.editor.view.toMap(ev), ev.altKey); drawing?.finish(ev); }
    if (drag.kind === 'part') this.dropPart(drag);
    if (drag.kind === 'row') this.dropRow(drag);
    if (drag.kind === 'start') {
      if (drag.why) this.editor.say(drag.why);
      this.editor.commit(`Moved the start of "${drag.exit.label}"`, null, { before: drag.before });
      if (this.editor.line) this.editor.selectLine(this.editor.line, null);
    }
  }
  /** Ends a drag as if it never was. */
  cancel(): void {
    const { editor, drag } = this;
    if (!drag && !this.drawing) return;
    cancelAnimationFrame(this.frame);
    this.drawing = null;
    this.frame = 0;
    this.drag = null;
    editor.view.ghost = null;
    editor.view.heldRow = null;
    editor.view.guides = [];
    editor.group.endBox();
    editor.el('stage').classList.remove('pan');
    if (drag?.kind === 'box') { editor.group.select(drag.and); return; }
    if (drag?.before && drag.moved) editor.map = JSON.parse(drag.before) as StageMap;
    editor.view.draw();
  }

  // ---- a stage ----

  private moveGroup(drag: MoveGroup, ev: PointerEvent): void {
    const { group, view } = this.editor;
    const [x, y] = view.toMap(ev);
    drag.by = [x - drag.from[0], y - drag.from[1]];
    group.put(drag.held!, ...drag.by);
    for (const s of group.stages) view.placeCard(s);
    view.stretch(group.stages);
    view.route(group.ids);
  }

  /** Moves a stage. It lines up with stages near it, and the ends of its lines come along. */
  private moveStage(drag: MoveStage, ev: PointerEvent): void {
    const { view } = this.editor;
    const { stage } = drag;
    const [x, y] = view.toMap(ev);
    view.cards.get(stage.id)!.classList.add('lift');
    let left = x - drag.dx;
    let top = y - drag.dy;
    const near = 7 / view.camera.k;
    const others = this.editor.map.stages.filter((s) => s !== stage).map((s) => view.boxes[s.id]!);
    const nearest = <T>(list: T[], far: (b: T) => number) => list.sort((a, b) => far(a) - far(b))[0];
    const above = nearest(others.filter((b) => Math.abs(b.x - left) < near), (b) => Math.abs(b.y - top));
    const beside = nearest(others.filter((b) => Math.abs(b.y - top) < near), (b) => Math.abs(b.x - left));
    view.guides = [];
    if (above) {
      left = above.x;
      view.guides.push([left, Math.min(above.y, top) - 20, left, Math.max(above.y + above.h, top + view.heightOf(stage.id)) + 20]);
    }
    if (beside) {
      top = beside.y;
      view.guides.push([Math.min(beside.x, left) - 20, top, Math.max(beside.x, left) + STAGE_WIDTH + 20, top]);
    }
    const level = beside ? null : this.levelLine(stage, top, near);
    if (level !== null) top = level;
    stage.x = Math.round(left);
    stage.y = Math.round(top - view.tops[stage.area]!);
    view.placeCard(stage);
    view.stretch([stage]);
    drag.loose ??= stage.exits.length > 0 && stage.exits.every((e) => !e.to) && !allExits(this.editor.map).some(({ exit }) => exit.to === stage.id);
    if (!drag.loose) { view.route(new Set([stage.id])); return; }
    // While it has no line, the other lines stay still, so that it can meet one.
    drag.into = this.lineUnder(stage);
    view.paint();
    if (drag.into) view.classLine(drag.into, 'new');
  }
  /** The height near this one at which a line of the stage is straight, or null. */
  private levelLine(stage: Stage, top: number, near: number): number | null {
    const { view, map } = this.editor;
    const now = view.boxes[stage.id]!.y;
    const heights = allExits(map).flatMap(({ stage: from, exit }) => {
      const to = stageOf(map, exit.to);
      const enter = exit.enter ?? 'left';
      if (!to || from === to || (from !== stage && to !== stage) || (enter !== 'left' && enter !== 'right')) return [];
      const step = view.boxes[from.id]!.rows[exit.id]! - endOf(view.boxes[to.id]!, enter, exit.at)[1];
      return [now + (to === stage ? step : -step)];
    });
    const best = heights.sort((a, b) => Math.abs(a - top) - Math.abs(b - top))[0];
    return best !== undefined && Math.abs(best - top) < near ? best : null;
  }
  /** The line that a stage lies on and could go into. */
  private lineUnder(stage: Stage): string | null {
    const { view, map } = this.editor;
    const b = view.boxes[stage.id]!;
    const middle = { x: b.x + 40, y: b.y + 20, w: 136, h: b.h - 40 };
    for (const [key, route] of Object.entries(view.routes)) {
      if (!touches(route.points, middle, 0)) continue;
      const line = this.editor.lineOf(key);
      if (line && line.stage !== stage && !refusal(map, line.stage, line.exit, stage)) return key;
    }
    return null;
  }
  private dropStage(drag: MoveStage): void {
    const { editor } = this;
    const { view, map } = editor;
    const { stage } = drag;
    view.guides = [];
    this.changeArea(stage, stageOf(JSON.parse(drag.before) as StageMap, stage.id));
    let what = `${drag.fresh ? 'Added' : 'Moved'} "${stage.name}"`;
    const line = editor.lineOf(drag.into ?? null);
    if (line) {
      const to = stageOf(map, line.exit.to);
      const out = stage.exits.find((e) => !e.to);
      line.exit.to = stage.id;
      clearLine(line.exit);
      if (to && out && !refusal(map, stage, out, to)) out.to = to.id;
      what = `Put "${stage.name}" into a line`;
    }
    if (view.clashes(stage, stage.x, stage.y)) view.freePlace(stage, -Infinity);
    view.placeCard(stage);
    view.settle(new Set([stage.id]));
    editor.commit(what, null, { before: drag.before, glide: true, still: stage.id });
    if (drag.fresh) editor.select(stage.id);
  }
  /** A stage dropped in another area belongs to it, when its lines may go from there. Its own area grows as long as a part of the stage is in it. */
  private changeArea(stage: Stage, was: Stage | undefined): void {
    const { editor } = this;
    const { view } = editor;
    if (was && !view.leaves(stage)) return;
    const b = view.boxes[stage.id]!;
    const area = view.areaAt(b.y + Math.min(60, b.h / 2));
    if (area.id === stage.area) return;
    const from = { area: stage.area, x: stage.x, y: stage.y };
    stage.y += view.tops[stage.area]! - area.top;
    stage.area = area.id;
    const why = this.refusedInArea(stage);
    if (!why) return;
    Object.assign(stage, from);
    editor.say(why);
  }
  private refusedInArea(stage: Stage): string {
    const { map } = this.editor;
    for (const { stage: from, exit } of allExits(map)) {
      const to = stageOf(map, exit.to);
      if (!to || (from !== stage && to !== stage) || from.area === to.area) continue;
      exit.to = null;
      const why = refusal(map, from, exit, to);
      exit.to = to.id;
      if (why) return why;
    }
    return '';
  }
  /** A new stage, pulled from the bar to its place. */
  private pullNew(drag: NewStage, ev: PointerEvent): void {
    const { editor } = this;
    if (!editor.free) return;
    const r = editor.el('stage').getBoundingClientRect();
    if (ev.clientY > r.bottom - 76 || ev.clientX > r.right) return;
    const before = JSON.stringify(editor.map);
    const [x, y] = editor.view.toMap(ev);
    const area = editor.view.areaAt(y);
    const stage = newStage(editor.map, drag.of, area.id, x - STAGE_WIDTH / 2, y - 30 - area.top);
    editor.map.stages.push(stage);
    // Lines stay where they are, so that the new stage can go into one.
    const routes = editor.view.routes;
    editor.view.holdingAreas(() => editor.view.draw());
    editor.view.routes = routes;
    this.drag = { ...drag, kind: 'stage', moved: true, stage, dx: STAGE_WIDTH / 2, dy: 30, fresh: true, before };
    this.moveStage(this.drag, ev);
  }

  // ---- an exit in its stage ----

  private heldRow(stage: Stage, card: HTMLElement, row: HTMLElement): Omit<MoveRow, keyof Base> & { kind: 'row' } {
    const rows = [...card.querySelectorAll<HTMLElement>('li')];
    const others = rows.filter((li) => li !== row).map((li) => ({ exit: stage.exits.find((e) => e.id === li.dataset.e)!, h: li.offsetHeight }));
    return { kind: 'row', stage, exit: stage.exits.find((e) => e.id === row.dataset.e)!, top: rows[0]!.offsetTop, others };
  }
  /** Puts the held exit between the others where the pointer is. Its line and theirs come along. */
  private moveRow({ stage, exit, top, others }: MoveRow, ev: PointerEvent): void {
    const { view } = this.editor;
    const y = view.toMap(ev)[1] - view.boxes[stage.id]!.y - top;
    const order = placed(others, exit, y);
    if (order.every((e, i) => e === stage.exits[i])) return;
    stage.exits = order;
    view.draw();
  }
  private dropRow(drag: MoveRow): void {
    const { editor } = this;
    editor.view.heldRow = null;
    // Lines that nobody placed find their way again: with the exits in another order they can cross less.
    if (JSON.stringify(editor.map) !== drag.before) forgetWays(editor.map, new Set([drag.stage.id]));
    editor.commit(`Moved "${drag.exit.label}" in "${drag.stage.name}"`, null, { before: drag.before });
  }

  // ---- a line ----

  /** The line that a press takes: the nearest one, and the selected one first. */
  private lineNear(ev: { clientX: number; clientY: number; pointerType?: string }): string | null {
    const { editor } = this;
    const { view } = editor;
    const [x, y] = view.toMap(ev);
    const room = (ev.pointerType === 'touch' ? 16 : 8) / Math.min(1, view.camera.k);
    const away = (key: string) => nearestPart(view.routes[key]!.points, x, y).distance;
    if (editor.line && view.routes[editor.line] && away(editor.line) < room) return editor.line;
    const best = Object.keys(view.routes).map((key) => ({ key, far: away(key) })).sort((a, b) => a.far - b.far)[0];
    return best && best.far < room ? best.key : null;
  }
  /** The room for a finger round the point of an exit lies over the first corner of its line: there a press takes the line. */
  private lineBeside(port: Element, ev: PointerEvent): string | null {
    const r = port.getBoundingClientRect();
    const away = Math.hypot(ev.clientX - r.left - r.width / 2, ev.clientY - r.top - r.height / 2);
    return away > r.width / 2 + 3 && !port.classList.contains('open') ? this.lineNear(ev) : null;
  }
  /** Takes hold of parts of a line, with those of every line that goes through the same point. */
  private hold(key: string, parts: readonly number[], point: Point | null): { held: HeldPart[]; lines: Map<string, HeldLine> } {
    const { editor } = this;
    const { view } = editor;
    const held = parts.map((part) => { const { flat, at, on } = view.trunk(key, part, point); return { flat, at, on }; });
    const lines = new Map(held.flatMap(({ on }) => on).map(({ key: k }): [string, HeldLine] => {
      const { stage, exit } = editor.lineOf(k)!;
      const { points, leave, enter } = view.routes[k]!;
      return [k, { exit, points: points.map(([x, y]): Point => [x, y]), ends: { from: view.boxes[stage.id]!, to: view.boxes[exit.to!]!, exit: exit.id, leave, enter, ...(exit.at === undefined ? {} : { at: exit.at }) } }];
    }));
    return { held, lines };
  }
  /** Puts each held part at its place. Answers whether every line goes there. */
  private place({ held, lines, half, part }: Pick<MovePart, 'held' | 'lines' | 'half' | 'part'>, places: readonly number[]): boolean {
    let goes = true;
    for (const [key, { exit, points, ends }] of lines) {
      const moves = new Map(held.flatMap(({ on }, i) => (on.find((o) => o.key === key)?.parts ?? []).map((p): [number, number] => [p, places[i]!])));
      // The last part takes the end of the line along the side of the stage. Past the side, the line makes a step.
      const last = points.length - 1;
      const along = !half && moves.has(last) ? alongSide(ends.to, ends.enter, moves.get(last)!) : null;
      const [only] = !half && moves.size === 1 && along === null ? moves : [];
      const level = only ? withoutStep(ends, points, ...only) : null;
      if (level) { this.shape(exit, level.ends, level.points); continue; }
      const { at: _, ...usual } = ends;
      const now: Ends = along === null ? ends : this.isUsual(ends, moves.get(last)!) ? usual : { ...usual, at: along };
      if (along !== null) moves.delete(last);
      const line = half ? splitPart(now, points, part, half === 'first', places[0]!) : moveParts({ ends: now, points, moves });
      goes &&= held.every(({ flat, on }, i) => !on.some((o) => o.key === key) || hasPart(line, { flat, at: places[i]! }));
      this.shape(exit, now, line);
    }
    return goes;
  }
  private isUsual({ to, enter }: Ends, place: number): boolean {
    const [x, y] = endOf(to, enter);
    return Math.abs((enter === 'left' || enter === 'right' ? y : x) - place) < 1;
  }
  private shape(exit: Exit, { leave, enter, at }: Ends, points: readonly Point[]): void {
    exit.shape = shapeOf(points, leave, enter, (y) => this.editor.view.areaAt(y));
    exit.enter = enter;
    if (at === undefined) delete exit.at; else exit.at = at;
  }
  private movedWords(lines: ReadonlyMap<string, HeldLine>, exit: Exit): string { return lines.size > 1 ? `Moved ${lines.size} lines together` : `Moved the line "${exit.label}"`; }
  private moveLinePart(drag: MovePart, ev: PointerEvent): void {
    const { editor } = this;
    const { view } = editor;
    editor.selected = null;
    editor.line = drag.key;
    const at = view.toMap(ev);
    const exact = drag.held.map((held) => Math.round(at[held.flat ? 1 : 0] + held.at - drag.at[held.flat ? 1 : 0]));
    const straight = ev.altKey ? exact : drag.held.map((held, i) => this.straight(drag, held, exact[i]!));
    // On its own first or last part a line would go back over itself: then a place just beside it.
    const beside = [14, -14].flatMap((d) => drag.held.map((_, i) => exact.map((v, j) => (i === j ? v + d : v))));
    if (![straight, exact, ...beside].some((places) => this.place(drag, places))) this.place(drag, exact);
    const { points } = drag.lines.get(drag.key)!;
    drag.level = !drag.half && points.length === 4 && straight.length === 1 && drag.part !== 2 && straight[0] === points[4 - drag.part]![1];
    view.route();
    editor.lineAt = at;
    editor.linePart = drag.held.length > 1 ? null : this.partAt(drag.key, drag.held[0]!.flat, at);
    view.paintOver();
  }
  /** The place of a part, or one near it at which the line is straight: that of the next part, of the end, or of a line it can join. */
  private straight({ key, lines, half }: MovePart, held: HeldPart, place: number): number {
    const { view } = this.editor;
    const axis = held.flat ? 1 : 0;
    const good: number[] = half ? [held.at] : [];
    for (const { key: k, parts } of held.on) {
      const { points, ends } = lines.get(k)!;
      for (const p of parts) for (const next of [points[p - 2], points[p + 1]]) if (next) good.push(next[axis]);
      if (parts.includes(1)) good.push(held.at);
      if (parts.includes(points.length - 1)) good.push(endOf(ends.to, ends.enter)[axis]);
    }
    const { net } = view.routes[key]!;
    for (const [k, r] of Object.entries(view.routes)) {
      if (r.net === net && !lines.has(k)) r.points.forEach((q, i) => { if (i && isFlat(r.points[i - 1]!, q) === held.flat) good.push(q[axis]); });
    }
    const near = good.sort((a, b) => Math.abs(a - place) - Math.abs(b - place))[0];
    return near !== undefined && Math.abs(near - place) < Math.max(5, 6 / view.camera.k) ? near : place;
  }
  private dropPart(drag: MovePart): void {
    const { editor } = this;
    editor.commit(this.movedWords(drag.lines, drag.exit), null, { before: drag.before });
    const to = editor.stage(editor.lineOf(drag.key)?.exit.to ?? null);
    if (drag.level && to && editor.view.routes[drag.key]!.points.length > 2) editor.say(`The exit is not beside "${to.name}", so the line keeps a step. Move the stage up or down to make the line straight.`);
    const at = this.last ? editor.view.toMap(this.last) : drag.at;
    editor.selectLine(drag.key, at, drag.held.length > 1 ? null : this.partAt(drag.key, drag.held[0]!.flat, at));
  }
  /** Moves the start of a line to the other side of its stage, or to another exit. The line keeps its corners. */
  private moveStart(drag: MoveStart, ev: PointerEvent): void {
    const { editor } = this;
    const { view } = editor;
    editor.map = JSON.parse(drag.before) as StageMap;
    const [x, y] = view.toMap(ev);
    const line = editor.lineOf(lineKey(drag.stage, drag.exit))!;
    const stage = view.stageAt(x, y, 24) ?? line.stage;
    const box = view.boxes[stage.id]!;
    const far = (e: Exit) => Math.abs(box.rows[e.id]! - y);
    const exit = [...stage.exits].sort((a, b) => far(a) - far(b))[0];
    const leave = x < box.x + box.w / 2 ? 'left' as const : 'right' as const;
    drag.why = '';
    let now = line;
    if (exit && exit !== line.exit && far(exit) < 20) {
      drag.why = this.takeStart(line, stage, exit);
      if (!drag.why) now = { key: lineKey(stage, exit), stage, exit };
    }
    if (now.stage === stage) {
      now.exit.leave = leave;
      if (now.exit.shape?.auto) delete now.exit.shape; else if (now.exit.shape) now.exit.shape.leave = leave;
    }
    editor.line = now.key;
    editor.linePart = null;
    view.route();
  }
  /** Gives a line to another exit. When that one has a line, the two change places. Answers why it cannot be. */
  private takeStart({ stage: from, exit: old }: Line, stage: Stage, exit: Exit): string {
    const { map } = this.editor;
    const [mine, theirs] = [old, exit].map(({ to, shape, enter, at }) => ({ to, shape, enter, at }));
    const take = (e: Exit, line: typeof mine) => {
      clearLine(e);
      e.to = line!.to;
      for (const k of ['shape', 'enter', 'at'] as const) if (line![k] !== undefined) Object.assign(e, { [k]: line![k] });
    };
    old.to = exit.to = null;
    // In one stage the work goes to the same stages as before.
    const why = from === stage ? '' : (mine!.to && refusal(map, stage, exit, stageOf(map, mine!.to)!)) || (theirs!.to && refusal(map, from, old, stageOf(map, theirs!.to)!)) || '';
    take(exit, why ? theirs : mine);
    take(old, why ? mine : theirs);
    return why;
  }
  /** The part of a line, flat or upright, that is nearest to a point: a part that a stage stops is not under the pointer. */
  private partAt(key: string, flat: boolean, at: Point): number | null {
    const points = this.editor.view.routes[key]?.points ?? [];
    const far = (i: number) => nearestPart([points[i - 1]!, points[i]!], at[0], at[1]).distance;
    return points.map((_, i) => i).filter((i) => i > 0 && isFlat(points[i - 1]!, points[i]!) === flat).sort((a, b) => far(a) - far(b))[0] ?? null;
  }
  /** Moves the selected part of a line a little, with the arrow keys. */
  private nudge(step: readonly number[], far: number): boolean {
    const { editor } = this;
    const { view } = editor;
    const line = editor.lineOf(editor.line);
    const route = line ? view.routes[line.key] : undefined;
    const part = editor.linePart;
    if (!line?.exit.to || !route || !part || !route.points[part]) return false;
    const [a, b] = [route.points[part - 1]!, route.points[part]!];
    const axis = isFlat(a, b) ? 1 : 0;
    if (!step[axis]) return true;
    const hold = this.hold(line.key, [part], editor.lineAt);
    const [held] = hold.held;
    const place = held!.at + step[axis]! * far;
    const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    middle[axis] = place;
    editor.commit(this.movedWords(hold.lines, line.exit), () => { this.place({ ...hold, part }, [place]); }, { panel: false });
    editor.selectLine(line.key, middle, this.partAt(line.key, held!.flat, middle));
    return true;
  }
  /** The lines that a change of the selected line is for: that line, or every line that joins it. */
  private chosen(key: string): Line[] {
    const { editor } = this;
    const line = editor.lineOf(key);
    if (!line) return [];
    return editor.wholeWire && key === editor.line ? editor.linesOfShown().filter((l) => editor.view.routes[l.key]?.net === editor.view.routes[key]?.net) : [line];
  }
  /** Finds the best way again for a line, and leaves all others as they are. */
  cleanUp(key: string): void {
    const { editor } = this;
    const lines = this.chosen(key);
    if (!lines.length) return;
    const { wholeWire } = editor;
    editor.commit(lines.length > 1 ? `Cleaned up ${lines.length} lines` : `Cleaned up the line "${lines[0]!.exit.label}"`, () => { for (const { exit } of lines) clearLine(exit); });
    editor.selectLine(key, null, null, wholeWire);
  }
  cutLine(key: string): void {
    const lines = this.chosen(key);
    if (lines.length) this.editor.commit(lines.length > 1 ? `Removed ${lines.length} lines` : `Removed the line "${lines[0]!.exit.label}"`, () => { for (const { exit } of lines) { exit.to = null; clearLine(exit); } });
  }

  // ---- without a drag ----

  /** Shows the lines of the stage or the line under the pointer. */
  private hover(ev: PointerEvent): void {
    if (ev.pointerType === 'touch') return;
    const { view } = this.editor;
    const at = (ev.target as Element).closest?.<HTMLElement | SVGElement>('.n, .hit, .knob') ?? null;
    let hot = at ? view.hot : null;
    if (at?.classList.contains('n')) hot = { stage: at.dataset.id! };
    if (at?.classList.contains('hit')) {
      const key = this.lineNear(ev) ?? at.dataset.k!;
      hot = { line: key };
      const points = view.routes[key]?.points;
      if (points) {
        const [x, y] = view.toMap(ev);
        const { part } = nearestPart(points, x, y);
        at.style.cursor = isFlat(points[part - 1]!, points[part]!) ? 'ns-resize' : 'ew-resize';
      }
    }
    if (hot?.stage === view.hot?.stage && hot?.line === view.hot?.line) return;
    view.hot = hot;
    clearTimeout(this.hoverTimer);
    this.hoverTimer = setTimeout(() => { if (!this.drag) view.paintStrength(); }, hot ? 50 : 120);
  }

  private wheel(ev: WheelEvent): void {
    if ((ev.target as Element).closest('#walk, #look, #replay')) return;
    ev.preventDefault();
    const { view } = this.editor;
    view.stopFlight();
    const r = view.stageArea.getBoundingClientRect();
    if (ev.ctrlKey || ev.metaKey) view.zoom(Math.exp(-ev.deltaY * 0.009), [ev.clientX - r.left, ev.clientY - r.top]);
    else view.moveBy(-ev.deltaX, -ev.deltaY);
  }

  private key(ev: KeyboardEvent): void {
    const { editor } = this;
    const at = ev.target as HTMLElement;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName);
    const done = () => { ev.preventDefault(); ev.stopPropagation(); };
    if (ev.key === 'Escape') { done(); this.escape(typing ? at : null); return; }
    if (typing) { ev.stopPropagation(); return; }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { done(); if (ev.shiftKey) editor.redo(); else editor.undo(); return; }
    if (ev.key.toLowerCase() === 'f' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { done(); editor.full.toggle(); return; }
    if (ev.key === '/') { done(); editor.panel.open(); editor.el('say').focus(); return; }
    if (this.drawing && (ev.key === ' ' || ev.key.toLowerCase() === 'a')) {
      done();
      if (ev.key === ' ') this.drawing.turn(); else this.drawing.findsWay = !this.drawing.findsWay;
      this.nextFrame();
      return;
    }
    if (ev.key === 'Enter' && at.classList.contains('n')) { done(); editor.select(at.dataset.id!); return; }
    if (ev.key === ' ' && !at.closest('button, a')) { done(); this.holdSpace(true); return; }
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && editor.free) {
      if (editor.group.ids.size) { done(); editor.group.remove(); } else if (editor.line) { done(); this.cutLine(editor.line); } else if (editor.selected) { done(); this.removeStage(editor.selected); }
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
    const stage = stageOf(editor.map, editor.selected);
    if (!step || !editor.free || at.closest('#replay, #grip')) return;
    const far = ev.shiftKey ? 30 : 6;
    if (editor.line && this.nudge(step, far)) { done(); return; }
    if (editor.group.ids.size) { done(); editor.group.nudge(step[0]! * far, step[1]! * far); return; }
    if (!stage) return;
    done();
    const x = stage.x + step[0]! * far;
    const y = stage.y + step[1]! * far;
    if (!editor.view.clashes(stage, x, y)) editor.commit(`Moved "${stage.name}"`, () => { stage.x = x; stage.y = y; }, { panel: false, still: stage.id });
  }
  /** Closes what is open, the last thing first. */
  private escape(field: HTMLElement | null): void {
    const { editor } = this;
    if (editor.menus.isOpen) editor.menus.close();
    else if (this.drag || this.drawing) this.cancel();
    else if (field) editor.el('map').focus({ preventScroll: true });
    else if (editor.look) editor.closeLook();
    else if (editor.walk.on) editor.walk.back();
    else if (editor.replay.on) editor.replay.stop();
    else if (editor.group.ids.size) editor.select(null);
    else if (editor.selected || editor.line || editor.panelName) { editor.line = null; editor.panelName = null; editor.select(null); }
    else editor.full.leave();
  }

  removeStage(id: string): void {
    const { editor } = this;
    const stage = stageOf(editor.map, id);
    if (!stage) return;
    if (hasLocked(stage)) { editor.say('This check holds a locked rule. The rule protects the data of the teams, so the stage must stay.'); return; }
    editor.leaveField();
    editor.commit(`Removed "${stage.name}"`, (map) => takeOut(map, id), { glide: true });
  }
  copyStage(id: string): void {
    const { editor } = this;
    const stage = stageOf(editor.map, id);
    if (!stage) return;
    const copy = copyOf(stage);
    copy.id = freshId(editor.map, 'n');
    copy.name += ' (copy)';
    copy.x += COLUMN / 2;
    copy.unplaced = 'near';
    delete copy.note;
    delete copy.adminCanChange;
    // The locked rule stays with the stage that is real.
    for (const group of copy.rules ?? []) for (const rule of group.any) delete rule.locked;
    for (const exit of copy.exits) { exit.to = null; clearLine(exit); }
    editor.commit(`Copied "${stage.name}"`, (map) => { map.stages.push(copy); }, { glide: true });
    editor.select(copy.id);
    editor.view.show([copy.id]);
  }
}
