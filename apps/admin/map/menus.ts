/** The menus of the map, the bar with new stages, and the small tools on a selected line (docs/stage-map.md). */
import { esc, icon, isPhone } from './dom';
import type { Editor } from './editor';
import { BASE, clearLine, kindOf, newStage, refusal, stageOf, type Exit, type Stage } from './model';
import type { Point } from './shape';
import { applySteps, COLUMN } from './steps';
import { STAGE_WIDTH } from './view';

/** What a menu's button says when a person takes it: its data attributes. */
type Taken = (data: DOMStringMap) => void;

export class Menus {
  private taken: Taken | null = null;
  private barHtml = '';

  constructor(private readonly editor: Editor) {
    const menu = editor.el('menu');
    menu.addEventListener('click', (ev) => {
      const button = (ev.target as Element).closest('button');
      if (!button) return;
      const { taken } = this;
      this.close();
      taken?.(button.dataset);
    });
    editor.el('map').addEventListener('pointerdown', (ev) => {
      if (!(ev.target as Element).closest('#menu')) this.close();
      editor.el('toast').hidden = true;
    }, true);
    editor.el('bar').addEventListener('click', (ev) => this.press(ev));
    editor.el('ltool').addEventListener('click', (ev) => this.pressLineTool(ev));
  }

