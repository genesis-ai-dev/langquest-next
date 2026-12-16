-- The card after scanning an invite shows the organization's blue check
-- (decisions.md 173, amended 2026-12-10; docs/verified-organizations.md).
--
-- The card is where a newcomer tells the real organization from a look-alike,
-- and a newcomer has no sign-in yet, so org_badges (signed-in people only)
-- refused every one of them: 57 refusals in two weeks, all from people
-- joining by invite, and no check on their card. The preview a held invite
-- already gives answers with the check too, as `verified`: the domain and
-- when it was granted, or null. Only someone holding the invite's token sees
-- it, and only for that invite's organization; org_badges stays for
-- signed-in people. Older phones read no such field and are unchanged.

create or replace function public.preview_invite(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_inv record;
  v_me text := public.caller_id();
  v_used int;
  v_status text;
begin
  if p_token is null or p_token !~ '^[0-9a-fA-F]{32,128}$' then return jsonb_build_object('status', 'not_found'); end if;
  select * into v_inv from public.invites
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select count(*) into v_used from public.invite_redemptions r where r.invite_id = v_inv.id;
  v_status := case
    when v_me is not null and exists (select 1 from public.invite_redemptions r
      where r.invite_id = v_inv.id and r.profile_id = v_me) then 'joined'
    when v_used >= v_inv.max_uses then 'used'
    when v_inv.expires_at <= now() then 'expired'
    when not exists (select 1 from public.org_roles where org_id = v_inv.org_id and role_id = v_inv.role_id and not retired) then 'retired'
    when not public._invite_still_granted(v_inv.org_id, v_inv.issued_by, v_inv.role_id, v_inv.scope) then 'retired'
    else 'ok' end;
  return jsonb_build_object(
    'status', v_status,
    'orgId', v_inv.org_id,
    'orgName', public.org_name(v_inv.org_id),
    'roleName', (select r.name from public.org_roles r where r.org_id = v_inv.org_id and r.role_id = v_inv.role_id),
    'scopeLevel', v_inv.scope->>'level',
    'languageName', (select public.language_display_name(l) from public.languages l
      where l.org_id = v_inv.org_id and l.language_id = v_inv.scope->>'languageId'),
    'label', v_inv.label,
    'invitedBy', (select p.display_name from public.profiles p where p.id = v_inv.issued_by),
    'group', v_inv.max_uses > 1,
    'expiresAt', v_inv.expires_at,
    'verified', (select jsonb_build_object('domain', v.domain, 'grantedAt', v.granted_at)
      from public.org_verifications v where v.org_id = v_inv.org_id and v.revoked_at is null)
  );
end $$;
