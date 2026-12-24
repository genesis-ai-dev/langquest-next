/**
 * From a draft to the real process (docs/stage-map.md): the list of what a draft changes from today's map, and
 * "Apply". Nothing is said until the person presses Apply; then a question says what will happen, and Claude opens in
 * a new tab with the message ready. Only the person sends it there.
 */
import { findingsOf } from './checks';
import { counted, esc, icon } from './dom';
import type { Editor, Look } from './editor';
import { layoutDifference } from './layout';
import { copyOf, stageOf } from './model';
import { processDifferences, realDifferences, requestText, shortRequest, type One } from './request';
import { newLines } from './steps';

export class Real {
  /** What the draft changes of the process, and of the layout. */
  private differences: One[] = [];
  private layout: { words: string[]; stages: string[] } = { words: [], stages: [] };
  /** The difference that the map shows now. */
  private at = -1;
  /** What the draft adds and changes, for the marks on the map. */
  marks: Pick<Look, 'added' | 'changed' | 'lines'> = { added: new Set(), changed: new Set(), lines: new Set() };

  constructor(private readonly editor: Editor) {
    editor.el('differences').addEventListener('click', () => { this.at = -1; editor.openPanel(editor.panelName === 'differences' ? null : 'differences'); });
    editor.el('apply').addEventListener('click', () => this.ask());
    const sure = editor.el<HTMLDialogElement>('sure');
    sure.addEventListener('click', (ev) => {
      const does = (ev.target as Element).closest<HTMLElement>('[data-sure]')?.dataset.sure;
      if (does) this.answer(does);
      else if (ev.target === sure) sure.close();
    });
    // The map's own keys stay out of the question.
    sure.addEventListener('keydown', (ev) => ev.stopPropagation());
  }

  /** The two buttons: there when the open draft is different from today's map. */
  draw(): void {
    const { editor } = this;
    const draft = editor.drafts.last;
    this.differences = draft ? processDifferences(editor.today, editor.map) : [];
    this.layout = draft ? layoutDifference(editor.today, editor.map) : { words: [], stages: [] };
    const n = this.differences.length;
    const any = n > 0 || this.layout.words.length > 0;
    const about = new Set(this.differences.flatMap((d) => d.stages));
    const isNew = (id: string) => !stageOf(editor.today, id);
    this.marks = { added: new Set([...about].filter(isNew)), changed: new Set([...about].filter((id) => !isNew(id))), lines: n ? newLines(editor.today, editor.map) : new Set() };
    const button = editor.el('differences');
    button.hidden = editor.el('apply').hidden = !any;
    button.textContent = n ? counted(n, 'difference', 'differences') : 'Layout only';
    if (!any && editor.panelName === 'differences') editor.panelName = null;
  }

  // ---- the list ----

  html(): string {
    const { editor, differences, layout } = this;
    const today = editor.look?.of === 'today';
    const kind = ({ stages }: One) => (!stages.length ? '' : !stageOf(editor.today, stages[0]) ? 'add' : !stageOf(editor.map, stages[0]) ? 'gone' : '');
    const row = (text: string, i: number, cls: string) => `<button class="dif" data-dif="${i}"${i === this.at ? ' aria-current="true"' : ''}><i class="${cls}"></i><span>${esc(text)}</span></button>`;
    return `<div class="seg2" role="group" aria-label="Compare"><button data-today="1" aria-pressed="${today}">Today's map</button><button data-today="" aria-pressed="${!today}">This draft</button></div>`
      + (differences.length ? `<h3>The process: ${counted(differences.length, 'difference', 'differences')}</h3><p class="hint">Tap one to see it on the map.</p>` : "<p>The process is the same as on today's map.</p>")
      + differences.map((d, i) => row(d.text, i, kind(d))).join('')
      + (layout.words.length ? `<h3>The layout</h3><p class="hint">It changes nothing for the agents.</p>${row(`${layout.words.join(' and ')} in another place`, differences.length, 'place')}` : '');
  }
  press(does: DOMStringMap): void {
    const { editor } = this;
    if (does.today !== undefined) this.showToday(!!does.today);
    const one = [...this.differences, { stages: this.layout.stages }][Number(does.dif ?? -1)];
    if (!one) return;
    this.at = Number(does.dif);
    // A stage that the draft does not have shows on today's map only; a new one shows on the draft only.
    const on = (map: typeof editor.map) => one.stages.some((id) => stageOf(map, id));
    if (one.stages.length && !on(editor.shown)) this.showToday(editor.look?.of !== 'today');
    else editor.panel.draw();
    editor.view.show(one.stages);
    editor.glow(one.stages);
  }
  /** Shows today's map in place of the draft, which stays safe, or the draft again. */
  showToday(today: boolean): void {
    const { editor, marks } = this;
    if (today === (editor.look?.of === 'today')) return;
    const bar = editor.el('look');
    bar.hidden = !today;
    if (!today) { editor.setLook(null); return; }
    const gone = new Set(editor.today.stages.filter((s) => !stageOf(editor.map, s.id)).map((s) => s.id));
    editor.setLook({ of: 'today', map: copyOf(editor.today), added: new Set(), changed: new Set([...marks.changed].filter((id) => !gone.has(id))), gone, lines: new Set(), marks: {} });
    bar.innerHTML = `<span>This is <b>today's map</b>.</span><button class="pill main" data-look="back">Back to ${esc(editor.drafts.name)}</button>`;
    bar.onclick = (ev) => { if ((ev.target as Element).closest('[data-look]')) editor.closeLook(); };
  }

