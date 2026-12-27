/**
 * "Follow one issue" (docs/stage-map.md): a person searches the team's issues, chooses one, and watches the way that
 * it went over the map, from its source to where it is now. The side panel has the list, and then each stage with its
 * time; the box under the map plays the way and goes one step at a time.
 */
import { counted, esc, icon, isPhone } from './dom';
import { stillness } from './motion';
import type { Editor } from './editor';
import type { IssueLine, IssueWay } from './host';
import { lineLength, pointAt, type Point } from './shape';
import { findIssues, stayed, summary, withNow, wordsOf } from './way';

/** So many issues at first, and with each "Show more". */
const SOME = 40;
/** The pace: how long a person can read a step, and the longest time of a whole way. */
const READ_MS = 1500;
const WHOLE_MS = 75_000;
/** The most lines of one step: from Claude's work to an issue that is Live. */
const MOST_LINES = 7;

/** One step on the map: the lines that lead to its stage, and the way of the tag along them. No points: no line leads there. */
interface Leg { lines: string[]; points: Point[] }

export class Walk {
  private issues: IssueLine[] | null = null;
  private fault = '';
  private words = '';
  private most = SOME;
  /** The issue that a person chose, while its way is read. */
  private asked: number | null = null;
  private way: IssueWay | null = null;
  /** The stage whose list the person came from: the way back goes there. */
  private cameFrom: string | null = null;
  private legs: Leg[] = [];
  private lines = new Set<string>();
  /** Each stage on the way, with how many times the issue came to it. */
  private stages = new Map<string, number>();
  /** The step that shows. */
  private at = 0;
  private playing = false;
  private frame = 0;
  private moving: { from: number; ms: number } | null = null;
  private restUntil = 0;

  constructor(private readonly editor: Editor) {
    editor.el('follow').addEventListener('click', () => this.press({ follow: editor.panelName === 'follow' ? 'stop' : 'open' }));
    editor.el('walk').addEventListener('click', (ev) => { const d = (ev.target as Element).closest('button')?.dataset; if (d?.follow) this.press(d); });
    editor.el('walk').addEventListener('keydown', (ev) => { if (ev.key !== 'Escape') ev.stopPropagation(); });
    editor.el('walk').addEventListener('input', (ev) => { this.setPlaying(false); this.goTo(Number((ev.target as HTMLInputElement).value)); });
    editor.el('body').addEventListener('input', (ev) => {
      if ((ev.target as Element).id !== 'find-issue') return;
      this.words = (ev.target as HTMLInputElement).value;
      this.most = SOME;
      editor.el('found').innerHTML = this.foundHtml();
    });
  }

  /** Whether the way of an issue is on the map. */
  get on(): boolean { return this.way !== null; }
  strength(line: string): '' | ' on' | ' off' { return this.legs[this.at]?.lines.includes(line) ? ' on' : this.lines.has(line) ? '' : ' off'; }
  visits(stage: string): boolean { return this.stages.has(stage); }
  isAt(stage: string): boolean { return !this.moving && this.way?.steps[this.at]?.to === stage; }

  /** Ends it: the map is as before. */
  stop(): void {
    this.asked = this.cameFrom = null;
    if (!this.way) return;
    const { editor } = this;
    this.playing = false;
    this.moving = null;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.way = null;
    this.legs = [];
    this.lines.clear();
    this.stages.clear();
    editor.el('walk').hidden = true;
    editor.el('rider').hidden = true;
    for (const badge of editor.el('nodes').querySelectorAll('.times')) badge.remove();
    this.paint();
    editor.menus.drawBars();
  }
  /** Back from an issue to the list. Answers false when no issue is open. */
  back(): boolean {
    if (!this.way && this.asked === null) return false;
    const from = this.cameFrom;
    this.stop();
    if (from && this.editor.stage(from)) { this.editor.select(from); this.editor.view.showAll(); return true; }
    this.editor.panel.draw();
    this.toSearch();
    this.editor.view.showAll();
    return true;
  }
  /** A phone's keyboard comes only when the person presses the field. */
  private toSearch(): void { if (!isPhone(this.editor.el('map').clientWidth)) this.editor.el('find-issue').focus(); }
  /** A press on a stage of the map goes to the next time that the issue was there. */
  lead(stage: string | null): void {
    const steps = this.way?.steps ?? [];
    const there = steps.flatMap((s, i) => (s.to === stage ? [i] : []));
    const next = there.find((i) => i > this.at) ?? there[0];
    if (next === undefined) return;
    this.setPlaying(false);
    this.goTo(next);
  }

