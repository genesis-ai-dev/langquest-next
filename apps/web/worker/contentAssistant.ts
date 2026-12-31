import { emptyRecordingRules, emptyRules, OUTLINE_CHARS, recordingRulesError, rulesError, type RecordingsChange, type RulesChange } from '@langquest-next/own-content';
import { ANSWER_SCHEMA, answerOf, INSTRUCTIONS, type Answer } from './contentAssistantPrompt';
import { RECORDINGS_INSTRUCTIONS, RECORDINGS_SCHEMA, recordingsAnswerOf } from './recordingsAssistantPrompt';
import { serviceClient, type Env } from './env';
import { textUpTo } from './requestBody';

/**
 * The assistant of Bring in our own content (docs/own-content.md, migration 20261229040000_content_assistant.sql). The
 * app sends an outline of the organization's files and what the admin wants; a model on OpenRouter answers with a change
 * to the rules, and the app's own code runs the rules and counts. Nothing the model says is run or published here.
 *
 *   GET  /api/orgs/:org/content-assistant   { on, used, again }: whether there is one, how much of today's limit is used
 *                                           (0 to 1) and when the next day starts
 *   POST /api/orgs/:org/content-assistant   { outline, said, language, about? }: the answer, and the same use after it.
 *                                           `about: 'recordings'` is for a team's own recordings, whose rules are others
 *
 * Both need a bearer token of someone with Manage Reference at the organization's level. There is an assistant only
 * while OPENROUTER_API_KEY is set. Email addresses and phone numbers are taken out before the model reads anything
 * (`withoutContacts`). What each answer cost is kept for each organization and day; at the day's limit it
 * answers 429 and everything else of the page goes on.
 */
export interface Use { used: number; limit: number; again: string }
export interface AssistantDeps {
  /** Unset: there is no assistant. */
  key?: string | undefined;
  url: string;
  model: string;
  profileOf(token: string): Promise<string | null>;
  /** `content_assistant_use`: null unless this person may. */
  use(orgId: string, by: string): Promise<Use | null>;
  /** `content_assistant_begin`: a run with `reserve` dollars held for it, or none at the limit. */
  begin(orgId: string, by: string, model: string, reserve: number): Promise<(Use & { run: string | null }) | null>;
  /** `content_assistant_end`: what it cost in the end. */
  end(run: string, r: { cost: number; read: number; wrote: number; fault: string | null }): Promise<void>;
  fetch: typeof fetch;
}

/** Held for an answer until its cost is known: more than one costs, so several at once pass the limit by little. */
export const RESERVE_USD = 0.25;
/** For an answer and its correction together: the app waits 120 seconds (apps/mobile/src/server/sessionSafeFetch.ts). */
const TIMEOUT_MS = 110_000;
const MAX_ANSWER = 12_000, MAX_SAID = 12, MAX_WORDS = 2000;

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });
const bearer = (r: Request) => /^Bearer (.+)$/.exec(r.headers.get('authorization') ?? '')?.[1];
const PATH = /^\/api\/orgs\/([^/]+)\/content-assistant$/;
export const isAssistantPath = (path: string) => PATH.test(path);
/** What the app is told: a share, not dollars. */
const shown = (u: Use) => ({ used: u.limit > 0 ? Math.min(1, u.used / u.limit) : 1, again: u.again });

interface Said { by: 'admin' | 'assistant'; text: string }
interface Asked { outline: string; said: Said[]; language: string; recordings: boolean }

function askedOf(v: unknown): Asked | null {
  const b = v as (Partial<Asked> & { about?: unknown }) | null;
  if (typeof b !== 'object' || b === null || typeof b.outline !== 'string' || !b.outline || b.outline.length > OUTLINE_CHARS + 1000) return null;
  if (typeof b.language !== 'string' || !/^[A-Za-z-]{2,12}$/.test(b.language)) return null;
  if (!Array.isArray(b.said) || !b.said.every((s) => (s?.by === 'admin' || s?.by === 'assistant') && typeof s.text === 'string' && s.text.length <= MAX_WORDS)) return null;
  return { outline: b.outline, said: b.said.slice(-MAX_SAID), language: b.language, recordings: b.about === 'recordings' };
}

/**
 * An email address, and a phone number with its country's or its area's code in brackets. A bare row of digits stays:
 * the rules are about names of files such as 040-001-001.mp3, which look the same as a number. Each part has a
 * longest length, so a long text without spaces takes no longer than others.
 */
