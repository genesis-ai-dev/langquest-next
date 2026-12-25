/**
 * "Show throughput" (docs/stage-map.md), off until a person turns it on: the signs of stuck work on today's map. How
 * long each issue and video waits, how much work went along each line and came back, and the stages to look at first.
 * Green is good, and a darker red is worse; the color of a kind of stage is only in its small icon while the signs
 * show. A draft is a plan, so it has the colors of the kinds and no signs.
 */
import { counted, esc, isPhone } from './dom';
import type { Editor } from './editor';
import type { Waits } from './host';
import { likeOf } from './model';
import { alarmsOf, bandOf, DAY, rowsOf, shareBand, short, trafficOf, type Alarm, type Band, type Row } from './stuck';

const TIMES = ['under 2 days', '2 to 7 days', '1 to 4 weeks', 'more than 4 weeks'];
const BACK = ['under 20%', '20 to 40%', '40 to 70%', 'over 70%'];
const KEPT = 'lq-map-signs';

export class Signs {
  private waits: Waits | null = null;
  /** The button above the map: the browser remembers it. */
  private wanted = false;
  private rows = new Map<string, Row[]>();
  private alarms: Alarm[] = [];
  private traffic: ReturnType<typeof trafficOf> = new Map();
  private most = 1;

  constructor(private readonly editor: Editor) {
    try { this.wanted = localStorage.getItem(KEPT) === 'on'; } catch { /* as if nothing was kept */ }
    editor.el('throughput').addEventListener('click', () => this.want(!this.wanted));
  }

  get isWanted(): boolean { return this.wanted; }
  /** Whether the stages of today's map have them. */
  private get onStages(): boolean { const { editor } = this; return this.wanted && !!this.waits && editor.drafts.open === 'today' && !editor.look; }
  /** Whether the whole map shows them. A replay and the way of one issue need the lines for themselves. */
  get on(): boolean { return this.onStages && this.editor.free; }

  set(waits: Waits | null): void {
    const { editor } = this;
    this.waits = waits;
    this.rows.clear();
    for (const s of editor.today.stages) {
      if (['source', 'end'].includes(likeOf(editor.today, s))) continue;
      const rows = rowsOf(s.id, Object.values(editor.live.issues[s.id] ?? {}).flat(), waits);
      if (rows.length) this.rows.set(s.id, rows);
    }
    this.alarms = waits ? alarmsOf(this.rows, waits, Date.now() / 1000) : [];
    this.traffic = waits ? trafficOf(editor.today, waits.flow) : new Map();
    this.most = Math.max(1, ...[...this.traffic.values()].map((f) => f.all));
    this.drawButton();
    editor.top.fit();
    if (this.on && !editor.panelName) editor.panelName = 'throughput';
  }

  // ---- on the map ----

  /** The color of each dot or square of a stage, the oldest first; null: no record says since when it waits. */
  bands(stage: string, round: boolean): (Band | null)[] | undefined {
    const rows = this.onStages ? this.rows.get(stage)?.filter((r) => (r.issue !== undefined) === round) : undefined;
    const now = Date.now() / 1000;
    return rows?.map((r) => (r.since === null ? null : bandOf(now - r.since))).sort((a, b) => (b ?? -1) - (a ?? -1));
  }
  private alarmAt(stage: string): number { return this.onStages ? this.alarms.findIndex((a) => a.stage === stage) : -1; }
  /** The number of a stage that a person must look at first. The panel says why. */
  flag(stage: string): string { const i = this.alarmAt(stage); return i < 0 ? '' : `<div class="flag s${this.alarms[i]!.band}">${i + 1}</div>`; }
  ring(stage: string): string { const i = this.alarmAt(stage); return i < 0 || !this.on ? '' : ` s${this.alarms[i]!.band}`; }
  /** The work on the lines: thicker is more work, and its color is how much of it came back. The worst is on top. */
  linesHtml(path: (line: string) => { d: string; off: boolean } | null): string {
    if (!this.on) return '';
    const share = (f: { all: number; again: number }) => f.again / f.all;
    return `<g class="flow">${[...this.traffic].sort((a, b) => share(a[1]) - share(b[1])).map(([line, f]) => {
      const way = path(line);
      if (!way) return '';
      const d = way.d, off = way.off ? ' off' : '';
      const wide = 3 + 13 * Math.sqrt(f.all / this.most);
      return `<path class="b${shareBand(share(f))}${off}" stroke-width="${wide.toFixed(1)}" d="${d}"/><path class="go${off}" stroke-width="${Math.max(1.6, wide / 4).toFixed(1)}" d="${d}"/>`;
    }).join('')}</g>`;
  }

