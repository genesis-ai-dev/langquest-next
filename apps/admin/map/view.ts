/**
 * The map on the screen (docs/stage-map.md): the stages, their lines, the areas, and which part of the map shows.
 * It draws `editor.shown` and changes nothing in it, except that a stage with no place yet gets a free one.
 */
import { arrange } from './arrange';
import { issueCount } from './checks';
import { esc, icon } from './dom';
import type { Editor, Line } from './editor';
import { AREA_COLORS, kindOf, type Area, type Stage } from './model';
import { routeLines, type Edge, type Routes } from './route';
import { wayBetween } from './moves';
import { stillness } from './motion';
import { isFlat, junctions, pathOf, shapeOf, tidy, together, trunkOf, type Box, type Point, type Trunk } from './shape';
import { COLUMN } from './steps';
import type { Band } from './stuck';

export const STAGE_WIDTH = 216;
/** The least place of a stage in its area: the area's name is above it. */
export const TOP = 92;
const AREA_GAP = 58;
/** The room under the lowest stage of an area. */
const BELOW = 52;
const SVG = 'http://www.w3.org/2000/svg';

export interface Rect { x: number; y: number; w: number; h: number }
/** A line while a person draws it, and the corners that they set. */
export interface Ghost { points: Point[]; refused: boolean; corners?: Point[]; /** Where it joins another line. */ joint?: Point; /** Where it goes in, when the person holds it on the outline of a stage; `ports`: the usual places of that stage. */ plug?: Point | undefined; ports?: Point[] | undefined }

function arrowHead(points: readonly Point[]): string {
  const [ax, ay] = points[points.length - 2]!;
  const [x, y] = points[points.length - 1]!;
  const turn = Math.atan2(y - ay, x - ax);
  const corner = (r: number) => `${x + Math.cos(turn + r) * -13} ${y + Math.sin(turn + r) * -13}`;
  return `M${x - Math.cos(turn) * 1.5} ${y - Math.sin(turn) * 1.5}L${corner(0.46)}L${corner(-0.46)}Z`;
}

/** How many videos of a line YouTube has no film of, with the mark that the Tutorial videos page gives them. */
export const notUpHtml = (n: number, words = 'not up') => (n ? `<i class="nu"></i>${n} ${words}` : '');

/**
 * One small mark for each item, so that a queue looks as long as it is: squares for videos, dots for issues. The first
 * `notUp` have the color of a video that is not on YouTube yet: they are first in each line (server/tutorialStages.ts).
 * `bands` gives each mark the color of its time at the stage instead (signs.ts); the marks keep their size and places.
 */
export function marksHtml(count: number, round: boolean, height?: number, notUp = 0, bands?: readonly (Band | null)[]): string {
  const width = 190;
  let size = count > 220 ? 3 : count > 60 ? 5 : 8;
  const gapOf = (s: number) => (s > 3 ? 2 : 1.5);
  const rowsOf = (s: number) => Math.ceil(count / Math.floor((width + gapOf(s)) / (s + gapOf(s))));
  while (height && size > 2 && rowsOf(size) * (size + gapOf(size)) > height + 1) size -= 1;
  const step = size + gapOf(size);
  const across = Math.floor((width + gapOf(size)) / step);
  const r = size / 2;
  let d = '', first = '';
  const timed = ['', '', '', ''];
  for (let i = 0; i < count; i += 1) {
    const x = (i % across) * step;
    const y = Math.floor(i / across) * step;
    const mark = round ? `M${x} ${y + r}a${r} ${r} 0 1 0 ${size} 0a${r} ${r} 0 1 0 -${size} 0` : `M${x} ${y}h${size}v${size}h-${size}z`;
    const band = bands?.[i];
    if (typeof band === 'number') timed[band] += mark; else if (!bands && i < notUp) first += mark; else d += mark;
  }
  return `<svg width="${width}" height="${height ?? rowsOf(size) * step}" aria-hidden="true">${first ? `<path fill="var(--new)" d="${first}"/>` : ''}<path fill="var(--${bands ? 'grey' : 'c'})" d="${d}"/>${timed.map((t, band) => (t ? `<path class="b${band}" d="${t}"/>` : '')).join('')}</svg>`;
}

