/**
 * The side of the page (docs/stage-map.md): one stage, the checks, the differences, the history or the suggestions above, and the chat
 * with Claude below. A person closes it, or pulls its edge to make it wider; the browser remembers both. On a phone
 * it is a sheet at the bottom.
 */
import { capital, icon, isPhone } from './dom';
import type { Editor } from './editor';
import { kindOf, listOf, type Stage } from './model';
import { changeField, findingHtml, moveRule, pressButton, stageHtml } from './stageForm';

const KEPT = 'lq-map-side';
export const SIDE = { least: 280, usual: 384, most: 760 };
const DEEP = 'Check the whole map. Look for circles that do not end, for wasted tokens, for work that can wait for ever, and for rules that are not clear. Tell me the three things that matter most. Do not change the map yet.';

export class Panel {
  private drawnFor = '';
  private width = SIDE.usual;
  private ruleDrag: [group: number, rule: number] | null = null;

  constructor(private readonly editor: Editor) {
    const body = editor.el('body');
    body.addEventListener('input', (ev) => { if (ev.target instanceof HTMLTextAreaElement) grow(ev.target); });
    body.addEventListener('change', (ev) => {
      const stage = editor.stage(editor.selected);
      if (stage && editor.panelName === 'stage') changeField(editor, stage, ev.target as HTMLInputElement);
    });
    body.addEventListener('click', (ev) => this.press(ev));
    this.listenForRules(body);
    editor.el('close-top').addEventListener('click', () => { if (editor.look) editor.closeLook(); editor.walk.stop(); editor.line = null; editor.panelName = null; editor.select(null); });
    editor.el('checks').addEventListener('click', () => editor.openPanel(editor.panelName === 'checks' ? null : 'checks'));
    this.listenForSize();
  }

  // ---- open, close and width ----

  private get phone() { return isPhone(this.editor.el('map').clientWidth); }
  get isOpen(): boolean { return !this.editor.el('map').classList.contains('shut'); }
  open(): void { if (!this.isOpen) this.setOpen(true); }
  setOpen(open: boolean): void {
    const { editor } = this;
    editor.el('map').classList.toggle('shut', !open);
    editor.el('open-side').hidden = open;
    editor.top.fit();
    // What is closed cannot take the focus. A phone keeps the field for Claude in view.
    editor.el('dock').inert = !open && !this.phone;
    this.remember();
  }
  /** Sets the width. The map always keeps some room. */
  private setWidth(width: number): void {
    const { editor } = this;
    const most = Math.min(SIDE.most, editor.el('map').clientWidth - 360);
    this.width = Math.round(Math.max(SIDE.least, Math.min(most, width)));
    editor.el('map').style.setProperty('--side', `${this.width}px`);
    const grip = editor.el('grip');
    grip.setAttribute('aria-valuenow', String(this.width));
    grip.setAttribute('aria-valuemin', String(SIDE.least));
    grip.setAttribute('aria-valuemax', String(most));
  }
  private remember(): void {
    if (this.phone) return;
    try { localStorage.setItem(KEPT, JSON.stringify({ width: this.width, open: this.isOpen })); } catch { /* A browser that keeps nothing starts with the usual width. */ }
  }
  /** As the person left it. A phone starts closed, so that the map shows. */
  start(): void {
    let kept: { width?: number; open?: boolean } = {};
    try { kept = JSON.parse(localStorage.getItem(KEPT) ?? '{}') as typeof kept; } catch { /* as if nothing was kept */ }
    this.setWidth(Number(kept.width) || SIDE.usual);
    this.setOpen(!this.phone && kept.open !== false);
  }

