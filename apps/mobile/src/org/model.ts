// Pure pieces of the organization screens (org.tsx): no React, no I/O, so
// they are tested on their own (test/orgModel.test.ts). The organization's
// own rules (who may grant what, a language's scope) are in orgAdmin.ts.
import { t } from '../i18n';
import { refusalKind } from '../diagnostics/refusalModel';
import { formatAgo } from '../i18n/format';

/** Why the listing could not be read or changed: the server's refusal (its words are a developer's English), or the connection. */
export function listingFailure(e: { code?: string }): string {
  return refusalKind(e) === 'not_allowed' ? t('org.listing.notAllowed') : t('common.tryWhenConnected');
}

/** Why the invite email was not sent, by the send-invite function's status and code (its own words are English). */
export function sendFailure(status: number, code?: string): string {
  // The email service refuses the address itself, so sending again cannot work (LAN-353).
  if (code === 'email_refused') return t('org.invite.emailRefused');
  // The person sent as many invite emails as one person may in a day (LAN-459); the code and link still work.
  if (code === 'too_many') return t('org.invite.emailTooMany');
  switch (status) {
    case 503: return t('org.invite.emailNotSetUp');
    case 409: return t('org.invite.emailPending');
    case 502: return t('org.invite.emailFailed');
    case 401: case 403: return t('org.invite.emailUnavailable');
    case 0: return t('common.tryWhenConnected');
    default: return t('org.invite.emailRetry');
  }
}

/** Why no sign-in code was made: the server's refusal (its words are a developer's English), or the connection. */
export function signInFailure(e: unknown): string {
  return e instanceof Error && /not allowed/i.test(e.message) ? t('org.signIn.notAllowed') : t('common.tryWhenConnected');
}

/** Enough of an email address to try sending to: something, an @, something with a dot. */
export function looksLikeEmail(address: string): boolean {
  return /\S+@\S+\.\S+/.test(address.trim());
}

/** The roles still in use, the most privileged first, then by name. */
export function liveRoles(roles: Record<string, { retired?: boolean; name: { value?: string | null }; privileges: { value?: readonly unknown[] | null } }> | undefined): { id: string; name: string; privileges: number }[] {
  return Object.entries(roles ?? {}).filter(([, r]) => !r.retired)
    .map(([id, r]) => ({ id, name: r.name.value || id, privileges: r.privileges.value?.length ?? 0 }))
    .sort((a, b) => b.privileges - a.privileges || a.name.localeCompare(b.name));
}

/**
 * A member row's line under the name: "Translator · joined 5 min ago". In the
 * first minute it says "joined just now" from its own text, because "Just now"
 * alone starts with a capital, and in the middle of the line it would show
 * "a rejoint À l’instant" in French.
 */
export function memberJoined(target: string, sinceMs: number, now = Date.now()): string {
  return now - sinceMs < 60_000 ? t('org.members.joinedJustNow', { target })
    : t('org.members.joined', { target, when: formatAgo(sinceMs, now) });
}