  press(d: DOMStringMap | { follow: string }): void {
    const { editor } = this;
    const [does, n] = (d.follow ?? '').split(' ');
    if (does === 'open') { this.words = ''; this.most = SOME; editor.replay.stop(); editor.openPanel('follow'); void this.load(); this.toSearch(); }
    if (does === 'stop') editor.openPanel(null);
    if (does === 'list') this.back();
    if (does === 'more') { this.most += SOME; editor.el('found').innerHTML = this.foundHtml(); }
    if (does === 'issue') void this.choose(Number(n));
    if (does === 'step') { this.setPlaying(false); this.goTo(Number(n)); }
    if (does === 'by') { this.setPlaying(false); this.goTo(this.at + Number(n)); }
    if (does === 'play') { if (!this.playing && this.isLast) this.goTo(0); this.setPlaying(!this.playing); }
  }

  // ---- the list ----

  private async load(): Promise<void> {
    try { this.issues = await this.editor.host.issues(); this.fault = ''; } catch (e) { this.fault = e instanceof Error ? e.message : 'no answer'; }
    const list = this.editor.root.getElementById('found');
    if (list) list.innerHTML = this.foundHtml();
  }
  html(): string {
    if (this.way) return this.wayHtml(this.way);
    return `<input id="find-issue" type="search" autocomplete="off" placeholder="Search: LAN-594, or words of the title" aria-label="Search the issues" value="${esc(this.words)}"><div id="found">${this.foundHtml()}</div>`;
  }
  private foundHtml(): string {
    if (this.asked !== null) return `<p class="hint" role="status">Reading the way of LAN-${this.asked}…</p>`;
    if (!this.issues) return `<p class="hint" role="status">${this.fault ? `The issues are not here: ${esc(this.fault)}` : 'Reading the issues…'}</p>`;
    const found = findIssues(this.issues, this.words);
    if (!found.length) return '<p class="hint" role="status">No issue has these words.</p>';
    const rows = found.slice(0, this.most).map((i) => `<button class="rev" data-follow="issue ${i.n}"><time>${esc(dayOf(i.changed))}</time><span>${esc(i.title)}<small>LAN-${i.n} · ${esc(i.state)}</small></span></button>`).join('');
    return `<p class="hint">${this.words.trim() ? counted(found.length, 'issue', 'issues') : 'Choose an issue to watch the way that it went. The last changed is first.'}</p>${rows}${found.length > this.most ? '<button class="add" data-follow="more">Show more</button>' : ''}`;
  }

  // ---- one issue ----

  /** The way of an issue from the list of a stage (waits.ts). */
  open(n: number, from: string | null): void {
    this.words = '';
    this.asked = n;
    this.editor.openPanel('follow');
    this.cameFrom = from;
    void this.choose(n);
  }