  private listenForSize(): void {
    const { editor } = this;
    const page = editor.el('map');
    const grip = editor.el('grip');
    editor.el('close-side').addEventListener('click', () => { this.setOpen(false); editor.el('open-side').focus(); });
    editor.el('open-side').addEventListener('click', () => { this.setOpen(true); editor.el('say').focus(); });
    editor.el('sheet').addEventListener('click', () => this.setOpen(!this.isOpen));
    let from: { x: number; width: number } | null = null;
    grip.addEventListener('pointerdown', (ev) => {
      if (ev.button) return;
      from = { x: ev.clientX, width: this.width };
      grip.setPointerCapture(ev.pointerId);
      page.classList.add('sizing');
      ev.preventDefault();
      grip.focus();
    });
    grip.addEventListener('pointermove', (ev) => {
      if (!from) return;
      const width = from.width + from.x - ev.clientX;
      // Pulled far past its least width, it closes.
      if (width < SIDE.least - 110) { end(); this.setOpen(false); return; }
      this.setWidth(width);
    });
    const end = () => { from = null; page.classList.remove('sizing'); this.remember(); };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    grip.addEventListener('dblclick', () => { this.setWidth(SIDE.usual); this.remember(); });
    grip.addEventListener('keydown', (ev) => {
      const by = { ArrowLeft: 24, ArrowRight: -24 }[ev.key];
      if (!by) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.setWidth(this.width + by);
      this.remember();
    });
  }

  // ---- what it shows ----

  draw(): void {
    const { editor } = this;
    const stage = editor.stage(editor.selected);
    if (editor.panelName === 'stage' && !stage) editor.panelName = null;
    const name = editor.panelName;
    editor.el('top').hidden = !name;
    editor.el('map').classList.toggle('follows', name === 'follow' || name === 'throughput' || (name === 'stage' && editor.waiting.shows(stage)));
    for (const id of ['differences', 'checks', 'history', 'ideas', 'follow']) editor.el(id).setAttribute('aria-pressed', String(name === id));
    editor.chat.drawAbout();
    if (!name) return;
    const body = editor.el('body');
    const same = this.drawnFor === `${name}/${editor.selected}`;
    const scrolled = same ? body.scrollTop : 0;
    this.drawnFor = `${name}/${editor.selected}`;
    const bar = editor.el('topbar');
    const kind = stage && name === 'stage' ? kindOf(editor.shown, stage.kind) : null;
    bar.style.setProperty('--c', kind ? `var(--${kind.color})` : 'var(--ink)');
    bar.querySelector('span')!.textContent = kind ? `${kind.name}: ${kind.about}` : capital(name === 'ideas' ? 'suggestions' : name === 'follow' ? 'follow one issue' : name === 'throughput' ? 'throughput' : name === 'differences' ? "differences from today's map" : name);
    if (name === 'stage') body.innerHTML = stageHtml(editor, stage!);
    if (name === 'throughput') body.innerHTML = editor.signs.html();
    if (name === 'checks') body.innerHTML = this.checksHtml();
    if (name === 'history') body.innerHTML = editor.drafts.historyHtml();
    if (name === 'ideas') body.innerHTML = editor.ideas.html();
    if (name === 'follow') body.innerHTML = editor.walk.html();
    if (name === 'differences') body.innerHTML = editor.real.html();
    body.scrollTop = scrolled;
    body.querySelectorAll('textarea').forEach(grow);
    if (name !== 'stage') return;
    editor.host.videos.drawn(body);
    this.videoHtml = this.videoParts(stage!);
  }
  /** Writes again only what the dashboard says of a stage of the videos, when it is different. */
  drawVideos(): void {
    const { editor } = this, stage = editor.panelName === 'stage' ? editor.stage(editor.selected) : undefined;
    if (!stage || !editor.videos) return;
    // The list of a stage has pictures from the videos too, and no field that a person types in.
    if (editor.waiting.shows(stage)) { this.draw(); return; }
    const before = this.videoHtml, parts = this.videoHtml = this.videoParts(stage);
    for (const id of ['v-now', 'v-past'] as const) {
      const box = editor.el(id);
      if (!box) { if (parts[id]) this.draw(); return; }
      if (before[id] === parts[id]) continue;
      // A list of videos that a person opened stays open.
      const open = [...box.querySelectorAll('details')].map((d) => d.open);
      box.innerHTML = parts[id];
      box.querySelectorAll('details').forEach((d, i) => { d.open = open[i] ?? false; });
    }
  }
  private videoParts(stage: Stage): Record<'v-now' | 'v-past', string> {
    const { videos } = this.editor;
    return { 'v-now': videos?.now(stage.id) ?? '', 'v-past': videos?.past(stage.id) ?? '' };
  }
  private videoHtml: Record<'v-now' | 'v-past', string> = { 'v-now': '', 'v-past': '' };
  private checksHtml(): string {
    const { findings, shown } = this.editor;
    const bad = findings.filter((f) => f.bad);
    const other = findings.filter((f) => !f.bad);
    const hidden = listOf(shown.hidden).length;
    return (bad.length ? `<h3>Change these first</h3>${bad.map(findingHtml).join('')}` : '<p>Each line goes somewhere. No work can go round for ever. No change can merge without a check.</p>')
      + (other.length ? `<h3>Look at these</h3>${other.map(findingHtml).join('')}` : '')
      + `<p><button class="pill" data-deep>${icon('claude')}Ask Claude to check the whole map</button></p>`
      + (hidden ? `<button class="add" data-show-hidden>Show ${hidden} hidden</button>` : '');
  }

