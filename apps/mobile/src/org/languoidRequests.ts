// Sending a request for a language the list lacks (languoidRequestModel.ts,
// LanguoidAsk.tsx): online only, as searching the list is.
import { noteExpected } from '../diagnostics/report';
import { sendLanguoidRequest } from '../server/languages';
import type { LanguoidHit } from './languoidModel';
import { askAnswer, type AskRefusal } from './languoidRequestModel';

/** Asks LangQuest to add it: the pending language to pick, or why it was not sent. */
export async function askToAddLanguoid(r: { name: string; otherNames: string[]; place: string }):
  Promise<{ ok: true; hit: LanguoidHit } | { ok: false; reason: AskRefusal }> {
  const { data, error } = await sendLanguoidRequest(r).then((x) => x, (e: unknown) => ({ data: null, error: e }));
  if (error) { noteExpected('languoid request send', error); return { ok: false, reason: 'offline' }; }
  return askAnswer(data);
}
