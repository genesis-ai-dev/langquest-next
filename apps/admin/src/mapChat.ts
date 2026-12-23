/**
 * The chat with Claude on the map of the videos and the issues (docs/stage-map.md): one answer of Claude for one POST.
 * What Claude knows and which tools it has are fixed here (map/prompt.ts), so the key can serve this page and nothing
 * else. The page runs the tools and keeps the talk; nothing of it is kept here.
 *
 * The answer is one JSON value a line: `{"text": "..."}` while Claude writes, then `{"content": [...], "stop": "..."}`,
 * or `{"error": "..."}`. So the page needs no part of Claude's API.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { MAP_PROMPT, MAP_TOOLS } from '../map/prompt';

export const CHAT_MODEL = 'claude-opus-5-6';
/** A talk of the page starts again at 260,000 characters (map/chat.ts LONG_TALK); the map itself comes on top. */
export const CHAT_BYTES = 600_000;
const MOST_TURNS = 300;
const MAX_TOKENS = 16_000;

/** The talk the page sent, checked; null when it is not one. Blocks go to Claude as they came: its API checks them. */
export function talkOf(input: unknown): BetaMessageParam[] | null {
  const turns = (input as { turns?: unknown } | null)?.turns;
  if (!Array.isArray(turns) || !turns.length || turns.length > MOST_TURNS) return null;
  const good = turns.every((t: unknown) => {
    const { role, content } = (t ?? {}) as { role?: unknown; content?: unknown };
    return (role === 'user' || role === 'assistant') && ((typeof content === 'string' && content.trim() !== '')
      || (Array.isArray(content) && content.length > 0 && content.every((b: unknown) => typeof (b as { type?: unknown } | null)?.type === 'string')));
  });
  if (!good || (turns[turns.length - 1] as { role: string }).role !== 'user') return null;
  return (turns as BetaMessageParam[]).map(({ role, content }) => ({ role, content }) as BetaMessageParam);
}

/** What the person reads when Claude gives no answer. `off`: nobody can chat until the key is there or good again. */
export function chatFault(e: unknown): { error: string; off?: true } {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { error: 'Claude does not accept the key of this page. An admin must put in a new key.', off: true };
  if (e instanceof Anthropic.RateLimitError) return { error: 'Claude has too many questions now. Wait one minute, then send it again.' };
  if (e instanceof Anthropic.PaymentRequiredError || (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message))) return { error: 'The Claude account of this page has no money left. An admin must add some.', off: true };
  if (e instanceof Anthropic.BadRequestError) return { error: 'Claude could not read this talk. Start a new talk.' };
  if (e instanceof Anthropic.APIConnectionError) return { error: 'The connection to Claude stopped. Send it again.' };
  if (e instanceof Anthropic.APIError) return { error: 'Claude is not available now. Try again in a few minutes.' };
  return { error: 'Claude\'s answer was not complete. Send it again.' };
}

/** Claude's answer to the talk, as it comes. Closing the page's request stops Claude. */
export function answerTalk(client: Anthropic, turns: BetaMessageParam[], log: (line: string) => void = () => {}): ReadableStream<Uint8Array> {
  const stream = client.beta.messages.stream({
    model: CHAT_MODEL,
    max_tokens: MAX_TOKENS,
    // The words that never change come first and stay ready between answers; the talk before the newest message too.
    cache_control: { type: 'ephemeral' },
    system: [{ type: 'text', text: MAP_PROMPT, cache_control: { type: 'ephemeral' } }],
    tools: MAP_TOOLS.map((tool) => ({ ...tool, eager_input_streaming: true })),
    output_config: { effort: 'medium' },
    // When Claude's safety check stops an answer, another model of Claude tries it in the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    messages: turns
  });
  const out = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(to) {
      const line = (value: unknown) => { try { to.enqueue(out.encode(`${JSON.stringify(value)}\n`)); } catch { /* The page closed it. */ } };
      stream.on('text', (text) => line({ text }));
      try {
        const message = await stream.finalMessage();
        line({ content: message.content, stop: message.stop_reason });
        const u = message.usage;
        log(`map chat: ${message.stop_reason}, in ${u.input_tokens}, ready ${u.cache_read_input_tokens ?? 0}, kept ${u.cache_creation_input_tokens ?? 0}, out ${u.output_tokens}`);
      } catch (e) {
        if (!stream.aborted) { line(chatFault(e)); log(`map chat: ${e instanceof Anthropic.APIError ? `${e.status ?? 'no'} answer` : 'not complete'}`); }
      }
      try { to.close(); } catch { /* Closed already. */ }
    },
    cancel() { stream.abort(); }
  });
}
