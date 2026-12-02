/**
 * The email service's refusals of the recipient address itself, as the email
 * Worker (apps/invite-email) passes them back in its 502 answer's `code`. The
 * address bounced or complained before, or is not allowed: the service refuses
 * it again on every try, so a reply must not tell the person to retry (LAN-353).
 * The functions answer `email_refused` for these, and the app says the address
 * cannot get email. Pure, so the Edge Functions and the tests share it.
 */
export const RECIPIENT_REFUSALS: ReadonlySet<string> = new Set(['E_RECIPIENT_SUPPRESSED', 'E_RECIPIENT_NOT_ALLOWED']);

/** True when the email service will refuse this address again, whatever the retry. */
export function refusesRecipient(code: string | null | undefined): boolean {
  return typeof code === 'string' && RECIPIENT_REFUSALS.has(code);
}