  // ---- Apply ----

  /** The faults that the draft has and today's map has not. */
  private get faults(): string[] {
    const { editor } = this;
    const old = new Set(findingsOf(editor.today, editor.live).filter((f) => f.bad).map((f) => f.key));
    return findingsOf(editor.map, editor.live).filter((f) => f.bad && !old.has(f.key)).map((f) => f.text);
  }
  private ask(): void {
    const { editor, faults } = this;
    editor.leaveField();
    editor.closeLook();
    const sent = editor.drafts.last;
    if (!sent) return;
    const words = realDifferences(editor.today, editor.map);
    const cancel = '<button class="pill" data-sure="no">Cancel</button>';
    const sure = editor.el<HTMLDialogElement>('sure');
    const apply = (inside: string) => `<div class="buttons">${inside}</div>`;
    if (!this.differences.length) {
      sure.innerHTML = `<h2 id="sure-name">Use the layout of "${esc(sent.name)}"?</h2><p>Today's map takes it at once, for the whole team. The process stays the same.</p>${apply(`${cancel}<button class="pill main" data-sure="layout">Apply</button>`)}`;
      sure.showModal();
      return;
    }
    sure.innerHTML = faults.length
      ? `<h2 id="sure-name">"${esc(sent.name)}" cannot work yet</h2><p>Correct this first:</p><ol>${faults.map((f) => `<li>${esc(f)}</li>`).join('')}</ol>${apply(`${cancel}<button class="pill main" data-sure="checks">Show me where</button>`)}`
      : `<h2 id="sure-name">Apply "${esc(sent.name)}"?</h2><p>This changes how the agents work: ${counted(this.differences.length, 'difference', 'differences')} from today's map.</p>`
        + '<ol><li>Claude Code opens in a new tab with a message. Send it.</li><li>Claude checks the draft and writes the change.</li><li>You say yes, and it goes live.</li></ol><p>Nothing changes before you say yes.</p>'
        + apply(`<button class="quiet" data-sure="copy">Copy the message</button>${cancel}<a class="pill main" data-sure="yes" target="_blank" rel="noopener" href="${esc(editor.host.threadLink(shortRequest(sent, words)))}">${icon('claude')}Apply</a>`);
    sure.showModal();
  }
  private answer(does: string): void {
    const { editor } = this;
    editor.el<HTMLDialogElement>('sure').close();
    if (does === 'checks') editor.openPanel('checks');
    if (does === 'layout') editor.drafts.useLayout();
    // The version that the message names is kept, under a name that the history shows.
    const sent = does === 'yes' || does === 'copy' ? editor.drafts.keepAs('Applied') : null;
    if (does !== 'copy' || !sent) return;
    navigator.clipboard.writeText(requestText(sent, realDifferences(editor.today, editor.map))).then(() => editor.say('Copied. Paste it to Claude Code.'), () => editor.say('The browser did not allow the copy.'));
  }
}
