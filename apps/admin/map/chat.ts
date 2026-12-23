/**
 * The chat with Claude beside the map (docs/stage-map.md). Each question goes with the map as it is then and the last
 * words of the talk to a GitHub machine, where Claude knows what prompt.ts says and tries its changes with tools.ts.
 * Its words and its changes come back while it works; the page makes the changes, so a person can undo each one.
 */
import type { Finding } from './checks';
import { esc, icon } from './dom';
import type { Editor } from './editor';
import { ChatError, type Host, type Line, type TeamAsk, type Work } from './host';
import { copyOf, listOf } from './model';
import type { Idea } from './builtIn';
import { teamCard } from './teamCard';
import { applySteps, difference, listGiven, mapForClaude, teamAskGiven, type Step } from './steps';

type Press = [words: string, does: () => void];
/** How many of the last messages Claude reads again with a new question. */
const EARLIER = 12;

export class Chat {
  /** The talk: what the person said, and what Claude said and did. */
  private readonly words: string[] = [];
  private stopper: AbortController | null = null;

  constructor(private readonly editor: Editor) {
    const say = editor.el<HTMLTextAreaElement>('say');
    const form = editor.el<HTMLFormElement>('ask');
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (this.stopper) { this.stopper.abort(); return; }
      const text = say.value;
      if (!text.trim()) return;
      say.value = '';
      say.style.height = '';
      void this.ask(text);
    });
    say.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing) return;
      ev.preventDefault();
      if (!this.stopper) form.requestSubmit();
    });
    say.addEventListener('input', () => {
      if (CSS.supports('field-sizing', 'content')) return;
      say.style.height = 'auto';
      say.style.height = `${Math.min(150, say.scrollHeight)}px`;
    });
  }

  /** The first words of the chat, and questions to start with. */
  welcome(): void {
    this.drawButton();
    this.add('msg', 'Tell me what to change, or ask me about a stage. I can add, change, connect and remove stages, and I can add new kinds of stages and areas. You can undo each change.');
    const tips = this.add('chips');
    for (const tip of ['Suggest a better map', 'Why does so much work wait for a person?', 'Where do we waste tokens?', 'Make an endless circle, so that I see the warning']) tips.append(this.button(tip, () => { void this.ask(tip); }));
  }

  // ---- what the chat shows ----

  private get log(): HTMLElement { return this.editor.el('log'); }
  private toEnd(): void { this.log.scrollTop = this.log.scrollHeight; }
  private add(cls: string, text = ''): HTMLElement {
    const box = document.createElement('div');
    box.className = cls;
    box.textContent = text;
    this.log.append(box);
    this.toEnd();
    return box;
  }
  private button(words: string, does: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = words;
    button.addEventListener('click', does);
    return button;
  }
  /** A short message from the page itself, with buttons. */
  note(text: string, presses: Press[] = [], cls = 'did'): void {
    const box = this.add(cls);
    const words = document.createElement('div');
    words.textContent = text;
    box.append(words, ...presses.map(([w, does]) => this.button(w, does)));
    this.toEnd();
  }
  /** Tells a person at once when their change makes the map unsafe or endless. */
  warn(findings: Finding[]): void {
    const { editor } = this;
    for (const f of findings.filter((x) => /:(circle|stuck|tries|untested|unapproved)$/.test(x.key)).slice(0, 2)) {
      this.note(f.text, [['Show', () => { editor.select(f.stage); editor.view.show([f.stage]); }], ['Ask Claude', () => { void this.ask(`${f.text} ${f.ask}`); }], ['Undo', () => editor.undo()]], 'did find bad');
      if (this.log.offsetHeight < 60) editor.say(f.text);
    }
  }
  private drawButton(): void {
    const send = this.editor.el('send');
    send.innerHTML = icon(this.stopper ? 'stop' : 'up');
    send.setAttribute('aria-label', this.stopper ? 'Stop' : 'Send');
  }
  /** What the next question is about: the selected stage or line. */
  drawAbout(): void {
    const { editor } = this;
    const stage = editor.stage(editor.selected);
    const line = editor.lineOf(editor.line);
    const about = editor.el('about');
    about.hidden = !stage && !line;
    about.innerHTML = about.hidden ? '' : `About <b>${esc(stage?.name ?? `the line "${line!.exit.label}"`)}</b>`;
  }
  /** Puts the start of a question in the field. */
  start(text: string): void {
    this.editor.panel.open();
    const say = this.editor.el<HTMLTextAreaElement>('say');
    say.value = text;
    say.focus();
  }

  // ---- a question ----

  async ask(question: string): Promise<void> {
    const text = question.trim();
    if (!text || this.stopper) return;
    const { editor } = this;
    editor.panel.open();
    this.log.querySelector('.chips')?.remove();
    this.add('msg me', text);
    const stopper = this.stopper = new AbortController();
    this.drawButton();
    const status = new Status(editor.host, this.log);
    let said = '';
    let shown: HTMLElement | null = null;
    let fresh = '';
    try {
      const earlier = this.words.slice(-EARLIER).join('\n');
      const ask = `${earlier ? `EARLIER IN THIS TALK:\n${earlier}\n\n` : ''}${this.context()}\n\nTHE PERSON SAYS:\n${text}`;
      await editor.host.chat({ ask, map: editor.map, live: editor.live }, (line) => {
        if ('text' in line) {
          fresh += line.text;
          said += line.text;
          if (fresh.trim()) { shown ??= this.add('msg'); shown.textContent = fresh.trim(); }
        } else if ('use' in line) {
          // What Claude says next is about the change, so it comes under it.
          said += `\n(${this.use(line.use, line.input)})\n`;
          shown = null;
          fresh = '';
        } else status.take(line);
        status.last();
        this.toEnd();
      }, stopper.signal);
      status.end();
      this.words.push(`Person: ${text}`, `Claude: ${said.trim()}`);
    } catch (e) {
      status.end();
      if (stopper.signal.aborted) this.words.push(`Person: ${text}`, `Claude: ${said.trim()} (The person stopped the answer.)`);
      else this.add('msg t', e instanceof ChatError ? e.message : 'The answer stopped because of a connection fault. Send it again.');
    } finally {
      this.stopper = null;
      this.drawButton();
      this.toEnd();
    }
  }

  private context(): string {
    const { editor } = this;
    const { live, map } = editor;
    const stage = editor.stage(editor.selected);
    const line = editor.lineOf(editor.line);
    const open = editor.drafts.open === 'today' ? "today's map, how the work really goes" : `a draft, "${editor.drafts.name}"`;
    const changes = editor.drafts.open === 'today' ? [] : difference(editor.today, map).text;
    return `THE MAP NOW is ${open}. Token costs are at API prices, for the last ${live.days} days: all of Claude's automatic work used $${Math.round(live.used)}.\n${mapForClaude(map, live)}\n\n`
      + `DIFFERENCES FROM TODAY'S MAP: ${changes.slice(0, 40).join(' ') || 'none'}\n\n`
      + `WHAT THE PAGE'S OWN CHECKS FOUND:\n${editor.findings.map((f) => `${f.bad ? 'Must change: ' : 'Look at: '}${f.text}`).join('\n') || 'nothing'}\n\n`
      + `SUGGESTIONS THAT THE PERSON REVIEWS NOW: ${JSON.stringify(editor.ideas.forClaude)}\n\n`
      + `THE PERSON HAS SELECTED: ${stage ? `the stage "${stage.name}" (${stage.id})` : line ? `the line "${line.exit.label}" from "${line.stage.name}" (${line.stage.id}, exit ${line.exit.id})` : 'nothing'}`;
  }

  // ---- the tools ----

  /**
   * Makes Claude's change on the map on the screen, and answers what it was, for the talk. It worked on the map that
   * went with the question; when the person changed the map since then and it does not fit any more, the chat says so.
   */
  private use(name: string, input: unknown): string {
    const { editor } = this;
    if (name === 'ask_team') return this.askTeam(teamAskGiven(input));
    try {
      editor.hand.cancel();
      editor.walk.stop();
      editor.replay.stop();
      if (name === 'change_map') return this.changeMap(listGiven(input, 'steps') as Step[]);
      return this.suggest(listGiven(input, 'suggestions'));
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      this.note(`You changed the map after you asked, and Claude's change does not fit it now. ${why}`, [['Ask Claude again', () => this.start('Look at the map as it is now, and make your change again.')]], 'did bad');
      return `The change did not fit the map: ${why}`;
    }
  }
  private changeMap(steps: Step[]): string {
    const { editor } = this;
    editor.closeLook();
    editor.view.holdLines();
    const applied = applySteps(editor.map, steps);
    if (applied.refused !== undefined) throw new Error(applied.refused);
    const old = copyOf(editor.map);
    const { added, changed } = difference(old, applied.map);
    const whole = steps.some((s) => s.op === 'arrange');
    if (!editor.commit(applied.done, () => { editor.map = applied.map; }, { by: 'Claude', glide: true })) return 'Nothing was different.';
    const ids = [...added, ...changed].filter((id) => editor.stage(id));
    editor.glow(ids);
    if (whole) editor.view.showAll(); else editor.view.show(ids);
    this.showChange(applied.done, ids);
    return `Changed the map: ${applied.done.join(' ')}`;
  }
  /** What Claude changed, with a button to undo it. */
  private showChange(done: string[], ids: string[]): void {
    const { editor } = this;
    const after = JSON.stringify(editor.map);
    const box = this.add('did');
    const list = document.createElement('ul');
    for (const words of done) list.append(Object.assign(document.createElement('li'), { textContent: words }));
    const undo = this.button('Undo', () => {
      if (JSON.stringify(editor.map) !== after) { editor.say('The map changed after this. Use History to go back.'); return; }
      editor.undo();
      undo.replaceWith('Undone');
    });
    box.append(list, undo);
    if (ids.length) box.append(this.button('Show', () => editor.view.show(ids.filter((id) => editor.stage(id)))));
    this.toEnd();
  }
  private askTeam(ask: TeamAsk): string {
    this.log.append(teamCard(this.editor.host, ask, (issue) => { this.words.push(`(The person sent "${ask.title}" to the fix team. It is LAN-${issue}.)`); }, () => this.toEnd()));
    return `Showed the button "Send to the fix team" for: ${ask.title}. ${ask.text}`;
  }
  private suggest(list: unknown[]): string {
    const { editor } = this;
    const ideas = list.slice(0, 8).map((i): Idea => {
      const idea = i as Partial<Idea>;
      return { title: String(idea.title || 'A change'), why: String(idea.why ?? ''), effect: String(idea.effect ?? ''), steps: listOf(idea.steps as Step[]) };
    });
    editor.ideas.offer(ideas, 'From Claude, from the numbers of each stage. Nothing changes until you accept.');
    return `Showed the suggestions: ${ideas.map((i) => i.title).join('; ')}`;
  }
}

