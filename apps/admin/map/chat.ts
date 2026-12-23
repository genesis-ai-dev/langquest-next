/**
 * The chat with Claude beside the map (docs/stage-map.md). The page keeps the talk and runs Claude's two tools; the
 * Worker holds the key and what Claude knows (prompt.ts). Each question goes with the map as it is then.
 */
import type { Finding } from './checks';
import { esc, icon } from './dom';
import type { Editor } from './editor';
import { ChatError, type Block, type Turn } from './host';
import { copyOf, listOf } from './model';
import type { Idea } from './builtIn';
import { applySteps, difference, mapForClaude, type Step } from './steps';

type Press = [words: string, does: () => void];
/** How often Claude may use a tool for one question. */
const MOST_ROUNDS = 8;
/** A talk longer than this starts again, with its last words: a long talk costs more and helps less. */
const LONG_TALK = 260_000;

export class Chat {
  /** The talk as the API has it. It only grows: Claude's own notes in it are valid only while nothing before them changes. */
  private turns: Turn[] = [];
  /** The words of the talk, for a talk that starts again. */
  private words: string[] = [];
  private sentMap = '';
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
    if (JSON.stringify(this.turns).length > LONG_TALK) this.startAgain();
    const before = this.turns.length;
    const mapBefore = this.sentMap;
    this.turns.push({ role: 'user', content: `${this.context()}\n\nTHE PERSON SAYS:\n${text}` });
    this.stopper = new AbortController();
    this.drawButton();
    try {
      const said = await this.talk(this.stopper.signal);
      this.words.push(`Person: ${text}`, `Claude: ${said}`);
    } catch (e) {
      // A question with no whole answer leaves the talk as it was before.
      this.turns.length = before;
      this.sentMap = mapBefore;
      if (!this.stopper.signal.aborted) this.add('msg t', e instanceof ChatError ? e.message : 'The answer stopped because of a connection fault. Send it again.');
    } finally {
      this.stopper = null;
      this.drawButton();
    }
  }
  /** Claude's answers, with the tools it uses, until it has no more to do. */
  private async talk(signal: AbortSignal): Promise<string> {
    let said = '';
    for (let round = 0; ; round += 1) {
      const waiting = this.add('msg t', round ? 'Claude looks at the result…' : 'Thinking…');
      let shown: HTMLElement | null = null;
      let text = '';
      try {
        const answer = await this.editor.host.chat(this.turns, (more) => {
          text += more;
          if (!text.trim()) return;
          waiting.remove();
          shown ??= this.add('msg');
          shown.textContent = text.trim();
          this.toEnd();
        }, signal);
        said = [said, text.trim()].filter(Boolean).join('\n');
        if (answer.stop === 'refusal') throw new ChatError('Claude did not answer that. Ask in another way.');
        const calls = answer.content.filter((b): b is Extract<Block, { type: 'tool_use' }> => b.type === 'tool_use');
        if (answer.stop !== 'tool_use' || !calls.length) {
          // A call that was cut short does not run, and must not stay in the talk without its result.
          this.turns.push({ role: 'assistant', content: calls.length ? [{ type: 'text', text: text || 'The answer was cut short.' }] : answer.content });
          if (answer.stop === 'max_tokens') this.add('msg t', 'The answer was cut short. Ask for a smaller part.');
          return said;
        }
        if (round >= MOST_ROUNDS) throw new ChatError('Claude needed too many steps. Ask for a smaller part.');
        this.turns.push({ role: 'assistant', content: answer.content }, { role: 'user', content: calls.map((c) => this.use(c.id, c.name, c.input)) });
      } finally { waiting.remove(); }
    }
  }
  private startAgain(): void {
    this.turns = [];
    this.sentMap = '';
    const last = this.words.slice(-12).join('\n');
    if (last) this.turns.push({ role: 'user', content: `EARLIER IN THIS TALK:\n${last}` }, { role: 'assistant', content: 'I know what we said.' });
  }

  private context(): string {
    const { editor } = this;
    const { live, map } = editor;
    const stage = editor.stage(editor.selected);
    const line = editor.lineOf(editor.line);
    const open = editor.drafts.open === 'today' ? "today's map, how the work really goes" : `a draft, "${editor.drafts.name}"`;
    const changes = editor.drafts.open === 'today' ? [] : difference(editor.today, map).text;
    const now = `THE MAP NOW is ${open}. Token costs are at API prices, for the last ${live.days} days: all of Claude's automatic work used $${Math.round(live.used)}.\n${mapForClaude(map, live)}\n\n`
      + `DIFFERENCES FROM TODAY'S MAP: ${changes.slice(0, 40).join(' ') || 'none'}\n\n`
      + `WHAT THE PAGE'S OWN CHECKS FOUND:\n${editor.findings.map((f) => `${f.bad ? 'Must change: ' : 'Look at: '}${f.text}`).join('\n') || 'nothing'}\n\n`
      + `SUGGESTIONS THAT THE PERSON REVIEWS NOW: ${JSON.stringify(editor.ideas.forClaude)}`;
    const same = now === this.sentMap;
    this.sentMap = now;
    return `${same ? 'THE MAP did not change since your last look.' : now}\n\nTHE PERSON HAS SELECTED: ${stage ? `the stage "${stage.name}" (${stage.id})` : line ? `the line "${line.exit.label}" from "${line.stage.name}" (${line.stage.id}, exit ${line.exit.id})` : 'nothing'}`;
  }

  // ---- the tools ----

  private use(id: string, name: string, input: unknown): Block {
    const result = (content: unknown, wrong = false): Block => ({ type: 'tool_result', tool_use_id: id, content: typeof content === 'string' ? content : JSON.stringify(content), ...(wrong ? { is_error: true } : {}) });
    try {
      const { editor } = this;
      editor.hand.cancel();
      editor.walk.stop();
      editor.replay.stop();
      if (name === 'change_map') return result(this.changeMap(given(input, 'steps') as Step[]));
      if (name === 'suggest_map') return result(this.suggest(given(input, 'suggestions')));
      return result(`There is no tool ${name}.`, true);
    } catch (e) { return result(e instanceof Error ? e.message : String(e), true); }
  }
  private changeMap(steps: Step[]): object {
    const { editor } = this;
    editor.closeLook();
    editor.view.holdLines();
    const applied = applySteps(editor.map, steps);
    if (applied.refused !== undefined) throw new Error(applied.refused);
    const old = copyOf(editor.map);
    const { added, changed } = difference(old, applied.map);
    const whole = steps.some((s) => s.op === 'arrange');
    if (!editor.commit(applied.done, () => { editor.map = applied.map; }, { by: 'Claude', glide: true })) return { did: [], problems: [], note: 'Nothing is different.' };
    const ids = [...added, ...changed].filter((id) => editor.stage(id));
    editor.glow(ids);
    if (whole) editor.view.showAll(); else editor.view.show(ids);
    this.showChange(applied.done, ids);
    return { did: applied.done, problems: editor.findings.filter((f) => f.bad).map((f) => f.text) };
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
  private suggest(list: unknown[]): object {
    const { editor } = this;
    const ideas = list.slice(0, 8).map((i): Idea => {
      const idea = i as Partial<Idea>;
      return { title: String(idea.title || 'A change'), why: String(idea.why ?? ''), effect: String(idea.effect ?? ''), steps: listOf(idea.steps as Step[]) };
    });
    const doNotWork = editor.ideas.offer(ideas, 'From Claude, from the numbers of each stage. Nothing changes until you accept.');
    return { shown: ideas.length, doNotWork, problemsWithAll: editor.findings.filter((f) => f.bad).map((f) => f.text) };
  }
}

/** The list in a tool's input. Nothing checked it before: Claude can send it as text, or leave it out. */
function given(input: unknown, key: string): unknown[] {
  let list = (input as Record<string, unknown> | null)?.[key];
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { throw new Error(`${key} is not valid JSON.`); } }
  if (!Array.isArray(list) || !list.length || list.some((x) => !x || typeof x !== 'object')) throw new Error(`${key} must be a list of objects.`);
  return list as unknown[];
}
