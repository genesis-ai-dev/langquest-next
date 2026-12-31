import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_LIVE } from '../map/checks';
import { Chat } from '../map/chat';
import type { Editor } from '../map/editor';
import type { Line, Question } from '../map/host';
import { others } from '../map/talk';
import { TODAY } from '../map/today';

vi.mock('../../../scripts/flow.json', () => import('../../../scripts/testFlow.json'));

/** As much of a page's element as the chat uses. */
class Part {
  hidden = false; className = ''; textContent = ''; innerHTML = ''; value = ''; scrollTop = 0; scrollHeight = 0; clientWidth = 1200;
  style: Record<string, string> = {}; parts: Part[] = []; does: Record<string, (ev: unknown) => void> = {};
  append(...parts: Part[]) { this.parts.push(...parts); }
  get lastElementChild() { return this.parts.at(-1); }
  addEventListener(kind: string, does: (ev: unknown) => void) { this.does[kind] = does; }
  setAttribute() {} focus() {} remove() {} querySelector() { return null; }
  get words(): string { return [this.textContent, ...this.parts.map((p) => p.words)].join('\n'); }
}

/** A chat whose questions wait until the test answers them. */
function chat() {
  const els: Record<string, Part> = {};
  const el = (id: string) => (els[id] ??= new Part());
  const asked: { question: Question; on: (line: Line) => void; end: () => void; signal: AbortSignal }[] = [];
  const said: string[] = [];
  let choose: (d: Record<string, string>) => void = () => {};
  const editor = {
    el, map: TODAY, today: TODAY, live: NO_LIVE, findings: [], selected: null, line: null, stage: () => undefined, lineOf: () => undefined, say: (t: string) => said.push(t),
    drafts: { open: 'today' }, ideas: { forClaude: [] }, panel: { open() {} }, menus: { openUnder: (_: unknown, html: string, taken: typeof choose) => { el('menu').innerHTML = html; choose = taken; } },
    host: { work: { html: () => '', tick() {} }, chat: (question: Question, on: (line: Line) => void, signal: AbortSignal) => new Promise<void>((end) => { asked.push({ question, on, end, signal }); }) }
  };
  const talk = new Chat(editor as unknown as Editor);
  talk.startNew();
  const press = (id: string) => el(id).does['click']!({ currentTarget: el(id) });
  return {
    asked, said, el, ask: (text: string) => talk.ask(text), startNew: () => press('new-talk'),
    goTo: (n: number) => { press('talks'); choose({ talk: String(n) }); },
    /** The words that show. */
    log: () => el('log').parts.filter((p) => !p.hidden).map((p) => p.words).join('\n')
  };
}

describe('the conversations of the chat', () => {
  beforeEach(() => { vi.stubGlobal('document', { createElement: () => new Part() }); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('gives Claude the earlier messages of this conversation, and none of another one', async () => {
    const c = chat();
    const first = c.ask('Why does the merge wait?');
    c.asked[0]!.on({ text: 'A person must say yes.' });
    c.asked[0]!.end();
    await first;
    void c.ask('And the films?');
    expect(c.asked[1]!.question.ask).toContain('Claude: A person must say yes.');
    c.startNew();
    void c.ask('Where do tokens go?');
    expect(c.asked[2]!.question.ask).not.toMatch(/EARLIER IN THIS TALK|say yes\./);
    expect(c.asked[2]!.question.ask).toContain('THE PERSON SAYS:\nWhere do tokens go?');
  });

  it('keeps an answer in its own conversation while a person is in another one', async () => {
    const c = chat();
    const first = c.ask('Why does the merge wait?');
    c.startNew();
    expect(c.asked[0]!.signal.aborted).toBe(false);
    c.asked[0]!.on({ text: 'A person must say yes.' });
    c.asked[0]!.end();
    await first;
    expect(c.log()).not.toContain('A person must say yes.');
    expect(c.said).toEqual(['Claude ended its answer in "Why does the merge wait?".']);
    c.goTo(0);
    expect(c.el('menu').innerHTML).toContain('Why does the merge wait?');
    expect(c.log()).toContain('A person must say yes.');
  });

  it('makes no second empty conversation, and lists only those with a message', () => {
    const c = chat();
    c.startNew();
    expect(c.el('log').parts).toHaveLength(1);
    expect(c.el('talks').hidden).toBe(true);
    void c.ask('One');
    c.startNew();
    c.startNew();
    expect(c.el('log').parts).toHaveLength(2);
    expect(c.el('talks').hidden).toBe(false);
  });

  it('lists the last used first', () => {
    const [a, b, now, empty] = [{ name: 'a', at: 1 }, { name: 'b', at: 2 }, { name: 'c', at: 3 }, { name: '', at: 0 }] as const;
    expect(others([a, b, now, empty], now).map((t) => t.name)).toEqual(['b', 'a']);
  });
});
