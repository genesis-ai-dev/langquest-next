import { emailDir, emailLanguage, emailText, fill, formatEmailDate } from './text';

export interface InviteMessage {
  inviteId: string;
  orgId: string;
  token: string;
  email: string;
  expiresAt: string;
  /** The inviter's app language ("es", "zh-Hans"); the email is written in it. English when absent or unknown. */
  locale?: string;
}

export function parseMessage(input: unknown, now = Date.now()): InviteMessage | null {
  if (!input || typeof input !== 'object') return null;
  const p = input as Record<string, unknown>;
  if (typeof p.inviteId !== 'string' || !/^[\da-f-]{36}$/i.test(p.inviteId)
    || typeof p.orgId !== 'string' || !p.orgId || p.orgId.length > 200
    || typeof p.token !== 'string' || !/^[\da-f]{32,128}$/i.test(p.token)
    || typeof p.email !== 'string' || p.email.length > 254
    || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(p.email)
    || typeof p.expiresAt !== 'string') return null;
  const expiry = Date.parse(p.expiresAt);
  if (!Number.isFinite(expiry) || expiry <= now
    || expiry > now + 91 * 86_400_000) return null;
  return { inviteId: p.inviteId, orgId: p.orgId, token: p.token,
    email: p.email.toLowerCase(), expiresAt: new Date(expiry).toISOString(),
    ...(emailLanguage(p.locale) !== 'en' ? { locale: emailLanguage(p.locale) } : {}) };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[c]!);
}

/**
 * The link opens the app on a phone that has it and the web app anywhere
 * else, once `appUrl` names the app's https address (APP_URL in
 * wrangler.jsonc, decisions.md 54, amended); the key rides after the `#`.
 * Without it, the older `langquestnext://` link. Same forms as the app's
 * apps/mobile/src/invites/inviteCode.ts, which reads both.
 */
export function invitationContent(p: InviteMessage, appUrl = '') {
  const params = `org=${encodeURIComponent(p.orgId)}&token=${encodeURIComponent(p.token)}`;
  const base = appUrl.replace(/\/$/, '');
  const link = base ? `${base}/invite#${params}` : `langquestnext://invite?${params}`;
  const lang = p.locale ?? 'en';
  const w = emailText(lang).invite;
  const date = formatEmailDate(p.expiresAt, lang);
  const dir = emailDir(lang);
  return {
    subject: w.subject,
    text: `${w.intro}\n\n${base ? w.openLink : w.openLinkOnPhone}\n${link}`
      + `\n\n${fill(w.orPasteCode, { screen: w.joinScreen })}\n${p.token}`
      + `\n\n${fill(w.expires, { date })}`
      + `\n\n${w.ignore}`,
    html: `<div dir="${dir}" lang="${escapeHtml(lang)}">`
      + `<h1>${escapeHtml(w.heading)}</h1>`
      + `<p>${escapeHtml(w.intro)}</p>`
      + `<p><a href="${escapeHtml(link)}">${escapeHtml(base ? w.openButton : w.openButtonOnPhone)}</a></p>`
      + `<p>${fill(escapeHtml(w.orPasteCode), { screen: `<strong>${escapeHtml(w.joinScreen)}</strong>` })}</p>`
      + `<p><code dir="ltr">${escapeHtml(p.token)}</code></p>`
      + `<p>${escapeHtml(fill(w.expires, { date }))}</p>`
      + `<p>${escapeHtml(w.ignore)}</p>`
      + '</div>'
  };
}

/** A Forgot password email to send (supabase/functions/password-reset): the account's address and its one-time code. */
export interface ResetMessage {
  email: string;
  code: string;
  expiresAt: string;
  /** The app's language when they asked ("es", "zh-Hans"); the email is written in it. English when absent or unknown. */
  locale?: string;
}

export function parseResetMessage(input: unknown, now = Date.now()): ResetMessage | null {
  if (!input || typeof input !== 'object') return null;
  const p = input as Record<string, unknown>;
  if (typeof p.code !== 'string' || !/^[\da-f]{64}$/i.test(p.code)
    || typeof p.email !== 'string' || p.email.length > 254
    || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(p.email)
    || typeof p.expiresAt !== 'string') return null;
  const expiry = Date.parse(p.expiresAt);
  // A link works for an hour (the function's MINUTES); anything much longer is not one of ours.
  if (!Number.isFinite(expiry) || expiry <= now || expiry > now + 2 * 3_600_000) return null;
  return { email: p.email.toLowerCase(), code: p.code.toLowerCase(), expiresAt: new Date(expiry).toISOString(),
    ...(emailLanguage(p.locale) !== 'en' ? { locale: emailLanguage(p.locale) } : {}) };
}