  get isOpen(): boolean { return !this.editor.el('menu').hidden; }
  close(): void {
    this.editor.el('menu').hidden = true;
    this.taken = null;
  }
  open(x: number, y: number, html: string, taken: Taken): void {
    const menu = this.editor.el('menu');
    menu.innerHTML = html;
    menu.hidden = false;
    this.taken = taken;
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`;
  }
  openUnder(button: Element, html: string, taken: Taken): void {
    const { left, bottom } = button.getBoundingClientRect();
    this.open(left, bottom + 6, html, taken);
  }
  /** Asks for a name under a button. */
  askName(button: Element, value: string, done: (name: string) => void): void {
    const take = () => { const name = field.value.trim(); if (name) done(name); };
    this.openUnder(button, `<p>Name</p><input id="nm" maxlength="60" aria-label="Name"><button data-ok="1">${icon('check')}<span>Save</span></button>`, take);
    const field = this.editor.el<HTMLInputElement>('nm');
    field.value = value;
    field.focus();
    field.select();
    field.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { take(); this.close(); } });
  }

  private kindRows(bases: readonly string[]): string {
    const { map } = this.editor;
    return [...bases, ...map.kinds.map((k) => k.id)].map((id) => {
      const kind = kindOf(map, id);
      return `<button data-kind="${esc(id)}" class="c-${kind.color}">${icon(kind.like)}<span>${esc(kind.name)}<small>${esc(kind.about)}</small></span></button>`;
    }).join('');
  }
  /** Where an exit can go: a new stage, or one of the stages that may take it. */
  fromExit(x: number, y: number, stage: Stage, exit: Exit, at?: Point): void {
    const { editor } = this;
    const { map } = editor;
    const can = map.stages.filter((s) => s.id !== exit.to && !refusal(map, stage, exit, s));
    const html = `${exit.to ? `<button data-cut="1">${icon('close')}<span>Remove this line</span></button>` : ''}<p>"${esc(exit.label)}" goes to a new stage</p>`
      + `${this.kindRows(['check', 'claude', 'person', 'auto', 'end'])}<p>Or to</p>`
      + can.map((s) => { const kind = kindOf(map, s.kind); return `<button data-to="${esc(s.id)}" class="c-${kind.color}">${icon(kind.like)}<span>${esc(s.name)}</span></button>`; }).join('');
    this.open(x, y, html, (d) => {
      if (d.cut) editor.commit('Removed a line', () => { exit.to = null; clearLine(exit); });
      const to = stageOf(map, d.to);
      if (to) editor.commit(`Connected "${stage.name}" to "${to.name}"`, () => { exit.to = to.id; clearLine(exit); });
      if (!d.kind) return;
      const made = newStage(map, d.kind, stage.area, at ? at[0] : stage.x + COLUMN, at ? at[1] - 30 - editor.view.tops[stage.area]! : stage.y);
      this.put(made, `Added a stage after "${stage.name}"`, () => { exit.to = made.id; clearLine(exit); }, [stage.id]);
    });
  }
  private put(made: Stage, what: string, connect: () => void, show: string[] = []): void {
    const { editor } = this;
    made.unplaced = 'near';
    editor.commit(what, (map) => { map.stages.push(made); connect(); }, { glide: true });
    editor.select(made.id);
    editor.view.show([...show, made.id]);
  }
  /** A new stage beside the selected one, or in the middle of what the screen shows. */
  addStage(kind: string): void {
    const { editor } = this;
    if (!editor.free) return;
    const beside = stageOf(editor.map, editor.selected);
    const { width, height, left, top } = editor.el('stage').getBoundingClientRect();
    const [x, y] = editor.view.toMap({ clientX: left + width / 2, clientY: top + height / 2 });
    const area = editor.view.areaAt(y);
    this.put(beside ? newStage(editor.map, kind, beside.area, beside.x + COLUMN, beside.y) : newStage(editor.map, kind, area.id, x - STAGE_WIDTH / 2, y - 60 - area.top), 'Added a stage', () => {});
  }

  // ---- the bar ----

  drawBars(): void {
    const { editor } = this;
    const { map } = editor;
    const kinds = [...Object.keys(BASE), ...map.kinds.map((k) => k.id)].map((id) => {
      const kind = kindOf(map, id);
      return `<button data-add="${esc(id)}" class="c-${kind.color}" title="${esc(kind.name)}: ${esc(kind.about)}. Drag it to the map." aria-label="Add: ${esc(kind.name)}">${icon(kind.like)}<span>${esc(kind.name)}</span></button>`;
    }).join('');
    const tool = (does: string, label: string, drawing: Parameters<typeof icon>[0], off = false) => `<button data-do="${does}" aria-label="${label}" title="${label}"${off ? ' disabled' : ''}>${icon(drawing)}</button>`;
    const html = `${kinds}<hr><button data-do="arrange" title="Put all stages and lines in order">${icon('arrange')}<span>Arrange</span></button><hr>`
      + tool('undo', 'Undo', 'undo', !editor.canUndo) + tool('redo', 'Redo', 'redo', !editor.canRedo)
      + `<hr>${tool('smaller', 'Zoom out', 'minus')}${tool('larger', 'Zoom in', 'plus')}${tool('whole', 'See the whole map', 'whole')}`;
    const bar = editor.el('bar');
    if (this.barHtml !== html) { bar.innerHTML = html; this.barHtml = html; }
    bar.hidden = !editor.free;
    const bad = editor.findings.filter((f) => f.bad).length;
    const checks = editor.el('checks');
    checks.querySelector('b')!.textContent = String(editor.findings.length);
    checks.classList.toggle('bad', bad > 0);
    checks.title = bad ? `${bad} must change first` : 'Things to look at';
    editor.el('draft').querySelector('span')!.textContent = editor.drafts.name;
    editor.real.draw();
    editor.signs.drawButton();
    editor.top.fit();
  }
  /** How much of the map's lower edge the bar or another box covers. */
  barHeight(): number {
    const { editor } = this;
    const open = ['bar', 'look', 'walk', 'replay'].map((id) => editor.el(id)).find((e) => !e.hidden);
    return (open?.offsetHeight ?? 60) + (isPhone(editor.el('map').clientWidth) ? 14 : 24);
  }
  private press(ev: MouseEvent): void {
    const { editor } = this;
    const button = (ev.target as Element).closest('button');
    // A pointer's press is a drag that did not move (hand.ts); without one, the press came from the keyboard.
    if (button?.dataset.add) { if (!ev.detail) this.addStage(button.dataset.add); return; }
    switch (button?.dataset.do) {
      case 'arrange': {
        const applied = applySteps(editor.map, [{ op: 'arrange' }]);
        if (applied.refused === undefined) editor.commit('Arranged the stages', () => { editor.map = applied.map; }, { glide: true });
        editor.view.showAll();
        break;
      }
      case 'undo': editor.undo(); break;
      case 'redo': editor.redo(); break;
      case 'smaller': editor.view.zoom(0.8); break;
      case 'larger': editor.view.zoom(1.25); break;
      case 'whole': editor.view.showAll(); break;
      default:
    }
  }

  // ---- the tools of a selected line ----

  placeLineTools(): void {
    const { editor } = this;
    const tools = editor.el('ltool');
    const line = editor.lineOf(editor.line);
    const points = editor.line ? editor.view.routes[editor.line]?.points : undefined;
    tools.hidden = !line || !points || !editor.free || editor.hand.dragging;
    if (tools.hidden || !line || !points) return;
    const middle = Math.floor(points.length / 2);
    const [a, b] = [points[middle - 1]!, points[middle]!];
    const shared = editor.linePart && points[editor.linePart] && !editor.wholeWire ? editor.view.trunk(line.key, editor.linePart, editor.lineAt, false).on.length : 1;
    const at: Point = editor.lineAt ?? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    tools.innerHTML = `${shared > 1 ? `<button data-line="alone" aria-pressed="${editor.alone}" title="${editor.alone ? `Move all ${shared} lines that join here` : 'Take this line away from the lines that join it'}">${editor.alone ? `Move all ${shared} lines` : 'Move only this line'}</button>` : ''}${editor.wholeWire ? '' : `<button data-line="add">${icon('plus')}Stage</button>`}<button data-line="clean" title="Find the best way again">${icon('automatic')}Clean up</button><button data-line="cut" aria-label="Remove this line">${icon('close')}</button>`;
    const [x, y] = editor.view.toScreen(at);
    const { clientWidth, clientHeight } = editor.el('stage');
    const [w, h] = [tools.offsetWidth, tools.offsetHeight];
    // The nearest place beside the press that covers no handle of the line.
    const handles = editor.view.handles.map((p) => editor.view.toScreen(p));
    const places = [24, 64, 120, 190].flatMap((d): Point[] => [[x - w / 2, y - h - d], [x + d, y - h / 2], [x - w / 2, y + d], [x - w - d, y - h / 2], [x + d, y - h - d], [x - w - d, y - h - d]])
      .map(([left, top]): Point => [Math.max(8, Math.min(clientWidth - w - 8, left)), Math.max(8, Math.min(clientHeight - h - 8, top))]);
    const covered = ([left, top]: Point) => [...handles, [x, y]].filter(([hx, hy]) => hx! > left - 12 && hx! < left + w + 12 && hy! > top - 12 && hy! < top + h + 12).length;
    const [left, top] = places.reduce((best, p) => (covered(p) < covered(best) ? p : best));
    tools.style.left = `${left}px`;
    tools.style.top = `${top}px`;
  }
  private pressLineTool(ev: MouseEvent): void {
    const { editor } = this;
    const button = (ev.target as Element).closest('button');
    const line = editor.lineOf(editor.line);
    if (!button || !line) return;
    if (button.dataset.line === 'alone') { editor.alone = !editor.alone; editor.view.paintOver(); }
    if (button.dataset.line === 'clean') editor.hand.cleanUp(line.key);
    if (button.dataset.line === 'cut') editor.hand.cutLine(line.key);
    if (button.dataset.line === 'add') this.openUnder(button, `<p>Put a stage in this line</p>${this.kindRows(['check', 'claude', 'person', 'auto'])}`, (d) => { if (d.kind) this.putInLine(line.stage, line.exit, d.kind); });
  }
  private putInLine(stage: Stage, exit: Exit, kind: string): void {
    const { editor } = this;
    const { map, view } = editor;
    const to = stageOf(map, exit.to);
    if (!to) return;
    const [a, b] = [view.boxes[stage.id]!, view.boxes[to.id]!];
    const made = newStage(map, kind, stage.area, (a.x + b.x) / 2, (a.y + b.y) / 2 - view.tops[stage.area]!);
    this.put(made, `Put a stage after "${stage.name}"`, () => {
      exit.to = made.id;
      clearLine(exit);
      const out = made.exits[0];
      if (out && !refusal(map, made, out, to)) out.to = to.id;
    }, [stage.id, to.id]);
  }
}
