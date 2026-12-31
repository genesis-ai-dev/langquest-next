// The assistant of Bring in our own content (docs/own-content.md): what is
// sent to it of the talk, and how much of our content is in the app. Pure.
import type { Count } from '@langquest-next/own-content';

/** How much of today's limit is used (0 to 1), and when the next day starts. */
export interface AssistantUse { used: number; again: string }

export interface AssistantMessage {
  id: number;
  by: 'admin' | 'assistant';
  text: string;
  /** Short answers to a question of the assistant's, to click. */
  answers: string[];
  /** It says a person at LangQuest must help. */
  askTeam: boolean;
  /** Our own count, in percent, before and after its change; missing when it changed nothing. */
  shares?: { before: number; after: number };
  undone?: boolean;
}

/** From this share of its limit an organization is near it (the ops dashboard's line too: ASSISTANT_NEAR, apps/admin/src/sources/ops.ts). */
const NEAR = 0.8;
export const limitState = (use: AssistantUse): 'plain' | 'near' | 'full' => (use.used >= 1 ? 'full' : use.used >= NEAR ? 'near' : 'plain');

/** How much of what the admin wants in the app is there, in percent; 100 only when all of it is. */
export function shareShown(by: Count['by']): number {
  const shown = by.in + by.changed, all = shown + by.out;
  return all ? Math.floor((shown / all) * 100) : 100;
}

const LAST = 12, WORDS = 2000;
/** The talk as the assistant reads it again: the last of it, and what the admin took back. */
export function talkOf(messages: readonly AssistantMessage[]): { by: 'admin' | 'assistant'; text: string }[] {
  return messages.slice(-LAST).map((m) => ({ by: m.by, text: `${m.text}${m.undone ? ' (The admin undid this change.)' : ''}`.slice(-WORDS) })); // i18n-ignore: for the model
}

/** The first try keeps the assistant's rules only when no less of the content is in the app by them. */
export const noWorse = (was: Count['by'], now: Count['by']): boolean => now.in + now.changed >= was.in + was.changed;
