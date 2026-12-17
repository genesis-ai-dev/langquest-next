-- Every API request asks whether its sign-in is still live (LAN-442,
-- decision 118 amended 2026-12-13).
--
-- Decision 118 made the Worker ask session_is_live. The phones' own requests
-- (sync's append_events and pull_events, the snapshots, invites, sign-in
-- codes) go to PostgREST, which checks only a token's signature and expiry.
-- After "sign out my other phones" for a lost phone (sign-in-code), a
-- password change or an account's deletion, the old phone kept reading and
-- adding a person's work with its last access token, for up to an hour.
--
-- PostgREST runs this before every request, as the request's role with its
-- claims set. A token with a session_id (every token Supabase Auth gives a
-- person) passes only while that session is in auth.sessions and not past
-- its not_after. A request with no session_id passes: the anon and service
-- role keys, and claims set by hand (the nearby relay, the SQL smokes).
-- LQ002 makes the app renew its sign-in at once (supabaseTransport.ts);
-- Supabase Auth refuses an ended one. The phone signs out when its access
-- token ends (decision 87); until then each request it makes is refused.
-- The cost is one read of auth.sessions by its primary key per request.

create or replace function public.request_session_live()
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_session text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id';
begin
  if v_session is null
     or v_session !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return;
  end if;
  if not exists (
    select 1 from auth.sessions s
     where s.id = v_session::uuid and (s.not_after is null or s.not_after > now())
  ) then
    raise exception 'sign-in ended' using errcode = 'LQ002',
      hint = 'The server ended this sign-in. Renew it.';
  end if;
end $$;
revoke all on function public.request_session_live() from public;
grant execute on function public.request_session_live() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.request_session_live';
notify pgrst, 'reload config';
