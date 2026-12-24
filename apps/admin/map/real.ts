/**
 * "Make this the real process" (docs/stage-map.md): the line over the map that says that a draft is only a plan, and
 * the panel that hands the draft to Claude. The person sees each difference first. Claude opens in a new tab with the
 * message ready, and only the person sends it there.
 */
import { counted, esc, icon } from './dom';
import type { Editor } from './editor';
import { realDifferences, requestText, shortRequest, type Sent } from './request';
import { findingHtml } from './stageForm';

export class Real {
  constructor(private readonly editor: Editor) {
    editor.el('make-real').addEventListener('click', () => editor.openPanel(editor.panelName === 'real' ? null : 'real'));
  }

  private get differences(): string[] { return realDifferences(this.editor.today, this.editor.map); }

  /** The line over the map: there when the open draft is different from today's map. */
  draw(): void {
    const { editor } = this;
    const draft = editor.drafts.last;
    const n = draft ? this.differences.length : 0;
    editor.el('plan').hidden = !n;
    if (n) editor.el('plan-words').innerHTML = `<b>${esc(draft!.name)}</b> is a plan. ${counted(n, 'difference', 'differences')} from the real process.`;
    if (!n && editor.panelName === 'real') editor.panelName = null;
  }

  html(): string {
    const { editor, differences } = this;
    const sent = editor.drafts.last;
    if (!sent || !differences.length) return "<p>This is today's map. The real process works like this now.</p>";
    const bad = editor.findings.filter((f) => f.bad);
    return (bad.length ? `<h3>Change these first</h3>${bad.map(findingHtml).join('')}` : '')
      + `<ol class="todo"><li>Press "Open in Claude". A new tab opens, with the message ready.</li><li>Send the message there.</li><li>Claude writes the change and shows it to you. Say yes, and it goes live.</li></ol>`
      + `<p class="buttons"><a class="pill main" data-send-real target="_blank" rel="noopener" href="${esc(editor.host.threadLink(shortRequest(sent, differences)))}">${icon('claude')}Open in Claude</a><button class="pill" data-copy-real>Copy the message</button></p>`
      + `<h3>${counted(differences.length, 'difference', 'differences')}</h3><ol>${differences.map((d) => `<li>${esc(d)}</li>`).join('')}</ol>`;
  }
  /** Keeps the version that the message names, under a name that the history shows. */
  private keep(): Sent | null { return this.editor.drafts.keepAs('Opened in Claude'); }
  press(does: DOMStringMap): void {
    const { editor, differences } = this;
    if (does.sendReal !== undefined) { this.keep(); return; }
    const sent = does.copyReal === undefined ? null : this.keep();
    if (!sent) return;
    navigator.clipboard.writeText(requestText(sent, differences)).then(() => editor.say('Copied. Paste it to Claude Code.'), () => editor.say('The browser did not allow the copy.'));
  }
}
