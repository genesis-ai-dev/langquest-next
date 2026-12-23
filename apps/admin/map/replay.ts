/**
 * The last 72 hours on the map (docs/stage-map.md): a person plays them or drags the slider, and each video and issue
 * that moved goes as a dot along the lines, from the stage it left to the stage it came to. The numbers on the stages
 * are those of the time shown. The last frame is the map as it is now.
 */
import { counted, esc, icon, stillness } from './dom';
import type { Editor } from './editor';
import { movesPerHour, Places, wayBetween, type Counts, type Move, type Past } from './moves';
import { lineLength, pointAt, tidy, type Point } from './shape';
import { marksHtml, notUpHtml } from './view';

/** How long the whole time takes to play. */
const PLAY_S = 45;
/** Most dots at one time: a big jump of the slider moves the numbers only. */
const MOST_DOTS = 160;
/** Items that move at the same moment go one after the other, so that a person sees how many there are. */
const APART_MS = 55;

interface Dot { points: Point[]; length: number; start: number; time: number; video: boolean; notUp: boolean; to: string }

export class Replay {
  on = false;
  private past: Past | null = null;
  private places: Places | null = null;
  private time = 0;
  private playing = false;
  private frame = 0;
  private lastFrame = 0;
  private dots: Dot[] = [];
  private written = '';
  private ways = new Map<string, Point[] | null>();
  private colors = { video: '', notUp: '', issue: '', edge: '' };
  /** How high the marks of each stage are now: the past keeps that height, so that no stage moves. */
  private room = new Map<string, number>();

  constructor(private readonly editor: Editor) {
    editor.el('past').addEventListener('click', () => { if (this.on) this.stop(); else this.start(); });
    const box = editor.el('replay');
    box.addEventListener('click', (ev) => {
      const does = (ev.target as Element).closest('button')?.dataset.replay;
      if (does === 'play') this.setPlaying(!this.playing);
      if (does === 'now') { this.setPlaying(false); this.goTo(this.past!.now); }
      if (does === 'close') this.stop();
    });
    box.addEventListener('input', (ev) => {
      this.setPlaying(false);
      this.goTo(Number((ev.target as HTMLInputElement).value));
    });
    box.addEventListener('keydown', (ev) => ev.stopPropagation());
  }

  /** The past from the server, and the button when there is one. */
  set(past: Past | null): void {
    this.editor.el('past').hidden = !past?.moves.length;
    // A replay that is open keeps the past it started with.
    if (!this.on) this.past = past;
  }

  private start(): void {
    const { editor, past } = this;
    if (!past) return;
    editor.closeLook();
    editor.walk.stop();
    editor.openPanel(null);
    editor.line = null;
    this.on = true;
    this.places = new Places(past);
    this.dots = [];
    this.ways.clear();
    this.room.clear();
    for (const [id, card] of editor.view.cards) for (const block of card.querySelectorAll<HTMLElement>('.wait')) this.room.set(`${id}/${block.dataset.of}`, block.querySelector('svg')!.height.baseVal.value);
    this.colors = { video: colorOf(editor.el('map'), '--blue'), notUp: colorOf(editor.el('map'), '--new'), issue: colorOf(editor.el('map'), '--orange'), edge: colorOf(editor.el('map'), '--card') };
    this.drawBox(past);
    this.state();
    editor.view.showAll();
    this.goTo(past.from);
    this.setPlaying(true);
  }
  stop(): void {
    if (!this.on) return;
    this.on = false;
    this.playing = false;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.dots = [];
    this.written = '';
    this.placeDots();
    this.editor.view.writeAgain();
    this.state();
  }
  private state(): void {
    const { editor } = this;
    const button = editor.el('past');
    button.setAttribute('aria-pressed', String(this.on));
    button.querySelector('.lab')!.textContent = this.on ? 'Stop' : 'Replay 3 days';
    editor.el('replay').hidden = !this.on;
    editor.el('map').classList.toggle('replays', this.on);
    editor.view.mark();
    editor.view.paint();
    editor.menus.drawBars();
  }