  private async choose(n: number): Promise<void> {
    const { editor } = this;
    this.asked = n;
    editor.el('found').innerHTML = this.foundHtml();
    let way: IssueWay;
    try { way = await editor.host.issueWay(n); } catch (e) {
      if (this.asked !== n) return;
      editor.say(`The way of LAN-${n} is not here: ${e instanceof Error ? e.message : 'no answer'}`);
      if (this.cameFrom) { this.back(); return; }
      this.asked = null;
      editor.panel.draw();
      return;
    }
    // The person went on to something else.
    if (this.asked !== n || editor.panelName !== 'follow') return;
    this.asked = null;
    this.start({ ...way, steps: withNow(way, editor.live.issues) });
  }
  private start(way: IssueWay): void {
    const { editor } = this;
    editor.selected = editor.line = null;
    this.way = way;
    this.legs = this.legsOf(way);
    this.lines = new Set(this.legs.flatMap((l) => l.lines));
    this.stages = new Map([[way.from, 1]]);
    for (const s of way.steps) this.stages.set(s.to, (this.stages.get(s.to) ?? 0) + 1);
    // The stages between two records are on the way too.
    for (const key of this.lines) for (const id of [key.slice(0, key.lastIndexOf('/')), editor.lineOf(key)!.exit.to!]) if (!this.stages.has(id)) this.stages.set(id, 0);
    for (const [id, times] of this.stages) {
      if (times < 2) continue;
      const badge = Object.assign(document.createElement('div'), { className: 'times', textContent: `${times} times` });
      editor.view.cards.get(id)?.append(badge);
    }
    this.drawBox(way);
    editor.el('rider').textContent = `LAN-${way.n}`;
    editor.el('rider').hidden = false;
    if (isPhone(editor.el('map').clientWidth)) editor.panel.setOpen(false);
    editor.menus.drawBars();
    editor.panel.draw();
    // The row that the person pressed is gone: the space bar plays, and Escape goes back to the list.
    editor.el('walk').querySelector<HTMLElement>('.play')!.focus({ preventScroll: true });
    this.goTo(0, true);
    editor.view.show([...this.stages.keys()], 60);
    if (!stillness()) this.setPlaying(true);
  }
  /** The way of each step over the map that shows. A stage that this map does not have has no way. */
  private legsOf(way: IssueWay): Leg[] {
    const { view } = this.editor;
    const been = [way.from];
    return way.steps.map((step) => {
      const from = been[been.length - 1]!;
      if (step.to === from) return { lines: [], points: [] };
      // From where it was. If no line goes from there, or only a long way round, from the last stage before it that has
      // a way: a problem that comes back does so from "Is the problem gone?".
      const ways = [...new Set([...been].reverse())].flatMap((start) => {
        const stops = [start, ...(step.via && step.via !== start ? [step.via] : []), step.to];
        const parts = stops.slice(1).map((to, i) => view.wayPoints(stops[i]!, to));
        const lines = parts.flatMap((p) => p?.lines ?? []);
        // An issue does not go round through the films of the videos to come back to its own part of the map.
        const areas = [this.areaOf(start), this.areaOf(step.to)];
        return parts.some((p) => !p) || lines.some((key) => !areas.includes(this.areaOf(this.editor.lineOf(key)!.exit.to!))) ? [] : [lines];
      });
      const lines = ways.find((w) => w.length <= MOST_LINES) ?? ways.sort((a, b) => a.length - b.length)[0] ?? [];
      been.push(...lines.map((key) => this.editor.lineOf(key)!.exit.to!));
      if (!lines.length) been.push(step.to);
      return { lines, points: view.joined(lines) };
    });
  }
  private areaOf(stage: string): string | undefined { return this.editor.stage(stage)?.area; }
  private wayHtml(way: IssueWay): string {
    const { editor } = this;
    const rows = way.steps.map((s, i) => {
      const next = way.steps[i + 1];
      const long = (next?.at ?? Date.now() / 1000) - s.at;
      const last = !next && way.closed ? '' : next ? ` ${stayed(long)} here.` : s.k === 'now' ? '' : ` Here since then: ${stayed(long)}.`;
      return `<button class="rev" data-follow="step ${i}"><time>${esc(dayOf(s.at))}<br>${esc(clockOf(s.at))}</time><span><b>${esc(this.nameOf(s.to))}</b><small>${esc(wordsOf(s))}${s.pr ? ` Pull request ${s.pr}.` : ''}${esc(last)}</small></span></button>`;
    }).join('');
    return `<button class="quiet" data-follow="list">${icon('hide')}${this.cameFrom ? esc(this.nameOf(this.cameFrom)) : 'All issues'}</button><h3 class="way"><a href="${esc(editor.host.issueLink(way.n))}">LAN-${way.n}</a> ${esc(way.title)}</h3>`
      + `${editor.looks.aboutHtml(way.n)}<p>${esc(summary(way, (id) => this.nameOf(id)))}</p>${rows}<p class="hint">The times are from the records of the issue. Between two records, the map shows the shortest way.</p>`;
  }
  private nameOf(stage: string): string { return this.editor.stage(stage)?.name ?? this.editor.today.stages.find((s) => s.id === stage)?.name ?? 'A stage that is not on this map'; }

