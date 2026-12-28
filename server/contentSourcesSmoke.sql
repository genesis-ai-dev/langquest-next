-- An organization's own website, app or API as the source of its content
-- (docs/own-content.md): only someone with Manage Reference at the
-- organization's level keeps, reads or opens an address; its key goes only to
-- the site it was given for and never comes back; a link takes one key, once;
-- and a look that finds something new tells the admin once.
-- Repeatable against a populated database; every test write rolls back.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
  ('4e000000-0000-0000-0000-00000000000a', 'cs-admin@example.org', 'authenticated', 'authenticated', '{}'),
  ('4e000000-0000-0000-0000-00000000000b', 'cs-coord@example.org', 'authenticated', 'authenticated', '{}');
select set_config('request.jwt.claim.sub','',true);
do $$ declare r record; o text; begin
  foreach o in array array['cs-one', 'cs-two'] loop
    for r in select * from public.append_events(replace('[
      {"id":"ORG-1","type":"v1.OrgCreated","orgId":"ORG","streamId":"_org","actorId":"4e000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000001:000000:dQ","payload":{"name":"Hope"}},
      {"id":"ORG-2","type":"v1.RoleDefined","orgId":"ORG","streamId":"_org","actorId":"4e000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000002:000000:dQ","payload":{"roleId":"admin","name":"Admin","privileges":["invite_members","manage_roles","manage_reference"]}},
      {"id":"ORG-3","type":"v1.RoleDefined","orgId":"ORG","streamId":"_org","actorId":"4e000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000003:000000:dQ","payload":{"roleId":"coord","name":"Coordinator","privileges":["invite_members","manage_structure"]}},
      {"id":"ORG-4","type":"v1.MemberAdded","orgId":"ORG","streamId":"_org","actorId":"4e000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000004:000000:dQ","payload":{"profileId":"4e000000-0000-0000-0000-00000000000a","roleId":"admin","scope":{"level":"org"}}},
      {"id":"ORG-5","type":"v1.MemberAdded","orgId":"ORG","streamId":"_org","actorId":"4e000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000005:000000:dQ","payload":{"profileId":"4e000000-0000-0000-0000-00000000000b","roleId":"coord","scope":{"level":"org"}}}
    ]', 'ORG', o)::jsonb, (select min_client_version from public.server_config)) loop
      if not r.accepted then raise exception 'setup event % refused: %', r.id, r.reason; end if;
    end loop;
  end loop;
end $$;
create function pg_temp.as_caller(p_profile text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_profile is null then '' else json_build_object('sub', p_profile)::text end, true);
$$;

set local role authenticated;
select pg_temp.as_caller('4e000000-0000-0000-0000-00000000000b');
do $$ begin
  begin perform public.content_sources_for('cs-one'); raise exception 'a coordinator read the addresses'; exception when insufficient_privilege then null; end;
  begin perform public.content_source_save('cs-one', gen_random_uuid(), 'https://hope.example', '[]', false); raise exception 'a coordinator kept an address'; exception when insufficient_privilege then null; end;
end $$;
select pg_temp.as_caller('4e000000-0000-0000-0000-00000000000a');
do $$ declare s uuid := '4e000000-0000-0000-0000-0000000000f1'; v jsonb; begin
  v := public.content_source_save('cs-one', s, 'https://hope.example/api', '[]', false);
  if v->>'address' <> 'https://hope.example/api' or (v->>'hasKey')::boolean then raise exception 'keeping an address: %', v; end if;
  v := public.content_source_save('cs-one', s, 'https://hope.example/api/v2', '[{"kind":"records","url":"https://hope.example/g","name":"G","count":2}]', true);
  if jsonb_array_length(public.content_sources_for('cs-one')) <> 1 or v->>'address' <> 'https://hope.example/api/v2' then raise exception 'another address of the same site: %', v; end if;
  begin perform public.content_source_save('cs-one', s, 'https://hope.example.evil.example/', '[]', false); raise exception 'moved to another site with its key'; exception when insufficient_privilege then null; end;
  begin perform public.content_source_save('cs-two', s, 'https://hope.example/', '[]', false); raise exception 'another organization took it'; exception when insufficient_privilege then null; end;
  begin perform public.content_source_save('cs-one', gen_random_uuid(), 'javascript:alert(1)', '[]', false); raise exception 'took what is no address'; exception when check_violation then null; end;
  begin perform public.content_source_open('cs-one', s, '4e000000-0000-0000-0000-00000000000a'); raise exception 'an admin opened a source, key and all'; exception when insufficient_privilege then null; end;
  begin perform public.content_source_key_put('cs-one', s, '4e000000-0000-0000-0000-00000000000a', null, null, 'bearer', 'K'); raise exception 'the app kept a key itself'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.as_caller(null);

set local role service_role;
do $$ declare a text := '4e000000-0000-0000-0000-00000000000a'; c text := '4e000000-0000-0000-0000-00000000000b'; s uuid := '4e000000-0000-0000-0000-0000000000f1'; h text := repeat('a', 64); h2 text := repeat('b', 64); v jsonb; begin
  if public.content_source_open('cs-one', s, c) is not null or public.content_source_open('cs-two', s, a) is not null or public.content_source_open('cs-one', s, a)->>'key' is not null then raise exception 'who opens a source'; end if;
  if public.content_source_link('cs-one', s, c, h) is not null or public.content_source_link('cs-one', s, a, h) is null then raise exception 'who makes a link'; end if;
  -- A stable function sees what was there when its statement began, so each look has one of its own.
  perform public.content_source_link('cs-one', s, a, h2);
  if public.content_source_by_link(h) is not null then raise exception 'a new link ends the one before'; end if;
  if public.content_source_by_link(h2)->>'orgName' <> 'Hope' then raise exception 'what a link is for'; end if;
  if public.content_source_key_put(null, null, null, h, null, 'bearer', 'K') or public.content_source_key_put('cs-one', s, c, null, null, 'bearer', 'K') then raise exception 'a key by an old link or by a coordinator'; end if;
  if not public.content_source_key_put(null, null, null, h2, 'https://hope.example/api/v2', 'header:x-api-key', 'secret-1') or public.content_source_key_put(null, null, null, h2, null, 'bearer', 'again') then raise exception 'a link takes one key'; end if;
  v := public.content_source_open('cs-one', s, a);
  if v->>'key' <> 'secret-1' or v->>'how' <> 'header:x-api-key' then raise exception 'the key for the Worker'; end if;
  if (select count(*) from public.notifications n where n.profile_id = a and n.kind = 'content_key' and n.active and n.task_id = s::text and n.title like '%: hope.example') <> 1 then raise exception 'the bell says that the key is here'; end if;
  perform public.reconcile_notifications('cs-one', null, '[]');
  if not exists (select 1 from public.notifications n where n.profile_id = a and n.kind = 'content_key' and n.active) then raise exception 'the projection took the bell row away'; end if;
  -- The look each day.
  select jsonb_agg(d) into v from jsonb_array_elements(public.content_sources_due(20)) d where d->>'id' = s::text;
  if v#>>'{0,key}' <> 'secret-1' or v#>>'{0,lists,0,name}' <> 'G' then raise exception 'a source that is due: %', v; end if;
  if exists (select 1 from jsonb_array_elements(public.content_sources_due(20)) d where d->>'id' = s::text) then raise exception 'looked at twice in a day'; end if;
  if public.content_source_seen(s, 'one') or public.content_source_seen(s, 'one') or not public.content_source_seen(s, 'two') or public.content_source_seen(s, 'three') then raise exception 'new content is said once'; end if;
  if (select array_agg(n.kind) from public.notifications n where n.profile_id = a and n.active and n.task_id = s::text) <> array['content_new'] then raise exception 'one bell row for a source'; end if;
end $$;
reset role;

set local role authenticated;
select pg_temp.as_caller('4e000000-0000-0000-0000-00000000000a');
do $$ declare s uuid := '4e000000-0000-0000-0000-0000000000f1'; v jsonb := public.content_sources_for('cs-one')->0; begin
  if v::text like '%secret%' or not (v->>'hasKey')::boolean or v->>'newAt' is null then raise exception 'what the admin reads: %', v; end if;
  if not public.content_source_published('cs-one', s, '4e000000-0000-0000-0000-0000000000f9') or public.content_source_published('cs-two', s, null) then raise exception 'publishing'; end if;
  v := public.content_sources_for('cs-one')->0;
  if v->>'newAt' is not null or v->>'rulesId' is null then raise exception 'after publishing: %', v; end if;
  if public.content_source_remove('cs-two', s) or not public.content_source_remove('cs-one', s) or public.content_source_remove('cs-one', s) then raise exception 'removing once'; end if;
  if jsonb_array_length(public.content_sources_for('cs-one')) <> 0 then raise exception 'a removed address is listed'; end if;
end $$;
reset role;
select pg_temp.as_caller(null);
do $$ declare s uuid := '4e000000-0000-0000-0000-0000000000f1'; begin
  if exists (select 1 from vault.secrets where name = 'langquest_content_source.' || s) then raise exception 'the key stayed after its address was removed'; end if;
  if exists (select 1 from public.notifications n where n.task_id = s::text and n.active) then raise exception 'the bell row stayed'; end if;
  if has_column_privilege('claude_reader', 'public.content_sources', 'address', 'select') or has_column_privilege('agent_reader', 'public.content_sources', 'lists', 'select') then raise exception 'a read-only login reads an address'; end if;
end $$;
rollback;
\echo contentSourcesSmoke ok
