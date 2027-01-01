// The key terms of the organization's other languages, as this phone holds
// them (design principle 14, "show what others usually do"; demo ADR-042).
// A phone pulls only the languages it opens (decisions.md 37, 63), so this
// reads the phone's own log of each other language it has opened, folded
// as the language's own client would fold it (its checkpoint and the
// events after it), and fetches nothing. A language never opened here is
// simply not shown. Each fold is kept until that language's log changes.
// A word's recording plays from this phone, or streams from its language's
// files when the server lets this person have them (helps.tsx).
import { keyTermsFor, type KeyTermView } from '@langquest-next/core';
import { audioFormat } from '../audio/audioFormat';
import { diagnostics } from '../diagnostics/diagnostics';
import { getStore } from '../storage/store';
import { storedLanguage } from '../sync/storedLanguage';

interface Held { terms: KeyTermView[]; formats: Record<string, string> }
const held = new Map<string, { mark: string } & Held>();

/** One other language's key terms from this phone's log, or null when the phone has never held that language. */
export async function termsOnPhone(c: { orgId: string; languageId: string; actorId: string }): Promise<Held | null> {
  const store = await getStore();
  const [count, checkpoint] = await Promise.all([
    store.count(c.orgId, c.languageId),
    store.meta(`snapshotSeq:${c.orgId}/${c.languageId}`)
  ]);
  if (!count && !checkpoint) return null;
  const key = `${c.orgId}/${c.languageId}`;
  const mark = `${count}:${checkpoint ?? ''}`;
  const hit = held.get(key);
  if (hit && hit.mark === mark) return hit;
  // Loading reads the log on this phone; the transport is never asked for anything.
  // The helps screen waits on this fold, so it is timed like any other (`load`, reason `other`).
  const client = await storedLanguage({ ...c, diag: diagnostics });
  const state = await client.load('other');
  const terms = keyTermsFor(state);
  // How each recording of a word was saved (decisions.md 77), to play it from that language's files.
  const formats: Record<string, string> = {};
  for (const term of terms) for (const a of term.adjustments) if (a.blobHash) formats[a.blobHash] = audioFormat(state, a.blobHash);
  held.set(key, { mark, terms, formats });
  return { terms, formats };
}
