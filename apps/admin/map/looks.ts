/**
 * Claude's warnings (docs/stage-map.md): each night Claude reads the approved flow and the history of the issues and the
 * videos that wait long or go round, and says what holds them up and what to do. They stand first in the panel "Show
 * throughput", and one about an issue also over the way that it went. "Look now" starts a look before the night.
 */
import { esc, icon } from './dom';
import type { Host, Look } from './host';
import type { StageMap } from './model';
import { stayed } from './way';

const FIRST = 3;
/** How much time of people a piece of advice needs in 30 days. */
const timeOf = (minutes: number) => (minutes ? `about ${minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} hours`} in the next 30 days` : 'none');
type Warning = Look['warnings'][number];

/** What the warnings need of the editor, so that a test can give it. */
export interface LooksPage {
  readonly today: StageMap;
  panelName: string | null;
  readonly signs: { readonly isWanted: boolean };
  readonly waiting: { videoName(id: string): string };
  readonly panel: { draw(): void };
  readonly view: { show(stages: string[]): void };
  readonly walk: { open(issue: number, from: string | null): void };
  readonly host: Pick<Host, 'lookNow' | 'openVideo'>;
  select(stage: string): void;
  say(words: string): void;
}

export class Looks {
  private look: Look | null | undefined;
  /** When the person asked for a look, in seconds; 0: no look is on its way. */
  private asked = 0;

  /** The list shows the first warnings, so that the stages to look at stay near. */
  private all = false;

  constructor(private readonly editor: LooksPage) {}

  set(look: Look | null | undefined): void {
    this.look = look;
    if (look && look.at > this.asked) this.asked = 0;
  }

  /** What a warning is about, in the words of the map; null: today's map has no such stage. */
  private nameOf(on: string): string | null {
    const [kind, id = ''] = [on.slice(0, on.indexOf(':')), on.slice(on.indexOf(':') + 1)];
    if (kind === 'stage') return this.editor.today.stages.find((s) => s.id === id)?.name ?? null;
    return kind === 'issue' ? id : this.editor.waiting.videoName(id);
  }
  private words(w: Warning): string {
    return `<span>${esc(w.see)}<em><b>What to do:</b> ${esc(w.do)}</em>${w.minutes === undefined ? '' : `<em><b>Time of a person:</b> ${timeOf(w.minutes)}</em>`}</span>`;
  }
  /** What became of the warnings of the look before, in one line. */
  private earlierHtml(): string {
    const n = (result: string) => this.look?.earlier?.filter((e) => e.result === result).length ?? 0;
    const parts = [[n('helped'), 'helped'], [n('no help'), 'did not help, so Claude dropped that advice'], [n('not done'), 'not done yet'], [n('too early'), 'too early to say']] as const;
    const said = parts.filter(([count]) => count).map(([count, words]) => `${count} ${words}`);
    return said.length ? `<p class="hint">Claude's advice before: ${said.join('; ')}.</p>` : '';
  }

  html(): string {
    const { look } = this;
    if (look === undefined) return '';
    const rows = (look?.warnings ?? []).map((w, i) => {
      const name = this.nameOf(w.on);
      return name === null ? '' : `<button class="rev warn${w.now ? ' now' : ''}" data-look="${i}"><b>${esc(name)}</b>${this.words(w)}</button>`;
    }).filter(Boolean);
    const shown = this.all ? rows : rows.slice(0, FIRST);
    const when = look ? `Claude looked ${esc(stayed(Date.now() / 1000 - look.at))} ago.` : 'Claude did not look yet.';
    return `<h3>Claude's warnings</h3><div class="looked"><p class="hint" role="status">${this.asked ? 'Claude looks now. The new warnings come here when the look ends.' : `${when} Claude looks each night.`}</p>`
      + `${this.asked ? '' : `<button class="pill" data-look="now">${icon('chat')}Look now</button>`}</div>${shown.join('') || (look ? '<p>Claude found no stuck work.</p>' : '')}`
      + this.earlierHtml()
      + (shown.length < rows.length ? `<button class="add" data-look="all">Show all ${rows.length} warnings</button>` : '');
  }
  /** The warning about one issue, for the panel of its way, while the signs show. */
  aboutHtml(issue: number): string {
    const w = this.editor.signs.isWanted ? this.look?.warnings.find((x) => x.on === `issue:LAN-${issue}`) : undefined;
    return w ? `<div class="warn${w.now ? ' now' : ''}"><b>Claude's warning</b>${this.words(w)}</div>` : '';
  }

  press(does: string): void {
    const { editor } = this;
    if (does === 'now') { void this.start(); return; }
    if (does === 'all') { this.all = true; editor.panel.draw(); return; }
    const on = this.look?.warnings[Number(does)]?.on ?? '', id = on.slice(on.indexOf(':') + 1);
    if (on.startsWith('stage:')) { editor.select(id); editor.view.show([id]); }
    if (on.startsWith('issue:')) editor.walk.open(Number(id.slice(4)), null);
    if (on.startsWith('video:') && !editor.host.openVideo(id)) editor.say('The videos are not here yet. Try again in a moment.');
  }
  private async start(): Promise<void> {
    const { editor } = this;
    this.asked = Date.now() / 1000;
    editor.panel.draw();
    try { await editor.host.lookNow(); } catch (e) { this.asked = 0; editor.say(e instanceof Error ? e.message : 'It did not start.'); if (editor.panelName === 'throughput') editor.panel.draw(); }
  }
}
