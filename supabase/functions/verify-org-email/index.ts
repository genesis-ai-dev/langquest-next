// A blue check's code by email (decisions.md 173, docs/verified-organizations.md).
// An admin of an organization names its domain and an address at it; the
// database makes a 6-digit code for them (org_verification_begin, service
// role only, so no client ever holds a code it was not emailed), and the
// invite-email Worker sends it. The app then confirms it with
// org_verification_confirm, as the person.
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { refusesRecipient } from '../_shared/emailRefusal.ts';
import { emailFailureClass, recordEmailRun, relayRefusal, type EmailRun } from '../_shared/jobRun.ts';
import { jsonUpTo } from '../_shared/requestBody.ts';
import { reply, headers, serviceClient } from '../_shared/session.ts';

/** What the database answers instead of a code, and the status the app gets for it. */
const REFUSED: Record<string, number> = {
  not_allowed: 403, bad_domain: 400, public_domain: 400, bad_email: 400, email_not_at_domain: 400,
  already_verified: 409, waiting: 409, too_soon: 429, too_many: 429
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: request.headers.get('Authorization') ?? '' } }, auth: { persistSession: false }
  });
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user) return reply({ error: 'Sign in required', reason: 'sign_in' }, 401);
  const service = serviceClient();
  const started = Date.now();
  // A run for field diagnostics (diag.jobs `verification_email`, _shared/jobRun.ts): sent or failed and why
  // (the email service's code, `unreached`, a database call's SQLSTATE, `not_configured`), with the admin's
  // profile id, and the organization's id only once the database took it as one the admin runs: the body's
  // `orgId` is whatever the caller typed. Never the address or the code. Never holds up or fails the send.
  let orgOf: string | null = null;
  const record = (outcome: EmailRun['outcome'], n: Record<string, number>, errorClass: string | null = null) =>
    recordEmailRun({ job: 'verification_email', startedAt: started, outcome, n, errorClass, orgId: orgOf, profileId: auth.user.id });
  // The invite relay's address names its invite route; the code route sits beside it on the same Worker.
  const inviteRelay = Deno.env.get('INVITE_RELAY_URL');
  const relaySecret = Deno.env.get('INVITE_RELAY_SECRET');
  if (!inviteRelay || !relaySecret) {
    await record('error', { failed: 1 }, 'not_configured');
    return reply({ error: 'Email delivery is not configured.', reason: 'no_email' }, 503);
  }
  const relayUrl = inviteRelay.replace(/\/send-invite$/, '/send-code');
  let body: { orgId?: unknown; domain?: unknown; email?: unknown; locale?: unknown };
  try { body = await jsonUpTo(request); } catch { return reply({ error: 'Invalid request', reason: 'bad_request' }, 400); }
  const { orgId, domain, email, locale } = body;
  if (typeof orgId !== 'string' || !orgId || orgId.length > 200 || typeof domain !== 'string' || domain.length > 253
    || typeof email !== 'string' || email.length > 254) return reply({ error: 'Invalid request', reason: 'bad_request' }, 400);
  let where = 'org_verification_begin';
  try {
    const { data, error } = await service.rpc('org_verification_begin', { p_actor: auth.user.id, p_org: orgId, p_domain: domain, p_email: email });
    if (error) throw error;
    const begun = data as { ok: boolean; reason?: string; requestId?: string; code?: string; email?: string; domain?: string; orgName?: string; expiresAt?: string };
    if (!begun.ok) return reply({ error: 'Not sent', reason: begun.reason ?? 'refused' }, REFUSED[begun.reason ?? ''] ?? 400);
    // The database made a code for this admin of this organization: it is one.
    orgOf = orgId;
    where = 'relay';
    const response = await fetch(relayUrl, {
      method: 'POST', signal: AbortSignal.timeout(25_000),
      headers: { Authorization: `Bearer ${relaySecret}`, 'Content-Type': 'application/json' },
      // The admin's app language, so the email is in it; the Worker accepts only its own catalogs.
      body: JSON.stringify({ requestId: begun.requestId, email: begun.email, code: begun.code, orgName: begun.orgName,
        domain: begun.domain, expiresAt: begun.expiresAt,
        ...(typeof locale === 'string' && /^[a-z]{2,3}(-[A-Za-z]{4})?$/.test(locale) ? { locale } : {}) })
    });
    if (!response.ok) {
      const { code, errorClass } = await relayRefusal(response);
      await record('error', { failed: 1 }, errorClass);
      // The email service refuses this address itself: another code to it is refused too (LAN-353).
      if (refusesRecipient(code)) return reply({ error: 'Email to this address cannot be delivered', reason: 'email_refused' }, 502);
      return reply({ error: 'Email delivery failed', reason: 'send_failed' }, 502);
    }
    await record('ok', { sent: 1 });
    return reply({ sent: true, email: begun.email, expiresAt: begun.expiresAt });
  } catch (e) {
    await record('error', { failed: 1 }, emailFailureClass(where, e));
    return reply({ error: 'Unable to send the code', reason: 'send_failed' }, 500);
  }
});
