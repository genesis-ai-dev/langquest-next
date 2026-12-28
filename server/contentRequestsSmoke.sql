-- An organization asks the LangQuest team to bring its content in
-- (docs/own-content.md): only someone with Manage Reference at the
-- organization's level sends, reads or answers a request, only stored files
-- go with it, staff's answers reach the bell and the emails once, the
-- projection's pass leaves that bell row, and the files go at their end.
-- Repeatable against a populated database; every test write rolls back.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
  ('4d000000-0000-0000-0000-00000000000a', 'cq-admin@example.org', 'authenticated', 'authenticated', '{}'),
  ('4d000000-0000-0000-0000-00000000000b', 'cq-coord@example.org', 'authenticated', 'authenticated', '{}');
select set_config('request.jwt.claim.sub','',true);
do $$ declare r record; o text; begin
  foreach o in array array['cq-one', 'cq-two'] loop
    for r in select * from public.append_events(replace('[
      {"id":"ORG-1","type":"v1.OrgCreated","orgId":"ORG","streamId":"_org","actorId":"4d000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000001:000000:dQ","payload":{"name":"Hope"}},
      {"id":"ORG-2","type":"v1.RoleDefined","orgId":"ORG","streamId":"_org","actorId":"4d000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000002:000000:dQ","payload":{"roleId":"admin","name":"Admin","privileges":["invite_members","manage_roles","manage_reference"]}},
      {"id":"ORG-3","type":"v1.RoleDefined","orgId":"ORG","streamId":"_org","actorId":"4d000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000003:000000:dQ","payload":{"roleId":"coord","name":"Coordinator","privileges":["invite_members","manage_structure"]}},
      {"id":"ORG-4","type":"v1.MemberAdded","orgId":"ORG","streamId":"_org","actorId":"4d000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000004:000000:dQ","payload":{"profileId":"4d000000-0000-0000-0000-00000000000a","roleId":"admin","scope":{"level":"org"}}},
      {"id":"ORG-5","type":"v1.MemberAdded","orgId":"ORG","streamId":"_org","actorId":"4d000000-0000-0000-0000-00000000000a","deviceId":"dQ","hlc":"000000000000005:000000:dQ","payload":{"profileId":"4d000000-0000-0000-0000-00000000000b","roleId":"coord","scope":{"level":"org"}}}
    ]', 'ORG', o)::jsonb, (select min_client_version from public.server_config)) loop
      if not r.accepted then raise exception 'setup event % refused: %', r.id, r.reason; end if;
    end loop;
  end loop;
end $$;
create function pg_temp.as_caller(p_profile text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_profile is null then '' else json_build_object('sub', p_profile)::text end, true);
$$;

-- Two working days: Thursday gives Monday, and Friday and Saturday give Tuesday.
do $$ begin
  if public._working_days_after('2026-12-31 10:00Z', 2) <> '2027-01-04' or public._working_days_after('2027-01-01 10:00Z', 2) <> '2027-01-05'
    or public._working_days_after('2027-01-02 10:00Z', 2) <> '2027-01-05' then raise exception 'working days'; end if;
end $$;

-- The Worker takes the files, for someone who may, once each, before the request goes.
set local role service_role;
do $$ declare a text := '4d000000-0000-0000-0000-00000000000a'; q uuid := '4d000000-0000-0000-0000-0000000000f1'; h1 text := repeat('a', 64); h2 text := repeat('b', 64); begin
  if public.content_file_claim('cq-one', q, '4d000000-0000-0000-0000-00000000000b', h1, 10, 1) <> 'not_allowed' then raise exception 'a coordinator put a file'; end if;
  if public.content_file_claim('cq-one', q, a, h1, 10, 1) <> 'ok' then raise exception 'putting a file'; end if;
  if public.content_file_claim('cq-one', q, a, h2, 20, 2) <> 'ok' then raise exception 'putting a second file'; end if;
  perform public.content_file_stored(q, h1);
  if public.content_file_claim('cq-one', q, a, h1, 10, 1) <> 'stored' then raise exception 'a stored file is taken again'; end if;
  if public.content_file_claim('cq-two', q, a, h2, 20, 2) <> 'not_allowed' then raise exception 'another organization took the request'; end if;
  if public.content_file_claim('cq-one', '4d000000-0000-0000-0000-0000000000f2', a, h1, 50, 1) <> 'ok' then raise exception 'a second request'; end if;
end $$;
reset role;

set local role authenticated;
select pg_temp.as_caller('4d000000-0000-0000-0000-00000000000b');
do $$ begin
  begin perform public.content_requests_for('cq-one'); raise exception 'a coordinator read the requests'; exception when insufficient_privilege then null; end;
  begin perform public.content_request_send('cq-one', gen_random_uuid(), 'x', '[]', 'en', true); raise exception 'a coordinator sent a request'; exception when insufficient_privilege then null; end;
end $$;
select pg_temp.as_caller('4d000000-0000-0000-0000-00000000000a');
do $$ declare q uuid := '4d000000-0000-0000-0000-0000000000f1'; h1 text := repeat('a', 64); h2 text := repeat('b', 64); v jsonb; begin
  begin perform public.content_request_send('cq-one', q, 'Guides', jsonb_build_array(jsonb_build_object('path', 'a.docx', 'hash', h1), jsonb_build_object('path', 'b.docx', 'hash', h2)), 'es', true);
    raise exception 'sent with a file that is not stored'; exception when object_not_in_prerequisite_state then null; end;
  begin perform public.content_request_send('cq-one', q, 'Guides', jsonb_build_array(jsonb_build_object('path', '../a.docx', 'hash', h1)), 'es', true);
    raise exception 'took a path that leaves its folder'; exception when invalid_parameter_value then null; end;
  v := public.content_request_send('cq-one', q, ' Guides ', jsonb_build_array(jsonb_build_object('path', 'Luke/a.docx', 'hash', h1), jsonb_build_object('path', 'a copy.docx', 'hash', h1)), 'es', true);
  if v->>'status' <> 'sent' or (v->>'files')::int <> 2 or (v->>'bytes')::int <> 20 or v->>'what' <> 'Guides' or (v->>'dueOn')::date <= current_date then raise exception 'sending: %', v; end if;
  if public.content_request_send('cq-one', q, 'again', '[]', 'es', true)->>'what' <> 'Guides' then raise exception 'sending again made another'; end if;
  begin perform public.content_request_send('cq-two', q, 'mine', '[]', 'es', true); raise exception 'another organization took the request'; exception when insufficient_privilege then null; end;
  v := public.content_request_say('cq-one', q, 'Both languages, please');
  if v#>>'{messages,0,body}' <> 'Both languages, please' or (v#>>'{messages,0,fromTeam}')::boolean then raise exception 'saying: %', v; end if;
  begin perform public.content_request_say('cq-two', q, 'x'); raise exception 'another organization wrote'; exception when object_not_in_prerequisite_state then null; end;
  if public.content_request_work('cq-two', q) is not null then raise exception 'another organization read the files'; end if;
  begin perform public.content_request_staff(q, 'say', 'x', null, null, null, 'x'); raise exception 'an admin acted as staff'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.as_caller(null);

set local role service_role;
do $$ declare a text := '4d000000-0000-0000-0000-00000000000a'; q uuid := '4d000000-0000-0000-0000-0000000000f1'; h1 text := repeat('a', 64); v jsonb; begin
  if public.content_file_claim('cq-one', q, a, repeat('c', 64), 1, 1) <> 'sent' then raise exception 'a file was put after the request went'; end if;
  if not public.content_file_read('cq-one', q, a, h1) or public.content_file_read('cq-one', q, '4d000000-0000-0000-0000-00000000000b', h1) or public.content_file_read('cq-two', q, a, h1) then raise exception 'who reads a file'; end if;
  if jsonb_array_length(public.content_request_zip(q)->'files') <> 2 then raise exception 'the zip has not every file'; end if;
  if public.content_request_staff(gen_random_uuid(), 'say', 'x', null, null, null, 'staff') <> 'not_found' or public.content_request_staff(q, 'making', '', current_date - 1, null, null, 'staff') <> 'no_date'
    or public.content_request_staff(q, 'ready', '', null, null, '{"format":"x"}', 'staff') <> 'no_rules' or public.content_request_staff(q, 'close', ' ', null, null, null, 'staff') <> 'no_words' then raise exception 'what staff may do'; end if;
  if public.content_request_staff(q, 'making', '', current_date + 7, null, null, 'staff') <> 'ok' or public.content_request_staff(q, 'say', 'Both languages?', null, array['Yes, both', 'Only English'], null, 'staff') <> 'ok' then raise exception 'staff answered'; end if;
  if (select count(*) from public.notifications n where n.profile_id = a and n.kind = 'content_request' and n.active and n.task_id = q::text) <> 1 then raise exception 'one bell row for the request'; end if;
  -- The projection's pass over the organization sends none of these, and leaves them.
  perform public.reconcile_notifications('cq-one', null, '[]');
  if not exists (select 1 from public.notifications n where n.profile_id = a and n.kind = 'content_request' and n.active) then raise exception 'the projection took the bell row away'; end if;
  v := public.content_emails_claim(10);
  if (select count(*) from jsonb_array_elements(v) e where e->>'to' = 'cq-admin@example.org' and e->>'language' = 'es') <> 2 then raise exception 'emails: %', v; end if;
  if exists (select 1 from jsonb_array_elements(public.content_emails_claim(10)) e where e->>'to' = 'cq-admin@example.org') then raise exception 'an email was claimed twice'; end if;
  perform public.content_emails_sent(array(select (e->>'id')::uuid from jsonb_array_elements(v) e));
  if public.content_request_staff(q, 'ready', '', null, null, '{"format":"contentRules@1","language":"eng"}', 'staff') <> 'ok' then raise exception 'ready'; end if;
end $$;
reset role;

set local role authenticated;
select pg_temp.as_caller('4d000000-0000-0000-0000-00000000000a');
do $$ declare q uuid := '4d000000-0000-0000-0000-0000000000f1'; v jsonb := public.content_requests_for('cq-one')->0; begin
  if v->>'status' <> 'ready' or not (v->>'hasRules')::boolean or jsonb_array_length(v->'messages') <> 4 or v#>>'{messages,2,answers,1}' <> 'Only English' then raise exception 'reading the request: %', v; end if;
  v := public.content_request_work('cq-one', q);
  if v#>>'{rules,language}' <> 'eng' or v#>>'{files,0,path}' <> 'Luke/a.docx' then raise exception 'the work: %', v; end if;
  if public.content_request_end('cq-two', q, true) or not public.content_request_end('cq-one', q, true) or public.content_request_end('cq-one', q, true) then raise exception 'ending once'; end if;
  begin perform public.content_request_say('cq-one', q, 'x'); raise exception 'wrote after the end'; exception when object_not_in_prerequisite_state then null; end;
end $$;
reset role;
select pg_temp.as_caller(null);
do $$ declare q uuid := '4d000000-0000-0000-0000-0000000000f1'; v jsonb; begin
  if exists (select 1 from public.notifications n where n.kind = 'content_request' and n.task_id = q::text and n.active) then raise exception 'the bell row stayed after the end'; end if;
  if exists (select 1 from jsonb_array_elements(public.content_files_due(20)) d where d->>'orgId' = 'cq-one') then raise exception 'files go too early'; end if;
  update public.content_requests set ended_at = now() - interval '31 days' where id = q;
  update public.content_request_files set at = now() - interval '3 days' where request_id = '4d000000-0000-0000-0000-0000000000f2';
  select jsonb_agg(d) into v from jsonb_array_elements(public.content_files_due(20)) d where d->>'orgId' = 'cq-one';
  if jsonb_array_length(v) <> 2 then raise exception 'files due: %', v; end if;
  perform public.content_files_gone(q);
  if public.content_request_zip(q) is not null or exists (select 1 from public.content_request_files where request_id = q) then raise exception 'files gone'; end if;
  if has_column_privilege('claude_reader', 'public.content_requests', 'what', 'select') or has_column_privilege('agent_reader', 'public.content_request_messages', 'body', 'select')
    or has_column_privilege('claude_reader', 'public.content_request_files', 'hash', 'select') then raise exception 'a read-only login reads a request'; end if;
end $$;
grant diag_reader to postgres;
set local role diag_reader;
do $$ begin if jsonb_typeof(diag.ops_content_requests()) <> 'array' then raise exception 'the dashboard''s list'; end if; end $$;
reset role;
rollback;
\echo contentRequestsSmoke ok
