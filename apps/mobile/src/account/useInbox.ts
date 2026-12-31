import { highlightsOf, settledUpdate, type Update } from '@langquest-next/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePendingRequestCount } from '../invites/useInviteRequests';
import type { Blocks } from '../moderation/moderationData';
import { useOpenReportCount } from '../moderation/useModeration';
import { badgeTotal, seeAll as seenAfter } from '../ui/badgeModel';
import type { Codec } from '../storage/savedValue';
import type { Session } from '../shell/session';
import { useSaved } from '../storage/useSaved';
import type { LanguageHandle } from '../sync/useLanguage';

const IDS: Codec<ReadonlySet<string>> = { read: (raw) => new Set(raw ? JSON.parse(raw) as string[] : []), write: (ids) => JSON.stringify([...ids]) };
/** The rows read, the last 2,000 kept. */
const READ_IDS: Codec<ReadonlySet<string>> = { read: IDS.read, write: (ids) => JSON.stringify([...ids].slice(-2000)) };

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
  const { value: readIds, change: changeRead } = useSaved(`inbox-read:${actorId}:${orgId}`, READ_IDS);
  const markRead = useCallback((ids: string[]) => {
    changeRead((before) => (ids.every((id) => before.has(id)) ? before : new Set([...before, ...ids])));
  }, [changeRead]);
  // A request done or withdrawn is read, marked or not: the bell counts what still wants something (UI audit, finding 80).
  const isRead = useCallback((id: string) => readIds.has(id) || doneIds.has(id), [readIds, doneIds]);
  const unreadIds = useMemo(() => updates.filter((u) => !isRead(u.id)).map((u) => u.id), [updates, isRead]);
  // Open reports count toward the Inbox badge (the tab, or My Work's bell) for whoever may act on them (decisions.md 48).
  const reports = useOpenReportCount(orgId, signedIn && (session.can('manage_structure') || session.can('invite_members')));
  // People asking to join count too, for whoever may admit them.
  const requests = usePendingRequestCount(orgId, signedIn && session.can('invite_members'));
  // What this person has seen in the Inbox, on this device, like which rows are read. Until it loads the bell shows nothing.
  const { value: seen, loaded: seenLoaded, change: changeSeen } = useSaved(`inbox-seen:${actorId}:${orgId}`, IDS);
  const badge = useMemo(() => badgeTotal(unreadIds, [reports, requests], seen), [unreadIds, reports, requests, seen]);
  const ids = badge.ids;
  // The Inbox is showing: everything in it now is seen, and the bell goes back to nothing.
  const seeAll = useCallback(() => {
    if (!seenLoaded) return;
    changeSeen((before) => {
      const next = seenAfter(before, ids);
      return next ? new Set(next) : before;
    });
  }, [ids, seenLoaded, changeSeen]);
  return { forYou, updates, unread: seenLoaded ? badge.total : 0, unreadStale: badge.stale, waiting: badge.waiting, isRead, markRead, seeAll };
}
