/**
 * "What waits here" (docs/stage-map.md): the panel of a stage as the list of the issues and the videos that wait at
 * it, how long each waits, how many times Claude tried it, and the run that takes it next. A press on an issue shows
 * the way that it went; a press on a video opens its window over the page.
 */
import { capital, counted, esc } from './dom';
import type { Editor } from './editor';
import type { Waits } from './host';
import { likeOf, type Stage } from './model';
import type { Past } from './moves';
import { DAY, inOrder, rowsOf, runsOf, short, type Order, type Row } from './stuck';
import { stayed } from './way';

/** So many rows at first, and with each "Show more". */
const SOME = 60;

export class Waiting {
  private waits: Waits | null = null;
  private past: Past | null = null;
  private titles: Map<number, string> | null = null;
  private asked = false;
  /** What the person chose to see; null: the list when work waits, and the process when none does. */
  private chosen: 'list' | 'process' | null = null;
  private order: Order = 'old';
  /** Whether the person chose the order of the lists. */
  private chose = false;
  private most = SOME;
  private shownFor = '';

  constructor(private readonly editor: Editor) {}

  set(waits: Waits | null, past: Past | null): void { this.waits = waits; this.past = past; }

  private rows(stage: Stage): Row[] { return rowsOf(stage.id, Object.values(this.editor.live.issues[stage.id] ?? {}).flat(), this.waits); }
  /** A source and an end hold no work that waits. */
  private can(stage: Stage): boolean { return !['source', 'end'].includes(likeOf(this.editor.shown, stage)); }
  /** Whether the panel of this stage is the list now. A person who changes a draft sees the process first. */
  shows(stage: Stage | undefined): boolean {
    if (!stage || !this.can(stage)) return false;
    return this.chosen ? this.chosen === 'list' : this.editor.drafts.open === 'today' && this.rows(stage).length > 0;
  }