/** Where the question is now, under the person's words, until the answer is there: the same status as in every chat of the dashboard. */
class Status {
  private readonly box = document.createElement('div');
  private readonly work: Work = { sentAt: Date.now(), usual: null, steps: [
    { words: 'A GitHub machine starts', state: 'running', from: Date.now() },
    { words: 'The machine gets Claude ready', state: 'waiting' },
    { words: 'Claude answers', state: 'waiting' }
  ] };
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(private readonly host: Host, private readonly log: HTMLElement) {
    this.draw();
    this.last();
    this.timer = setInterval(() => host.work.tick(this.box), 1000);
  }
  take(line: Exclude<Line, { text: string } | { use: string }>): void {
    const { work } = this;
    if ('now' in line) work.steps[2]!.now = NOW[line.now];
    else {
      if (line.usual !== undefined) work.usual = line.usual;
      // Times are the page's own: the server's clock can be some seconds away from it.
      this.begin(({ sent: 0, machine: 1, claude: 2 })[line.state]);
    }
    this.draw();
  }
  private begin(step: number): void {
    const now = Date.now();
    this.work.steps.forEach((s, i) => {
      if (i < step && s.state !== 'done') Object.assign(s, { state: 'done', from: s.from ?? now, to: now });
      if (i === step && s.state === 'waiting') Object.assign(s, { state: 'running', from: now });
    });
  }
  private draw(): void { this.box.innerHTML = this.host.work.html(this.work); }
  /** It stays under everything Claude said so far. */
  last(): void { if (this.log.lastElementChild !== this.box) this.log.append(this.box); }
  end(): void { clearInterval(this.timer); this.box.remove(); }
}
const NOW = { thinks: 'Claude thinks', writes: 'Claude writes', changes: 'Claude prepares a change', suggests: 'Claude prepares suggestions', asks: 'Claude writes the text for the fix team', looks: 'Claude checks the result' };
