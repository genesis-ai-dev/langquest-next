import AsyncStorage from '@react-native-async-storage/async-storage';
import { highlightsOf, settledUpdate, type Update } from '@langquest-next/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePendingRequestCount } from '../invites/useInviteRequests';
import type { Blocks } from '../moderation/moderationData';
import { useOpenReportCount } from '../moderation/useModeration';
import { badgeTotal, seeAll as seenAfter } from '../shell/badgeModel';
import type { Session } from '../shell/session';
import type { LanguageHandle } from '../sync/useLanguage';

/**
 * What is waiting and what happened (WORK-1, INBOX-1): the work for this
 * person, the record's updates and which of them this device has shown,
 * and, for whoever may act on them, open reports and people asking to join.
 * Both read off the passages' lines (decisions.md 143): the updates from
 * the passages whose line says they concern this person, read again only
 * when that line changes. The bell counts only what is new since this
 * person last looked at the Inbox (`seeAll`), as in most apps; each row
 * stays unread until it is opened
 * (docs/decisions/2026-12-03-the-bell-counts-what-is-new-since-the-inbox-was-seen.md).
 */
export function useInbox(o: { language: Pick<LanguageHandle, 'state' | 'lines' | 'updatesFor'>; actorId: string; orgId: string; session: Session; blocks: Blocks; signedIn: boolean }) {
  const { language, actorId, orgId, session, blocks, signedIn } = o;
  const { state, lines, updatesFor } = language;
  const forYou = useMemo(() => state
    ? highlightsOf(lines, state, actorId, { canRecord: session.can('translate'), canReview: session.can('review') }).length
    : 0, [state, lines, actorId, session]);
  const [all, setAll] = useState<Update[]>([]);
  const open = state !== null;
  useEffect(() => {
    if (!open) { setAll([]); return; }
    let current = true;
    updatesFor(actorId).then((found) => { if (current) setAll(found); }).catch(() => { /* asked again when a line changes */ });
    return () => { current = false; };
  }, [open, lines, actorId, updatesFor]);
  // Nothing from someone this person blocked reaches their Inbox (decisions.md 48).
  const updates = useMemo(() => all.filter((u) => !blocks.has(u.by)), [all, blocks]);
  const doneIds = useMemo(() => new Set(updates.filter(settledUpdate).map((u) => u.id)), [updates]);
  const readKey = `inbox-read:${actorId}:${orgId}`;
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { AsyncStorage.getItem(readKey).then((v) => setReadIds(new Set(v ? JSON.parse(v) as string[] : []))).catch(() => {}); }, [readKey]);
  const markRead = useCallback((ids: string[]) => {
    setReadIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      AsyncStorage.setItem(readKey, JSON.stringify([...next].slice(-2000))).catch(() => {});
      return next;
    });
  }, [readKey]);
  // A request done or withdrawn is read, marked or not: the bell counts what still wants something (UI audit, finding 80).
  const isRead = useCallback((id: string) => readIds.has(id) || doneIds.has(id), [readIds, doneIds]);
  const unreadIds = useMemo(() => updates.filter((u) => !isRead(u.id)).map((u) => u.id), [updates, isRead]);
  // Open reports count toward the Inbox badge (the tab, or My Work's bell) for whoever may act on them (decisions.md 48).
  const reports = useOpenReportCount(orgId, signedIn && (session.can('manage_structure') || session.can('invite_members')));
  // People asking to join count too, for whoever may admit them.
  const requests = usePendingRequestCount(orgId, signedIn && session.can('invite_members'));
  // What this person has seen in the Inbox, on this device, like which rows are read. Until it loads the bell shows nothing.
  const seenKey = `inbox-seen:${actorId}:${orgId}`;
  const [seen, setSeen] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    setSeen(null);
    let current = true;
    AsyncStorage.getItem(seenKey)
      .then((v) => { if (current) setSeen(new Set(v ? JSON.parse(v) as string[] : [])); })
      .catch(() => { if (current) setSeen(new Set()); });
    return () => { current = false; };
  }, [seenKey]);
  const badge = useMemo(() => badgeTotal(unreadIds, [reports, requests], seen ?? new Set()), [unreadIds, reports, requests, seen]);
  const ids = badge.ids;
  // The Inbox is showing: everything in it now is seen, and the bell goes back to nothing.
  const seeAll = useCallback(() => {
    setSeen((prev) => {
      if (!prev) return prev;
      const next = seenAfter(prev, ids);
      if (!next) return prev;
      AsyncStorage.setItem(seenKey, JSON.stringify(next)).catch(() => {});
      return new Set(next);
    });
  }, [ids, seenKey]);
  return { forYou, updates, unread: seen ? badge.total : 0, unreadStale: badge.stale, waiting: badge.waiting, isRead, markRead, seeAll };
}
