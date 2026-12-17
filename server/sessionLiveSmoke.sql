-- A request whose sign-in the server ended is refused before it runs
-- (LAN-442, decision 118 amended 2026-12-13): a phone reported lost and
-- signed out from another no longer reads or adds work with its last access
-- token. Every write rolls back.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
  ('4b000000-0000-0000-0000-000000000001', 'session-live@example.org', 'authenticated', 'authenticated', '{}');
insert into auth.sessions (id, user_id, created_at, updated_at, aal, not_after) values
  ('6b000000-0000-0000-0000-000000000001', '4b000000-0000-0000-0000-000000000001', now(), now(), 'aal1', null),
  ('6b000000-0000-0000-0000-000000000002', '4b000000-0000-0000-0000-000000000001', now(), now(), 'aal1', now() - interval '1 minute');

-- 1. PostgREST runs the check before every request.
do $$ begin
  if not exists (
    select 1 from pg_db_role_setting s
     where s.setrole = 'authenticator'::regrole
       and 'pgrst.db_pre_request=public.request_session_live' = any (s.setconfig)
  ) then raise exception 'PostgREST does not check the session before each request'; end if;
end $$;

-- 2. As a signed-in person: a live session passes; one the server ended
-- (no row: signed out from another phone) or one past its end is refused.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"4b000000-0000-0000-0000-000000000001","role":"authenticated","session_id":"6b000000-0000-0000-0000-000000000001"}', true);
select public.request_session_live();
select set_config('request.jwt.claims', '{"sub":"4b000000-0000-0000-0000-000000000001","role":"authenticated","session_id":"6b000000-0000-0000-0000-000000000009"}', true);
do $$ begin
  perform public.request_session_live();
  raise exception 'a sign-in the server ended must be refused';
exception when sqlstate 'LQ002' then null;
end $$;
select set_config('request.jwt.claims', '{"sub":"4b000000-0000-0000-0000-000000000001","role":"authenticated","session_id":"6b000000-0000-0000-0000-000000000002"}', true);
do $$ begin
  perform public.request_session_live();
  raise exception 'a sign-in past its end must be refused';
exception when sqlstate 'LQ002' then null;
end $$;
-- The nearby relay and the smokes set only `sub`: no session to ask about.
select set_config('request.jwt.claims', '{"sub":"4b000000-0000-0000-0000-000000000001"}', true);
select public.request_session_live();
reset role;

-- 3. The public key and the service role carry no session and pass.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select public.request_session_live();
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.request_session_live();
reset role;
select set_config('request.jwt.claims', '', true);
select public.request_session_live();

rollback;
