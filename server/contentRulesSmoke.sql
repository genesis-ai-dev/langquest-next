-- An organization's saved rules for its own content (docs/own-content.md):
-- only someone with Manage Reference at the organization's level keeps, reads
-- or removes them, one organization never touches another's, and many
-- documents go into the library in one request.
-- Repeatable against a populated database; every test write rolls back.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
  ('4c000000-0000-0000-0000-00000000000a', 'cr-admin@example.org', 'authenticated', 'authenticated', '{}'),
  ('4c000000-0000-0000-0000-00000000000b', 'cr-coord@example.org', 'authenticated', 'authenticated', '{}');
select set_config('request.jwt.claim.sub','',true);
do $$ declare r record; o text; begin
  foreach o in array array['cr-one', 'cr-two'] loop
    for r in select * from public.append_events(replace('[
      {"id":"ORG-1","type":"v1.OrgCreated","orgId":"ORG","streamId":"_org","actorId":"4c000000-0000-0000-0000-00000000000a","deviceId":"dC","hlc":"000000000000001:000000:dC","payload":{"name":"Hope"}},
      {"id":"ORG-2","type":"v1.RoleDefined","orgId":"ORG","streamId":"_org","actorId":"4c000000-0000-0000-0000-00000000000a","deviceId":"dC","hlc":"000000000000002:000000:dC","payload":{"roleId":"admin","name":"Admin","privileges":["invite_members","manage_roles","manage_reference"]}},
      {"id":"ORG-3","type":"v1.RoleDefined","orgId":"ORG","streamId":"_org","actorId":"4c000000-0000-0000-0000-00000000000a","deviceId":"dC","hlc":"000000000000003:000000:dC","payload":{"roleId":"coord","name":"Coordinator","privileges":["invite_members","manage_structure"]}},
      {"id":"ORG-4","type":"v1.MemberAdded","orgId":"ORG","streamId":"_org","actorId":"4c000000-0000-0000-0000-00000000000a","deviceId":"dC","hlc":"000000000000004:000000:dC","payload":{"profileId":"4c000000-0000-0000-0000-00000000000a","roleId":"admin","scope":{"level":"org"}}},
      {"id":"ORG-5","type":"v1.MemberAdded","orgId":"ORG","streamId":"_org","actorId":"4c000000-0000-0000-0000-00000000000a","deviceId":"dC","hlc":"000000000000005:000000:dC","payload":{"profileId":"4c000000-0000-0000-0000-00000000000b","roleId":"coord","scope":{"level":"org"}}}
    ]', 'ORG', o)::jsonb, (select min_client_version from public.server_config)) loop
      if not r.accepted then raise exception 'setup event % refused: %', r.id, r.reason; end if;
    end loop;
  end loop;
end $$;
create function pg_temp.as_caller(p_profile text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_profile is null then '' else json_build_object('sub', p_profile)::text end, true);
$$;

set local role authenticated;
select pg_temp.as_caller('4c000000-0000-0000-0000-00000000000b');
do $$ declare v_rules jsonb := '{"format":"contentRules@1"}'; begin
  begin perform public.content_rules_for('cr-one'); raise exception 'a coordinator read the rules'; exception when insufficient_privilege then null; end;
  begin perform public.content_rules_save('cr-one', gen_random_uuid(), 'x', v_rules, '{}', '{}'); raise exception 'a coordinator kept rules'; exception when insufficient_privilege then null; end;
  begin perform public.library_put_documents('cr-one', array['{}']); raise exception 'a coordinator put documents'; exception when insufficient_privilege then null; end;
end $$;

select pg_temp.as_caller('4c000000-0000-0000-0000-00000000000a');
do $$ declare v_id uuid := '4c000000-0000-0000-0000-0000000000f1'; v_rules jsonb := '{"format":"contentRules@1","language":"eng"}'; v jsonb; h text[];
begin
  if public.content_rules_save('cr-one', v_id, 'Luke guides', v_rules, '{}', '{"files":3}') <> v_id then raise exception 'keeping rules'; end if;
  perform public.content_rules_save('cr-one', v_id, 'Luke', v_rules || '{"language":"spa"}', '{"guides":"luke.1"}', '{"files":4}', true);
  v := public.content_rules_for('cr-one');
  if jsonb_array_length(v) <> 1 or v#>>'{0,name}' <> 'Luke' or v#>>'{0,rules,language}' <> 'spa' or v#>>'{0,items,guides}' <> 'luke.1' or v#>>'{0,publishedAt}' is null then raise exception 'reading rules: %', v; end if;
  begin perform public.content_rules_save('cr-two', v_id, 'Mine now', v_rules, '{}', '{}'); raise exception 'another organization took the rules'; exception when insufficient_privilege then null; end;
  if public.content_rules_remove('cr-two', v_id) then raise exception 'another organization removed the rules'; end if;
  begin perform public.content_rules_save('cr-one', gen_random_uuid(), 'x', '{"format":"other"}', '{}', '{}'); raise exception 'kept what is not rules'; exception when check_violation then null; end;
  if not public.content_rules_remove('cr-one', v_id) then raise exception 'removing rules'; end if;
  if jsonb_array_length(public.content_rules_for('cr-one')) <> 0 then raise exception 'removed rules still show'; end if;
  h := public.library_put_documents('cr-one', array['{"book":"LUK","deps":[],"format":"helpBook@1","rows":[]}', '{"book":"MRK","deps":[],"format":"helpBook@1","rows":[]}']);
  if cardinality(h) <> 2 or h[1] = h[2] then raise exception 'putting documents: %', h; end if;
end $$;
reset role;
do $$ begin
  if has_column_privilege('claude_reader', 'public.content_rules', 'rules', 'select') or has_column_privilege('agent_reader', 'public.content_rules', 'name', 'select') then
    raise exception 'a read-only login reads an organization''s rules';
  end if;
end $$;
rollback;
\echo contentRulesSmoke ok
