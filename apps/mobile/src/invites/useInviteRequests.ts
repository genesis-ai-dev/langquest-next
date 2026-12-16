// Requests to join, as screens follow them (invites/invites.ts makes the calls).
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { NO_BADGE, RETRY_MS, readCount, staleCount, type BadgeCount } from '../ui/badgeModel';
import { noteExpected, retriedRead } from '../diagnostics/report';
import { requestOutcome, type RequestOutcome } from './requestOutcome';
import { myOrganizations } from '../server/account';
import { RpcError } from '../session/authOutcome';
import * as server from '../server/invites';
import { requestListeners } from './invites';

/**
 * Who is asking to join, for the Inbox badge (the tab, or My Work's bell):
 * read when the app comes forward, every minute (as often as pushes go,
 * decisions.md 68), and after someone decides; when a read fails the last ids
 * stay, marked stale, and are read again soon (LAN-221). Ids only, so the
 * badge counts only requests not yet seen in the Inbox (badgeModel.ts). Only
 * org-wide Invite can read requests (`join_requests_read`).
 */
export function usePendingRequestCount(orgId: string, enabled: boolean): BadgeCount {
  const [state, setState] = useState<BadgeCount>(NO_BADGE);
  useEffect(() => {
    if (!enabled) { setState(NO_BADGE); return; }
    let active = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const note = retriedRead('pending request count');
    const load = () => {
      void (async () => {
        const { data, error } = await server.joinRequestIds(orgId);
        if (error) throw new RpcError(error);
        note.answered();
        if (active) { const ids = (data ?? []).map((r) => `join:${r.id}`); setState((was) => readCount(was, ids)); clearTimeout(retry); }
      })().catch((e: unknown) => { note.failed(e); if (active) { setState(staleCount); clearTimeout(retry); retry = setTimeout(load, RETRY_MS); } });
    };
    load();
    requestListeners.add(load);
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') load(); });
    const timer = setInterval(load, 60_000);
    return () => { active = false; requestListeners.delete(load); app.remove(); clearInterval(timer); clearTimeout(retry); };
  }, [orgId, enabled]);
  return state;
}

/**
 * Watches a sent join request until it is decided (AUTH-5), so the person
 * who asked is taken in, or told no, without signing in again: asked when
 * the screen opens, when the app comes forward, and every minute until it
 * is decided. Offline it keeps waiting.
 */
export function useRequestOutcome(actorId: string, request: { id: string; orgId: string } | null): RequestOutcome {
  const [outcome, setOutcome] = useState<RequestOutcome>({ kind: 'waiting' });
  const requestId = request?.id;
  const orgId = request?.orgId;
  useEffect(() => {
    setOutcome({ kind: 'waiting' });
    if (!orgId) return;
    let active = true;
    const check = async () => {
      const [orgs, open] = await Promise.all([
        myOrganizations(),
        // Their own request, by organization: asking again keeps the first id.
        server.ownJoinRequest(orgId, actorId)
      ]);
      if (orgs.error) throw new RpcError(orgs.error);
      if (open.error) throw new RpcError(open.error);
      const memberOf = ((orgs.data ?? []) as { org_id: string }[]).map((o) => o.org_id);
      const next = requestOutcome(orgId, memberOf, (open.data ?? []).length > 0);
      if (!active) return;
      setOutcome(next);
      if (next.kind !== 'waiting') stop();
    };
    const load = () => { check().catch((e: unknown) => { noteExpected('join request outcome', e); }); };
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') load(); });
    const timer = setInterval(load, 60_000);
    let stopped = false;
    function stop() {
      if (stopped) return;
      stopped = true;
      app.remove();
      clearInterval(timer);
    }
    load();
    return () => { active = false; stop(); };
  }, [actorId, requestId, orgId]);
  return outcome;
}
