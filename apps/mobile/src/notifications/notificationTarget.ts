// Where an Inbox row from the server leads (design principle 11, demo
// docs/design-principles.md: a to-do opens the task itself). Updates about a
// passage carry its language and unit (server/projectionWorker.ts), so they
// open that passage, in its language and organization; join requests and
// reports are the organization's, and open where those are decided.
import type { RemoteNotification } from './notifications';

type NotificationTarget =
  | { kind: 'passage'; orgId: string; languageId: string; unitId: string }
  | { kind: 'join'; orgId: string; requestId: string | null }
  | { kind: 'report'; orgId: string }
  | { kind: 'own_content'; orgId: string; params: { requestId: string } | { sourceId: string } }
  | { kind: 'organization'; orgId: string; languageId: string | null };

/**
 * The join-request id inside a server notification's id. The projection
 * writes `JSON.stringify([orgId, 'join', adminId, requestId])`.
 */
export function joinRequestIdOf(notificationId: string): { orgId: string; requestId: string } | null {
  try {
    const parts = JSON.parse(notificationId) as unknown;
    if (Array.isArray(parts) && parts[1] === 'join' && typeof parts[0] === 'string' && typeof parts[3] === 'string') {
      return { orgId: parts[0], requestId: parts[3] };
    }
  } catch { /* not a join request */ }
  return null;
}

export function notificationTarget(row: Pick<RemoteNotification, 'id' | 'org_id' | 'language_id' | 'kind' | 'unit_id' | 'task_id'>): NotificationTarget {
  if (row.kind === 'join_request') return { kind: 'join', orgId: row.org_id, requestId: joinRequestIdOf(row.id)?.requestId ?? null };
  if (row.kind === 'content_report') return { kind: 'report', orgId: row.org_id };
  if (row.kind === 'content_request' && row.task_id) return { kind: 'own_content', orgId: row.org_id, params: { requestId: row.task_id } };
  // A key arrived, or a look found something new, at the organization's own website or API.
  if ((row.kind === 'content_key' || row.kind === 'content_new') && row.task_id) return { kind: 'own_content', orgId: row.org_id, params: { sourceId: row.task_id } };
  if (row.language_id && row.unit_id) return { kind: 'passage', orgId: row.org_id, languageId: row.language_id, unitId: row.unit_id };
  return { kind: 'organization', orgId: row.org_id, languageId: row.language_id };
}

/** What opening another organization should open once it is in: the passage, or at least the language. */
export function openAfterSwitch(to: NotificationTarget): { languageId: string; unitId?: string } | undefined {
  if (to.kind === 'passage') return { languageId: to.languageId, unitId: to.unitId };
  if (to.kind === 'organization' && to.languageId) return { languageId: to.languageId };
  return undefined;
}