  /** The switch over the panel of a stage, and the list when it is on. */
  tabsHtml(stage: Stage): string {
    if (!this.can(stage)) return '';
    const list = this.shows(stage);
    const tab = (of: string, on: boolean, words: string) => `<button data-wait="${of}" aria-pressed="${on}">${words}</button>`;
    return `<div class="seg2 wide">${tab('list', list, `What waits here <b>${this.rows(stage).length}</b>`)}${tab('process', !list, 'How it works')}</div>`;
  }
  listHtml(stage: Stage): string {
    if (this.shownFor !== stage.id) {
      this.shownFor = stage.id;
      this.most = SOME;
      // The upload takes the highest score first, so its list opens in that order.
      if (!this.chose) this.order = stage.id === 'tube' ? 'next' : 'old';
    }
    const rows = this.rows(stage), { waits } = this;
    const name = `<h2 class="name">${esc(stage.name)}</h2>`;
    const now = `<div id="v-now">${this.editor.videos?.now(stage.id) ?? ''}</div>`;
    if (!rows.length) return `${name}${now}<p class="hint">Nothing waits here now.</p>`;
    const runs = waits ? runsOf(stage.id, rows, waits, this.clock(stage.id)) : { counts: [], stopped: '' };
    const order = (of: Order, words: string) => `<button data-wait="order ${of}" aria-pressed="${this.order === of}">${words}</button>`;
    const canRun = rows.some((r) => r.run !== null || r.wait?.next);
    if (!canRun && this.order === 'next') this.order = 'old';
    const sorted = inOrder(rows, this.order);
    let head = '';
    const list = sorted.slice(0, this.most).map((r) => {
      const now = this.order === 'next' ? this.runName(stage.id, r) : '';
      const title = now && now !== head ? `<h3>${esc(now)}</h3>` : '';
      head = now;
      return title + this.rowHtml(stage, r);
    }).join('');
    return name + now + (runs.counts.length ? `<ul class="runs">${runs.counts.map(([n, words]) => `<li><b>${n}</b>${esc(words)}</li>`).join('')}</ul>` : '')
      + (runs.stopped ? `<p class="hint">${esc(runs.stopped)}</p>` : '')
      + `<div class="chips orders" role="group" aria-label="The order of the list">${order('old', 'Oldest')}${order('tries', 'Most tries')}${canRun ? order('next', stage.id === 'tube' ? 'Upload order' : 'Next run') : ''}</div>${list}`
      + (sorted.length > this.most ? `<button class="add" data-wait="more">Show more (${sorted.length - this.most})</button>` : '');
  }
  /** A row's title. The titles of the issues come a moment after the numbers. */
  nameOf(r: Row): string {
    if (r.issue === undefined) return this.past?.items[r.video!] ?? '';
    if (!this.titles) void this.load();
    return this.titles?.get(r.issue) ?? `LAN-${r.issue}`;
  }
  /** A video by its id for the dashboard, `<tutorial>/<language>`. */
  videoName(id: string): string { return this.past?.items[this.waits?.ids.indexOf(id) ?? -1] ?? id; }
  private rowHtml(stage: Stage, r: Row): string {
    const now = Date.now() / 1000, w = r.wait;
    const problem = r.video === undefined ? null : this.editor.host.videos.problem(stage.id, this.waits?.ids[r.video] ?? '');
    const said = [
      ...(r.issue !== undefined ? [`LAN-${r.issue}`] : []),
      ...(r.tries ? [counted(r.tries, r.issue !== undefined ? 'try' : 'change tried', r.issue !== undefined ? 'tries' : 'changes tried')] : []),
      ...(w && r.since !== null && r.since - w.made > DAY ? [`${stayed(now - w.made)} old`] : []),
      ...(r.run === 0 ? ['Claude works on it now'] : r.run === 1 ? ['next run'] : r.run ? [`run ${r.run}`] : w?.next ? [`next try ${clockOf(w.next * 1000)}`] : w?.held === 'fixes' ? ['stopped'] : w?.held ? ['after its group'] : [])
    ];
    const age = r.since === null ? '' : `${w?.after ? '< ' : ''}${short(now - r.since)}`;
    return `<button class="rev" data-wait="${r.key}"><time>${esc(age)}</time><span>${esc(this.nameOf(r))}<small>${esc(said.join(' · '))}</small>${problem?.words ? `<small class="v-says">${esc(problem.words)}</small>` : ''}</span>${problem?.picture ?? ''}</button>`;
  }
  /** The heading over the rows of one run. */
  private runName(stage: string, r: Row): string {
    if (r.run === 0) return 'Claude works on these now';
    if (r.run === 1) { const clock = this.clock(stage); return `Next run${clock ? `, ${clock}` : ''}`; }
    if (r.run) return stage === 'fix' || r.run <= 7 ? `Run ${r.run}` : 'Later runs';
    return r.wait?.next ? 'At a set time' : r.wait?.held === 'fixes' ? 'Stopped: too many fixes wait for a yes' : r.wait?.held ? 'After another issue of their group' : 'Not in a run';
  }
  /** When the next run of a stage starts, in words. */
  private clock(stage: string): string {
    if (stage === 'fix') return '';
    const at = this.editor.host.nextRun(stage, Date.now());
    return at ? clockOf(at) : '';
  }
  private async load(): Promise<void> {
    if (this.asked) return;
    this.asked = true;
    try { this.titles = new Map((await this.editor.host.issues()).map((i) => [i.n, i.title])); this.again(); } catch { this.asked = false; }
  }
  /** Draws the list again when it shows. A person who types in the process keeps their place. */
  again(): void {
    const { editor } = this;
    if (editor.panelName === 'throughput' || (editor.panelName === 'stage' && this.shows(editor.stage(editor.selected)))) editor.panel.draw();
  }

  press(does: string): void {
    const { editor } = this;
    const [what, of] = does.split(' ');
    if (what === 'list' || what === 'process') this.chosen = what;
    if (what === 'order') { this.chose = true; this.order = of as Order; this.most = SOME; }
    if (what === 'more') this.most += SOME;
    if (what === 'issue') { editor.walk.open(Number(of), editor.selected); return; }
    if (what === 'video') {
      if (!editor.host.openVideo(this.waits?.ids[Number(of)] ?? '')) editor.say('The videos are not here yet. Try again in a moment.');
      return;
    }
    editor.panel.draw();
    // The button that the person pressed was drawn again.
    editor.el('body').querySelector<HTMLElement>(`[data-wait="${does}"]`)?.focus({ preventScroll: true });
  }
}

const clockOf = (ms: number) => {
  const d = new Date(ms), clock = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  return `${days === 0 ? 'today' : days === 1 ? 'tomorrow' : capital(d.toLocaleDateString([], { month: 'short', day: 'numeric' }))} ${clock}`;
};