const EMAIL = /[^\s@<>()[\]`,;:"']{1,100}@[^\s@<>()[\]`,;:"'.]{1,100}(?:\.[^\s@<>()[\]`,;:"'.]{1,100}){1,8}/g;
const PHONE = /(?<![\p{L}\p{N}])(?:\+\d(?:[ ().-]{0,3}\d){6,14}|\(\+?\d{2,5}\)(?:[ .-]{0,3}\d){6,10})(?!\d)/gu;
/** A text without them: the assistant is Claude, which gets no personal data (docs/decisions/2026-12-31-claude-gets-no-personal-data.md). */
export const withoutContacts = (text: string) => text.replace(EMAIL, '[hidden]').replace(PHONE, '[hidden]');
const HIDDEN_NOTE = '\n\n[hidden] stands for an email address or a phone number that was taken out. Never put it in a rule.';

interface Message { role: 'system' | 'user' | 'assistant'; content: string }

function messagesOf(a: Asked): Message[] {
  const outline = withoutContacts(a.outline);
  const talk = withoutContacts(a.said.map((s) => `${s.by === 'admin' ? 'Admin' : 'You'}: ${s.text}`).join('\n'));
  const note = `${outline}${talk}`.includes('[hidden]') ? HIDDEN_NOTE : '';
  return [
    { role: 'system', content: a.recordings ? RECORDINGS_INSTRUCTIONS : INSTRUCTIONS },
    { role: 'user', content: `<outline>\n${outline}\n</outline>${note}\n\nLanguage for \`say\` and \`answers\`: ${a.language}\n\n${talk
      ? `What you and the admin said, the last is what to do now:\n${talk}`
      : `The admin has said nothing yet. These rules are a first try by simple code. Make them better where they are wrong, and in \`say\` tell what the ${a.recordings ? 'files' : 'content'} became. If they are right, set changed to false.`}` }
  ];
}

/** Why a call to the model failed, for the record: a status, or `timeout`, `answer`, `rules`. */
class Fault extends Error { constructor(readonly code: string, readonly spent: boolean) { super(code); } }
interface Spent { cost: number; read: number; wrote: number }
interface Reply { error?: { code?: number }; choices?: { message?: { content?: string } }[]; usage?: { cost?: number; prompt_tokens?: number; completion_tokens?: number } }

const late = (e: unknown) => (e as { name?: string } | null)?.name === 'TimeoutError';

async function askModel(deps: AssistantDeps, messages: Message[], schema: object, spent: Spent, signal: AbortSignal): Promise<string> {
  let res: Response, body: Reply | null;
  try {
    res = await deps.fetch(`${deps.url}/chat/completions`, {
      method: 'POST', signal, headers: { authorization: `Bearer ${deps.key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: deps.model, messages, max_tokens: MAX_ANSWER, response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } },
        // Only companies that do not keep an organization's words to train on, and that hold to the shape.
        provider: { data_collection: 'deny', require_parameters: true }
      })
    });
    // The status can come long before the answer, so the time can run out here too.
    body = await res.json().catch((e: unknown) => { if (signal.aborted) throw e; return null; }) as Reply | null;
  } catch (e) { throw new Fault(late(e) ? 'timeout' : 'network', late(e)); }
  spent.cost += body?.usage?.cost ?? 0; spent.read += body?.usage?.prompt_tokens ?? 0; spent.wrote += body?.usage?.completion_tokens ?? 0;
  if (!res.ok || body?.error) throw new Fault(String(body?.error?.code ?? res.status), false);
  return body?.choices?.[0]?.message?.content ?? '';
}

type AnyAnswer = Answer<RulesChange> | Answer<RecordingsChange>;

/** Why its change is not one, or null. */
function wrongWith(change: RulesChange | RecordingsChange): string | null {
  const byId = <T extends { id: string }>(places: T[]) => Object.fromEntries(places.map(({ id, ...p }) => [id, p]));
  if ('existing' in change) {
    return recordingRulesError({
      ...emptyRecordingRules(), rules: change.rules, languages: Object.fromEntries(change.languages.map((l) => [l.word, l.language])), books: Object.fromEntries(change.books.map((b) => [b.word, b.book])),
      places: byId(change.places), leaveOut: change.leaveOut, existing: change.existing
    });
  }
  const { documents, tables, wordMark, places, leaveOut } = change;
  return rulesError({ ...emptyRules('eng'), documents, tables, ...(wordMark ? { wordMark } : {}), places: byId(places), leaveOut });
}