/**
 * The link in a Forgot password email: the app's sign-in address, so a
 * phone with the app opens it there (app links already cover `/signin`) and
 * anything else opens the web app; the code rides after the `#`. Without an
 * address, the older `langquestnext://` link. The app's inviteCode.ts reads
 * both.
 */
export function resetLink(code: string, appUrl = ''): string {
  const base = appUrl.replace(/\/$/, '');
  return base ? `${base}/signin#reset=${code}` : `langquestnext://signin?reset=${code}`;
}

/** The whole minutes left until `expiresAt`, as the email says them. */
export function minutesLeft(expiresAt: string, now = Date.now()): number {
  return Math.max(1, Math.round((Date.parse(expiresAt) - now) / 60_000));
}

/**
 * The email that lets someone choose a new password, in the language their
 * app showed when they asked (docs/invites-and-accounts.md flow G).
 */
export function passwordResetContent(p: { email: string; link: string; minutes: number; locale?: string }) {
  const lang = emailLanguage(p.locale);
  const w = emailText(lang).reset;
  const intro = fill(w.intro, { email: p.email });
  const expires = fill(w.expires, { minutes: new Intl.NumberFormat(lang === 'pt' ? 'pt-BR' : lang).format(p.minutes) });
  return {
    subject: w.subject,
    text: `${intro}\n\n${w.openButton}:\n${p.link}\n\n${expires}\n\n${w.ignore}`,
    html: `<div dir="${emailDir(lang)}" lang="${escapeHtml(lang)}">`
      + `<h1>${escapeHtml(w.heading)}</h1>`
      + `<p>${escapeHtml(intro)}</p>`
      + `<p><a href="${escapeHtml(p.link)}">${escapeHtml(w.openButton)}</a></p>`
      + `<p>${escapeHtml(expires)}</p>`
      + `<p>${escapeHtml(w.ignore)}</p>`
      + '</div>'
  };
}

/** A blue check's code to an address at the organization's domain (supabase/functions/verify-org-email, decisions.md 173). */
export interface CodeMessage {
  requestId: string;
  email: string;
  /** Six digits. */
  code: string;
  orgName: string;
  domain: string;
  expiresAt: string;
  /** The admin's app language; English when absent or unknown. */
  locale?: string;
}

export function parseCodeMessage(input: unknown, now = Date.now()): CodeMessage | null {
  if (!input || typeof input !== 'object') return null;
  const p = input as Record<string, unknown>;
  if (typeof p.requestId !== 'string' || !/^[\da-f-]{36}$/i.test(p.requestId)
    || typeof p.code !== 'string' || !/^\d{6}$/.test(p.code)
    || typeof p.email !== 'string' || p.email.length > 254
    || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(p.email)
    || typeof p.orgName !== 'string' || !p.orgName.trim() || p.orgName.length > 200 || /[\r\n]/.test(p.orgName)
    || typeof p.domain !== 'string' || p.domain.length > 253 || !/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(p.domain)
    || typeof p.expiresAt !== 'string') return null;
  const expiry = Date.parse(p.expiresAt);
  // A code lives half an hour; anything longer is not one the database made.
  if (!Number.isFinite(expiry) || expiry <= now || expiry > now + 61 * 60_000) return null;
  return { requestId: p.requestId, email: p.email.toLowerCase(), code: p.code, orgName: p.orgName.trim(), domain: p.domain,
    expiresAt: new Date(expiry).toISOString(),
    ...(emailLanguage(p.locale) !== 'en' ? { locale: emailLanguage(p.locale) } : {}) };
}

/** The code email: who asked, for which website, what a blue check is (the app's own sentence), the code, and how long it works. */
export function verificationCodeContent(p: CodeMessage, now = Date.now()) {
  const lang = p.locale ?? 'en';
  const w = emailText(lang).code;
  const minutes = new Intl.NumberFormat(lang === 'pt' ? 'pt-BR' : lang).format(Math.max(1, Math.round((Date.parse(p.expiresAt) - now) / 60_000)));
  const intro = fill(w.intro, { org: p.orgName, domain: p.domain });
  const expires = fill(w.expires, { minutes });
  return {
    subject: fill(w.subject, { code: p.code }),
    text: `${intro}\n\n${w.meaning}\n\n${w.enter}\n${p.code}\n\n${expires}\n\n${w.ignore}`,
    html: `<div dir="${emailDir(lang)}" lang="${escapeHtml(lang)}">`
      + `<h1>${escapeHtml(w.heading)}</h1>`
      + `<p>${escapeHtml(intro)}</p>`
      + `<p>${escapeHtml(w.meaning)}</p>`
      + `<p>${escapeHtml(w.enter)}</p>`
      + `<p style="font-size:28px;letter-spacing:6px"><strong dir="ltr">${escapeHtml(p.code)}</strong></p>`
      + `<p>${escapeHtml(expires)}</p>`
      + `<p>${escapeHtml(w.ignore)}</p>`
      + '</div>'
  };
}
