-- The content assistant's limit for each day (docs/own-content.md): only
-- someone with Manage Reference at the organization's level uses it; what an
-- answer may cost is held before it is asked for and settled after; at the
-- limit no answer starts, in that organization only; staff set the limit.
-- Repeatable against a populated database; every test write rolls back.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
  ('4f000000-0000-0000-0000-00000000000a', 'ca-admin@example.org', 'authenticated', 'authenticated', '{}'),
  ('4f000000-0000-0000-0000-00000000000b', 'ca-coord@example.org', 'authenticated', 'authenticated', '{}');
select set_config('request.jwt.claim.sub','',true);
do $$ declare r record; o text; begin
  foreach o in array array['ca-one', 'ca-two'] loop
    for r in select * from public.append_events(replace('[
      {"id":"ORG-1","type":"v1.OrgCreated","orgId":"ORG","streamId":"_org","actorId":"4f000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000001:000000:dQ","payload":{"name":"Hope"}},
      {"id":"ORG-2","type":"v1.RoleDefined","orgId":"ORG","streamId":"_org","actorId":"4f000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000002:000000:dQ","payload":{"roleId":"admin","name":"Admin","privileges":["invite_members","manage_roles","manage_reference"]}},
      {"id":"ORG-3","type":"v1.RoleDefined","orgId":"ORG","streamId":"_org","actorId":"4f000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000003:000000:dQ","payload":{"roleId":"coord","name":"Coordinator","privileges":["invite_members","manage_structure"]}},
      {"id":"ORG-4","type":"v1.MemberAdded","orgId":"ORG","streamId":"_org","actorId":"4f000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000004:000000:dQ","payload":{"profileId":"4f000000-0000-0000-0000-00000000000a","roleId":"admin","scope":{"level":"org"}}},
      {"id":"ORG-5","type":"v1.MemberAdded","orgId":"ORG","streamId":"_org","actorId":"4f000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000005:000000:dQ","payload":{"profileId":"4f000000-0000-0000-0000-00000000000b","roleId":"coord","scope":{"level":"org"}}}
    ]', 'ORG', o)::jsonb, (select min_client_version from public.server_config)) loop
      if not r.accepted then raise exception 'setup event % refused: %', r.id, r.reason; end if;
    end loop;
  end loop;
end $$;
create function pg_temp.as_caller(p_profile text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_profile is null then '' else json_build_object('sub', p_profile)::text end, true);
$$;


set local role authenticated;
select pg_temp.as_caller('4f000000-0000-0000-0000-00000000000a');
do $$ begin
  begin perform public.content_assistant_use('ca-one', '4f000000-0000-0000-0000-00000000000a'); raise exception 'the app asked past the Worker'; exception when insufficient_privilege then null; end;
  begin perform public.content_assistant_limit_set('ca-one', 100, 'me'); raise exception 'an admin set the limit'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.content_assistant_runs; raise exception 'the app read the runs'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.as_caller(null);

set local role service_role;
do $$ declare a text := '4f000000-0000-0000-0000-00000000000a'; c text := '4f000000-0000-0000-0000-00000000000b'; v jsonb; r uuid; begin
  if public.content_assistant_use('ca-one', c) is not null or public.content_assistant_begin('ca-one', c, 'm', 0.25) is not null then raise exception 'a coordinator used it'; end if;
  if public.content_assistant_limit_set('ca-one', 1, 'staff') <> 'ok' or public.content_assistant_limit_set('ca-none', 1, 'staff') <> 'not_found' or public.content_assistant_limit_set('*', null, 'staff') <> 'bad'
    or public.content_assistant_limit_set('ca-one', -1, 'staff') <> 'bad' then raise exception 'setting a limit'; end if;
  -- A stable function sees what was there when its statement began, so each look has one of its own.
  v := public.content_assistant_use('ca-one', a);
  if (v->>'used')::numeric <> 0 or (v->>'limit')::numeric <> 1 or (v->>'again')::timestamptz <= now() then raise exception 'before the first answer: %', v; end if;
  v := public.content_assistant_begin('ca-one', a, 'm', 0.25);
  r := (v->>'run')::uuid;
  v := public.content_assistant_use('ca-one', a);
  if r is null or (v->>'used')::numeric <> 0.25 then raise exception 'what is held counts: %', v; end if;
  perform public.content_assistant_end(r, 0.9, 10, 5, null);
  perform public.content_assistant_end(r, 0, 0, 0, 'again');
  v := public.content_assistant_use('ca-one', a);
  if (v->>'used')::numeric <> 0.9 then raise exception 'settled once: %', v; end if;
  r := (public.content_assistant_begin('ca-one', a, 'm', 0.25)->>'run')::uuid;
  perform public.content_assistant_end(r, null, 0, 0, 'timeout');
  v := public.content_assistant_begin('ca-one', a, 'm', 0.25);
  if v->>'run' is not null or (v->>'used')::numeric <> 1.15 then raise exception 'at the limit nothing starts: %', v; end if;
  v := public.content_assistant_begin('ca-two', a, 'm', 0.25);
  if v->>'run' is null or (v->>'limit')::numeric <> (select l.usd_per_day from public.content_assistant_limits l where l.org_id = '*') then raise exception 'another organization goes on: %', v; end if;
end $$;
reset role;
do $$ declare v jsonb := diag.ops_content_assistant(); o jsonb; begin
  select x into o from jsonb_array_elements(v->'orgs') x where x->>'orgId' = 'ca-one';
  if o->>'orgName' <> 'Hope' or (o->>'used')::numeric <> 1.15 or (o->>'answers')::int <> 2 or not (o->>'own')::boolean or not (v->'faults' ? 'timeout') then raise exception 'the dashboard: %', v; end if;
end $$;
-- Yesterday's use is over, and an organization can go back to the limit of all.
update public.content_assistant_runs set at = at - interval '1 day' where org_id = 'ca-one';
do $$ declare v jsonb := public.content_assistant_use('ca-one', '4f000000-0000-0000-0000-00000000000a'); begin
  if (v->>'used')::numeric <> 0 then raise exception 'a new day: %', v; end if;
  if public.content_assistant_limit_set('ca-one', null, 'staff') <> 'ok' then raise exception 'back to the limit of all'; end if;
  if exists (select 1 from public.content_assistant_limits where org_id = 'ca-one') then raise exception 'its own limit stayed'; end if;
  if has_column_privilege('claude_reader', 'public.content_assistant_runs', 'by_id', 'select') or has_column_privilege('agent_reader', 'public.content_assistant_limits', 'changed_by', 'select') then raise exception 'a read-only login reads who asked'; end if;
end $$;
rollback;
\echo contentAssistantSmoke ok
