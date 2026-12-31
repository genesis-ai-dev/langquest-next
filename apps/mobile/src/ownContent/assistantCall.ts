// The assistant, asked through the app's Worker (apps/web/worker/contentAssistant.ts).
import type { AssistantUse } from './assistantModel';
import { orgCall } from './orgCall';

/** `C` is the change to the rules it was asked about: a RulesChange, or a RecordingsChange for recordings. */
export interface Answered<C> { say: string; answers: string[]; askTeam: boolean; /** Files it says belong in the other upload: paths or patterns. */ move: string[]; change: C | null }

/** Today's use, or null while there is no assistant: LangQuest has set no key for one. */
export async function assistantUse(orgId: string): Promise<AssistantUse | null> {
  const res = await orgCall(orgId, 'content-assistant');
  const body = await res.json().catch(() => null) as { on?: boolean; used?: number; again?: string } | null;
  return res.ok && body?.on && typeof body.used === 'number' && body.again ? { used: body.used, again: body.again } : null;
}

/** Its answer; null when it gave none or today's limit is reached. The use after it comes with both. */
export async function askAssistant<C>(orgId: string, asked: { outline: string; said: { by: 'admin' | 'assistant'; text: string }[]; language: string; about?: 'recordings' }, signal: AbortSignal): Promise<{ answer: Answered<C> | null; use: AssistantUse | null }> {
  const res = await orgCall(orgId, 'content-assistant', asked, signal);
  const body = await res.json().catch(() => null) as (Partial<Answered<C>> & Partial<AssistantUse>) | null;
  const use = typeof body?.used === 'number' && body.again ? { used: body.used, again: body.again } : null;
  if (!res.ok || !body?.say) return { answer: null, use };
  return { answer: { say: body.say, answers: body.answers ?? [], askTeam: !!body.askTeam, move: body.move ?? [], change: body.change ?? null }, use };
}
