-- Emails one person may make LangQuest send in a day (LAN-459,
-- docs/decisions/2026-12-15-emails-a-person-sends-are-limited-per-day.md).
--
-- Invites by email (send-invite) and blue check codes (verify-org-email)
-- go to addresses the signed-in person types, and share the email service's
-- one daily quota with Forgot password. Nothing counted them per person: an
-- invite is one email, and invites have no limit; a blue check's codes were
-- limited per organization only, and one account may make 5 organizations a
-- day. A person now sends at most 50 such emails a day, of which at most 10
-- are blue check codes. The numbers are the developer's choice.
--
-- Only who sent, which kind and when are kept, for a day: never the address.

create table public.email_sends (
  -- Deleting the account (decision 46) deletes its sends.
  profile_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('invite', 'code')),
  at timestamptz not null default now()
);
create index email_sends_person on public.email_sends (profile_id, at desc);
create index email_sends_at on public.email_sends (at);
alter table public.email_sends enable row level security;
revoke all on table public.email_sends from public, anon, authenticated;
grant all on table public.email_sends to service_role;

-- Whether the person may send one more email of this kind today: null when
-- they may, else the reason ('too_many'). Holds the person's lock until the
-- transaction ends, so two sends at once count one after the other.
create or replace function public._email_send_refusal(p_actor uuid, p_kind text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('email_sends:' || p_actor::text));
  delete from public.email_sends s where s.at < now() - interval '1 day';
  if (select count(*) from public.email_sends s where s.profile_id = p_actor) >= 50 then return 'too_many'; end if;
  if p_kind = 'code' and (select count(*) from public.email_sends s
       where s.profile_id = p_actor and s.kind = 'code') >= 10 then return 'too_many'; end if;
  return null;
end $$;
revoke all on function public._email_send_refusal(uuid, text) from public, anon, authenticated;

-- Count one invite email (send-invite calls it as the service role just
-- before it asks the email service): 'ok', or 'too_many' and nothing is sent.
create or replace function public.email_send_take(p_actor uuid, p_kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_refused text;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if p_actor is null or p_kind is distinct from 'invite' then raise exception 'an actor and an invite expected' using errcode = '22023'; end if;
  v_refused := public._email_send_refusal(p_actor, p_kind);
  if v_refused is not null then return v_refused; end if;
  insert into public.email_sends (profile_id, kind) values (p_actor, p_kind);
  return 'ok';
end $$;
revoke all on function public.email_send_take(uuid, text) from public, anon, authenticated;
grant execute on function public.email_send_take(uuid, text) to service_role;

-- The blue check's code (20261027000000_verified_organizations.sql), as it
-- was, with the person's limit beside the organization's: the code is counted
-- only when it is made, so a refusal costs the organization nothing.
create or replace function public.org_verification_begin(p_actor uuid, p_org text, p_domain text, p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_domain text := lower(btrim(coalesce(p_domain, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_at text;
  v_row public.org_verification_requests%rowtype;
  v_code text;
  v_open boolean;
begin
  if public.caller_id() is not null then raise exception 'service role only' using errcode = '42501'; end if;
  if p_actor is null or not public._may_verify_org(p_org, p_actor::text) then
    return jsonb_build_object('ok', false, 'reason', 'not_allowed');
  end if;
  v_domain := regexp_replace(v_domain, '\.$', '');
  if length(v_domain) not between 4 and 253
     or v_domain !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_domain');
  end if;
  if public._public_email_domain(v_domain) then return jsonb_build_object('ok', false, 'reason', 'public_domain'); end if;
  if length(v_email) not between 6 and 254 or v_email !~ '^[^\s@<>]+@[a-z0-9.-]+$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_email');
  end if;
  v_at := split_part(v_email, '@', 2);
  if v_at <> v_domain and right(v_at, length(v_domain) + 1) <> '.' || v_domain then
    return jsonb_build_object('ok', false, 'reason', 'email_not_at_domain');
  end if;
  if exists (select 1 from public.org_verifications v where v.org_id = p_org and v.revoked_at is null) then
    return jsonb_build_object('ok', false, 'reason', 'already_verified');
  end if;
  -- One at a time for the organization, so two admins cannot race.
  perform pg_advisory_xact_lock(hashtext('org_verification:' || p_org));
  select * into v_row from public.org_verification_requests r
   where r.org_id = p_org and r.status in ('confirming', 'waiting') for update;
  v_open := found;
  if v_open and v_row.status = 'waiting' then return jsonb_build_object('ok', false, 'reason', 'waiting'); end if;
  if (select coalesce(sum(r.codes_sent), 0) from public.org_verification_requests r
       where r.org_id = p_org and r.code_sent_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  if v_open then
    if v_row.code_sent_at > now() - interval '1 minute' then return jsonb_build_object('ok', false, 'reason', 'too_soon'); end if;
    if v_row.codes_sent >= 5 then return jsonb_build_object('ok', false, 'reason', 'too_many'); end if;
  end if;
  -- The person's own day, across every organization they run (LAN-459).
  if public._email_send_refusal(p_actor, 'code') is not null then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  if not v_open then
    insert into public.org_verification_requests (org_id, requested_by, domain, email)
    values (p_org, p_actor, v_domain, v_email) returning * into v_row;
  end if;
  insert into public.email_sends (profile_id, kind) values (p_actor, 'code');
  -- Six digits from the random generator pgcrypto uses for keys.
  v_code := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  update public.org_verification_requests set
    requested_by = p_actor, domain = v_domain, email = v_email,
    code_hash = public._verification_code_hash(v_row.id, v_code), code_expires_at = now() + interval '30 minutes',
    code_sent_at = now(), codes_sent = codes_sent + 1, wrong_codes = 0
  where id = v_row.id;
  return jsonb_build_object('ok', true, 'requestId', v_row.id, 'code', v_code, 'email', v_email, 'domain', v_domain,
    'orgName', coalesce(public.org_name(p_org), p_org), 'expiresAt', now() + interval '30 minutes');
end $$;
revoke all on function public.org_verification_begin from public, anon, authenticated;
grant execute on function public.org_verification_begin to service_role;
