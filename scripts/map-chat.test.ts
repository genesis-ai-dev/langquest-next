import { describe, expect, it } from 'vitest';
import { MAP_TOOLS, MapTools } from '../apps/admin/src/generated/mapTools.mjs';
import { claudeArgs, faultOf, pageLines, Sender, toolAnswer } from './map-chat.mjs';

/** The GitHub machine's side of the map's chat (scripts/map-chat.mjs): no Claude and no network here. */
type Message = Record<string, unknown>;
const event = (e: Message): Message => ({ type: 'stream_event', event: e });

describe('Claude\'s messages, as the page gets them', () => {
  it('gives the words as they come, and a change only after the tool took it', () => {
    const lines = pageLines();
    const steps = { steps: [{ op: 'arrange' }] };
    expect([
      event({ type: 'content_block_start', content_block: { type: 'thinking' } }),
      event({ type: 'content_block_start', content_block: { type: 'text' } }),
      event({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'I add it.' } }),
      event({ type: 'content_block_start', content_block: { type: 'tool_use', name: 'mcp__map__change_map' } }),
      { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'mcp__map__change_map', input: steps }, { type: 'tool_use', id: 'b', name: 'mcp__map__suggest_map', input: {} }] } }
    ].flatMap(lines)).toEqual([{ now: 'thinks' }, { now: 'writes' }, { text: '\n' }, { text: 'I add it.' }, { now: 'changes' }]);
    expect(lines({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a' }, { type: 'tool_result', tool_use_id: 'b', is_error: true }] } }))
      .toEqual([{ use: 'change_map', input: steps }, { now: 'looks' }]);
  });

  it('says in plain words why there is no whole answer', () => {
    const result = (more: Message): Message[] => [{ type: 'result', subtype: 'success', is_error: false, ...more }];
    expect(faultOf(result({}))).toBeNull();
    expect(faultOf(result({ subtype: 'error_max_turns', is_error: true }))?.error).toContain('too many steps');
    expect(faultOf(result({ is_error: true, result: 'OAuth token has expired' }))?.error).toContain('does not accept the key');
    expect(faultOf([])?.error).toContain('not complete');
  });
});

describe('Claude Code on the machine', () => {
  it('has the tools of the map and no other: no shell, no files, no web', () => {
    const args = claudeArgs('/tmp/x');
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args).toContain('--strict-mcp-config');
    expect(args[args.indexOf('--allowedTools') + 1]).toBe(MAP_TOOLS.map((t: { name: string }) => `mcp__map__${t.name}`).join(','));
  });

  it('gets its tools by MCP, and hears why a change does not work', () => {
    const tools = new MapTools({ v: 3, stages: [], areas: [] }, { days: 7, used: 0 });
    const ask = (method: string, params?: Message) => toolAnswer(tools, { jsonrpc: '2.0', id: 1, method, params }) as { result?: { tools?: { name: string }[]; isError?: boolean; content?: { text: string }[] }; error?: unknown };
    expect(toolAnswer(tools, { method: 'notifications/initialized' })).toBeNull();
    expect(ask('tools/list').result?.tools?.map((t) => t.name)).toEqual(['change_map', 'suggest_map', 'ask_team']);
    // The fix team's tool only shows a text to the person: it answers so, and refuses one with no words.
    const shown = ask('tools/call', { name: 'ask_team', arguments: { title: ' Show the age of each issue ', text: 'On each stage.' } }).result;
    expect(JSON.parse(shown?.content?.[0]?.text ?? '')).toMatchObject({ shown: 'Show the age of each issue', next: expect.stringContaining('Nothing is sent') });
    expect(ask('tools/call', { name: 'ask_team', arguments: { title: 'x', text: ' ' } }).result?.isError).toBe(true);
    const refused = ask('tools/call', { name: 'change_map', arguments: { steps: [{ op: 'remove_stage', id: 'nothing' }] } }).result;
    expect(refused?.isError).toBe(true);
    expect(refused?.content?.[0]?.text).toBeTruthy();
    expect(ask('resources/list').error).toBeTruthy();
  });
});

describe('the lines on their way to the page', () => {
  it('puts words together, sends each line once, and stops when the Worker says so', async () => {
    const calls: { from: number; lines: Message[] }[] = [];
    let answer: () => { stop: boolean } = () => { throw new Error('down'); };
    const sender = new Sender(async (body: { from: number; lines: Message[] }) => { calls.push(structuredClone(body)); return answer(); });
    sender.add({ text: 'a' }, { text: 'b' });
    await sender.send();
    // The Worker may have those words already, so they stay one line of their own.
    sender.add({ text: 'c' });
    answer = () => ({ stop: false });
    await sender.send();
    sender.add({ done: true });
    answer = () => ({ stop: true });
    await sender.all();
    expect(calls).toEqual([{ from: 0, lines: [{ text: 'ab' }] }, { from: 0, lines: [{ text: 'ab' }, { text: 'c' }] }, { from: 2, lines: [{ done: true }] }]);
    expect(sender.stopped).toBe(true);
  });
});