  private drawBox(way: IssueWay): void {
    const box = this.editor.el('walk');
    box.hidden = false;
    box.innerHTML = `<button class="play" data-follow="play"></button><p id="walk-at" role="status"></p><input type="range" min="0" max="${way.steps.length - 1}" step="1" aria-label="The steps of LAN-${way.n}">`
      + `<div><button class="ic" data-follow="by -1" aria-label="The step before">${icon('hide')}</button><button class="ic" data-follow="by 1" aria-label="The next step">${icon('hide')}</button><button class="ic" data-follow="list" aria-label="Back to the list">${icon('close')}</button></div>`;
    this.playButton();
  }
  private playButton(): void {
    const button = this.editor.el('walk').querySelector<HTMLElement>('.play');
    if (!button) return;
    button.innerHTML = icon(this.playing ? 'pause' : 'play');
    button.setAttribute('aria-label', this.playing ? 'Pause' : 'Play the way of the issue');
  }
  private get isLast(): boolean { return !!this.way && this.at >= this.way.steps.length - 1; }

  /** Shows a step. The tag goes there along its lines when the way plays or a person goes one step on. */
  private goTo(i: number, start = false): void {
    const { way, editor } = this;
    if (!way) return;
    const was = this.at;
    this.at = Math.max(0, Math.min(way.steps.length - 1, i));
    const points = this.legs[this.at]!.points;
    const length = lineLength(points);
    this.moving = (start || this.at === was + 1) && points.length && !stillness() ? { from: performance.now(), ms: Math.min(3000, 600 + length * 0.7) * this.pace } : null;
    this.restUntil = performance.now() + (this.moving?.ms ?? 0) + READ_MS * this.pace;
    const step = way.steps[this.at]!;
    editor.el('walk-at').innerHTML = `<b>${esc(this.nameOf(step.to))}</b> ${esc(`${dayOf(step.at)}, ${clockOf(step.at)}`)}<br>${esc(wordsOf(step))} <span>${this.at + 1} of ${way.steps.length}</span>`;
    const input = editor.el('walk').querySelector('input')!;
    input.value = String(this.at);
    input.setAttribute('aria-valuetext', this.nameOf(step.to));
    const [before, after] = editor.el('walk').querySelectorAll<HTMLButtonElement>('[data-follow^=by]');
    before!.disabled = this.at === 0;
    after!.disabled = this.isLast;
    for (const row of editor.el('body').querySelectorAll<HTMLElement>('[data-follow^=step]')) {
      const now = row.dataset.follow === `step ${this.at}`;
      row.setAttribute('aria-current', String(now));
      if (now) row.scrollIntoView({ block: 'nearest' });
    }
    this.paint();
    this.placeRider(performance.now());
    this.run();
  }
  /** A long way plays faster, so that a person sees all of it. */
  private get pace(): number { return Math.min(1, WHOLE_MS / (this.legs.length * (READ_MS + 1400))); }

  private setPlaying(on: boolean): void {
    if (!this.way) return;
    this.playing = on;
    if (on) this.restUntil = Math.max(this.restUntil, performance.now() + 300);
    this.playButton();
    this.run();
  }
  private run(): void { if (!this.frame && (this.playing || this.moving)) this.frame = requestAnimationFrame((now) => this.tick(now)); }
  private tick(now: number): void {
    this.frame = 0;
    if (!this.way || !this.editor.el('map').isConnected) return;
    if (this.moving) {
      if (now >= this.moving.from + this.moving.ms) { this.moving = null; this.editor.view.mark(); }
      this.placeRider(now);
    } else if (this.playing && now >= this.restUntil) {
      if (this.isLast) this.setPlaying(false); else this.goTo(this.at + 1);
    }
    this.run();
  }
  /** Puts the tag with the issue's number on its place: on a line, or on the stage where the issue is. */
  private placeRider(now: number): void {
    const { editor, moving } = this;
    const rider = editor.el('rider');
    const points = this.legs[this.at]?.points ?? [];
    let place: Point | undefined;
    if (moving && points.length) {
      const t = Math.max(0, Math.min(1, (now - moving.from) / moving.ms));
      place = pointAt(points, lineLength(points) * t * t * (3 - 2 * t));
    } else {
      const box = editor.view.boxes[this.way!.steps[this.at]!.to];
      if (box) place = [box.x + box.w / 2, box.y];
    }
    rider.hidden = !place;
    rider.classList.toggle('rests', !moving);
    if (place) { rider.style.left = `${place[0]}px`; rider.style.top = `${place[1]}px`; }
  }
  private paint(): void { this.editor.view.mark(); this.editor.view.paint(); }
}

const dayOf = (s: number) => new Date(s * 1000).toLocaleDateString([], { month: 'short', day: 'numeric' });
const clockOf = (s: number) => new Date(s * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