  private press(ev: MouseEvent): void {
    const { editor } = this;
    const at = ev.target as Element;
    const button = at.closest<HTMLElement>('button');
    if (!button) return;
    const d = button.dataset;
    const key = button.closest<HTMLElement>('.find')?.dataset.finding;
    const finding = editor.findings.find((f) => f.key === key);
    if (d.video) { void editor.pressVideo(button); return; }
    button.blur();
    if (d.look) { editor.looks.press(d.look); return; }
    if (d.sign) { editor.signs.press(d.sign); return; }
    if (d.wait) { editor.waiting.press(d.wait); return; }
    if (d.see) { editor.select(d.see); editor.view.show([d.see]); return; }
    if (d.ask !== undefined && finding) { void editor.chat.ask(`${finding.text} ${finding.ask}`); return; }
    if (d.hide !== undefined && key) { editor.commit('Hid a check', (map) => { (map.hidden ??= []).push(key); }); return; }
    if (d.showHidden !== undefined) { editor.commit('Showed the hidden checks', (map) => { delete map.hidden; }); return; }
    if (d.deep !== undefined) { void editor.chat.ask(DEEP); return; }
    if (editor.panelName === 'differences') { editor.real.press(d); return; }
    if (editor.panelName === 'follow') { editor.walk.press(d); return; }
    if (editor.panelName === 'ideas') { editor.ideas.press(d); return; }
    if (editor.panelName === 'history') { editor.drafts.press(d, button); return; }
    const stage = editor.stage(editor.selected);
    if (stage && editor.free) pressButton(editor, stage, d);
  }

  private listenForRules(body: HTMLElement): void {
    const { editor } = this;
    const groupAt = (ev: Event) => (ev.target as Element).closest<HTMLElement>('.grp[data-group]');
    const ruleAt = (ev: Event) => (ev.target as Element).closest<HTMLElement>('li[data-rule]');
    const unmark = () => body.querySelectorAll('.grp.over').forEach((g) => g.classList.remove('over'));
    body.addEventListener('dragstart', (ev) => {
      const [group, rule] = [groupAt(ev), ruleAt(ev)];
      if (!group || !rule || !ev.dataTransfer) return;
      this.ruleDrag = [Number(group.dataset.group), Number(rule.dataset.rule)];
      ev.dataTransfer.setData('text/plain', '');
      ev.dataTransfer.effectAllowed = 'move';
    });
    body.addEventListener('dragover', (ev) => {
      const group = groupAt(ev);
      if (!this.ruleDrag || !group) return;
      ev.preventDefault();
      unmark();
      group.classList.add('over');
    });
    body.addEventListener('dragend', () => { this.ruleDrag = null; unmark(); });
    body.addEventListener('drop', (ev) => {
      const group = groupAt(ev);
      const stage = editor.stage(editor.selected);
      const from = this.ruleDrag;
      if (!from || !group || !stage) return;
      ev.preventDefault();
      this.ruleDrag = null;
      moveRule(editor, stage, from, [Number(group.dataset.group), Number(ruleAt(ev)?.dataset.rule ?? Infinity)]);
    });
  }
}

/** Makes a field as high as its words, in a browser that does not do it by itself. */
export function grow(field: HTMLTextAreaElement): void {
  if (CSS.supports('field-sizing', 'content')) return;
  field.style.height = 'auto';
  field.style.height = `${field.scrollHeight + 2}px`;
}
