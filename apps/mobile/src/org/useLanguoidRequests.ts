// An organization's requests for languages the language list lacks
// (languoidRequestModel.ts): read online, kept for ten minutes so screens
// share one read, sent and taken back. The phones of people who may link a
// language link it once LangQuest answers (useLinkAnsweredRequests).
import { useCallback, useEffect, useState } from 'react';
import { noteExpected } from '../diagnostics/report';
import { languoidRequests, sendLanguoidRequest, withdrawLanguoidRequest } from '../server/languages';
import type { OrgHandle } from '../sync/useOrg';
import { linkLanguageCode } from './orgCommands';
import { linksToWrite, parseLanguoidRequests, type LanguoidRequest } from './languoidRequestModel';

const FRESH_MS = 10 * 60_000;
const cache = new Map<string, { at: number; requests: LanguoidRequest[] }>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

async function load(orgId: string, force: boolean): Promise<void> {
  const kept = cache.get(orgId);
  if (!force && kept && Date.now() - kept.at < FRESH_MS) return;
  const { data, error } = await languoidRequests(orgId);
  // Offline, or a database without requests yet: what was read before stays.
  if (error) { noteExpected('languoid requests', error); return; }
  cache.set(orgId, { at: Date.now(), requests: parseLanguoidRequests(data) });
  changed();
}

/** Why a request was not sent. */
export type SendRefusal = 'waiting' | 'tooMany' | 'badName' | 'offline';

export function useLanguoidRequests(orgId: string | null) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const f = () => redraw((n) => n + 1);
    listeners.add(f);
    if (orgId) void load(orgId, false);
    return () => { listeners.delete(f); };
  }, [orgId]);
  const requests = orgId ? cache.get(orgId)?.requests ?? [] : [];
  const reload = useCallback(() => (orgId ? load(orgId, true) : Promise.resolve()), [orgId]);

  async function send(languageId: string, r: { name: string; otherNames: string[]; place: string; country: string | null }): Promise<{ sent: true } | { sent: false; reason: SendRefusal }> {
    if (!orgId) return { sent: false, reason: 'offline' };
    const { data, error } = await sendLanguoidRequest(orgId, languageId, r);
    if (error) { noteExpected('languoid request send', error); return { sent: false, reason: 'offline' }; }
    const answer = data as { ok?: boolean; reason?: string } | null;
    await load(orgId, true);
    if (answer?.ok) return { sent: true };
    const reason = answer?.reason;
    return { sent: false, reason: reason === 'waiting' ? 'waiting' : reason === 'too_many' ? 'tooMany' : 'badName' };
  }

  async function withdraw(languageId: string): Promise<boolean> {
    if (!orgId) return false;
    const { error } = await withdrawLanguoidRequest(orgId, languageId);
    if (error) { noteExpected('languoid request withdraw', error); return false; }
    await load(orgId, true);
    return true;
  }

  return { requests, reload, send, withdraw };
}

/** Links written on this phone, so a screen drawn again does not write one twice. */
const written = new Set<string>();

/**
 * Links each language LangQuest added or found for the organization, when
 * this person may link it and it is still unlinked; `onLinked` says which.
 */
export function useLinkAnsweredRequests(orgId: string | null, org: OrgHandle, actorId: string, onLinked: (name: string) => void) {
  const { requests } = useLanguoidRequests(orgId);
  const todo = linksToWrite(requests, org.state, actorId).filter((l) => !written.has(`${orgId}:${l.languageId}:${l.picked.id}`));
  const key = todo.map((l) => l.languageId).join(',');
  useEffect(() => {
    for (const l of todo) {
      const id = `${orgId}:${l.languageId}:${l.picked.id}`;
      written.add(id);
      linkLanguageCode(org, l.languageId, l.picked).then(() => onLinked(l.name), (e: unknown) => {
        written.delete(id);
        noteExpected('link answered languoid request', e);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `todo` is new on every draw; what it holds is `key`.
  }, [key]);
}
