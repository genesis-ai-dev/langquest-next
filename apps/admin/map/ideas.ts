/**
 * The suggestions on the map (docs/stage-map.md): one at a time, as if only that one was accepted, or all together.
 * Each stage that one changes has its number. A person accepts, rejects or discusses each. Nothing changes until they
 * accept. The first list comes from
 * the numbers (builtIn.ts); Claude makes others in the chat.
 */
import { builtInIdeas, type Idea } from './builtIn';
import { esc, icon } from './dom';
import type { Editor } from './editor';
import { copyOf, stageOf, type StageMap } from './model';
import { applySteps, difference, newLines } from './steps';

interface Open extends Idea {
  state: 'open' | 'accepted' | 'rejected';
  /** What its steps did, in words, and the stages they change. */
  did: string[];
  stages: string[];
  /** Why its steps do not work on this map, or ''. */
  fault: string;
  /** The open suggestions that must come first, when it does not work alone. */
  after: number[];
}
interface Tried { map: StageMap; before: StageMap; after: number[]; done: string[] }

export class Ideas {
  private list: Open[] | null = null;
  private from = '';
  /** Whether the map shows the suggestions, or how it is now. */
  private after = true;
  /** The suggestion that the map shows, or all of them. */
  private at: number | 'all' = 0;

  constructor(private readonly editor: Editor) {
    editor.el('ideas').addEventListener('click', () => this.toggle());
    editor.el('look').addEventListener('click', (ev) => {
      const does = (ev.target as Element).closest<HTMLElement>('[data-idea-view]')?.dataset.ideaView;
      if (does === 'close') { editor.closeLook(); return; }
      if (does === 'next' || does === 'back') { this.turn(does === 'next' ? 1 : -1); return; }
      if (does) { this.after = does === 'after'; this.review(); }
    });
  }

  private get open(): Open[] { return (this.list ?? []).filter((i) => i.state === 'open'); }
  /** The suggestions as Claude reads them. */
  get forClaude(): object[] { return (this.list ?? []).map((i, n) => ({ number: n + 1, title: i.title, why: i.why, state: i.state, steps: i.steps })); }

  drawButton(): void {
    const n = this.list ? this.open.length : builtInIdeas(this.editor.map, this.editor.live).length;
    this.editor.el('ideas').querySelector('b')!.textContent = n ? String(n) : '';
  }
  private toggle(): void {
    const { editor } = this;
    if (editor.look?.of === 'ideas') { editor.closeLook(); return; }
    if (!this.open.length) {
      const list = builtInIdeas(editor.map, editor.live);
      if (list.length) this.set(list, 'From the numbers of each stage now. Nothing changes until you accept.');
    }
    if (!this.open.length) { editor.openPanel(editor.panelName === 'ideas' ? null : 'ideas'); return; }
    this.pick(this.list!.findIndex((i) => i.state === 'open'));
  }
  /** Shows new suggestions in place of the open ones, and answers which of them do not work. */
  offer(list: Idea[], from: string): string[] {
    this.editor.closeLook();
    this.set(list, from);
    this.pick(0);
    return (this.list ?? []).flatMap((i, n) => (i.fault ? [`${n + 1}: ${i.fault}`] : []));
  }
  private set(list: Idea[], from: string): void {
    this.from = from;
    this.list = list.map((i) => ({ ...i, state: 'open', did: [], stages: [], fault: '', after: [] }));
  }

  /** Shows one suggestion, or all of them, and brings what it changes into view. */
  private pick(at: number | 'all'): void {
    this.at = at;
    this.after = true;
    this.review();
    if (at === 'all') { this.editor.view.showAll(); return; }
    this.show(at);
    this.editor.el(`idea${at + 1}`)?.scrollIntoView({ block: 'nearest' });
  }
  /** The next open suggestion, or the one before. */
  private turn(by: 1 | -1): void {
    const open = (this.list ?? []).flatMap((i, n) => (i.state === 'open' ? [n] : []));
    if (open.length) this.pick(open[((this.at === 'all' ? (by > 0 ? -1 : 0) : open.indexOf(this.at)) + by + open.length) % open.length]!);
  }
  /** The map with one suggestion. When that does not work alone, the open ones before it that it needs come first. */
  private tryOne(at: number): Tried | string {
    const list = this.list!;
    const now = this.editor.map;
    const alone = applySteps(now, list[at]!.steps);
    if (alone.refused === undefined) return { map: alone.map, before: now, after: [], done: alone.done };
    const earlier = list.flatMap((i, n) => (n < at && i.state === 'open' ? [n] : []));
    for (const first of [...earlier.map((n) => [n]), earlier]) {
      let before = now;
      for (const n of first) { const next = applySteps(before, list[n]!.steps); if (next.refused === undefined) before = next.map; }
      const both = applySteps(before, list[at]!.steps);
      if (both.refused === undefined) return { map: both.map, before, after: first, done: both.done };
    }
    return alone.refused.replace(/^Step \d+ \(\w*\): /, '').replace(/ ?Nothing changed\.$/, '');
  }