function checked(content: string, recordings: boolean): { answer: AnyAnswer } | { wrong: string } {
  let v: unknown;
  try { v = JSON.parse(content.replace(/^\s*```(?:json)?|```\s*$/g, '')); } catch { return { wrong: 'It was not JSON.' }; }
  const answer: AnyAnswer | null = recordings ? recordingsAnswerOf(v) : answerOf(v);
  if (!answer) return { wrong: '`say` was missing.' };
  if (!answer.change) return { answer };
  const no = wrongWith(answer.change);
  return no ? { wrong: `These are not rules: ${no}.` } : { answer };
}

/** One answer; a wrong one is sent back once with what is wrong with it. */
async function answerFor(deps: AssistantDeps, asked: Asked, spent: Spent): Promise<AnyAnswer> {
  const messages = messagesOf(asked), signal = AbortSignal.timeout(TIMEOUT_MS);
  for (let n = 1; ; n++) {
    const content = await askModel(deps, messages, asked.recordings ? RECORDINGS_SCHEMA : ANSWER_SCHEMA, spent, signal);
    const r = checked(content, asked.recordings);
    if ('answer' in r) return r.answer;
    if (n === 2) throw new Fault('rules', false);
    messages.push({ role: 'assistant', content: content || '{}' }, { role: 'user', content: `${r.wrong} Give the whole answer again, corrected.` });
  }
}

export async function handleContentAssistant(request: Request, deps: AssistantDeps): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return json(405, { error: 'Not supported here.' });
  const token = bearer(request);
  const by = token ? await deps.profileOf(token) : null;
  if (!by) return json(401, { error: 'Sign in again.' });
  let orgId: string;
  try { orgId = decodeURIComponent(PATH.exec(new URL(request.url).pathname)![1]!); } catch { return json(404, { error: 'Not found.' }); }
  if (request.method === 'GET') {
    if (!deps.key) return json(200, { on: false });
    const use = await deps.use(orgId, by);
    return use ? json(200, { on: true, ...shown(use) }) : json(403, { error: 'Only someone who manages reference material may do this.' });
  }
  if (!deps.key) return json(503, { error: 'off' });
  let asked: Asked | null = null;
  try { asked = askedOf(JSON.parse(await textUpTo(request, 400_000) ?? 'null')); } catch { /* answered below */ }
  if (!asked) return json(400, { error: 'bad' });
  const begun = await deps.begin(orgId, by, deps.model, RESERVE_USD);
  if (!begun) return json(403, { error: 'Only someone who manages reference material may do this.' });
  if (!begun.run) return json(429, { error: 'limit', ...shown(begun) });
  const spent: Spent = { cost: 0, read: 0, wrote: 0 };
  const done = async (cost: number, fault: string | null) => {
    await deps.end(begun.run!, { cost, read: spent.read, wrote: spent.wrote, fault });
    return shown(await deps.use(orgId, by) ?? begun);
  };
  try {
    const { say, answers, askTeam, move, change } = await answerFor(deps, asked, spent);
    return json(200, { say, answers, askTeam, move, change: change satisfies RulesChange | RecordingsChange | null, ...await done(spent.cost, null) });
  } catch (e) {
    const fault = e instanceof Fault ? e : new Fault('failed', false);
    // What kind of failure, never the words.
    console.error(JSON.stringify({ event: 'content_assistant_failed', fault: fault.code }));
    // One that was cut off may have cost something nobody told us: what is held for one counts.
    return json(502, { error: 'failed', ...await done(fault.spent ? spent.cost + RESERVE_USD : spent.cost, fault.code.slice(0, 40)) });
  }
}

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1';
export const ASSISTANT_MODEL = 'anthropic/claude-sonnet-5.6';

export function assistantDeps(env: Env, profileOf: AssistantDeps['profileOf']): AssistantDeps {
  const rpc = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    const { data, error } = await serviceClient(env).rpc(name, args);
    if (error) throw new Error(`${name}: ${error.message}`);
    return data as unknown;
  };
  return {
    key: env.OPENROUTER_API_KEY, url: env.OPENROUTER_URL ?? OPENROUTER_URL, model: env.ASSISTANT_MODEL ?? ASSISTANT_MODEL, profileOf, fetch: (input, init) => fetch(input, init),
    use: (orgId, by) => rpc('content_assistant_use', { p_org: orgId, p_by: by }) as Promise<Use | null>,
    begin: (orgId, by, model, reserve) => rpc('content_assistant_begin', { p_org: orgId, p_by: by, p_model: model, p_reserve: reserve }) as Promise<(Use & { run: string | null }) | null>,
    end: async (run, r) => { await rpc('content_assistant_end', { p_run: run, p_cost: r.cost, p_read: r.read, p_wrote: r.wrote, p_fault: r.fault }); }
  };
}
