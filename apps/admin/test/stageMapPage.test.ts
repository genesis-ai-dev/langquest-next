import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { STAGE_MAP_SCRIPT, STAGE_MAP_VERSION } from '../src/generated/stageMapPage';
import { handle } from '../src/index';
import type { Env } from '../src/env';
import { answerTalk, chatFault, talkOf } from '../src/mapChat';
import { SM_LOGIC } from '../src/pageStageMap';
import { parseMapAction } from '../../web/worker/mapActions';

type Answer = { content: unknown[]; stop: string | null };
const logic = new Function(`${SM_LOGIC}; return { smSave, smAnswer };`)() as {
  smSave: (draft: { id: string; name: string }, v: object, after: string | null) => { version: { claude: boolean; what: string[] } };
  smAnswer: (body: ReadableStream<Uint8Array>, onText: (t: string) => void, fault: (t: string, off?: boolean) => Error) => Promise<Answer>;
};
const ID = '5a000000-0000-4000-8000-000000000001';
const bodyOf = (...parts: string[]) => new ReadableStream<Uint8Array>({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } });
const get = (path: string) => handle(new Request(`https://app.langquest.org${path}`), { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_ANON_KEY: 'k' } as Env);

describe('the page of the map', () => {
  it('gives the map\'s script by its version, to keep, and the page for any other name', async () => {
    const res = await get(`/ops-dashboard/stage-map-${STAGE_MAP_VERSION}.js`);
    expect(res.headers.get('content-type')).toContain('text/javascript');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(await res.text()).toBe(STAGE_MAP_SCRIPT);
    expect((await get('/ops-dashboard/stage-map-0.js')).headers.get('content-type')).toContain('text/html');
  });

  it('writes no style in HTML, which the page\'s policy refuses', () => {
    expect(STAGE_MAP_SCRIPT).not.toMatch(/<[a-z][^<>`]*\sstyle=/);
  });

  it('sends a version of a draft that the Worker takes', () => {
    const sent = logic.smSave({ id: ID, name: 'Draft 1' }, { id: ID, by: 'Claude', at: 5, what: Array.from({ length: 30 }, () => 'x'.repeat(900)), map: { v: 3, stages: [], areas: [] } }, null);
    expect(sent.version).toMatchObject({ claude: true });
    expect(parseMapAction(sent)).toEqual(sent);
  });
});

describe('the chat', () => {
  const read = (body: ReadableStream<Uint8Array>) => { let said = ''; return logic.smAnswer(body, (t) => { said += t; }, (t, off) => Object.assign(new Error(t), { off })).then((a) => ({ ...a, said })); };

  it('reads an answer that comes in pieces, and says why there is none', async () => {
    const whole = `{"text":"Hé"}\n{"text":"llo"}\n{"content":[{"type":"text","text":"Héllo"}],"stop":"end_turn"}\n`;
    const bytes = new TextEncoder().encode(whole);
    const cut = new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); } });
    expect(await read(cut)).toEqual({ said: 'Héllo', content: [{ type: 'text', text: 'Héllo' }], stop: 'end_turn' });
    await expect(read(bodyOf('{"error":"No key","off":true}\n'))).rejects.toMatchObject({ message: 'No key', off: true });
    await expect(read(bodyOf('{"text":"Half"}\n'))).rejects.toThrow('connection to Claude stopped');
  });

  it('takes only a talk that ends with the person', () => {
    expect(talkOf({ turns: [{ role: 'user', content: 'Hi', extra: 1 }] })).toEqual([{ role: 'user', content: 'Hi' }]);
    for (const turns of [undefined, [], [{ role: 'system', content: 'x' }], [{ role: 'user', content: '' }], [{ role: 'user', content: [{}] }], [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]]) expect(talkOf({ turns })).toBeNull();
  });

  /** A made-up Claude API: its events, or a status. */
  const claude = (events: object[] | number, seen: { body?: Record<string, unknown>; beta?: string | null } = {}) => new Anthropic({
    apiKey: 'k', maxRetries: 0,
    fetch: async (_url, init) => {
      seen.body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      seen.beta = new Headers(init?.headers as HeadersInit).get('anthropic-beta');
      if (typeof events === 'number') return Response.json({ type: 'error', error: { type: 'x', message: 'no' } }, { status: events });
      return new Response(events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
    }
  });
  const talk = talkOf({ turns: [{ role: 'user', content: 'Add a check' }] })!;

  it('asks Claude with the fixed words and tools, and passes on the words, the blocks and the stop', async () => {
    const seen: { body?: Record<string, unknown>; beta?: string | null } = {};
    const usage = { input_tokens: 1, output_tokens: 1 };
    const out = await read(answerTalk(claude([
      { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } }, { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'I add it.' } }, { type: 'content_block_stop', index: 1 },
      { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 't', name: 'change_map', input: {} } },
      { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"steps":' } },
      { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '[]}' } }, { type: 'content_block_stop', index: 2 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage }, { type: 'message_stop' }
    ], seen), talk));
    expect(out).toMatchObject({ said: 'I add it.', stop: 'tool_use', content: [{ type: 'thinking', signature: 'sig' }, { type: 'text' }, { type: 'tool_use', name: 'change_map', input: { steps: [] } }] });
    expect(seen.body).toMatchObject({ model: 'claude-opus-5-6', fallbacks: 'default', stream: true, messages: [{ role: 'user', content: 'Add a check' }] });
    expect((seen.body!['tools'] as { name: string }[]).map((t) => t.name)).toEqual(['change_map', 'suggest_map']);
    expect(seen.body).not.toHaveProperty('thinking');
    expect(seen.beta).toContain('server-side-fallback-2026-07-01');
  });

  it('says in plain words why Claude does not answer', async () => {
    await expect(read(answerTalk(claude(429), talk))).rejects.toThrow('too many questions');
    await expect(read(answerTalk(claude(401), talk))).rejects.toMatchObject({ off: true });
    await expect(read(answerTalk(claude(402), talk))).rejects.toMatchObject({ off: true });
    await expect(read(answerTalk(claude(529), talk))).rejects.toThrow('not available now');
    expect(chatFault(new SyntaxError('x')).error).toContain('not complete');
  });
});
