/**
 * Many stages at once (docs/stage-map.md): a drag on an empty place of the map draws a box, and each stage that it
 * touches is selected. The selected stages move together, with the lines between them, and go off the map together.
 * What is moved is layout only, so no stage goes to another area here.
 */
import { counted } from './dom';
import type { Editor } from './editor';
import { allExits, hasLocked, stageOf, takeOut, type Bend, type Exit, type Stage, type StageMap } from './model';
import type { Point } from './shape';

/** The stages that move, and the lines whose two ends move, each as it was before. */
export interface HeldGroup { stages: { stage: Stage; x: number; y: number }[]; lines: { exit: Exit; bends: Bend[] }[]; ids: ReadonlySet<string> }

export class Group {
  /** The selected stages, when there are two or more: one alone is `editor.selected`. */
  ids: ReadonlySet<string> = new Set();
  private told = false;

  constructor(private readonly editor: Editor) {}

  get stages(): Stage[] { return this.editor.map.stages.filter((s) => this.ids.has(s.id)); }
  has(id: string): boolean { return this.ids.has(id); }
  clear(): void { this.ids = new Set(); }

  /** Selects these stages, and only these. */
  select(ids: Iterable<string>): void {
    const { editor } = this;
    const all = [...new Set(ids)].filter((id) => stageOf(editor.map, id));
    if (all.length < 2) { editor.select(all[0] ?? null); return; }
    editor.select(null);
    this.ids = new Set(all);
    editor.view.mark();
    if (!this.told) editor.say(`${all.length} stages are selected. Drag one of them to move all.`);
    this.told = true;
  }
  /** Shift and a press on a stage: with the others, or no longer. */
  toggle(id: string): void {
    const { editor } = this;
    const now = new Set(this.ids.size ? this.ids : editor.selected ? [editor.selected] : []);
    if (!now.delete(id)) now.add(id);
    this.select(now);
  }

  // ---- the box ----

  /** Draws the box from one place of the map to another, and marks the stages that it touches. */
  box(from: Point, to: Point, and: ReadonlySet<string>): void {
    const { view, map } = this.editor;
    const [left, right] = [Math.min(from[0], to[0]), Math.max(from[0], to[0])];
    const [top, bottom] = [Math.min(from[1], to[1]), Math.max(from[1], to[1])];
    const el = this.editor.el('box');
    const [x, y] = view.toScreen([left, top]);
    const [x2, y2] = view.toScreen([right, bottom]);
    Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${x2 - x}px`, height: `${y2 - y}px` });
    el.hidden = false;
    this.ids = new Set([...and, ...map.stages.filter((s) => { const b = view.boxes[s.id]!; return b.x < right && b.x + b.w > left && b.y < bottom && b.y + b.h > top; }).map((s) => s.id)]);
    view.mark();
  }
  endBox(): void { this.editor.el('box').hidden = true; }

  // ---- together ----

  hold(): HeldGroup {
    const { ids, stages } = this;
    const lines = allExits(this.editor.map).filter(({ stage, exit }) => ids.has(stage.id) && exit.to && ids.has(exit.to) && exit.shape).map(({ exit }) => ({ exit, bends: exit.shape!.bends.map((b) => ({ ...b })) }));
    return { ids, stages: stages.map((stage) => ({ stage, x: stage.x, y: stage.y })), lines };
  }
  /** Puts what is held this far from where it was. A line between two of the stages keeps its form. */
  put({ stages, lines }: HeldGroup, dx: number, dy: number): void {
    for (const { stage, x, y } of stages) { stage.x = Math.round(x + dx); stage.y = Math.round(y + dy); }
    // A flat part has a height, which counts from its area; an upright part has none.
    for (const { exit, bends } of lines) exit.shape!.bends = bends.map((b) => ({ ...b, at: b.at + Math.round(b.area === undefined ? dx : dy) }));
  }
  /** The nearest place to this one where none of them lies on another stage. */
  free(held: HeldGroup, dx: number, dy: number): Point {
    const { view } = this.editor;
    const clash = (x: number, y: number) => held.stages.some((h) => view.clashes(h.stage, h.x + x, h.y + y, held.ids));
    if (!clash(dx, dy)) return [dx, dy];
    let best: { away: number; at: Point } = { away: Infinity, at: [0, 0] };
    for (let x = -900; x <= 900; x += 30) {
      for (let y = -900; y <= 900; y += 30) {
        const away = Math.hypot(x, y);
        if (away < best.away && !clash(dx + x, dy + y)) best = { away, at: [dx + x, dy + y] };
      }
    }
    return best.at;
  }
  drop(held: HeldGroup, by: Point, before: string): void {
    const { editor } = this;
    this.put(held, ...this.free(held, ...by));
    for (const { stage } of held.stages) editor.view.placeCard(stage);
    editor.view.settle(held.ids);
    editor.commit(`Moved ${counted(held.stages.length, 'stage', 'stages')}`, null, { before, glide: true, still: held.stages[0]!.stage.id });
  }
  /** One step with the arrow keys. */
  nudge(dx: number, dy: number): void {
    const { editor } = this;
    editor.view.holdLines();
    const before = JSON.stringify(editor.map);
    const held = this.hold();
    if (held.stages.some((h) => editor.view.clashes(h.stage, h.x + dx, h.y + dy, held.ids))) return;
    this.put(held, dx, dy);
    editor.commit(`Moved ${counted(held.stages.length, 'stage', 'stages')}`, null, { before, panel: false, still: held.stages[0]!.stage.id });
  }
  remove(): void {
    const { editor, stages } = this;
    const locked = stages.find((s) => hasLocked(s));
    if (locked) { editor.say(`"${locked.name}" holds a locked rule. The rule protects the data of the teams, so the stage must stay.`); return; }
    const remove = (map: StageMap) => { for (const s of stages) takeOut(map, s.id); };
    editor.commit(`Removed ${counted(stages.length, 'stage', 'stages')}`, remove, { glide: true });
    this.clear();
    editor.view.mark();
  }
}