export class View {
  boxes: Record<string, Box> = {};
  routes: Routes = {};
  /** Where each area starts, and its height. */
  tops: Record<string, number> = {};
  private areas: Record<string, { y: number; h: number }> = {};
  private world: Rect = { x: 0, y: 0, w: 2000, h: 1600 };
  camera = { x: 0, y: 0, k: 0.5 };
  ghost: Ghost | null = null;
  /** The exit that a person moves in its stage, as its line's key. */
  heldRow: string | null = null;
  /** For the lines that go in at one place, by the number of that place (route.ts net), the points where they join. */
  private joints = new Map<number, Point[]>();
  /** How large the map was when the handles were drawn. */
  private handlesAt = 0;
  /** Where the handles of the selected line are, so that nothing covers them. */
  handles: Point[] = [];
  /** Lines that show where a dragged stage is level with another. */
  guides: [x1: number, y1: number, x2: number, y2: number][] = [];
  /** The stage or line under the pointer. */
  hot: { stage?: string; line?: string } | null = null;
  readonly cards = new Map<string, HTMLElement>();
  private heights: Record<string, number> = {};
  private drawn = new Map<HTMLElement, string>();
  /** What the routes were made from. */
  private routedFrom = '';
  private flight = 0;
  /** Off until the first drawing is done. */
  private canFly = false;
  private glideTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly editor: Editor) {}

  get stageArea(): HTMLElement { return this.editor.el('stage'); }

  /** Draws everything. `glide`: stages move softly to their places. `still`: a stage that keeps its place on the screen, when its area grows or shrinks at the top. */
  draw({ glide = false, still }: { glide?: boolean; still?: string | undefined } = {}): void {
    const { editor } = this;
    editor.check();
    const world = editor.el('world');
    const was = still && this.boxes[still]?.y;
    this.drawCards();
    this.placeNew();
    this.layOut();
    const by = typeof was === 'number' ? (this.boxes[still!]?.y ?? was) - was : 0;
    if (by) this.moveBy(0, -by * this.camera.k);
    if (by) glide = false;
    world.classList.toggle('glide', glide);
    this.route();
    if (glide) {
      clearTimeout(this.glideTimer);
      this.glideTimer = setTimeout(() => world.classList.remove('glide'), 360);
    }
    this.mark();
    editor.menus.drawBars();
  }

  /** Forgets every measured height: the words' font has come. */
  measureAgain(): void {
    this.heights = {};
    this.draw();
  }

  /** Draws each stage's words again: the replay wrote other numbers in them. */
  writeAgain(): void {
    for (const card of this.cards.values()) this.drawn.delete(card);
    this.draw();
  }

  private drawCards(): void {
    const { editor } = this;
    const live = new Set<string>();
    for (const stage of editor.shown.stages) {
      live.add(stage.id);
      let card = this.cards.get(stage.id);
      if (!card) {
        card = document.createElement('div');
        card.dataset.id = stage.id;
        card.tabIndex = 0;
        card.setAttribute('role', 'button');
        this.cards.set(stage.id, card);
        editor.el('nodes').append(card);
      }
      const html = this.cardHtml(stage);
      if (this.drawn.get(card) !== html) {
        card.innerHTML = html;
        this.drawn.set(card, html);
        delete this.heights[stage.id];
      }
      this.heights[stage.id] ??= card.offsetHeight || 150;
      const kind = kindOf(editor.shown, stage.kind);
      card.style.setProperty('--c', `var(--${kind.color})`);
      card.setAttribute('aria-label', `${kind.name}: ${stage.name}`);
    }
    for (const [id, card] of this.cards) {
      if (live.has(id)) continue;
      card.remove();
      this.cards.delete(id);
      delete this.heights[id];
      delete this.boxes[id];
    }
  }

  private cardHtml(stage: Stage): string {
    const { editor } = this;
    const map = editor.shown;
    const kind = kindOf(map, stage.kind);
    const videos = editor.live.videos[stage.id] ?? 0;
    const issues = issueCount(editor.live, stage.id);
    const found = editor.findings.filter((f) => f.stage === stage.id);
    const marks = editor.look?.marks[stage.id];
    const sign = marks ? `<em>${marks.join(' ')}</em>`
      : found.length ? `<i class="${found.some((f) => f.bad) ? 'bad' : ''}" title="${esc(found[0]!.text)}"></i>` : '';
    const waits = (n: number, words: string, round: boolean, notUp = 0) => (n ? `<div class="wait" data-of="${round ? 'issues' : 'videos'}"><span>${words}</span><small>${notUpHtml(notUp)}</small>${marksHtml(n, round, undefined, notUp, editor.signs.bands(stage.id, round))}</div>` : '');
    const videoWords = kind.like === 'end' ? `${videos} videos` : `${videos} ${videos === 1 ? 'video waits' : 'videos wait'}`;
    const exits = stage.exits.map((e) => `<li data-e="${esc(e.id)}"${this.heldRow === `${stage.id}/${e.id}` ? ' class="held"' : ''}>${esc(e.label)}<span class="port${e.to ? '' : ' open'}"></span></li>`).join('');
    // With Run now beside it, the kind of the stage has no room for who does it; the line under the name says it.
    const run = editor.videos?.run(stage.id) ?? '';
    return `<div><div class="k">${icon(kind.like)}<span>${esc(kind.name)}${kind.like === 'check' && stage.settings.by === 'Claude' && !run ? ' by Claude' : ''}</span>${run}${sign}</div>`
      + `<b>${esc(stage.name)}</b>${stage.line ? `<small>${esc(stage.line)}</small>` : ''}`
      + waits(videos, videoWords, false, editor.live.notUp?.[stage.id]) + waits(issues, `${issues} ${issues === 1 ? 'issue waits' : 'issues wait'}`, true)
      + `${exits ? `<ul>${exits}</ul>` : ''}</div>${editor.signs.flag(stage.id)}`;
  }

  // ---- places ----

  heightOf(id: string): number { return this.heights[id] ?? 160; }

  /** Stages with no place yet: a whole area in order, or one stage near where it was put. */
  private placeNew(): void {
    for (const area of this.editor.shown.areas) {
      const all = this.stagesIn(area);
      if (all.length && all.every((s) => s.unplaced === 'area')) {
        const places = arrange(all, this.heights);
        for (const s of all) { s.x = places[s.id]!.x; s.y = places[s.id]!.y + TOP + 4; delete s.unplaced; }
      }
      for (const s of all) if (s.unplaced) { this.freePlace(s); delete s.unplaced; }
    }
  }
  private stagesIn(area: Area): Stage[] { return this.editor.shown.stages.filter((s) => s.area === area.id); }

  /** Whether a stage at this place would lie on another. `but`: stages that do not count. */
  clashes(stage: Stage, x: number, y: number, but?: ReadonlySet<string>): boolean {
    const h = this.heightOf(stage.id);
    return this.editor.shown.stages.some((o) => o !== stage && o.area === stage.area && !o.unplaced && !but?.has(o.id)
      && x < o.x + STAGE_WIDTH + 30 && x + STAGE_WIDTH + 30 > o.x && y < o.y + this.heightOf(o.id) + 26 && y + h + 26 > o.y);
  }
  /** Moves a stage to the nearest place where it lies on no other. `highest`: how far up it may go. */
  freePlace(stage: Stage, highest = TOP): void {
    stage.y = Math.max(highest, stage.y);
    if (!this.clashes(stage, stage.x, stage.y)) return;
    let best = { away: Infinity, x: stage.x, y: stage.y };
    for (let i = -3; i <= 3; i += 1) {
      for (let dy = -900; dy <= 1200; dy += 30) {
        const x = stage.x + (i * COLUMN) / 2;
        const y = stage.y + dy;
        const away = Math.abs(i) * COLUMN * 0.62 + Math.abs(dy);
        if (x < 0 || y < highest || away >= best.away || this.clashes(stage, x, y)) continue;
        best = { away, x, y };
      }
    }
    stage.x = Math.round(best.x);
    stage.y = Math.round(best.y);
  }

  /**
   * Puts the areas under each other, each as high as its stages need, and every stage in its area. A stage above the
   * usual top of its area makes the area higher there: `tops` goes down by that much, and no other stage moves in it.
   */
  private layOut(): void {
    const { stages, areas } = this.editor.shown;
    let y = 0;
    this.tops = {};
    this.areas = {};
    for (const area of areas) {
      const all = this.stagesIn(area);
      const more = Math.max(0, ...all.map((s) => TOP - s.y));
      const h = more + Math.max(230, ...all.map((s) => s.y + this.heightOf(s.id) + BELOW));
      this.tops[area.id] = y + more;
      this.areas[area.id] = { y, h };
      y += h + AREA_GAP;
    }
    const left = Math.min(0, ...stages.map((s) => s.x)) - 60;
    const right = Math.max(900, ...stages.map((s) => s.x + STAGE_WIDTH));
    this.world = { x: left, y: 0, w: right - left + 74, h: y - AREA_GAP };
    this.drawAreas(areas);
    for (const s of stages) this.placeCard(s);
  }
  private drawAreas(areas: readonly Area[]): void {
    const list = this.editor.el('areas');
    while (list.children.length > areas.length) list.lastChild!.remove();
    areas.forEach((area, i) => {
      const box = (list.children[i] ?? list.appendChild(Object.assign(document.createElement('div'), { className: 'area' }))) as HTMLElement;
      const { y, h } = this.areas[area.id]!;
      box.style.setProperty('--b', `var(--a-${AREA_COLORS.includes(area.color) ? area.color : 'grey'})`);
      box.style.transform = `translate(${this.world.x}px,${y}px)`;
      box.style.width = `${this.world.w}px`;
      box.style.height = `${h}px`;
      const none = this.stagesIn(area).some((s) => s.id === 'youtube') ? this.editor.live.youtube.none : 0;
      const html = `<h2>${esc(area.name)}</h2><p>${esc(area.unit)}<span class="none">${notUpHtml(none, 'not on YouTube yet')}</span></p>`;
      if (this.drawn.get(box) !== html) { box.innerHTML = html; this.drawn.set(box, html); }
    });
  }
  /** Puts one stage where the map says, and notes where its lines start. */
  placeCard(stage: Stage): void {
    const card = this.cards.get(stage.id)!;
    const y = stage.y + this.tops[stage.area]!;
    card.style.transform = `translate(${stage.x}px,${y}px)`;
    const rows: Record<string, number> = {};
    for (const li of card.querySelectorAll('li')) rows[li.dataset.e!] = Math.round(y + li.offsetTop + li.offsetHeight / 2);
    const h = this.heightOf(stage.id);
    this.boxes[stage.id] = { x: stage.x, y, w: STAGE_WIDTH, h, enterY: y + Math.min(36, h / 2), rows };
  }
  /** Keeps the areas as they are while a stage is on its way to another place. */
  holdingAreas(work: () => void): void {
    const { tops, areas } = this;
    work();
    this.tops = tops;
    this.areas = areas;
    for (const s of this.editor.shown.stages) this.placeCard(s);
  }
  /** Whether a stage lies outside its area, with no part left in it. */
  leaves(stage: Stage): boolean {
    const [area, b] = [this.areas[stage.area]!, this.boxes[stage.id]!];
    return b.y + b.h < area.y || b.y > area.y + area.h;
  }
  /** The areas of stages that a person drags grow with them, before they let go. One stage alone can leave its area. */
  stretch(moving: readonly Stage[]): void {
    this.editor.shown.areas.forEach((area, i) => {
      const box = this.editor.el('areas').children[i] as HTMLElement;
      const mine = moving.filter((s) => s.area === area.id && !(moving.length === 1 && this.leaves(s))).map((s) => this.boxes[s.id]!);
      const { y, h } = this.areas[area.id]!;
      const top = Math.min(y, ...mine.map((b) => b.y - TOP));
      box.style.transform = `translate(${this.world.x}px,${top}px)`;
      box.style.height = `${Math.max(y + h, ...mine.map((b) => b.y + b.h + BELOW)) - top}px`;
    });
  }
  /** The area at a height of the map, and where it starts. */
  areaAt(y: number): { id: string; top: number } {
    const { areas } = this.editor.shown;
    const area = areas.find((a) => y < this.areas[a.id]!.y + this.areas[a.id]!.h + AREA_GAP / 2) ?? areas[areas.length - 1]!;
    return { id: area.id, top: this.tops[area.id]! };
  }
  stageAt(x: number, y: number, room = 10): Stage | undefined {
    return this.editor.shown.stages.find((s) => {
      const b = this.boxes[s.id];
      return b && x > b.x - room && x < b.x + b.w + room && y > b.y - room && y < b.y + b.h + room;
    });
  }

  // ---- lines ----

  edges(): Edge[] {
    return this.editor.linesOfShown().filter(({ exit }) => exit.to && this.boxes[exit.to]).map(({ key, stage, exit }) => ({
      key, from: stage.id, exit: exit.id, to: exit.to,
      ...(exit.leave ? { leave: exit.leave } : {}), ...(exit.enter ? { enter: exit.enter } : {}), ...(exit.at === undefined ? {} : { at: exit.at }), ...(exit.shape ? { shape: exit.shape } : {})
    }));
  }
  /**
   * Finds the lines' ways. A line keeps its shape, as a wire in LabVIEW does. `moving`: the stages that a person
   * drags now: their own lines follow them, and the others stay as they are.
   */
  route(moving?: ReadonlySet<string>): void {
    const edges = this.edges();
    const from = JSON.stringify([edges, this.boxes, this.tops, [...moving ?? []]]);
    if (from !== this.routedFrom) this.routes = routeLines(this.boxes, edges, this.tops, moving);
    this.routedFrom = from;
    this.paint();
  }
  /** Writes down the shape that each line of the person's map has now, so that it stays. */
  holdLines(): void {
    if (this.editor.look) return;
    for (const { key, exit } of this.editor.linesOfShown()) {
      const route = this.routes[key];
      if (!route || !exit.to) continue;
      const auto = !exit.shape || exit.shape.auto;
      exit.shape = { ...shapeOf(route.points, route.leave, route.enter, (y) => this.areaAt(y)), ...(auto ? { auto: true } : {}) };
    }
  }
  /**
   * After a stage has moved: a line that could not keep its shape gets a new way, and so does one that nobody placed
   * and that now lies on a line to another stage.
   */
  settle(ids: ReadonlySet<string>): void {
    this.route();
    const lines = this.editor.linesOfShown();
    for (const { key, stage, exit } of lines) {
      const route = this.routes[key];
      if (!route || !exit.shape) continue;
      const mine = ids.has(stage.id) || ids.has(exit.to ?? '');
      const hidden = mine && exit.shape.auto && Object.values(this.routes).some((o) => o.net !== route.net && together(o.points, route.points) > 24);
      if (!route.held || hidden) delete exit.shape;
    }
    this.route();
  }

  /** How strong a line is drawn: the selected one, those of the selected stage, or those of the stage under the pointer. */
  private strength(line: Line): '' | ' on' | ' off' {
    const { editor } = this;
    const { key, stage, exit } = line;
    const net = (k: string) => this.routes[k]?.net;
    if (editor.walk.on) return editor.walk.strength(key);
    const chosen = editor.line ?? this.hot?.line;
    if (chosen) return key === chosen || (editor.wholeWire && net(key) === net(chosen)) ? ' on' : editor.line ? ' off' : '';
    const around = editor.selected ?? this.hot?.stage;
    if (around) return stage.id === around || exit.to === around ? ' on' : ' off';
    return '';
  }

  /** The color of the stage that a line goes into: its line, arrow and dots have it too. */
  private colorOf(to: Stage): string { return kindOf(this.editor.shown, to.kind).color; }

  paint(): void {
    const { editor } = this;
    const lines = editor.linesOfShown().filter(({ key, exit }) => exit.to && this.routes[key]);
    const order = { ' off': 0, '': 1, ' on': 2 };
    const drawn = lines.map((line) => ({ line, strength: this.strength(line) })).sort((a, b) => order[a.strength] - order[b.strength]);
    this.joints = this.jointsOf(lines);
    let html = '';
    let tags = '';
    const { marked } = editor;
    for (const { line, strength } of drawn) {
      const { points } = this.routes[line.key]!;
      const to = editor.stage(line.exit.to)!;
      const across = line.stage.area !== to.area;
      const cls = `${across ? ' x' : ''}${strength}${marked?.lines.has(line.key) ? ' new' : ''} c-${this.colorOf(to)}`;
      html += `<path class="w${cls}" d="${pathOf(points, 9, this.joints.get(this.routes[line.key]!.net))}"/><path class="head${cls}" d="${arrowHead(points)}"/><path class="hit" data-k="${esc(line.key)}" d="${pathOf(points)}"/>`;
      // The handles of the selected line need its place.
      if (across && strength !== ' off' && !(editor.line === line.key && editor.free)) tags += this.tagHtml(points, line.stage, to);
    }
    editor.el('wires').innerHTML = html + this.jointsHtml(drawn) + this.brokenHtml()
      + editor.signs.linesHtml((key) => { const line = this.routes[key] && editor.lineOf(key); return line ? { d: pathOf(this.routes[key]!.points, 9), off: this.strength(line) === ' off' } : null; }) + tags;
    for (const { key, stage, exit } of lines) {
      this.cards.get(stage.id)?.querySelector(`li[data-e="${CSS.escape(exit.id)}"] .port`)?.classList.toggle('left', this.routes[key]!.leave === 'left');
    }
    this.paintOver();
  }
  private jointsOf(lines: readonly Line[]): Map<number, Point[]> {
    const wires = new Map<number, Point[][]>();
    for (const { key } of lines) { const { net, points } = this.routes[key]!; wires.set(net, [...(wires.get(net) ?? []), points]); }
    return new Map([...wires].map(([net, wire]) => [net, wire.length > 1 ? junctions(wire) : []]));
  }
  /** A dot where lines join, so that nobody takes a crossing for a joint. */
  private jointsHtml(drawn: readonly { line: Line; strength: string }[]): string {
    return [...this.joints].map(([net, points]) => {
      const strength = strongest(drawn.filter((d) => this.routes[d.line.key]!.net === net).map((d) => d.strength));
      const to = this.editor.stage(drawn.find((d) => this.routes[d.line.key]!.net === net)?.line.exit.to);
      return points.map(([x, y]) => `<circle class="joint${strength} c-${to ? this.colorOf(to) : 'grey'}" data-net="${net}" cx="${x}" cy="${y}" r="4.5"/>`).join('');
    }).join('');
  }
  /** A part of a line, with all that moves with it: the parts of the lines that go through the point where the person holds it. */
  trunk(key: string, part: number, at: Point | null = this.editor.lineAt, alone = this.editor.alone): Trunk {
    const { net, points: mine } = this.routes[key]!;
    const along = at?.[isFlat(mine[part - 1]!, mine[part]!) ? 0 : 1];
    return trunkOf(new Map(Object.entries(this.routes).filter(([k, r]) => (alone ? k === key : r.net === net)).map(([k, r]) => [k, r.points])), key, part, along);
  }
  /** A held part as a path. It stops before a round corner, and goes to the middle of a dot. */
  private trunkPath(key: string, part: number): string {
    const { flat, at, ...ends } = this.trunk(key, part);
    const joints = this.joints.get(this.routes[key]!.net) ?? [];
    const short = (end: number) => (joints.some(([x, y]) => Math.hypot(x - (flat ? end : at), y - (flat ? at : end)) < 1.5) ? 0 : Math.min(9, (ends.hi - ends.lo) / 3));
    const [lo, hi] = [ends.lo + short(ends.lo), ends.hi - short(ends.hi)];
    return pathOf(flat ? [[lo, at], [hi, at]] : [[at, lo], [at, hi]]);
  }
  /** An exit that goes nowhere: a short broken line with a red cross, as for a broken wire in LabVIEW. */
  private brokenHtml(): string {
    return this.editor.linesOfShown().filter(({ exit }) => !exit.to).map(({ stage, exit }) => {
      const box = this.boxes[stage.id];
      const y = box?.rows[exit.id];
      if (!box || y === undefined) return '';
      const x = box.x + box.w;
      return `<path class="w broken" d="M${x} ${y}h38"/><path class="cross" d="M${x + 17} ${y - 6}l12 12m0 -12l-12 12"/>`;
    }).join('');
  }
  /** What a line from one area to another means, written on its longest flat part. */
  private tagHtml(points: readonly Point[], from: Stage, to: Stage): string {
    let best = { length: 0, x: 0, y: 0 };
    points.forEach((q, i) => {
      const p = points[i - 1];
      if (p && isFlat(p, q) && Math.abs(p[0] - q[0]) > best.length) best = { length: Math.abs(p[0] - q[0]), x: (p[0] + q[0]) / 2, y: p[1] };
    });
    const area = this.editor.shown.areas.find((a) => a.id === to.area)!;
    const words = to.area === 'issues' && from.area === 'videos' ? 'becomes an issue' : to.area === 'videos' && from.area === 'issues' ? 'film the videos again' : `goes to ${area.name}`;
    const width = words.length * 7.9 + 26;
    if (best.length < width * 0.7) return '';
    return `<rect class="tag c-${this.colorOf(to)}" x="${best.x - width / 2}" y="${best.y - 15}" width="${width}" height="30" rx="15"/><text class="tagt" x="${best.x}" y="${best.y + 5}">${esc(words)}</text>`;
  }

  /** What is over the lines: the handles of the selected line, a line being pulled, and the guides of a drag. */
  paintOver(): void {
    const { editor } = this;
    let html = '';
    const route = editor.line ? this.routes[editor.line] : undefined;
    if (route && editor.free && !this.ghost) {
      const { points } = route;
      const part = editor.linePart;
      const held = part && points[part] ? this.trunkPath(editor.line!, part) : '';
      if (held) html += `<path class="held" d="${held}"/>`;
      html += `<path class="ants" d="${held || pathOf(points, 9, this.joints.get(route.net))}"/>`;
      html += this.handlesHtml(editor.line!, points);
    }
    if (this.ghost) {
      const { points, refused, corners = [], joint, plug, ports = [] } = this.ghost;
      html += `<path class="w ${refused ? 'no' : 'new'}" d="${pathOf(points, 9, joint && [joint])}"/><path class="head new" d="${arrowHead(points)}"/>${corners.map(([x, y]) => `<circle class="corner" cx="${x}" cy="${y}" r="4"/>`).join('')}`;
      html += ports.map((p) => knob('port-at', p, '<circle r="3.5"/>')).join('') + (plug ? knob('plug', plug, '<circle r="8"/>') : '');
    }
    for (const [x1, y1, x2, y2] of this.guides) html += `<line class="guide" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    editor.el('over').innerHTML = html;
    editor.el('wires').classList.toggle('drawing', !!this.ghost);
    editor.menus.placeLineTools();
  }
  /**
   * What a person can hold on the selected line, as in draw.io: its two ends, the middle of each part, each corner, and
   * on a long part two more points that break it in two. They have one size on the screen, however small the map is, so
   * a part with no room for them has none.
   */
  private handlesHtml(key: string, points: readonly Point[]): string {
    const { k } = this.camera;
    const last = points.length - 1;
    const size = (i: number) => (Math.abs(points[i]![0] - points[i - 1]![0]) + Math.abs(points[i]![1] - points[i - 1]![1])) * k;
    let html = '';
    this.handlesAt = k;
    this.handles = [points[0]!, points[last]!];
    const hold = (cls: string, at: Point, shape: string, data: string) => { this.handles.push(at); return knob(cls, at, shape, data); };
    for (let i = 1; i <= last; i += 1) {
      const [a, b] = [points[i - 1]!, points[i]!];
      const flat = isFlat(a, b);
      const at = (share: number): Point => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
      const way = flat ? 'flat' : 'upright';
      if (size(i) > 120) for (const half of [1, 2]) if (this.trunk(key, i, at(half === 1 ? 0.25 : 0.75)).on.length < 2) html += hold(`step ${way}`, at(half === 1 ? 0.25 : 0.75), '<circle r="4.5"/>', `data-part="${i}" data-half="${half}"`);
      if (size(i) > 30) html += hold(`mid ${way}`, at(0.5), flat ? '<rect x="-9" y="-4" width="18" height="8" rx="4"/>' : '<rect x="-4" y="-9" width="8" height="18" rx="4"/>', `data-part="${i}"`);
      if (i < last && size(i) > (i === 1 ? 22 : 16) && size(i + 1) > (i + 1 === last ? 22 : 16)) html += hold('turn', b, '<rect x="-5" y="-5" width="10" height="10" rx="2.5"/>', `data-turn="${i}"`);
    }
    return html + knob('end', points[0]!, '<circle r="7"/>', 'data-end="start"') + knob('end', points[last]!, '<circle r="7"/>', 'data-end="end"');
  }
  /** Changes only how strong the lines are, so that the line under the pointer stays the same element. */
  paintStrength(): void {
    for (const hit of this.editor.el('wires').querySelectorAll<SVGPathElement>('.hit')) {
      const line = this.editor.lineOf(hit.dataset.k ?? null);
      if (!line) continue;
      const strength = this.strength(line);
      for (const el of drawnParts(hit)) setStrength(el, strength);
    }
    const lines = this.editor.linesOfShown();
    for (const joint of this.editor.el('wires').querySelectorAll<SVGCircleElement>('.joint')) setStrength(joint, strongest(lines.filter(({ key }) => String(this.routes[key]?.net) === joint.dataset.net).map((l) => this.strength(l))));
  }
  /** Gives one line on the screen a class: `off` while its end is on the way, `new` when a stage can go into it. */
  classLine(key: string, cls: string, on = true): void {
    for (const hit of this.editor.el('wires').querySelectorAll<SVGPathElement>('.hit')) if (hit.dataset.k === key) for (const el of drawnParts(hit)) el.classList.toggle(cls, on);
  }

  /** The marks on the stages: selected, wrong, new, on the way of the walk. */
  mark(): void {
    const { editor } = this;
    const bad = new Set(editor.findings.filter((f) => f.bad).map((f) => f.stage));
    const { marked } = editor;
    editor.el('map').classList.toggle('locked', !editor.free);
    editor.el('map').classList.toggle('signs', editor.signs.on);
    for (const [id, card] of this.cards) {
      const kind = kindOf(editor.shown, editor.stage(id)!.kind);
      const has = (cls: string, on: boolean | undefined) => (on ? ` ${cls}` : '');
      card.className = `n ${kind.like}${has('sel', editor.selected === id || editor.group.has(id) || editor.walk.isAt(id))}${has('bad', !editor.look && bad.has(id))}${has('glow', editor.glowing.has(id))}${editor.signs.ring(id)}`
        + `${has('off', editor.walk.on && !editor.walk.visits(id))}${has('add', marked?.added.has(id))}${has('mod', marked?.changed.has(id))}${has('gone', marked?.gone?.has(id))}`;
    }
  }

  // ---- the camera ----

  private place(): void {
    const { x, y, k } = this.camera;
    this.editor.el('world').style.transform = `translate(${x}px,${y}px) scale(${k})`;
    this.editor.el('world').style.setProperty('--z', String(1 / k));
    if (this.editor.line && this.handlesAt !== k) this.paintOver(); else this.editor.menus.placeLineTools();
    this.editor.replay.placeDots();
  }
  /** Goes softly to a place, unless the person asked their device for less motion. */
  private fly(to: { x: number; y: number; k: number }): void {
    this.stopFlight();
    if (stillness() || !this.canFly) { this.camera = to; this.place(); return; }
    const from = { ...this.camera };
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 320);
      const e = 1 - (1 - t) ** 3;
      this.camera = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k + (to.k - from.k) * e };
      this.place();
      if (t < 1) this.flight = requestAnimationFrame(step);
    };
    this.flight = requestAnimationFrame(step);
  }
  stopFlight(): void { cancelAnimationFrame(this.flight); }
  letFly(): void { this.canFly = true; }

  private frame(r: Rect, most = 1.1): void {
    const { width, height } = this.stageArea.getBoundingClientRect();
    if (!width || !height) return;
    const h = height - this.editor.menus.barHeight();
    const k = Math.max(0.06, Math.min(most, (width - 28) / r.w, (h - 22) / r.h));
    this.fly({ k, x: (width - r.w * k) / 2 - r.x * k, y: (h - r.h * k) / 2 - r.y * k + 8 });
  }
  showAll(): void { this.frame(this.world); }
  /** Brings stages into view, and keeps the size when they are easy to read. */
  show(ids: readonly string[], room = 170): void {
    const boxes = ids.map((id) => this.boxes[id]).filter((b): b is Box => !!b);
    if (!boxes.length) return;
    const x = Math.min(...boxes.map((b) => b.x)) - room;
    const y = Math.min(...boxes.map((b) => b.y)) - room / 2;
    this.frame({ x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) + room - x, h: Math.max(...boxes.map((b) => b.y + b.h)) + room / 2 - y }, Math.max(0.8, Math.min(this.camera.k, 1.1)));
  }
  zoom(by: number, at?: Point): void {
    this.stopFlight();
    const { width, height } = this.stageArea.getBoundingClientRect();
    const [cx, cy] = at ?? [width / 2, height / 2];
    const c = this.camera;
    const k = Math.min(2.2, Math.max(0.06, c.k * by));
    this.camera = { x: cx - ((cx - c.x) * k) / c.k, y: cy - ((cy - c.y) * k) / c.k, k };
    this.place();
  }
  moveBy(dx: number, dy: number): void { this.moveTo(this.camera.x + dx, this.camera.y + dy); }
  moveTo(x: number, y: number): void {
    this.camera = { ...this.camera, x, y };
    this.place();
  }
  /** A place on the screen, on the map. */
  toMap(ev: { clientX: number; clientY: number }): Point {
    const r = this.stageArea.getBoundingClientRect();
    return [(ev.clientX - r.left - this.camera.x) / this.camera.k, (ev.clientY - r.top - this.camera.y) / this.camera.k];
  }
  /** A place on the map, inside the map's part of the page. */
  toScreen([x, y]: Point): Point { return [x * this.camera.k + this.camera.x, y * this.camera.k + this.camera.y]; }

  /** The way of a dot from one stage to another: along each line, and through each stage between two lines. Null when no lines lead there. */
  wayPoints(from: string, to: string): { lines: string[]; points: Point[] } | null {
    const lines = wayBetween(this.editor.shown, from, to);
    return lines?.every((key) => this.routes[key]) ? { lines, points: this.joined(lines) } : null;
  }
  joined(lines: readonly string[]): Point[] {
    const points: Point[] = [];
    for (const key of lines) {
      const route = this.routes[key]!.points;
      const last = points[points.length - 1];
      if (last) points.push([route[0]![0], last[1]]);
      points.push(...route);
    }
    return tidy(points);
  }

  svg(name: string): SVGElement { return document.createElementNS(SVG, name); }
}

/** Something of one size on the screen at a point of the map, with room round it for a finger. */
const knob = (cls: string, [x, y]: Point, shape: string, data = '') => `<g transform="translate(${x} ${y})"><g class="knob ${cls}" ${data}>${data ? '<circle class="room" r="11"/>' : ''}${shape}</g></g>`;
const strongest = (all: string[]) => [' on', '', ' off'].find((s) => all.includes(s)) ?? '';
function setStrength(el: Element, strength: string): void {
  el.classList.toggle('on', strength === ' on');
  el.classList.toggle('off', strength === ' off');
}
/** The line and the arrow head that belong to the wide line a pointer can hit. */
function drawnParts(hit: SVGPathElement): Element[] {
  const head = hit.previousElementSibling;
  const line = head?.previousElementSibling;
  return [line, head].filter((e): e is Element => !!e);
}
