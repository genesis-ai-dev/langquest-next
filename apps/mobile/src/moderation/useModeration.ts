// Who this person has blocked, and reports waiting, as screens follow them (moderation/moderationData.ts).
import { NO_BADGE, RETRY_MS, readCount, staleCount, type BadgeCount } from '../ui/badgeModel';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { accountOutbox, queueAccountAction } from '../account/accountData';
import { blockedIds, groupReports } from './model';
import { noteExpected, retriedRead } from '../diagnostics/report';
import * as server from '../server/moderation';
import { RpcError } from '../session/authOutcome';
import { openReports, reportListeners, type Blocks } from './moderationData';

/**
 * This account's block list. The phone's copy (`blocks:<actor>`, which
 * account deletion clears with the other per-account keys) shows at once;
 * the server's list replaces it once read, with the changes still waiting
 * to send laid on top.
 */
export function useBlocks(actorId: string): Blocks {
  const key = `blocks:${actorId}`;
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    setIds([]);
    void (async () => {
      const cached = JSON.parse(await AsyncStorage.getItem(key) ?? '[]') as string[];
      if (active) setIds(cached);
      if (actorId === 'guest') return;
      // Changes queued before the read are newer than anything it returns.
      const waiting = (await accountOutbox(actorId).list()).filter((a) => a.status === 'queued');
      const { data, error } = await server.blockedPeople();
      if (error) throw new RpcError(error);
      const next = blockedIds((data ?? []).map((r) => r.blocked_id as string), waiting);
      await AsyncStorage.setItem(key, JSON.stringify(next));
      if (active) setIds(next);
    })().catch((e: unknown) => {
      // Offline, or a server without the table yet: the phone's copy stands.
      noteExpected('block list', e);
    });
    return () => { active = false; };
  }, [actorId, key]);
  const set = useCallback(async (profileId: string, blocked: boolean) => {
    const next = blockedIds(ids, [{ id: '', kind: 'block', status: 'queued', payload: { profileId, blocked } }]);
    setIds(next);
    await AsyncStorage.setItem(key, JSON.stringify(next));
    await queueAccountAction(actorId, 'block', { profileId, blocked });
  }, [actorId, ids, key]);
  return useMemo(() => {
    const lookup = new Set(ids);
    return { ids, has: (id: string) => lookup.has(id), set };
  }, [ids, set]);
}

/**
 * The things with open reports this person may act on, for the Inbox badge:
 * one id for each thing and its latest report, so a new report on it is new
 * to the badge again (badgeModel.ts). Read when the app comes forward, every five minutes, and after a
 * moderator acts; when a read fails the last count stays and is marked stale, and it is read again soon (badgeModel.ts).
 */
export function useOpenReportCount(orgId: string, enabled: boolean): BadgeCount {
  const [state, setState] = useState<BadgeCount>(NO_BADGE);
  useEffect(() => {
    if (!enabled) { setState(NO_BADGE); return; }
    let active = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const note = retriedRead('open report count');
    const load = () => {
      openReports(orgId).then((rows) => { note.answered(); if (active) { const ids = groupReports(orgId, rows).map((g) => `report:${g.key}:${g.latest}`); setState((was) => readCount(was, ids)); clearTimeout(retry); } })
        .catch((e: unknown) => { note.failed(e); if (active) { setState(staleCount); clearTimeout(retry); retry = setTimeout(load, RETRY_MS); } });
    };
    load();
    reportListeners.add(load);
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') load(); });
    const timer = setInterval(load, 5 * 60_000);
    return () => { active = false; reportListeners.delete(load); app.remove(); clearInterval(timer); clearTimeout(retry); };
  }, [orgId, enabled]);
  return state;
}
