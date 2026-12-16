// Words for getting in, kept pure so they are tested without a phone: why
// signing in, a sign-in code or Forgot password failed, read from the server's
// English (AUTH-1, AUTH-020), the three "What is LangQuest?" cards (ONB-2),
// and what the first welcome says for each role (ONB-1, ADR-022). All of it
// in the language showing (LAN-42); the tests read it in English.
import type { Scope } from '@langquest-next/core';
import { t } from '../i18n';

// ---- Server refusals --------------------------------------------------------------------

/** What Supabase Auth's English error means, by its code; `fallback` for one this build does not know. */
export function authErrorText(
  e: { code?: string; name?: string; message?: string } | null | undefined,
  fallback: string,
  offline: string = t('common.notConnected')
): string {
  if (!e) return fallback;
  if (e.name === 'AuthRetryableFetchError' || /fetch|network|failed to send|timed? ?out/i.test(e.message ?? '')) return offline;
  switch (e.code) {
    case 'invalid_credentials': return t('entry.errors.wrongPassword');
    case 'email_not_confirmed': return t('entry.errors.emailNotConfirmed');
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit': return t('entry.errors.tooManyTries');
    case 'user_already_exists':
    case 'email_exists': return t('entry.errors.accountExists');
    case 'weak_password': return t('entry.errors.weakPassword');
    case 'same_password': return t('entry.errors.samePassword');
    case 'email_address_invalid':
    case 'validation_failed': return t('entry.errors.badEmail');
    case 'signup_disabled': return t('entry.errors.signupClosed');
    case 'user_banned': return t('entry.errors.suspended');
    // Signing in with a LangQuest v2 account (server/v2.ts).
    case 'v2_already_here': return t('entry.errors.v2AlreadyHere');
    case 'v2_same_email': return t('entry.errors.v2SameEmail');
    case 'session_expired':
    case 'session_not_found':
    case 'refresh_token_not_found':
    case 'refresh_token_already_used': return t('entry.errors.sessionEnded');
    default: return fallback;
  }
}

/** Why a helper's sign-in code failed, from the `sign-in-code` function's English reply. */
export function signInCodeErrorText(message: string): string {
  if (/fetch|network|failed to send|timed? ?out/i.test(message)) return t('common.tryWhenConnected');
  switch (message) {
    case 'This code is not valid.': return t('entry.signInKey.notValid');
    case 'This code has expired or was already used. Ask for a new one.': return t('entry.signInKey.expiredOrUsed');
    case 'Unable to use this code. Please retry.': return t('entry.signInKey.codeBusy');
    case 'This code was made for someone else.': return t('entry.signInKey.forSomeoneElse');
    case 'Unable to sign in right now. Please retry.': return t('entry.invite.signInBusy');
    default: return t('entry.signInKey.failed');
  }
}

/**
 * Why Forgot password failed, from the password-reset function's code
 * (supabase/functions/password-reset, auth/passwordReset.ts); `fallback`
 * for anything else.
 */
export function resetErrorText(code: string, fallback: string): string {
  switch (code) {
    case 'offline': return t('common.notConnected');
    case 'expired': return t('entry.newPassword.expired');
    // The email service refuses the address itself, so sending again cannot work.
    case 'email_refused': return t('entry.forgot.refused');
    case 'unavailable': return fallback;
    default: return authErrorText({ code }, fallback);
  }
}

// ---- Welcome (ONB-1, ADR-022) ------------------------------------------------------------

type WelcomeRole = 'translator' | 'reviewer' | 'admin' | 'viewer';

/** Which welcome someone gets: what they may do, never a job title (ADR-006). */
export function welcomeRoleFor(s: { isAdmin: boolean; can: (p: 'translate' | 'review') => boolean }): WelcomeRole {
  if (s.isAdmin) return 'admin';
  if (s.can('translate')) return 'translator';
  if (s.can('review')) return 'reviewer';
  return 'viewer';
}

type WelcomeIcon = 'mic' | 'people' | 'work' | 'play' | 'chat' | 'building' | 'flow' | 'progress' | 'book';

/** Two or three plain lines per role; each `text` is read in the language showing when it is used. */
export const WELCOME_POINTS: Record<WelcomeRole, { icon: WelcomeIcon; readonly text: string }[]> = {
  translator: [
    { icon: 'mic', get text() { return t('entry.welcome.points.translatorRecord'); } },
    { icon: 'people', get text() { return t('entry.welcome.points.translatorTeam'); } },
    { icon: 'work', get text() { return t('entry.welcome.points.translatorWork'); } }
  ],
  reviewer: [
    { icon: 'play', get text() { return t('entry.welcome.points.reviewerListen'); } },
    { icon: 'chat', get text() { return t('entry.welcome.points.reviewerSay'); } },
    { icon: 'work', get text() { return t('entry.welcome.points.reviewerWork'); } }
  ],
  admin: [
    { icon: 'building', get text() { return t('entry.welcome.points.adminLanguages'); } },
    { icon: 'flow', get text() { return t('entry.welcome.points.adminChecks'); } },
    { icon: 'people', get text() { return t('entry.welcome.points.adminInvite'); } }
  ],
  viewer: [
    { icon: 'progress', get text() { return t('entry.welcome.points.viewerProgress'); } },
    { icon: 'book', get text() { return t('entry.welcome.points.viewerOpen'); } }
  ]
};

/** "the Dinka team at Wycliffe Associates" for a language's member, else "Wycliffe Associates". */
export function teamLabel(scope: Scope | undefined, names: { org: string; language?: (languageId: string) => string | undefined }): string {
  if (scope?.level === 'language') {
    const language = names.language?.(scope.languageId);
    if (language) return t('entry.welcome.languageTeam', { language, org: names.org });
  }
  return names.org;
}

// ---- What is LangQuest? (ONB-2) ----------------------------------------------------------

/** The three cards; `title` and `body` are read in the language showing when they are used. */
export const VISION_STEPS: { readonly title: string; icon: 'globe' | 'book' | 'people'; readonly body: string }[] = [
  { icon: 'globe', get title() { return t('entry.vision.languagesTitle'); }, get body() { return t('entry.vision.languagesBody'); } },
  { icon: 'book', get title() { return t('entry.vision.recordTitle'); }, get body() { return t('entry.vision.recordBody'); } },
  { icon: 'people', get title() { return t('entry.vision.askTitle'); }, get body() { return t('entry.vision.askBody'); } }
];