  /** Draws the map with the suggestion that is picked, or with all, and the list beside it. */
  private review(): void {
    const { editor } = this;
    const list = this.list ?? [];
    const now = editor.map;
    let map: StageMap = now;
    const marks: Record<string, number[]> = {};
    if (this.at !== 'all' && list[this.at]?.state !== 'open') this.at = Math.max(0, list.findIndex((i) => i.state === 'open'));
    list.forEach((idea, n) => {
      if (idea.state !== 'open') return;
      const tried = this.tryOne(n);
      if (typeof tried === 'string') { Object.assign(idea, { fault: tried, did: [], stages: [], after: [] }); return; }
      const { added, changed } = difference(tried.before, tried.map);
      Object.assign(idea, { fault: '', did: tried.done, stages: [...added, ...changed], after: tried.after });
      if (this.at === n) map = tried.map;
      else if (this.at === 'all') { const all = applySteps(map, idea.steps); if (all.refused !== undefined) return; map = all.map; }
      else return;
      for (const id of idea.stages) (marks[id] ??= []).push(n + 1);
    });
    const { added, changed } = difference(now, map);
    editor.walk.stop();
    editor.replay.stop();
    editor.panelName = 'ideas';
    editor.panel.open();
    if (!this.after) for (const id of Object.keys(marks)) if (!stageOf(now, id)) delete marks[id];
    editor.setLook({ of: 'ideas', map: this.after ? map : copyOf(now), added: this.after ? added : new Set(), changed, lines: this.after ? newLines(now, map) : new Set(), marks });
    this.drawBar();
    this.drawButton();
  }
  private drawBar(): void {
    const bar = this.editor.el('look');
    const one = this.at === 'all' ? '' : `${this.at + 1} of ${this.list!.length}`;
    bar.hidden = false;
    bar.onclick = null;
    bar.innerHTML = (this.open.length > 1 ? `<div class="turn"><button class="ic" data-idea-view="back" aria-label="The suggestion before">${icon('left')}</button><b>${one || 'All'}</b><button class="ic" data-idea-view="next" aria-label="The next suggestion">${icon('hide')}</button></div>` : '')
      + `<div class="seg2" role="group" aria-label="Compare"><button data-idea-view="now" aria-pressed="${!this.after}">Now</button><button data-idea-view="after" aria-pressed="${this.after}">With ${one ? 'this suggestion' : 'all suggestions'}</button></div><button class="ic" data-idea-view="close" aria-label="Close the suggestions">${icon('close')}</button>`;
  }
  /** Back to the person's own map. */
  close(panel: 'ideas' | null = null): void {
    const { editor } = this;
    editor.el('look').hidden = true;
    editor.panelName = panel;
    editor.setLook(null);
    this.drawButton();
  }

  // ---- the list in the panel ----

