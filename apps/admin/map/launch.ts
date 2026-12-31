/**
 * "Apply" after the first press (docs/stage-map.md, "Make a draft the real process"): Claude checks the draft on a GitHub
 * machine and gives a red or a green light, a person says yes to the change and to what happens to each open issue, and
 * then it goes live. The app's Worker holds where it is (apps/web/worker/flowLaunch.ts), so everybody sees the same, and
 * the person can close the page. Here is only the question, the light and the list.
 */
import { counted, esc, icon } from './dom';
import type { Editor } from './editor';
import type { Launch, Work } from './host';
import { stageOf } from './model';

/** How often the page asks while a machine works, and while nobody has the question open. */
const NEAR_MS = 5000, FAR_MS = 30_000;
const PARTS = { machine: 'A GitHub machine starts', tests: 'The automatic test', claude: 'Claude reads the draft', code: 'Claude writes the code', opens: 'The change gets ready' } as const;
const DOES = { again: 'Claude works on it again', closes: 'It closes' } as const;
const button = (does: string, words: string, main = false) => `<button class="pill${main ? ' main' : ''}" data-sure="${does}">${words}</button>`;
const buttons = (inside: string) => `<div class="buttons">${inside}</div>`;
const listed = (lines: readonly string[] = []) => (lines.length ? `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '');
const heading = (light: 'red' | 'green' | '', words: string) => `<h2 id="sure-name">${light ? `<i class="light ${light}" role="img" aria-label="${light === 'red' ? 'Red' : 'Green'} light"></i>` : ''}${esc(words)}</h2>`;

export class Launches {
  now: Launch | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private wait = 0;
  /** A press that waits for its answer, or why it did not work. */
  private busy = false;
  private fault = '';

  constructor(private readonly editor: Editor, private readonly dialog: HTMLDialogElement) {
    if (!editor.host.flow) return;
    void this.read();
    dialog.addEventListener('close', () => { this.open = false; this.again(); });
  }
  open = false;

  /** Whether the machines have a draft now. A second one waits. */
  get works(): boolean { return this.now?.step === 'checks' || this.now?.step === 'merges'; }
  /** The launch of the draft on the page. After a correction the draft can be checked again, so an old red light is over. */
  private get mine(): Launch | null {
    const { now } = this;
    const last = this.editor.drafts.last;
    return now && now.draft === last?.id && (now.version === last.version || now.step === 'ready') ? now : null;
  }
  /** Whether "Apply" opens the launch, and not the first question. */
  get speaks(): boolean { return this.works || ['no', 'ready', 'failed'].includes(this.mine?.step ?? ''); }
  /** The words of the button "Apply". */
  get label(): string {
    if (this.now?.step === 'checks') return 'Claude checks it…';
    if (this.now?.step === 'merges') return 'It goes live…';
    return ({ no: 'Correct it', ready: 'Say yes or no', failed: 'Apply: try again' } as Record<string, string>)[this.mine?.step ?? ''] ?? 'Apply';
  }

  private async read(): Promise<void> {
    clearTimeout(this.timer);
    try { this.take(await this.editor.host.flow!.read()); } catch { /* the next look says it */ }
    this.again();
  }
  private take(now: Launch | null): void {
    const before = this.now;
    this.now = now;
    if (JSON.stringify(before) === JSON.stringify(now)) return;
    if (before && now && before.id === now.id && before.step !== now.step && !this.open) {
      const said = { no: `Claude has corrections for "${now.name}".`, ready: `Claude checked "${now.name}". It waits for your yes.`, live: `"${now.name}" is live.`, failed: `"${now.name}": ${now.error ?? ''}` }[now.step as 'no'];
      if (said) this.editor.say(said);
    }
    this.editor.menus.drawBars();
    if (this.open) this.draw();
  }
  private again(): void {
    clearTimeout(this.timer);
    this.wait = this.open ? NEAR_MS : FAR_MS;
    if (this.works || (this.open && this.now?.step === 'ready')) this.timer = setTimeout(() => { if (document.hidden) this.again(); else void this.read(); }, this.wait);
  }

  show(): void { this.open = true; this.fault = ''; this.draw(); if (!this.dialog.open) this.dialog.showModal(); void this.read(); }

  /** Starts the check of the open draft. */
  async check(what: string[], stages: readonly string[]): Promise<void> {
    const { editor } = this;
    const sent = editor.drafts.keepAs('Applied');
    if (!sent) return;
    const issues = [...new Set(stages)].flatMap((stage) => Object.entries(editor.live.issues[stage] ?? {}).flatMap(([from, list]) => (list ?? []).map((n) => ({ issue: `LAN-${n}`, stage, from }))));
    this.now = null;
    await this.press(() => editor.host.flow!.check({ draft: sent.id, version: sent.version, name: sent.name, map: editor.map, what, issues }));
  }
  answer(does: string): void {
    const { editor, now } = this;
    if (!now || this.busy) return;
    if (does === 'stop') void this.press(() => editor.host.flow!.stop(now.id));
    if (does === 'live' && now.sha) {
      const until = `The process until ${new Date().toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
      void this.press(() => editor.host.flow!.approve(now.id, now.sha!)).then((good) => { if (good) editor.drafts.keepToday(until); });
    }
  }
  private async press(call: () => Promise<Launch | null>): Promise<boolean> {
    this.busy = true;
    this.fault = '';
    this.open = true;
    this.draw();
    if (!this.dialog.open) this.dialog.showModal();
    try { this.take(await call()); return true; } catch (e) { this.fault = e instanceof Error ? e.message : 'It did not work.'; return false; } finally { this.busy = false; this.draw(); this.again(); }
  }

  // ---- the question ----

  private draw(): void {
    const { now, dialog } = this;
    const top = dialog.scrollTop;
    const html = now ? this.html(now) : `${heading('', this.fault ? 'It did not start' : 'One moment…')}${buttons(button('no', 'Close'))}`;
    dialog.innerHTML = html.replace('<div class="buttons">', `${this.fault ? `<p class="fault" role="alert">${esc(this.fault)}</p>` : ''}<div class="buttons">`);
    if (this.busy) for (const b of dialog.querySelectorAll('button')) b.disabled = true;
    dialog.scrollTop = top;
  }
  private html(l: Launch): string {
    const { editor } = this;
    const last = editor.drafts.last;
    const changed = l.draft === last?.id && l.version !== last.version;
    const newer = changed ? '<p class="hint">You changed the draft after this check.</p>' : '';
    const pull = (words: string) => (l.pr ? `<a href="${esc(editor.host.pullLink(l.pr))}" target="_blank" rel="noopener">${words}</a>` : '');
    switch (l.step) {
      case 'checks': return `${heading('', `Claude checks "${l.name}"`)}${editor.host.work.html(this.work(l))}<p>Nothing changes in the process. You can close this: the button shows when the check is done.</p>${buttons(`${button('stop', 'Stop the check')}${button('no', 'Close', true)}`)}`;
      case 'no': return `${heading('red', `Correct "${l.name}" first`)}<p>${esc(l.why ?? '')}</p>${listed(l.list)}${buttons(`${button('again', 'Check it again')}${button('no', 'Close', true)}`)}`;
      case 'ready': return `${heading('green', `Put "${l.name}" live?`)}<p>${esc(l.why ?? '')}</p><h3>What will be different</h3>${listed(l.list)}${this.moves(l)}`
        + `<p>${l.code ? `${esc(l.code)} ${pull('Read the code')}. ` : ''}${l.tests === 'passed' ? 'All tests passed.' : l.tests === 'failed' ? `A test failed. ${pull('See which one')}, or check the draft again: Claude then reads what failed.` : `The tests run now. It goes live only when they pass. ${l.code ? '' : pull('See them')}`}</p>${newer}`
        + buttons(`${button('stop', 'No, stop it')}${changed || l.tests === 'failed' ? button('again', 'Check it again', true) : button('live', 'Yes, put it live', true)}`);
      case 'merges': return `${heading('', `"${l.name}" goes live`)}${editor.host.work.html(this.work(l))}<p>You can close this. The process that ran until now is kept as a draft, so you can go back to it.</p>${buttons(button('no', 'Close', true))}`;
      case 'live': return `${heading('green', `"${l.name}" is live`)}<p>The agents follow it now. Load the page again to see it as today's map.</p>${this.moved(l)}${buttons(button('no', 'Close', true))}`;
      default: return `${heading('', l.step === 'failed' ? 'The check did not end' : 'Stopped')}<p>${esc(l.error ?? 'Nothing changed in the process.')} ${pull('See the change')}</p>${buttons(`${button('code', `${icon('claude')}Use Claude Code`)}${button('no', 'Close')}${button('again', 'Check it again', true)}`)}`;
    }
  }
  /** What happens to each open issue that the draft touches, by stage, the ones that do not only stay first. */
  private moves(l: Launch): string {
    const moves = l.moves ?? [];
    if (!moves.length) return '<h3>Open issues</h3><p>No open issue is at a stage that changes.</p>';
    const acts = moves.filter((m) => m.does !== 'stays'), stay = moves.length - acts.length;
    const nameOf = (id: string) => stageOf(this.editor.today, id)?.name ?? stageOf(this.editor.map, id)?.name ?? '';
    const row = (m: (typeof moves)[number]) => `<li>${this.issue(m.issue)} ${esc(m.title ?? '')}<small>${esc(nameOf(m.stage))}. <b>${DOES[m.does as 'again']}.</b> ${esc(m.why)}${m.tell ? `<q>${esc(m.tell)}</q>` : ''}</small></li>`;
    return `<h3>${counted(moves.length, 'open issue', 'open issues')} at the stages that change</h3>`
      + (acts.length ? `<ul class="moves">${acts.map(row).join('')}</ul>` : '')
      + (stay ? `<details><summary>${acts.length ? `The other ${stay}` : stay === 1 ? 'It' : 'All of them'} ${stay === 1 ? 'goes' : 'go'} on from where ${stay === 1 ? 'it is' : 'they are'}</summary><ul class="moves">${moves.filter((m) => m.does === 'stays').map((m) => `<li>${this.issue(m.issue)} ${esc(m.title ?? '')}<small>${esc(nameOf(m.stage))}. ${esc(m.why)}</small></li>`).join('')}</ul></details>` : '');
  }
  private moved(l: Launch): string {
    const moved = l.moved ?? [];
    return moved.length ? `<h3>${counted(moved.filter((m) => m.ok).length, 'issue', 'issues')} moved</h3><ul class="moves">${moved.map((m) => `<li>${this.issue(m.issue)} <span class="${m.ok ? '' : 'fault'}">${esc(m.said)}</span></li>`).join('')}</ul>` : '';
  }
  private issue(id: string): string { return `<a href="${esc(this.editor.host.issueLink(Number(id.slice(4))))}">${esc(id)}</a>`; }

  /** The steps with their clocks, as every chat of the dashboard shows them. */
  private work(l: Launch): Work {
    if (l.step === 'merges') {
      const tested = l.tests === 'passed', began = (l.moved?.length ?? 0) > 0;
      return { sentAt: l.since, usual: null, got: 'You said yes', steps: [
        { words: 'The tests run, and the change merges', state: tested ? 'done' : 'running', from: l.since },
        { words: 'The new version starts', state: began ? 'done' : tested ? 'running' : 'waiting' },
        { words: 'The issues move', state: began ? 'running' : 'waiting' }
      ] };
    }
    const names = ['machine', 'tests', 'claude', ...(l.parts.some((p) => p.now === 'code') ? ['code'] : []), 'opens'] as (keyof typeof PARTS)[];
    return { sentAt: l.at, usual: null, got: 'Sent', steps: names.map((name, i) => {
      const at = l.parts.findIndex((p) => p.now === name);
      const next = l.parts[at + 1];
      if (at < 0) return { words: PARTS[name], state: i === 0 ? 'running' : 'waiting', ...(i === 0 ? { from: l.at } : {}) };
      return { words: PARTS[name], state: next ? 'done' : 'running', from: l.parts[at]!.at, ...(next ? { to: next.at } : {}) };
    }) };
  }
}