  /** What the signs say, one group for each sign, in the row over the map. */
  private legendHtml(): string {
    const group = (title: string, items: string) => `<section><h3>${title}</h3><div>${items}</div></section>`;
    const colors = (of: string, words: string[]) => words.map((w, band) => `<span><i class="${of} b${band}"></i>${w}</span>`).join('');
    return group('Dot or square: time at this stage', colors('dot', TIMES))
      + group('Line color: work that came back', colors('bit', BACK))
      + group('Line thickness: amount of work', '<span><i class="bit thin"></i>less</span><span><i class="bit thick"></i>more</span>')
      + group('Number: the order to look at', '<span><i class="num s3">1</i>first</span><span><i class="num s1">4</i>last</span>');
  }

  // ---- in the panel ----

  html(): string {
    const { waits, editor } = this;
    if (!waits) return '<p class="hint">The numbers are not here yet.</p>';
    const now = Date.now() / 1000, name = (id: string) => editor.today.stages.find((s) => s.id === id)?.name ?? id;
    const all = [...this.rows].flatMap(([stage, rows]) => rows.map((r) => ({ stage, r })));
    const issues = all.filter(({ r }) => r.issue !== undefined && r.wait);
    const row = ({ stage, r }: { stage: string; r: Row }, age: number, more: string) =>
      `<button class="rev" data-sign="issue ${r.issue} ${stage}"><i class="dot b${bandOf(age)}"></i><span>${esc(editor.waiting.nameOf(r))}<small>${esc(`LAN-${r.issue} · ${more} · ${name(stage)}`)}</small></span></button>`;
    const old = [...issues].sort((a, b) => a.r.wait!.made - b.r.wait!.made).slice(0, 5).map((x) => row(x, now - x.r.wait!.made, `${short(now - x.r.wait!.made)} old`)).join('');
    const often = issues.filter(({ r }) => r.tries > 3).sort((a, b) => b.r.tries - a.r.tries).slice(0, 5).map((x) => row(x, x.r.tries > 10 ? 40 * DAY : 10 * DAY, counted(x.r.tries, 'try', 'tries'))).join('');
    return editor.looks.html() + (this.alarms.length ? `<h3>Look at these stages first</h3>${this.alarms.map((a, i) => `<button class="rev" data-sign="stage ${a.stage}"><i class="num s${a.band}">${i + 1}</i><span><b>${esc(name(a.stage))}</b><small>${esc(a.words)}</small></span></button>`).join('')}` : '<p>No stage has much old work now.</p>')
      + (often ? `<h3>Claude tried these most</h3>${often}` : '') + (old ? `<h3>The oldest issues</h3>${old}` : '');
  }
  press(does: string): void {
    const { editor } = this;
    const [what, id, stage] = does.split(' ');
    if (what === 'stage') { editor.select(id!); editor.view.show([id!]); }
    if (what === 'issue') editor.walk.open(Number(id), stage!);
  }
  /** The button shows on today's map only: a draft is a plan, and nothing goes through it. */
  drawButton(): void {
    const button = this.editor.el('throughput');
    button.hidden = !this.waits || this.editor.drafts.open !== 'today';
    button.setAttribute('aria-pressed', String(this.wanted));
    const legend = this.editor.el('legend');
    legend.hidden = !this.on;
    if (!legend.hidden && !legend.firstChild) legend.innerHTML = this.legendHtml();
  }
  private want(on: boolean): void {
    const { editor } = this;
    this.wanted = on;
    try { localStorage.setItem(KEPT, on ? 'on' : 'off'); } catch { /* only this visit */ }
    this.drawButton();
    editor.view.draw();
    editor.view.showAll();
    // On a phone the panel would cover the map that the person asked to see.
    if (on && editor.free && !isPhone(editor.el('map').clientWidth)) editor.openPanel('throughput'); else if (!on && editor.panelName === 'throughput') editor.openPanel(null);
  }
}
