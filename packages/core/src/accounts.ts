/**
 * Looked-after accounts and refused invites on the server side
 * (docs/invites-and-accounts.md): the Worker imports this, and the Edge
 * Functions take it bundled by `npm run build:edge`
 * (supabase/functions/_shared/accounts.ts,
 * docs/decisions/2026-12-10-edge-functions-take-server-code-by-bundling.md).
 * The app has its own copy of the sign-in rule, apps/mobile/src/auth/accounts.ts,
 * which apps/mobile/test/accountsParity.test.ts holds to this one. No imports,
 * so the bundle's types are written from this file alone.
 */
export const MANAGED_DOMAIN = 'people.langquest.org';

/**
 * A readable sign-in name from a person's name: lower-case letters and
 * digits joined by dashes, then three digits so two Nyibols never collide
 * (`nyibol-deng-482`). Names in other scripts keep only what is ASCII;
 * nothing left gives `member`. `width` digits instead, when three keep
 * clashing: a name a thousand people share would otherwise never fit.
 */
export function makeSignInName(name: string, digits: number, width = 3): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '');
  return `${base || 'member'}-${String(Math.abs(Math.trunc(digits)) % 10 ** width).padStart(width, '0')}`;
}

/**
 * Why an invite no longer lets someone in: each status `preview_invite`
 * answers for it, and the words the database refuses it with, which the app
 * shows (heldInvite.ts outcomeOfError). The `join` Edge Function answers a
 * status with its words and finds the words in a refusal; the Worker's
 * offline join reads a refusal's status from them (`refusalStatus`).
 */
export const INVITE_REFUSALS: Readonly<Record<string, string>> = {
  expired: 'invite expired',
  used: 'invite already used',
  not_found: 'invite not found',
  retired: 'invite role is no longer available'
};

/**
 * The word the app reads beside a refusal, an invite's or a pass's: a pass
 * is refused in the same words after "pass " (`pass expired`). `off` when
 * joining offline is off for the organization; anything else is `retired`.
 */
export function refusalStatus(reason: string): string {
  if (/ is off /.test(reason)) return 'off';
  for (const [status, words] of Object.entries(INVITE_REFUSALS)) if (reason.includes(words.slice('invite '.length))) return status;
  return 'retired';
}
