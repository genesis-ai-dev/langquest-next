/**
 * The store review account (docs/play-store-declarations.md): Google Play's
 * and Apple's reviewers sign in with it. Play's pre-launch robot signs in
 * with it on every new Android build and taps every button, so it asks for
 * reset links ("A phone of mine was lost or taken") and sends email invites
 * to addresses it makes up. Those emails bounce, the email service blocks
 * the address, and bounces count against the domain that sends every real
 * person's invite and reset link (LAN-354). The functions answer the
 * account as if the email went, so the robot's test is the same, and send
 * nothing (docs/decisions/2026-12-01-no-email-for-the-store-review-account.md).
 * Pure, so the Edge Functions and the tests share it.
 */
export const STORE_REVIEW_PROFILES: ReadonlySet<string> = new Set([
  // playreview, made again on 2026-10-21; ops.watch_ignored holds it too.
  '94cf11b1-a942-4d53-9c7b-f2054cbb9285'
]);

/** True when email for this account, or sent by it, must not go out. */
export function sendsNoEmail(profileId: string | null | undefined): boolean {
  return typeof profileId === 'string' && STORE_REVIEW_PROFILES.has(profileId.toLowerCase());
}
