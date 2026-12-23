/** "Follow one issue" (docs/stage-map.md): a person starts at a source and chooses the exit at each stage. */
import { capital, esc, stillness } from './dom';
import type { Editor } from './editor';
import { likeOf, MAIN_FIELD } from './model';
import { lineLength, pointAt } from './shape';

export class Walk {
  /** The stages passed, each with the line that led there. Null when nobody follows. */
  private path: { stage: string; line?: string }[] | null = null;

  constructor(private readonly editor: Editor) {
    editor.el('follow').addEventListener('click', () => { if (this.on) this.stop(); else this.start(); });
    editor.el('walk').addEventListener('click', (ev) => this.press(ev));
  }

  get on(): boolean { return this.path !== null; }
  passes(line: string): boolean { return !!this.path?.some((p) => p.line === line); }
  visits(stage: string): boolean { return !!this.path?.some((p) => p.stage === stage); }

  private start(): void {
    const { editor } = this;
    editor.closeLook();
    editor.replay.stop();
    editor.openPanel(null);
    editor.line = null;
    this.path = [];
    this.draw();
    editor.view.showAll();
  }
  stop(): void {
    if (!this.path) return;
    this.path = null;
    this.draw();
  }

  private draw(): void {
    const { editor, path } = this;
    editor.view.mark();
    editor.view.paint();
    editor.menus.drawBars();
    editor.panel.draw();
    editor.el('follow').querySelector('.lab')!.textContent = path ? 'Stop' : 'Follow one issue';
    const box = editor.el('walk');
    box.hidden = !path;
    if (!path) return;
    const stage = editor.stage(path[path.length - 1]?.stage);
    if (!stage) {
      const sources = editor.shown.stages.filter((s) => likeOf(editor.shown, s) === 'source');
      box.innerHTML = `<p><b>Where does it start?</b></p><div>${sources.map((s) => `<button class="pill" data-from="${esc(s.id)}">${esc(s.name)}</button>`).join('')}</div>`;
    } else if (likeOf(editor.shown, stage) === 'end') {
      box.innerHTML = `<p><b>It ends here: ${esc(stage.name)}.</b> It went through ${path.length} stages.</p><div><button class="pill main" data-again="1">Follow another one</button></div>`;
    } else {
      box.innerHTML = `<p><b>${esc(stage.name)}</b><br>${esc(stage.settings[MAIN_FIELD[likeOf(editor.shown, stage)]])}</p><div>${stage.exits.map((e) => `<button class="pill" data-exit="${esc(e.id)}"${e.to ? '' : ' disabled'}>${esc(capital(e.label))}</button>`).join('')}</div>`;
    }
  }
  private press(ev: MouseEvent): void {
    const { editor, path } = this;
    const d = (ev.target as Element).closest('button')?.dataset;
    if (!d || !path) return;
    if (d.again) { this.path = []; this.draw(); editor.view.showAll(); return; }
    if (d.from) { path.push({ stage: d.from }); this.draw(); editor.view.show([d.from], 260); return; }
    const line = editor.lineOf(`${path[path.length - 1]?.stage}/${d.exit}`);
    if (!line?.exit.to) return;
    path.push({ stage: line.exit.to, line: line.key });
    this.draw();
    editor.view.show([line.stage.id, line.exit.to], 120);
    this.goAlong(line.key);
  }
  /** One dot along the line a person chose. */
  private goAlong(key: string): void {
    const { view } = this.editor;
    const points = view.routes[key]?.points;
    if (!points || stillness()) return;
    const dot = view.svg('circle');
    dot.setAttribute('r', '11');
    dot.setAttribute('class', 'pin');
    this.editor.el('over').append(dot);
    const length = lineLength(points);
    const time = Math.min(1300, 350 + length * 0.6);
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / time);
      const [x, y] = pointAt(points, length * t * t * (3 - 2 * t));
      dot.setAttribute('cx', String(x));
      dot.setAttribute('cy', String(y));
      if (t < 1 && dot.isConnected) requestAnimationFrame(step); else dot.remove();
    };
    requestAnimationFrame(step);
  }
}
