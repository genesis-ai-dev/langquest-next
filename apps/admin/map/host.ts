/** What the dashboard's page gives the map (src/pageStageMap.ts): its data, the team's drafts and the way to Claude. */
import type { Live } from './checks';
import type { StageMap } from './model';
import type { Past } from './moves';

/** What the map shows of the real process now, and of the last 72 hours. */
export interface MapData { live: Live; past: Past | null; /** When the numbers were read, in ms. */ at: number }

export interface Version { id: string; at: number; by: string; what: string[]; map: StageMap; name?: string }
export interface SharedDraft { id: string; name: string; at: number; by: string; map: StageMap; /** Its last version. */ version: string }
/** The drafts of the team. `save` answers 'changed' when somebody else saved after the version the person started from. */
export interface SharedDrafts {
  list(): Promise<SharedDraft[]>;
  versions(draft: string): Promise<Version[]>;
  save(draft: { id: string; name: string }, version: Version, after: string | null): Promise<'saved' | 'changed'>;
  remove(draft: string): Promise<void>;
}

/** A turn of the talk, as the Claude API has it. The browser keeps the turns and sends them back as they came. */
export interface Turn { role: 'user' | 'assistant'; content: string | Block[] }
export type Block =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }
  | { type: 'thinking' | 'redacted_thinking' | 'fallback'; [key: string]: unknown };
export interface Answer { content: Block[]; stop: string | null }
/** Why Claude gives no answer, in words for the person. */
export class ChatError extends Error {
  constructor(message: string, readonly off = false) { super(message); }
}

export interface Host {
  load(fresh: boolean): Promise<MapData>;
  shared: SharedDrafts | null;
  /** One answer of Claude; `onText` gets the text while it comes. */
  chat(turns: Turn[], onText: (text: string) => void, signal: AbortSignal): Promise<Answer>;
  /** The address of an issue's page. */
  issueLink(issue: number): string;
}