  private drawBox(past: Past): void {
    const hours = movesPerHour(past);
    const top = Math.max(1, ...hours);
    const w = 1000 / hours.length;
    const bars = hours.map((n, i) => (n ? `<rect data-hour="${i}" x="${(i * w + 1).toFixed(1)}" width="${(w - 2).toFixed(1)}" y="${(34 - Math.max(3, (34 * n) / top)).toFixed(1)}" height="${Math.max(3, (34 * n) / top).toFixed(1)}"><title>${esc(said(past.from + i * 3600))}: ${counted(n, 'move', 'moves')}</title></rect>` : '')).join('');
    this.editor.el('replay').innerHTML = `<button class="play" data-replay="play"></button><p id="replay-at" role="status"></p><div class="time"><svg viewBox="0 0 1000 34" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>`
      + `<input type="range" id="replay-time" min="${past.from}" max="${past.now}" step="60" aria-label="The last 72 hours"><div class="days">${daysHtml(past)}</div></div>`
      + `<button class="pill" data-replay="now">Now</button><button class="ic" data-replay="close" aria-label="Close the replay">${icon('close')}</button>`
      + `<p class="hint"><i class="sq"></i>a video ${past.notUp?.length ? '<i class="nu"></i>a video that is not on YouTube yet ' : ''}<i class="rd"></i>an issue${past.note ? `. ${esc(past.note)}` : ''}</p>`;
    // The dashboard's page allows no style written in HTML.
    for (const day of this.editor.el('replay').querySelectorAll<HTMLElement>('.days span')) day.style.left = `${day.dataset.left}%`;
  }
  private setPlaying(on: boolean): void {
    const { past } = this;
    if (!past || !this.on) return;
    if (on && this.time >= past.now) this.goTo(past.from);
    this.playing = on;
    this.lastFrame = performance.now();
    const button = this.editor.el('replay').querySelector<HTMLElement>('.play')!;
    button.innerHTML = icon(on ? 'pause' : 'play');
    button.setAttribute('aria-label', on ? 'Pause' : 'Play the last 72 hours');
    this.run();
  }

  // ---- time ----

  private run(): void { if (!this.frame) this.frame = requestAnimationFrame((now) => this.tick(now)); }
  private tick(now: number): void {
    this.frame = 0;
    const { past } = this;
    if (!this.on || !past || !this.editor.el('map').isConnected) return;
    if (this.playing) {
      const time = Math.min(past.now, this.time + (((now - this.lastFrame) / 1000) * (past.now - past.from)) / PLAY_S);
      this.lastFrame = now;
      this.goTo(time);
      if (time >= past.now) this.setPlaying(false);
    }
    this.dots = this.dots.filter((d) => now < d.start + d.time);
    this.write();
    this.placeDots();
    if (this.playing || this.dots.length) this.run();
  }
  private goTo(time: number): void {
    const { past, places } = this;
    if (!past || !places) return;
    const moves = places.goTo(time);
    if (time < this.time) this.dots = [];
    this.time = time;
    if (!stillness()) this.send(moves);
    const input = this.editor.el<HTMLInputElement>('replay-time');
    input.value = String(Math.round(time));
    input.setAttribute('aria-valuetext', this.isNow ? 'Now' : said(time));
    this.editor.el('replay-at').innerHTML = this.isNow ? '<b>Now</b>' : `<b>${esc(said(time))}</b> ${esc(ago(past.now - time))}`;
    const hour = Math.floor((time - past.from) / 3600);
    for (const bar of this.editor.el('replay').querySelectorAll<SVGElement>('rect')) bar.classList.toggle('on', Number(bar.dataset.hour) <= hour);
    this.editor.el('replay').querySelector<HTMLButtonElement>('[data-replay=now]')!.disabled = this.isNow;
    this.run();
  }
  private get isNow(): boolean { return !!this.past && this.time >= this.past.now - 30; }

  // ---- dots ----

