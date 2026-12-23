/**
 * The suggestions on the map (docs/stage-map.md): every open one is shown at once, with its number on each stage it
 * changes. A person accepts, rejects or discusses each. Nothing changes until they accept. The first list comes from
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
}

export class Ideas {
  private list: Open[] | null = null;
  private from = '';
  /** Whether the map shows the suggestions, or how it is now. */
  private after = true;

  constructor(private readonly editor: Editor) {
    editor.el('ideas').addEventListener('click', () => this.toggle());
    editor.el('look').addEventListener('click', (ev) => {
      const does = (ev.target as Element).closest<HTMLElement>('[data-idea-view]')?.dataset.ideaView;
      if (does === 'close') { editor.closeLook(); return; }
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
    this.after = true;
    this.review();
    editor.view.showAll();
  }
  /** Shows new suggestions in place of the open ones, and answers which of them do not work. */
  offer(list: Idea[], from: string): string[] {
    this.editor.closeLook();
    this.set(list, from);
    this.after = true;
    this.review();
    this.editor.view.showAll();
    return (this.list ?? []).flatMap((i, n) => (i.fault ? [`${n + 1}: ${i.fault}`] : []));
  }
  private set(list: Idea[], from: string): void {
    this.from = from;
    this.list = list.map((i) => ({ ...i, state: 'open', did: [], stages: [], fault: '' }));
  }

  /** Shows the map with every open suggestion on it. Each one builds on those before it. */
  private review(): void {
    const { editor } = this;
    const now = editor.map;
    let map: StageMap = now;
    const marks: Record<string, number[]> = {};
    (this.list ?? []).forEach((idea, n) => {
      if (idea.state !== 'open') return;
      const applied = applySteps(map, idea.steps);
      if (applied.refused !== undefined) { idea.fault = applied.refused.replace(/^Step \d+ \(\w*\): /, '').replace(/ ?Nothing changed\.$/, ''); return; }
      const { added, changed } = difference(map, applied.map);
      Object.assign(idea, { fault: '', did: applied.done, stages: [...added, ...changed] });
      for (const id of idea.stages) (marks[id] ??= []).push(n + 1);
      map = applied.map;
    });
    const { added, changed } = difference(now, map);
    editor.walk.stop();
    editor.replay.stop();
    editor.panelName = 'ideas';
    editor.panel.open();
    if (!this.after) for (const id of Object.keys(marks)) if (!stageOf(now, id)) delete marks[id];
    editor.setLook({ of: 'ideas', map: this.after ? map : copyOf(now), added: this.after ? added : new Set(), changed, lines: this.after ? newLines(now, map) : new Set(), marks });
    const bar = editor.el('look');
    bar.hidden = false;
    bar.onclick = null;
    bar.innerHTML = `<div class="seg2" role="group" aria-label="Compare"><button data-idea-view="now" aria-pressed="${!this.after}">Now</button><button data-idea-view="after" aria-pressed="${this.after}">With the suggestions</button></div><button class="ic" data-idea-view="close" aria-label="Close the suggestions">${icon('close')}</button>`;
    this.drawButton();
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
    return `<p class="hint">${esc(this.from)}</p>${list.map((i, at) => this.ideaHtml(i, at)).join('')}<p class="buttons">${n > 1 ? `<button class="pill" data-idea-does="all">Accept all ${n}</button>` : ''}${ask}</p>`;
  }
  private ideaHtml(idea: Open, at: number): string {
    const sign = { open: String(at + 1), accepted: '✓', rejected: '–' }[idea.state];
    const press = (does: string, words: string, cls = 'quiet', off = false) => `<button class="${cls}" data-idea-does="${does}" data-at="${at}"${off ? ' disabled' : ''}>${words}</button>`;
    const inside = idea.state === 'open'
      ? `<p>${esc(idea.why)}</p>${idea.effect ? `<p>${esc(idea.effect)}</p>` : ''}`
        + (idea.fault ? `<div class="find bad"><p>This does not work now: ${esc(idea.fault)}</p></div>` : `<ul>${idea.did.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>`)
        + `<div class="b">${press('accept', 'Accept', 'pill main', !!idea.fault)}${press('reject', 'Reject', 'pill')}${press('discuss', 'Discuss')}</div>`
      : `<div class="b">${idea.state === 'rejected' ? press('again', 'Look at it again') : press('show', 'Accepted. Show it')}</div>`;
    return `<div class="sug ${idea.state}" id="idea${at + 1}"><h4 data-idea="${at}"><em>${sign}</em>${esc(idea.title)}</h4>${inside}</div>`;
  }
  /** A stage that a suggestion changes leads to that suggestion. */
  lead(stage: string | null): void {
    const first = stage && this.editor.look?.marks[stage]?.[0];
    if (first) this.editor.el(`idea${first}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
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
    if (d.ideaDoes === 'all') { this.accept(this.open.filter((i) => !i.fault)); return; }
    if (!idea) return;
    if (d.ideaDoes === 'accept') this.accept([idea]);
    if (d.ideaDoes === 'reject') { idea.state = 'rejected'; this.goOn(); }
    if (d.ideaDoes === 'again') { idea.state = 'open'; this.review(); }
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
    if (this.open.length) { this.review(); return; }
    this.close('ideas');
    editor.glow(changed.filter((id) => editor.stage(id)));
    editor.view.showAll();
    editor.say('All suggestions have an answer. Undo and History still work.');
  }
}
