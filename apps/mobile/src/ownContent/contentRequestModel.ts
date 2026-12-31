// A request to the LangQuest team (docs/own-content.md), as the page shows
// it: its steps, and whether the files fit in one. Pure, so it is tested
// with no browser (test/contentRequestModel.test.ts).

/** One thing said about a request: an admin's words, LangQuest's words, or a step LangQuest took (docs/own-content.md). */
export interface RequestMessage {
  id: string;
  fromTeam: boolean;
  body: string;
  step: 'making' | 'date' | 'ready' | 'closed' | null;
  dueOn: string | null;
  /** Answers the admin can tap. */
  answers: string[];
  at: string;
}

/** The organization's own files, sent to the LangQuest team to bring in. */
export interface ContentRequest {
  id: string;
  what: string;
  files: number;
  bytes: number;
  status: 'sent' | 'making' | 'ready' | 'done' | 'closed';
  /** The day LangQuest answers (sent), or the day the content is ready to check (making). */
  dueOn: string;
  sentAt: string;
  makingAt: string | null;
  readyAt: string | null;
  endedAt: string | null;
  filesGone: boolean;
  messages: RequestMessage[];
}

/** What one request takes (migration 20261229001500, content_file_claim) and what one file may weigh. */
export const REQUEST_FILES = 3000;
export const REQUEST_BYTES = 2 * 1024 ** 3;
export const FILE_BYTES = 50 * 1024 * 1024;

export type AskProblem = { kind: 'tooMuch' } | { kind: 'tooBig'; names: string[] } | null;

/** Why these files can't go as one request, or null when they can. */
export function askProblem(given: readonly { path: string; bytes: number }[]): AskProblem {
  const big = given.filter((g) => g.bytes > FILE_BYTES);
  if (big.length) return { kind: 'tooBig', names: big.map((g) => g.path) };
  return given.length > REQUEST_FILES || given.reduce((n, g) => n + g.bytes, 0) > REQUEST_BYTES ? { kind: 'tooMuch' } : null;
}

export type RequestStep = 'sent' | 'looked' | 'making' | 'check' | 'publish';
export interface StepShown { step: RequestStep; state: 'done' | 'now' | 'next'; at: string | null }

/** The five steps of a request, in order: which are done, which is now. A closed one stops where it was. */
export function stepsOf(r: Pick<ContentRequest, 'status' | 'sentAt' | 'makingAt' | 'readyAt' | 'endedAt'>): StepShown[] {
  const done = 1 + (r.makingAt ? 1 : 0) + (r.status === 'ready' || r.status === 'done' ? 1 : 0) + (r.status === 'done' ? 2 : 0);
  const at: Record<RequestStep, string | null> = { sent: r.sentAt, looked: r.makingAt, making: r.readyAt, check: r.status === 'done' ? r.endedAt : null, publish: r.status === 'done' ? r.endedAt : null };
  return (Object.keys(at) as RequestStep[]).map((step, i) => ({ step, state: i < done ? 'done' : i === done && r.status !== 'closed' ? 'now' : 'next', at: i < done ? at[step] : null }));
}

/** Answers to tap: LangQuest's last question, while nobody has answered it and the request is open. */
export function answersNow(r: Pick<ContentRequest, 'messages' | 'endedAt'>): string[] {
  const last = r.messages.at(-1);
  return !r.endedAt && last?.fromTeam ? last.answers : [];
}