  private send(moves: Move[]): void {
    const now = performance.now();
    const behind = new Map<string, number>();
    for (const [at, item, from, to] of moves.slice(-MOST_DOTS)) {
      if (this.dots.length >= MOST_DOTS || !from || !to) continue;
      const points = this.wayPoints(from, to);
      if (!points) continue;
      const key = `${from}>${to}`;
      const wait = behind.get(key) ?? 0;
      behind.set(key, wait + 1);
      const length = lineLength(points);
      this.dots.push({ points, length, start: now + wait * APART_MS, time: Math.min(3400, 700 + length * 0.75), video: item < this.past!.videos, notUp: this.places!.isNotUp(item, at), to });
    }
  }
  /** The way of a dot: along each line, and through each stage between two lines. */
  private wayPoints(from: string, to: string): Point[] | null {
    const key = `${from}>${to}`;
    const known = this.ways.get(key);
    if (known !== undefined) return known;
    const lines = wayBetween(this.editor.shown, from, to);
    let points: Point[] | null = lines ? [] : null;
    for (const line of lines ?? []) {
      const route = this.editor.view.routes[line]?.points;
      if (!route || !points) { points = null; break; }
      const last = points[points.length - 1];
      if (last) points.push([route[0]![0], last[1]]);
      points.push(...route);
    }
    if (points) points = tidy(points);
    this.ways.set(key, points);
    return points;
  }
  /** Draws the dots where they are now, on the part of the map that the screen shows. */
  placeDots(): void {
    const canvas = this.editor.el<HTMLCanvasElement>('dots');
    if (!this.on) { if (canvas.width) canvas.width = 0; return; }
    const { clientWidth: w, clientHeight: h } = this.editor.el('stage');
    const dense = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dense) || canvas.height !== Math.round(h * dense)) { canvas.width = Math.round(w * dense); canvas.height = Math.round(h * dense); }
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(dense, 0, 0, dense, 0, 0);
    g.clearRect(0, 0, w, h);
    const now = performance.now();
    const size = Math.max(4, Math.min(9, 13 * this.editor.view.camera.k));
    g.lineWidth = 1.5;
    g.strokeStyle = this.colors.edge;
    for (const dot of this.dots) {
      const t = (now - dot.start) / dot.time;
      if (t < 0 || t > 1) continue;
      const [x, y] = this.editor.view.toScreen(pointAt(dot.points, dot.length * (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2)));
      g.fillStyle = dot.notUp ? this.colors.notUp : dot.video ? this.colors.video : this.colors.issue;
      g.beginPath();
      if (dot.video) g.rect(x - size * 0.85, y - size * 0.85, size * 1.7, size * 1.7); else g.arc(x, y, size, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
  }

  // ---- numbers ----

  /** Writes how many waited at each stage. What is still on its way is not there yet. */
  private write(): void {
    const { view } = this.editor;
    if (this.isNow && !this.dots.length) {
      if (this.written !== 'now') { this.written = 'now'; for (const card of view.cards.values()) card.querySelector('.then')?.remove(); view.writeAgain(); this.writeNone(this.editor.live.youtube.none); }
      return;
    }
    const counts = this.places!.counts();
    for (const d of this.dots) {
      const c = counts[d.to];
      if (!c) continue;
      c[d.video ? 'videos' : 'issues'] -= 1;
      if (d.notUp && c.notUp) c.notUp -= 1;
    }
    this.writeNone(this.places!.notUp);
    const all = JSON.stringify(counts);
    if (all === this.written) return;
    const before = (this.written && this.written !== 'now' ? JSON.parse(this.written) : {}) as Counts;
    const whole = !this.written || this.written === 'now';
    this.written = all;
    for (const [id, card] of view.cards) {
      const c = counts[id] ?? { videos: 0, issues: 0 };
      const was = before[id] ?? { videos: 0, issues: 0 };
      if (whole || c.videos !== was.videos || c.issues !== was.issues || c.notUp !== was.notUp) this.writeCard(id, card, c);
    }
  }
  /** The number of all videos that were not on YouTube, beside the area's name. */
  private writeNone(n: number): void {
    const place = this.editor.el('areas').querySelector('.none:not(:empty)');
    const html = notUpHtml(n, 'not on YouTube yet') || notUpHtml(1, 'not on YouTube yet').replace('1 ', '0 ');
    if (place && place.innerHTML !== html) place.innerHTML = html;
  }
  private writeCard(id: string, card: HTMLElement, c: Counts[string]): void {
    let sign = '';
    for (const of of ['videos', 'issues'] as const) {
      const n = Math.max(0, c[of]);
      const block = card.querySelector<HTMLElement>(`.wait[data-of="${of}"]`);
      if (block) {
        block.querySelector('span')!.textContent = of === 'videos' ? counted(n, 'video', 'videos') : counted(n, 'issue', 'issues');
        const notUp = of === 'videos' ? Math.max(0, c.notUp ?? 0) : 0;
        block.querySelector('small')!.innerHTML = notUpHtml(notUp);
        block.querySelector('svg')!.outerHTML = marksHtml(n, of === 'issues', this.room.get(`${id}/${of}`), notUp);
      } else if (n) sign += `<u class="${of}">${n}</u>`;
    }
    let then = card.querySelector('.then');
    if (!then) { then = document.createElement('div'); then.className = 'then'; card.append(then); }
    then.innerHTML = sign;
  }
}

/** A color of the page as a canvas can use it: the light or the dark one that shows now. */
function colorOf(map: HTMLElement, name: string): string {
  const probe = map.appendChild(document.createElement('i'));
  probe.style.color = `var(${name})`;
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}
const said = (s: number) => new Date(s * 1000).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
function ago(seconds: number): string {
  const h = Math.round(seconds / 3600);
  return h < 1 ? 'less than an hour ago' : counted(h, 'hour ago', 'hours ago');
}
/** Each midnight of the person's own time, under the slider. */
function daysHtml(past: Past): string {
  const day = new Date(past.from * 1000);
  day.setHours(24, 0, 0, 0);
  let html = '';
  for (; day.getTime() / 1000 < past.now; day.setDate(day.getDate() + 1)) {
    const left = (100 * (day.getTime() / 1000 - past.from)) / (past.now - past.from);
    if (left > 4 && left < 96) html += `<span data-left="${left.toFixed(1)}">${esc(day.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }))}</span>`;
  }
  return html;
}
