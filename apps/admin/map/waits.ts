/**
 * "What waits here" (docs/stage-map.md): the panel of a stage as the list of the issues and the videos that wait at
 * it, how long each waits, how many times Claude tried it, and the run that takes it next. A press on an issue shows
 * the way that it went; a press on a video opens its window over the page.
 */
import { capital, counted, esc } from './dom';
import type { Editor } from './editor';
import type { IssueWait, Waits } from './host';
import { likeOf, type Stage } from './model';
import type { Past } from './moves';
import { stayed } from './way';

/** So many rows at first, and with each "Show more". */
const SOME = 60;
const DAY = 86_400;

export type Order = 'old' | 'tries' | 'next';
/** One row of the list. `run`: the run that takes it, 1 is the next one; a video's is worked out from its place in the line. */
export interface Row {
  key: string;
  /** An issue's number, or a video's place in Past.items. */
  issue?: number; video?: number;
  /** Since when it is here, in seconds; null: no record says. */
  since: number | null;
  tries: number; run: number | null;
  wait?: IssueWait;
}

/** What waits at a stage, in the order that the stage takes it. */
export function rowsOf(stage: string, issues: readonly number[], waits: Waits | null): Row[] {
  const each = waits?.each[stage]?.n;
  return [
    ...issues.map((n): Row => { const wait = waits?.issues[n]; return { key: `issue ${n}`, issue: n, since: wait?.since ?? null, tries: wait?.tries ?? 0, run: wait?.now ? 0 : wait?.run ?? null, ...(wait ? { wait } : {}) }; }),
    ...(waits?.videos[stage] ?? []).map(([item, since], i): Row => ({ key: `video ${item}`, video: item, since, tries: waits!.tries[item] ?? 0, run: each ? Math.floor(i / each) + 1 : null }))
  ];
}
/** The rows as a person wants them. Rows that are equal keep the order of the stage. */
export function inOrder(rows: readonly Row[], order: Order): Row[] {
  const age = (r: Row) => r.since ?? Infinity;
  const at = (r: Row) => r.run ?? r.wait?.next ?? (r.wait?.held === 'group' ? 1e11 : r.wait?.held ? 1e12 : Infinity);
  const by = (a: number, b: number) => (a === b ? 0 : a - b);
  return [...rows].sort((a, b) => (order === 'old' ? by(age(a), age(b)) : order === 'tries' ? b.tries - a.tries || by(age(a), age(b)) : by(at(a), at(b))));
}

/** The next runs in numbers, and a sentence when something stops them. A stage where no run comes has none. */
export function runsOf(stage: string, rows: readonly Row[], waits: Waits, clock: string): { counts: [n: number, words: string][]; stopped: string } {
  const each = waits.each[stage];
  const count = (test: (r: Row) => boolean) => rows.filter(test).length;
  const some = (counts: [number, string][]) => counts.filter(([n]) => n);
  if (stage !== 'fix') {
    const videos = count((r) => r.video !== undefined);
    if (!videos || !each) return { counts: [], stopped: '' };
    const runs = Math.ceil(videos / each.n), about = each.about ? 'about ' : '';
    return { counts: some([[Math.min(each.n, videos), `${about}in the next run${clock ? `, ${clock}` : ''}`], [runs > 1 ? runs : 0, `runs for all, ${each.about || !clock ? 'about ' : ''}one a day`]]), stopped: '' };
  }
  const full = count((r) => r.wait?.held === 'fixes');
  return {
    counts: some([
      [count((r) => r.run === 0), 'Claude works on now'], [count((r) => r.run === 1), 'in the next run'], [count((r) => (r.run ?? 0) > 1), 'in later runs'],
      [count((r) => !!r.wait?.next), 'at a set time'], [count((r) => r.wait?.held === 'group'), 'after their group'], [full, 'stopped']
    ]),
    stopped: full ? `${waits.fixes.wait} fixes wait for a yes, and the limit is ${waits.fixes.most}. Until then, Claude starts only what a person sent or asked.` : ''
  };
}

export class Waiting {
  private waits: Waits | null = null;
  private past: Past | null = null;
  private titles: Map<number, string> | null = null;
  private asked = false;
  /** What the person chose to see; null: the list when work waits, and the process when none does. */
  private chosen: 'list' | 'process' | null = null;
  private order: Order = 'old';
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
    if (this.shownFor !== stage.id) { this.shownFor = stage.id; this.most = SOME; }
    if (!this.titles) void this.load();
    const rows = this.rows(stage), { waits } = this;
    const name = `<h2 class="name">${esc(stage.name)}</h2>`;
    if (!rows.length) return `${name}<p class="hint">Nothing waits here now.</p>`;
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
      return title + this.rowHtml(r);
    }).join('');
    return name + (runs.counts.length ? `<ul class="runs">${runs.counts.map(([n, words]) => `<li><b>${n}</b>${esc(words)}</li>`).join('')}</ul>` : '')
      + (runs.stopped ? `<p class="hint">${esc(runs.stopped)}</p>` : '')
      + `<div class="chips orders" role="group" aria-label="The order of the list">${order('old', 'Oldest')}${order('tries', 'Most tries')}${canRun ? order('next', 'Next run') : ''}</div>${list}`
      + (sorted.length > this.most ? `<button class="add" data-wait="more">Show more (${sorted.length - this.most})</button>` : '');
  }
  private rowHtml(r: Row): string {
    const now = Date.now() / 1000, w = r.wait;
    const said = [
      ...(r.issue !== undefined ? [`LAN-${r.issue}`] : []),
      ...(r.tries ? [counted(r.tries, r.issue !== undefined ? 'try' : 'change tried', r.issue !== undefined ? 'tries' : 'changes tried')] : []),
      ...(w && r.since !== null && r.since - w.made > DAY ? [`${stayed(now - w.made)} old`] : []),
      ...(r.run === 0 ? ['Claude works on it now'] : r.run === 1 ? ['next run'] : r.run ? [`run ${r.run}`] : w?.next ? [`next try ${clockOf(w.next * 1000)}`] : w?.held === 'fixes' ? ['stopped'] : w?.held ? ['after its group'] : [])
    ];
    const name = r.issue !== undefined ? this.titles?.get(r.issue) ?? `LAN-${r.issue}` : this.past?.items[r.video!] ?? '';
    const age = r.since === null ? '' : `${w?.after ? '< ' : ''}${short(now - r.since)}`;
    return `<button class="rev" data-wait="${r.key}"><time>${esc(age)}</time><span>${esc(name)}<small>${esc(said.join(' · '))}</small></span></button>`;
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
    if (editor.panelName === 'stage' && this.shows(editor.stage(editor.selected))) editor.panel.draw();
  }

  press(does: string): void {
    const { editor } = this;
    const [what, of] = does.split(' ');
    if (what === 'list' || what === 'process') this.chosen = what;
    if (what === 'order') { this.order = of as Order; this.most = SOME; }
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

/** A time that is long or short at a glance: "5 h", "83 days". */
const short = (seconds: number) => (seconds < 2 * DAY ? `${Math.max(1, Math.round(seconds / 3600))} h` : `${Math.round(seconds / DAY)} days`);
const clockOf = (ms: number) => {
  const d = new Date(ms), clock = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  return `${days === 0 ? 'today' : days === 1 ? 'tomorrow' : capital(d.toLocaleDateString([], { month: 'short', day: 'numeric' }))} ${clock}`;
};
