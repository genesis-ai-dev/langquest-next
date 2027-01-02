// What a failed invite says: a group code the server did not make
// (invites/InviteScanCode.tsx, Invite by QR), and joining by invite that
// failed, from the `join` function's English reply.
import { t } from '../i18n';

/** How many people a group code admits (the server allows up to 50). */
export const GROUP_USES = 30;

/**
 * Why the server made no invite code, in the language showing. Its own
 * words are a developer's English (the invite RPCs' `raise exception`), so
 * only a refusal is told apart; anything else reads as a connection to try
 * again on.
 */
export function inviteFailureText(e: unknown): string {
  const message = e instanceof Error ? e.message : '';
  if (/not allowed|may only invite/i.test(message)) return t('admin.inviteCode.notAllowed');
  return t('common.tryWhenConnected');
}

/**
 * The `join` function's answer to a repeat after its hour: this phone's own
 * join went through, so the person has an account and needs a helper's code,
 * not another invite.
 */
const JOINED_BEFORE = 'This join was already used. Ask whoever invited you for a code to sign back in.';
export const joinedBefore = (message: string): boolean => message === JOINED_BEFORE;

/** Why joining by invite failed, from the `join` function's English reply (supabase/functions/join). */
export function joinErrorText(message: string): string {
  if (/fetch|network|failed to send|timed? ?out/i.test(message)) return t('entry.invite.needsConnection');
  switch (message) {
    case 'Unable to join right now. Please retry.': return t('entry.invite.joinBusy');
    case JOINED_BEFORE: return t('entry.invite.alreadyJoined');
    case 'Type your name to join.': return t('entry.invite.typeName');
    case 'Unable to sign in right now. Please retry.': return t('entry.invite.signInBusy');
    default: return t('entry.invite.joinFailed');
  }
}