  html(): string {
    const { list } = this;
    const ask = `<button class="pill" data-idea-does="new">${icon('claude')}Ask Claude for ${list ? 'new ones' : 'ideas'}</button>`;
    if (!list) return `<p>The numbers show nothing to change now.</p><p class="buttons">${ask}</p>`;
    const n = this.open.length;
    return `<p class="hint">${esc(this.from)}</p>${list.map((i, at) => this.ideaHtml(i, at)).join('')}<p class="buttons">${n > 1 ? (this.at === 'all' ? `<button class="pill main" data-idea-does="all">Accept all ${n}</button>` : `<button class="pill" data-idea-does="together">See all ${n} together</button>`) : ''}${ask}</p>`;
  }
  private ideaHtml(idea: Open, at: number): string {
    const sign = { open: String(at + 1), accepted: '✓', rejected: '–' }[idea.state];
    const press = (does: string, words: string, cls = 'quiet', off = false) => `<button class="${cls}" data-idea-does="${does}" data-at="${at}"${off ? ' disabled' : ''}>${words}</button>`;
    const first = idea.after.map((n) => n + 1).join(' and ');
    const on = this.at === at && idea.state === 'open' && this.editor.look?.of === 'ideas';
    const inside = idea.state === 'open'
      ? `<p>${esc(idea.why)}</p>${idea.effect ? `<p>${esc(idea.effect)}</p>` : ''}`
        + (idea.fault ? `<div class="find bad"><p>This does not work now: ${esc(idea.fault)}</p></div>` : `${first ? `<p>It builds on ${first}, so the map shows ${idea.after.length > 1 ? 'them' : 'both'} together.</p>` : ''}<ul>${idea.did.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>`)
        + `<div class="b">${press('accept', first ? `Accept ${first} and ${at + 1}` : 'Accept', 'pill main', !!idea.fault)}${press('reject', 'Reject', 'pill')}${press('discuss', 'Discuss')}</div>`
      : `<div class="b">${idea.state === 'rejected' ? press('again', 'Look at it again') : press('show', 'Accepted. Show it')}</div>`;
    // Only the one on the map is open; the others wait with their title.
    const title = idea.state === 'open' ? `<button data-idea-does="look" data-at="${at}" aria-expanded="${on}">${esc(idea.title)}</button>` : esc(idea.title);
    return `<div class="sug ${idea.state}${on ? ' on' : ''}" id="idea${at + 1}"><h4><em>${sign}</em>${title}</h4>${on || idea.state !== 'open' ? inside : ''}</div>`;
  }
  /** A stage that a suggestion changes leads to that suggestion. */
  lead(stage: string | null): void {
    const first = stage && this.editor.look?.marks[stage]?.[0];
    if (first && this.at === 'all') this.pick(first - 1);
  }
  /** Brings the stages of one suggestion into view. */
  show(at: number): void {
    const ids = (this.list?.[at]?.stages ?? []).filter((id) => this.editor.stage(id));
    this.editor.view.show(ids);
    this.editor.glow(ids);
  }
  press(d: DOMStringMap): void {
    const { editor } = this;
    const at = Number(d.at);
    const idea = this.list?.[at];
    if (d.ideaDoes === 'new') { void editor.chat.ask('Look at the numbers of each stage: what waits, how it did, and the tokens. Suggest a better map.'); return; }
    if (d.ideaDoes === 'together') { this.pick('all'); return; }
    if (d.ideaDoes === 'all') { this.accept(this.open.filter((i) => !i.fault)); return; }
    if (!idea) return;
    if (d.ideaDoes === 'look') this.pick(at);
    if (d.ideaDoes === 'accept') this.accept([...idea.after.map((n) => this.list![n]!), idea]);
    if (d.ideaDoes === 'reject') { idea.state = 'rejected'; this.goOn(); }
    if (d.ideaDoes === 'again') { idea.state = 'open'; this.pick(at); }
    if (d.ideaDoes === 'show') this.show(at);
    if (d.ideaDoes === 'discuss') editor.chat.start(`About suggestion ${at + 1} (${idea.title}): `);
  }
  private accept(ideas: Open[]): void {
    const { editor } = this;
    this.close('ideas');
    for (const idea of ideas) {
      const applied = applySteps(editor.map, idea.steps);
      if (applied.refused !== undefined) { editor.say(applied.refused); continue; }
      editor.commit(`Accepted: ${idea.title}`, () => { editor.map = applied.map; }, { by: 'Claude', glide: true, panel: false });
      idea.state = 'accepted';
    }
    this.goOn(ideas.flatMap((i) => i.stages));
  }
  /** After an answer: the suggestions that are still open, or the person's map when each has its answer. */
  private goOn(changed: string[] = []): void {
    const { editor } = this;
    if (this.open.length) { if (this.at === 'all') this.review(); else this.turn(1); return; }
    this.close('ideas');
    editor.glow(changed.filter((id) => editor.stage(id)));
    editor.view.showAll();
    editor.say('All suggestions have an answer. Undo and History still work.');
  }
}
