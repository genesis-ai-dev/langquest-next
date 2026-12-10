// Words for the Inbox and your own account, kept pure so they are tested
// without a phone: what an Inbox update says (INBOX-1, the demo's notify()
// wording in App.tsx), why a saved account change was turned down, and your
// own name on Me. All of it in the language showing (LAN-42); the tests read
// it in English. Getting in and the welcome are auth/authText.ts.
import type { Update } from '@langquest-next/core';
import { t } from '../i18n';
import { firstName } from '../ui/people';

// ---- Inbox (INBOX-1) -------------------------------------------------------------------

type UpdateIcon = 'assign' | 'chat' | 'check' | 'people';

interface UpdateWords {
  /** A person's display name ("You" for the viewer). */
  name: (profileId: string) => string;
  /** "Luke 15:11-32" */
  passage: string;
  /** The language it happened in: "Dinka" */
  language: string;
  /** A review kind's name ("Community Check"); "review" when unknown. */
  kindName: (kindId: string | undefined) => string;
  /** Does this kind make content (a back translation) rather than give a verdict? */
  produces?: (kindId: string) => boolean;
}

/** One update as the demo words it: a title, a line under it, and its icon. */
export function updateText(u: Update, w: UpdateWords): { title: string; body: string; icon: UpdateIcon } {
  const who = firstName(w.name(u.by));
  const passage = w.passage;
  const language = w.language;
  switch (u.kind) {
    case 'request': {
      const r = u.request;
      const title = r?.what === 'record'
        ? t('account.updates.askedToRecord', { name: who })
        : t('account.updates.askedToReview', { name: who, kind: w.kindName(r?.kindId) });
      return { icon: 'assign', title, body: t('account.updates.where', { passage, language }) };
    }
    case 'review': {
      const r = u.review;
      const kind = w.kindName(r?.kindId);
      const name = w.name(u.by);
      const n = u.version ? u.version.n : null;
      if (r && (r.outcome === 'recorded' || w.produces?.(r.kindId))) {
        return {
          icon: 'chat', title: t('account.updates.ready', { kind, passage }),
          body: n !== null ? t('account.updates.madeFromVersion', { name, n }) : t('account.updates.madeFromYours', { name })
        };
      }
      if (r?.outcome === 'looks_good') {
        return {
          icon: 'check', title: t('account.updates.looksGood', { kind }),
          body: n !== null ? t('account.updates.approvedVersion', { name, passage, n }) : t('account.updates.approvedYours', { name, passage })
        };
      }
      return { icon: 'chat', title: t('account.updates.feedbackOn', { passage }), body: t('account.updates.suggestsChanges', { name, kind }) };
    }
    case 'revision':
      return {
        icon: 'chat', title: t('account.updates.revised', { name: who, passage }),
        body: t('account.updates.revisionAnswers', { kind: w.kindName(u.review?.kindId) })
      };
    case 'kept': {
      const note = u.review?.response?.note;
      return {
        icon: 'chat', title: t('account.updates.kept', { name: who, passage }),
        body: note ? t('account.updates.keptReason', { note }) : t('account.updates.keptVoiceNote')
      };
    }
    case 'request_done': {
      const r = u.request;
      if (r?.what === 'record') {
        return { icon: 'check', title: t('account.updates.recorded', { name: who, passage }), body: t('account.updates.recordedBody') };
      }
      return {
        icon: 'check', title: t('account.updates.didReview', { name: who, kind: w.kindName(r?.kindId) }),
        body: t('account.updates.didReviewBody', { passage, language })
      };
    }
  }
}

/**
 * A server Inbox row's title, by its kind (the database writes English):
 * join requests and reports (supabase/migrations, _org_notification_rows),
 * and the projection's updates about a passage ("You were asked to help:
 * Luke 15", server/projectionWorker.ts). A kind this build does not know
 * shows the server's title.
 */
export function remoteTitle(row: { kind: string; title: string }): string {
  // The projection writes "<what happened>: <passage>"; the passage is the organization's own title.
  const at = row.title.indexOf(': ');
  const passage = at >= 0 ? row.title.slice(at + 2) : '';
  switch (row.kind) {
    case 'join_request': return t('account.remote.joinRequest');
    case 'content_report': return t('account.remote.contentReport');
    case 'request': return passage ? t('account.remote.requestOn', { passage }) : t('account.remote.request');
    case 'review': return passage ? t('account.remote.reviewOn', { passage }) : t('account.remote.review');
    case 'revision': return passage ? t('account.remote.revisionOn', { passage }) : t('account.remote.revision');
    case 'kept': return passage ? t('account.remote.keptOn', { passage }) : t('account.remote.kept');
    case 'request_done': return passage ? t('account.remote.requestDoneOn', { passage }) : t('account.remote.requestDone');
    default: return row.title;
  }
}

/** Split into the demo's two groups, newest first within each. */
export function groupByRead<T>(items: T[], isRead: (item: T) => boolean): { unread: T[]; earlier: T[] } {
  const unread: T[] = [];
  const earlier: T[] = [];
  for (const item of items) (isRead(item) ? earlier : unread).push(item);
  return { unread, earlier };
}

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

// ---- what the outbox was told, and your own name ------------------------------------------

/**
 * Why a saved account change was turned down. The account outbox keeps the
 * server's English reason (accountData.ts); these are the ones its functions
 * raise (supabase/migrations: create_join_request, save_profile,
 * report_content, set_blocked, record_user_event). Any other: `fallback`.
 */
export function outboxErrorText(error: string | undefined, fallback: string = t('account.outbox.notAccepted')): string {
  switch (error) {
    case 'Sign in again to send your saved changes.': return t('account.outbox.signInAgain');
    case 'sign in required': return t('account.outbox.signInRequired');
    case 'unknown organization': return t('account.outbox.unknownOrg');
    case 'already a member': return t('account.outbox.alreadyMember');
    case 'message too long': return t('account.outbox.messageTooLong');
    case 'Use a name between 1 and 100 characters.': return t('account.outbox.nameLength');
    case 'Only members can report what is in an organization.': return t('account.outbox.membersOnly');
    case 'You cannot report yourself.': return t('account.outbox.reportSelf');
    case 'That person is not in this organization.': return t('account.outbox.notInOrg');
    case 'That is not on the record.': return t('account.outbox.notOnRecord');
    case 'That is a lot of reports for one day. Email admin@frontierrnd.com instead.': return t('account.outbox.tooManyReports');
    case 'You cannot block yourself.': return t('account.outbox.blockSelf');
    case 'You have blocked as many people as one account can.': return t('account.outbox.tooManyBlocks');
    default: return fallback;
  }
}

/**
 * Your own name on Me and Edit Account (ACCT-015, ACCT-017): a name still
 * waiting to send first, so a change shows at once offline; then the
 * server's; then the part of the email before "@"; then `fallback` ("You").
 * A change the server turned down is not your name.
 */
export function ownName(profileChanges: readonly { status: string; payload: Record<string, unknown> }[], serverName: string | undefined,
  email: string | null | undefined, fallback: string): string {
  const waiting = profileChanges.filter((a) => a.status === 'queued').at(-1);
  return String(waiting?.payload['displayName'] ?? '').trim() || serverName?.trim() || email?.split('@')[0] || fallback;
}

// The scan screen's invite card is heldInvite.ts `inviteCard`: the server's
// preview, never what a link says about itself (ADR-028).
