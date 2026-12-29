/**
 * The ops dashboard's taps on an organization's request to bring its content in (Support, Content requests;
 * docs/own-content.md): a date, words, the rules that make the content, or its end, and links to the files. Checked
 * here before opsActions.ts acts on them.
 */
export type ContentAction =
  | { kind: 'content-request'; id: string; do: 'making' | 'say' | 'ready' | 'close'; text: string; due: string | null; answers: string[]; rules: Record<string, unknown> | null }
  | { kind: 'content-files'; id: string }
  /** The assistant's dollars a day for one organization, or for all ('*'); null gives one the limit of all again. */
  | { kind: 'assistant-limit'; org: string; usd: number | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const CONTENT_TEXT_MAX = 4000;
/** The rules' own limit in the database (content_requests.rules). */
export const CONTENT_RULES_MAX = 2 * 1024 * 1024;

/** What the dashboard sent, checked; null when it is not a content action, or not a good one. */
export function parseContentAction(input: unknown): ContentAction | null {
  if (typeof input !== 'object' || input === null) return null;
  const a = input as Record<string, unknown>;
  if (a.kind === 'assistant-limit') {
    if (typeof a.org !== 'string' || !/^(\*|[\w-]{1,64})$/.test(a.org)) return null;
    if (a.usd !== null && !(typeof a.usd === 'number' && a.usd >= 0 && a.usd <= 1000)) return null;
    return a.usd === null && a.org === '*' ? null : { kind: 'assistant-limit', org: a.org, usd: a.usd as number | null };
  }
  if (typeof a.id !== 'string' || !UUID.test(a.id)) return null;
  const id = a.id.toLowerCase();
  if (a.kind === 'content-files') return { kind: 'content-files', id };
  if (a.kind !== 'content-request' || !['making', 'say', 'ready', 'close'].includes(a.do as string)) return null;
  const does = a.do as 'making' | 'say' | 'ready' | 'close';
  const text = typeof a.text === 'string' ? a.text.replace(/\r\n?/g, '\n').trim() : '';
  if (text.length > CONTENT_TEXT_MAX || ((does === 'say' || does === 'close') && !text)) return null;
  const due = typeof a.due === 'string' && DAY.test(a.due) && !Number.isNaN(Date.parse(a.due)) ? a.due : null;
  if (does === 'making' && !due) return null;
  const said = Array.isArray(a.answers) ? a.answers : [];
  const answers = said.map((x) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : ''));
  if (answers.length > 4 || answers.some((x) => !x || x.length > 80)) return null;
  const rules = a.rules as Record<string, unknown> | null | undefined;
  if (does === 'ready' && (typeof rules !== 'object' || rules === null || rules.format !== 'contentRules@1' || JSON.stringify(rules).length > CONTENT_RULES_MAX)) return null;
  return { kind: 'content-request', id, do: does, text, due: does === 'making' ? due : null, answers: does === 'say' ? answers : [], rules: does === 'ready' ? rules ?? null : null };
}

export interface ContentActionDeps {
  /** `content_request_staff`: `ok`, or why not. */
  contentRequest(a: Extract<ContentAction, { kind: 'content-request' }>, by: string): Promise<string>;
  /** `content_assistant_limit_set`: `ok`, or why not. */
  assistantLimit(org: string, usd: number | null, by: string): Promise<string>;
  /** Links to the request's files, good for hours; null when they are gone. */
  contentFiles(id: string): Promise<string[] | null>;
  record(row: { profileId: string; action: string; target: string; result: 'ok' | 'refused' | 'error'; detail?: string }): Promise<void>;
}

const REFUSED: Record<string, string> = {
  not_found: 'No request has that id.', ended: 'This request has ended.', no_date: 'Give a day that is not past.', no_words: 'Write some words first.', no_rules: 'That file is not a set of rules from the app.'
};

export async function actOnContent(deps: ContentActionDeps, by: string, action: ContentAction, name: string): Promise<{ ok: true; result: string; links?: string[] } | { ok: false; status: 400 | 404; error: string }> {
  if (action.kind === 'content-files') {
    const links = await deps.contentFiles(action.id);
    await deps.record({ profileId: by, action: name, target: action.id, result: links ? 'ok' : 'refused', ...(links ? {} : { detail: 'gone' }) });
    return links ? { ok: true, result: 'links', links } : { ok: false, status: 404, error: 'These files are gone.' };
  }
  if (action.kind === 'assistant-limit') {
    const answer = await deps.assistantLimit(action.org, action.usd, by);
    const set = answer === 'ok';
    await deps.record({ profileId: by, action: name, target: action.org, result: set ? 'ok' : 'refused', detail: set ? (action.usd === null ? 'same as all' : `$${action.usd} a day`) : answer });
    return set ? { ok: true, result: 'set' } : { ok: false, status: answer === 'not_found' ? 404 : 400, error: answer === 'not_found' ? 'No organization has that id.' : 'Give an amount from 0 to 1000 dollars.' };
  }
  const answer = await deps.contentRequest(action, by);
  const done = answer === 'ok';
  await deps.record({ profileId: by, action: name, target: action.id, result: done ? 'ok' : 'refused', ...(done ? {} : { detail: answer }) });
  return done ? { ok: true, result: action.do } : { ok: false, status: answer === 'not_found' ? 404 : 400, error: REFUSED[answer] ?? 'That did not work.' };
}
