import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { refusesRecipient } from '../_shared/emailRefusal.ts';
import { emailFailureClass, recordEmailRun, relayRefusal, type EmailRun } from '../_shared/jobRun.ts';
import { jsonUpTo } from '../_shared/requestBody.ts';
import { sendsNoEmail } from '../_shared/storeReview.ts';

const headers = { 'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info' };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  const authorization = request.headers.get('Authorization') ?? '';
  const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } }, auth: { persistSession: false }
  });
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user) return reply({ error: 'Sign in required' }, 401);
  const relayUrl = Deno.env.get('INVITE_RELAY_URL');
  const relaySecret = Deno.env.get('INVITE_RELAY_SECRET');
  const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false }
  });
  // A job run for field diagnostics (diag.jobs `invite_email`, _shared/jobRun.ts): sent or failed and why
  // (the email service's code, `unreached`, a database call's SQLSTATE, `not_configured`), with the
  // organization's id once the invite is read and the inviter's profile id (LAN-354); never the address or
  // the invitation. Never holds up or fails the send.
  const started = Date.now();
  let orgId: string | null = null;
  const record = (outcome: EmailRun['outcome'], n: Record<string, number>, errorClass: string | null = null) =>
    recordEmailRun({ job: 'invite_email', startedAt: started, outcome, n, errorClass, orgId, profileId: auth.user.id });
  if (!relayUrl || !relaySecret) {
    await record('error', { failed: 1 }, 'not_configured');
    return reply({ error: 'Email delivery is not configured. Share the QR or invite link instead.' }, 503);
  }
  let where = 'invites';
  try {
    const body = await jsonUpTo(request).catch(() => null);
    if (!body || typeof body !== 'object') return reply({ error: 'Invalid invitation details' }, 400);
    const { inviteId, token, email, locale } = body;
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || typeof token !== 'string' || !/^[0-9a-f]{32,128}$/i.test(token)
      || typeof inviteId !== 'string') return reply({ error: 'Invalid invitation details' }, 400);
    const { data: invite, error } = await client.from('invites').select('*')
      .eq('id', inviteId).eq('issued_by', auth.user.id).single();
    if (error || !invite || invite.redeemed_by || new Date(invite.expires_at).getTime() <= Date.now()) {
      return reply({ error: 'This invite is unavailable' }, 403);
    }
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))]
      .map((b) => b.toString(16).padStart(2, '0')).join('');
    if (hash !== invite.token_hash) return reply({ error: 'This invite is unavailable' }, 403);
    orgId = invite.org_id;
    const normalized = email.trim().toLowerCase();
    // Bind one recipient to this single-use invite. Concurrent attempts cannot
    // use it to send to multiple addresses. A new recipient needs a new invite.
    const reserved = await service.from('invites').update({ email: normalized })
      .eq('id', inviteId).is('email', null);
    if (reserved.error) throw reserved.error;
    const row = await service.from('invites').select('email,email_sent_at').eq('id',inviteId).single();
    if (row.error) throw row.error;
    where = 'relay';
    if (row.data.email !== normalized) return reply({ error: 'This invite already has an email recipient.' },409);
    if (row.data.email_sent_at) return reply({ sent: true });
    // Play's pre-launch robot, as the store review account, invites addresses it makes up (LAN-354).
    if (sendsNoEmail(auth.user.id)) return reply({ sent: true });
    // One person sends at most so many emails a day to addresses they type (LAN-459): the email service's one
    // daily quota also carries Forgot password. Counted before the send, so a send that fails still counts.
    where = 'email_send_take';
    const allowance = await service.rpc('email_send_take', { p_actor: auth.user.id, p_kind: 'invite' });
    if (allowance.error) throw allowance.error;
    if (allowance.data !== 'ok') return reply({ error: 'You sent many invite emails today. Share the code or link, or try again tomorrow.', code: 'too_many' }, 429);
    where = 'relay';
    const response = await fetch(relayUrl, {
      method: 'POST', signal: AbortSignal.timeout(25_000),
      headers: { Authorization: `Bearer ${relaySecret}`, 'Content-Type':'application/json' },
      // The inviter's app language, so the email is in it (LAN-42); the Worker accepts only its own catalogs.
      body: JSON.stringify({ inviteId, orgId: invite.org_id, token,
        email: normalized, expiresAt: invite.expires_at,
        ...(typeof locale === 'string' && /^[a-z]{2,3}(-[A-Za-z]{4})?$/.test(locale) ? { locale } : {}) })
    });
    if (response.status === 409) {
      // The email service has this invite's email under way, or sent it and could not say so: not known to have failed.
      await record('partial', { pending: 1 }, 'pending');
      return reply({ error: 'Delivery is pending or could not be confirmed. Check the recipient inbox or share the invite link.' },409);
    }
    if (!response.ok) {
      const { code, errorClass } = await relayRefusal(response);
      await record('error', { failed: 1 }, errorClass);
      // The email service refuses this address itself: a retry is refused too (LAN-353).
      if (refusesRecipient(code)) {
        return reply({ error: 'Email to this address cannot be delivered. Your QR and link still work.', code: 'email_refused' }, 502);
      }
      return reply({ error: 'Email delivery failed. Your QR and link still work. Please retry.' },502);
    }
    await record('ok', { sent: 1 });
    where = 'invites_sent';
    const saved = await service.from('invites').update({ email_sent_at: new Date().toISOString() }).eq('id',inviteId);
    if (saved.error) throw saved.error;
    return reply({ sent: true });
  } catch (e) {
    // Sent, and only its mark failed: the run already says sent.
    if (where !== 'invites_sent') await record('error', { failed: 1 }, emailFailureClass(where, e));
    return reply({ error: 'Unable to send this invitation. Please retry.' },500);
  }
});
