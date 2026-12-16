-- Publisher imports (decisions.md 174): staff turn on an importer, an admin
-- asks for a run, the Worker keeps documents for it that nobody can read, and
-- the admin's publishing makes them the organization's. LangQuest's own
-- organization has no admin in the app: staff ask, and the Worker publishes.
-- Repeatable against a populated database; every test write rolls back.
\set ON_ERROR_STOP on
begin;
-- An admin with Manage Reference, a coordinator without it.
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
  ('4b000000-0000-0000-0000-00000000000a', 'pi-admin@example.org', 'authenticated', 'authenticated', '{}'),
  ('4b000000-0000-0000-0000-00000000000b', 'pi-coord@example.org', 'authenticated', 'authenticated', '{}');

select set_config('request.jwt.claim.sub','',true);
do $$ declare r record; begin
  for r in select * from public.append_events('[
    {"id":"pi-o1","type":"v1.OrgCreated","orgId":"pi-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dP","hlc":"000000000000001:000000:dP","payload":{"name":"Publisher Bible Society"}},
    {"id":"pi-o2","type":"v1.RoleDefined","orgId":"pi-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dP","hlc":"000000000000002:000000:dP","payload":{"roleId":"admin","name":"Admin","privileges":["invite_members","manage_roles","manage_reference"]}},
    {"id":"pi-o3","type":"v1.RoleDefined","orgId":"pi-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dP","hlc":"000000000000003:000000:dP","payload":{"roleId":"coord","name":"Coordinator","privileges":["invite_members","manage_structure"]}},
    {"id":"pi-o4","type":"v1.MemberAdded","orgId":"pi-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dP","hlc":"000000000000004:000000:dP","payload":{"profileId":"4b000000-0000-0000-0000-00000000000a","roleId":"admin","scope":{"level":"org"}}},
    {"id":"pi-o5","type":"v1.MemberAdded","orgId":"pi-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dP","hlc":"000000000000005:000000:dP","payload":{"profileId":"4b000000-0000-0000-0000-00000000000b","roleId":"coord","scope":{"level":"org"}}}
  ]'::jsonb, (select min_client_version from public.server_config)) loop
    if not r.accepted then raise exception 'setup event % refused: %', r.id, r.reason; end if;
  end loop;
end $$;

create function pg_temp.as_caller(p_profile text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_profile is null then '' else json_build_object('sub', p_profile)::text end, true);
$$;
create temp table smoke_run (id uuid, v11n_hash text, study text, coll text);
grant all on smoke_run to authenticated;

-- 1. Staff turn the importer on.
select pg_temp.as_caller(null);
do $$ begin
  if public.org_importer_grant('pi-nowhere', 'fia', 'BibleAquifer', 'Staff') <> 'no_org' then raise exception 'an organization that does not exist'; end if;
  if public.org_importer_grant('pi-org', 'fia', 'BibleAquifer', ' ') <> 'say_who' then raise exception 'staff must say who they are'; end if;
  if public.org_importer_grant('pi-org', 'fia', 'BibleAquifer', 'Staff') <> 'granted' then raise exception 'granting'; end if;
  begin perform public.org_importer_grant('pi-org', 'fia', 'not a source!', 'Staff'); raise exception 'a bad source was kept';
  exception when check_violation then null; end;
end $$;

-- 2. Someone without Manage Reference sees no importer and may not ask.
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000b');
do $$ begin
  if exists (select 1 from public.org_importers('pi-org')) then raise exception 'a coordinator saw the importer'; end if;
  if public.import_request('pi-org', 'fia', '{"languages":["eng"]}')->>'reason' <> 'not_allowed' then raise exception 'a coordinator asked'; end if;
  begin perform public.import_runs_for('pi-org'); raise exception 'a coordinator read the runs';
  exception when insufficient_privilege then null; end;
end $$;

-- 3. The admin asks; one run at a time.
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare v jsonb; begin
  if (select count(*) from public.org_importers('pi-org')) <> 1 then raise exception 'the admin sees the importer'; end if;
  if public.import_request('pi-org', 'door43', '{}')->>'reason' <> 'no_importer' then raise exception 'an importer not turned on'; end if;
  if public.import_request('pi-org', 'fia', '{"languages":[]}')->>'reason' <> 'bad_options' then raise exception 'no languages'; end if;
  if public.import_request('pi-org', 'fia', '{"languages":["English"]}')->>'reason' <> 'bad_options' then raise exception 'a language name, not a code'; end if;
  v := public.import_request('pi-org', 'fia', '{"languages":["fra","eng","eng"]}');
  if (v->>'ok')::boolean is not true or v#>>'{run,state}' <> 'waiting' or v#>'{run,options,languages}' <> '["eng","fra"]' then raise exception 'asking: %', v; end if;
  insert into smoke_run (id) values ((v#>>'{run,id}')::uuid);
  v := public.import_request('pi-org', 'fia', '{"languages":["eng"]}');
  if v->>'reason' <> 'running' or v#>>'{run,id}' <> (select id::text from smoke_run) then raise exception 'asking again: %', v; end if;
  if jsonb_array_length(public.import_runs_for('pi-org')) <> 1 then raise exception 'the runs'; end if;
end $$;

-- 4. Only the Worker builds a run.
do $$ begin
  begin perform public.import_run_next(600); raise exception 'a client took a run';
  exception when insufficient_privilege then null; end;
  begin perform public.import_run_put_documents((select id from smoke_run), array['{}']); raise exception 'a client stored a document';
  exception when insufficient_privilege then null; end;
  begin perform public.import_run_documents((select id from smoke_run), array[repeat('0', 64)]); raise exception 'a client read a run''s documents';
  exception when insufficient_privilege then null; end;
  begin perform public.import_run_finish((select id from smoke_run), '[]'); raise exception 'a client finished a run';
  exception when insufficient_privilege then null; end;
  begin perform public.import_run_put_part((select id from smoke_run), 'eng', array['x']); raise exception 'a client said what a part took';
  exception when insufficient_privilege then null; end;
  begin perform public.import_check_next(0); raise exception 'a client looked at a source';
  exception when insufficient_privilege then null; end;
  begin perform public.import_check_save('pi-org', 'fia', '{}'); raise exception 'a client said what is new';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 5. The Worker takes the run, holds it, and keeps documents for it.
select pg_temp.as_caller(null);
do $$ declare v jsonb; h text[]; v11n text; begin
  v := public.import_run_next(600);
  if (v->>'id')::uuid <> (select id from smoke_run) or v->>'source' <> 'BibleAquifer' or v#>'{options,languages}' <> '["eng","fra"]' then raise exception 'the next run: %', v; end if;
  if public.import_run_next(600) is not null then raise exception 'a held run was taken twice'; end if;
  v11n := '{"format":"versification@1","code":"pi-eng","name":"Smoke English","maxVerses":{"JHN":[51]}}';
  begin perform public.import_run_put_documents((select id from smoke_run),
      array['{"format":"study@1","title":"John 1","deps":["' || encode(sha256(convert_to(v11n, 'UTF8')), 'hex') || '"]}']);
    raise exception 'a document depending on one the run lacks';
  exception when insufficient_privilege then null; end;
  h := public.import_run_put_documents((select id from smoke_run), array[v11n]);
  h := h || public.import_run_put_documents((select id from smoke_run),
      array['{"format":"study@1","title":"John 1:1-5","deps":["' || h[1] || '"]}']);
  h := h || public.import_run_put_documents((select id from smoke_run),
      array['{"format":"collection@1","title":"FIA (English)","entries":[{"ref":"JHN 1:1-5","title":"John 1:1-5","doc":"' || h[2] || '"}],"deps":["' || h[1] || '","' || h[2] || '"]}']);
  update smoke_run set v11n_hash = h[1], study = h[2], coll = h[3];
  perform public.import_run_put_part((select id from smoke_run), 'eng', array['pi-jhn-p1-v1', 'pi-jhn-p2-v1']);
  if not public.import_run_save((select id from smoke_run), '{"languages":["eng"]}', 1, 2) then raise exception 'saving'; end if;
  -- A cursor that keeps a copy of each of the 1,054 UBS pictures (about 100 KB) fits; one past 256 KB does not.
  if not public.import_run_save((select id from smoke_run),
      jsonb_build_object('languages', jsonb_build_array('eng'), 'pictureFiles',
        (select jsonb_object_agg(i::text, jsonb_build_array(repeat('a', 64), 'jpg', 123456)) from generate_series(1000, 2199) i)), 1, 2)
  then raise exception 'saving the pictures'' copies'; end if;
  begin
    perform public.import_run_save((select id from smoke_run), jsonb_build_object('big', repeat('x', 262144)), 1, 2);
    raise exception 'a cursor past 256 KB was kept';
  exception when check_violation then null;
  end;
  if not public.import_run_save((select id from smoke_run), '{"languages":["eng"]}', 1, 2) then raise exception 'saving'; end if;
  if (select org_id from public.library_document_access where hash = h[2]) is distinct from '_import.' || (select id from smoke_run) then
    raise exception 'the run keeps its documents under its own key';
  end if;
  -- The Worker reads back what the run keeps, and only that.
  if (select array_agg(d.hash order by d.hash) from public.import_run_documents((select id from smoke_run), array[h[2], h[1], repeat('0', 64)]) d)
     <> (select array_agg(x order by x) from unnest(array[h[1], h[2]]) x) then
    raise exception 'reading back the run''s documents';
  end if;
  if (select d.body from public.import_run_documents((select id from smoke_run), array[h[1]]) d) <> v11n then raise exception 'a document read back as kept'; end if;
  begin perform public.import_run_documents((select id from smoke_run), array_fill(h[1], array[201])); raise exception 'reading 201 documents at once';
  exception when invalid_parameter_value then null; end;
end $$;

-- 6. Nobody reads a run's documents, and an unfinished run cannot be published.
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare v jsonb; begin
  if exists (select 1 from public.library_get_documents('pi-org', array[(select study from smoke_run)])) then raise exception 'the admin read a run''s document early'; end if;
  v := public.import_run_accept('pi-org', (select id from smoke_run));
  if v->>'reason' <> 'not_ready' then raise exception 'publishing an unfinished run: %', v; end if;
  v := public.import_runs_for('pi-org')->0;
  if v->>'state' <> 'importing' or (v->>'done')::int <> 1 or (v->>'total')::int <> 2 then raise exception 'the progress: %', v; end if;
end $$;
reset role;

-- 7. The Worker finishes: every item's document must be the run's.
select pg_temp.as_caller(null);
do $$ begin
  begin perform public.import_run_finish((select id from smoke_run),
      jsonb_build_array(jsonb_build_object('itemId', 'fia.eng', 'kind', 'material', 'name', 'FIA (English)', 'docHash', repeat('0', 64))));
    raise exception 'an item whose document is not the run''s';
  exception when invalid_parameter_value then null; end;
  if not public.import_run_finish((select id from smoke_run),
      jsonb_build_array(jsonb_build_object('itemId', 'fia.eng', 'kind', 'material', 'name', 'FIA (English)', 'description', 'FIA in English.', 'docHash', (select coll from smoke_run), 'count', 1))) then
    raise exception 'finishing';
  end if;
  if public.import_run_save((select id from smoke_run), null, 2, 2) then raise exception 'a finished run is no longer the Worker''s'; end if;
end $$;

-- 8. The admin publishes: the documents become the organization's, once.
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare v jsonb; begin
  if public.import_runs_for('pi-org')->0->>'state' <> 'ready' then raise exception 'ready'; end if;
  v := public.import_run_accept('pi-org', (select id from smoke_run));
  if v#>>'{items,0,itemId}' <> 'fia.eng' or v#>>'{items,0,docHash}' <> (select coll from smoke_run) then raise exception 'the items to publish: %', v; end if;
  if (select count(*) from public.library_get_documents('pi-org', array[(select study from smoke_run), (select coll from smoke_run), (select v11n_hash from smoke_run)])) <> 3 then
    raise exception 'the organization reads what it published';
  end if;
  if public.import_run_accept('pi-org', (select id from smoke_run))->'items' is null then raise exception 'publishing again'; end if;
  if public.import_runs_for('pi-org')->0->>'state' <> 'published' then raise exception 'published'; end if;
  if public.import_run_withdraw('pi-org', (select id from smoke_run)) <> 'not_open' then raise exception 'a published run cannot be taken back'; end if;
end $$;
reset role;
select pg_temp.as_caller(null);
do $$ begin
  if exists (select 1 from public.library_document_access where org_id = '_import.' || (select id from smoke_run)) then raise exception 'the run''s own key is gone'; end if;
end $$;

-- 9. Once a day the Worker looks at the source of a published import; the admin sees what is new.
create function pg_temp.next_check(p_org text) returns jsonb language plpgsql as $$
declare v jsonb; begin
  -- Other organizations in a populated database may come first.
  for i in 1..1000 loop
    v := public.import_check_next(0);
    if v is null or v->>'orgId' = p_org then return v; end if;
  end loop;
  raise exception 'never came to %', p_org;
end $$;
select pg_temp.as_caller(null);
do $$ declare v jsonb; w jsonb; begin
  v := pg_temp.next_check('pi-org');
  if v->>'importer' <> 'fia' or v->>'source' <> 'BibleAquifer' or v#>'{parts,eng}' <> '["pi-jhn-p1-v1","pi-jhn-p2-v1"]' then raise exception 'what to look at: %', v; end if;
  for i in 1..1000 loop
    w := public.import_check_next(86400);
    exit when w is null;
    if w->>'orgId' = 'pi-org' then raise exception 'a source looked at twice in a day'; end if;
  end loop;
  begin perform public.import_check_save('pi-org', 'fia', '{"eng":{"added":-1,"updated":0}}'); raise exception 'a count below nothing';
  exception when invalid_parameter_value then null; end;
  perform public.import_check_save('pi-org', 'fia', '{"eng":{"added":2,"updated":1}}');
end $$;
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare v record; begin
  select * into v from public.org_importers('pi-org');
  if v.found <> '{"eng":{"added":2,"updated":1}}' or v.checked_at is null then raise exception 'the admin sees what is new: %', v.found; end if;
  update smoke_run set id = (public.import_request('pi-org', 'fia', '{"languages":["eng"]}')#>>'{run,id}')::uuid;
end $$;
reset role;

-- 10. Importing it again takes in what was new: the old list goes, and nothing counts as new.
select pg_temp.as_caller(null);
do $$ declare h text[]; begin
  perform public.import_run_next(600);
  h := public.import_run_put_documents((select id from smoke_run), array['{"format":"versification@1","code":"pi-eng","name":"Smoke English","maxVerses":{"JHN":[51]}}']);
  perform public.import_run_put_part((select id from smoke_run), 'eng', array['pi-jhn-p1-v1.1', 'pi-jhn-p2-v1', 'pi-jhn-p3-v1']);
  perform public.import_run_finish((select id from smoke_run),
    jsonb_build_array(jsonb_build_object('itemId', 'fia.eng', 'kind', 'material', 'name', 'FIA (English)', 'docHash', h[1], 'count', 3)));
end $$;
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ begin
  perform public.import_run_accept('pi-org', (select id from smoke_run));
  if (select i.found from public.org_importers('pi-org') i) <> '{}' then raise exception 'what was new is in'; end if;
end $$;
reset role;
select pg_temp.as_caller(null);
do $$ begin
  if (select count(*) from public.import_run_parts p join public.import_runs r on r.id = p.run_id where r.org_id = 'pi-org') <> 1 then raise exception 'one list a part'; end if;
  if pg_temp.next_check('pi-org')#>'{parts,eng}' <> '["pi-jhn-p1-v1.1","pi-jhn-p2-v1","pi-jhn-p3-v1"]' then raise exception 'the next look starts from the new list'; end if;
end $$;

-- 11. Taking back a run drops what it made; turning the importer off stops the rest.
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare v jsonb; begin
  v := public.import_request('pi-org', 'fia', '{"languages":["eng"]}');
  update smoke_run set id = (v#>>'{run,id}')::uuid;
end $$;
reset role;
select pg_temp.as_caller(null);
do $$ begin
  perform public.import_run_next(600);
  perform public.import_run_put_documents((select id from smoke_run), array['{"format":"versification@1","code":"pi-x","name":"Taken back","maxVerses":{}}']);
end $$;
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ begin
  if public.import_run_withdraw('pi-org', (select id from smoke_run)) <> 'withdrawn' then raise exception 'taking back a run'; end if;
  if public.import_runs_for('pi-org')->0->>'state' <> 'withdrawn' then raise exception 'withdrawn'; end if;
  perform public.import_request('pi-org', 'fia', '{"languages":["eng"]}');
end $$;
reset role;
select pg_temp.as_caller(null);
do $$ begin
  if exists (select 1 from public.library_document_access where org_id = '_import.' || (select id from smoke_run)) then raise exception 'a withdrawn run keeps nothing'; end if;
  if public.org_importer_revoke('pi-org', 'fia', 'Staff') <> 'revoked' then raise exception 'revoking'; end if;
  if public.org_importer_revoke('pi-org', 'fia', 'Staff') <> 'not_granted' then raise exception 'revoking twice'; end if;
  if public.import_run_next(600) is not null then raise exception 'a run went on after its importer was turned off'; end if;
  if (select r.failure from public.import_runs r where r.org_id = 'pi-org' order by r.requested_at desc limit 1) is null then raise exception 'the open run failed'; end if;
  if (select count(*) from public.org_importer_list() l where l.org_id = 'pi-org' and l.revoked_by = 'Staff' and l.runs = 4) <> 1 then raise exception 'the staff list'; end if;
end $$;
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ begin
  if exists (select 1 from public.org_importers('pi-org')) then raise exception 'a revoked importer still shows'; end if;
  if public.import_request('pi-org', 'fia', '{"languages":["eng"]}')->>'reason' <> 'no_importer' then raise exception 'asking after revoking'; end if;
end $$;
reset role;

-- 12. A second importer, Aquifer Open Study Notes: asked for by language like
-- FIA, and its notes kept as a set of books (helps@1 and helpBook@1).
select pg_temp.as_caller(null);
do $$ begin
  if public.org_importer_grant('pi-org', 'aquifer-notes', 'BibleAquifer', 'Staff') <> 'granted' then raise exception 'granting the notes importer'; end if;
  begin perform public.org_importer_grant('pi-org', 'door43', 'BibleAquifer', 'Staff'); raise exception 'an importer there is not was kept';
  exception when check_violation then null; end;
end $$;
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare v jsonb; begin
  if public.import_request('pi-org', 'aquifer-notes', '{"languages":[]}')->>'reason' <> 'bad_options' then raise exception 'notes with no languages'; end if;
  v := public.import_request('pi-org', 'aquifer-notes', '{"languages":["eng"]}');
  if (v->>'ok')::boolean is not true or v#>>'{run,state}' <> 'waiting' then raise exception 'asking for notes: %', v; end if;
  update smoke_run set id = (v#>>'{run,id}')::uuid;
end $$;
reset role;
select pg_temp.as_caller(null);
do $$ declare v jsonb; h text[]; begin
  v := public.import_run_next(600);
  if (v->>'id')::uuid <> (select id from smoke_run) or v->>'importer' <> 'aquifer-notes' then raise exception 'the notes run: %', v; end if;
  h := public.import_run_put_documents((select id from smoke_run), array['{"format":"versification@1","code":"pi-eng","name":"Smoke English","maxVerses":{"JHN":[51]}}']);
  h := h || public.import_run_put_documents((select id from smoke_run),
      array['{"book":"JHN","deps":[],"format":"helpBook@1","rows":[{"id":"18794","ref":"1:1","text":"In the beginning."}]}']);
  h := h || public.import_run_put_documents((select id from smoke_run),
      array['{"books":[{"book":"JHN","doc":"' || h[2] || '","rows":1}],"deps":["' || h[1] || '","' || h[2] || '"],"format":"helps@1","kind":"notes","language":"eng","source":"Smoke","title":"Notes (English)","versification":"' || h[1] || '"}']);
  if cardinality(h) <> 3 or (select count(*) from public.library_document_access where org_id = '_import.' || (select id from smoke_run)) <> 3 then
    raise exception 'the run keeps its notes: %', h;
  end if;
end $$;

-- 13. LangQuest's own organization has no admin in the app: staff ask for
-- its runs, and the Worker publishes each run staff asked for once it is
-- ready, shared for every organization to follow. Nobody else may do either.
select pg_temp.as_caller(null);
do $$ begin
  perform public.library_seed_events('langquest', '[{"id":"seed:langquest:created","type":"v1.OrgCreated","payload":{"name":"LangQuest"}}]');
  if public.org_importer_grant('langquest', 'aquifer-notes', 'BibleAquifer', 'Staff') <> 'granted' then raise exception 'granting LangQuest the notes importer'; end if;
  -- A run an earlier import on this database left open.
  update public.import_runs set withdrawn_at = now() where org_id = 'langquest' and finished_at is null and failed_at is null and withdrawn_at is null;
end $$;
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ begin
  if public.import_request('langquest', 'aquifer-notes', '{"languages":["eng"]}')->>'reason' <> 'not_allowed' then raise exception 'another organization''s admin asked for LangQuest'; end if;
  begin perform public.import_request_staff('langquest', 'aquifer-notes', '{"languages":["eng"]}', 'Staff'); raise exception 'a client asked as staff';
  exception when insufficient_privilege then null; end;
  begin perform public.import_publish_staff_runs(); raise exception 'a client published LangQuest''s runs';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.as_caller(null);
do $$ declare v jsonb; begin
  if public.import_request_staff('pi-org', 'aquifer-notes', '{"languages":["eng"]}', 'Staff')->>'reason' <> 'not_langquest' then raise exception 'staff asked for another organization'; end if;
  if public.import_request_staff('langquest', 'aquifer-notes', '{"languages":["eng"]}', ' ')->>'reason' <> 'say_who' then raise exception 'staff must say who they are'; end if;
  if public.import_request_staff('langquest', 'fia', '{"languages":["eng"]}', 'Staff')->>'reason' <> 'no_importer' then raise exception 'an importer LangQuest does not have'; end if;
  if public.import_request_staff('langquest', 'aquifer-notes', '{"languages":["English"]}', 'Staff')->>'reason' <> 'bad_options' then raise exception 'a language name, not a code'; end if;
  v := public.import_request_staff('langquest', 'aquifer-notes', '{"languages":["eng"]}', ' Staff ');
  if (v->>'ok')::boolean is not true or v#>>'{run,state}' <> 'waiting' then raise exception 'staff asking: %', v; end if;
  update smoke_run set id = (v#>>'{run,id}')::uuid;
  if (select requested_by from public.import_runs where id = (select id from smoke_run)) <> 'staff: Staff' then raise exception 'the run says staff asked for it'; end if;
  if public.import_request_staff('langquest', 'aquifer-notes', '{"languages":["fra"]}', 'Staff')->>'reason' <> 'running' then raise exception 'one run at a time'; end if;
end $$;
do $$ declare h text[]; v_run uuid := (select id from smoke_run); begin
  h := public.import_run_put_documents(v_run, array['{"format":"versification@1","code":"pi-eng","name":"Smoke English","maxVerses":{"JHN":[51]}}']);
  h := h || public.import_run_put_documents(v_run,
      array['{"book":"JHN","deps":[],"format":"helpBook@1","rows":[{"id":"18795","ref":"1:2","text":"He was with God."}]}']);
  h := h || public.import_run_put_documents(v_run,
      array['{"books":[{"book":"JHN","doc":"' || h[2] || '","rows":1}],"deps":["' || h[1] || '","' || h[2] || '"],"format":"helps@1","kind":"notes","language":"eng","source":"Smoke","title":"Smoke notes (English)","versification":"' || h[1] || '"}']);
  update smoke_run set v11n_hash = h[1], study = h[2], coll = h[3];
  perform public.import_publish_staff_runs();
  if (select accepted_at from public.import_runs where id = v_run) is not null then raise exception 'a run still importing was published'; end if;
  if not public.import_run_finish(v_run, jsonb_build_array(jsonb_build_object(
       'itemId', 'smoke-aosn.eng', 'kind', 'material', 'name', 'Smoke notes (English)', 'description', 'Smoke notes in English.', 'docHash', h[3], 'count', 1))) then
    raise exception 'finishing LangQuest''s run';
  end if;
end $$;
do $$ declare v_run uuid := (select id from smoke_run); v_hashes text[] := array[(select v11n_hash from smoke_run), (select study from smoke_run), (select coll from smoke_run)]; begin
  if public.import_publish_staff_runs() < 1 then raise exception 'publishing LangQuest''s ready run'; end if;
  if (select accepted_by from public.import_runs where id = v_run) <> 'staff: Staff' then raise exception 'the run says who it was published for'; end if;
  if (select count(*) from public.library_document_access where org_id = 'langquest' and hash = any (v_hashes)) <> 3
     or exists (select 1 from public.library_document_access where org_id = '_import.' || v_run) then
    raise exception 'LangQuest holds the run''s documents';
  end if;
  if not exists (select 1 from public.library_items i where i.org_id = 'langquest' and i.item_id = 'smoke-aosn.eng'
                  and i.name = 'Smoke notes (English)' and i.description = 'Smoke notes in English.' and i.shared and i.subscribable) then
    raise exception 'the item is named and shared to follow';
  end if;
  if not exists (select 1 from public.library_versions v where v.org_id = 'langquest' and v.item_id = 'smoke-aosn.eng' and v.doc_hash = v_hashes[3] and v.actor_id = 'service') then
    raise exception 'the version is published';
  end if;
  perform public.import_publish_staff_runs();
  if (select count(*) from public.events e where e.org_id = 'langquest' and e.stream_id = '_org' and e.id like 'import:' || v_run || ':%') <> 3 then
    raise exception 'a name, a version and sharing, once';
  end if;
end $$;

-- 14. A third importer, unfoldingWord's notes and words, asked for by
-- language like the others; staff turn it on for LangQuest.
do $$ declare v jsonb; begin
  if public.org_importer_grant('langquest', 'aquifer-uw', 'BibleAquifer', 'Staff') <> 'granted' then raise exception 'granting LangQuest unfoldingWord''s importer'; end if;
  if public.import_request_staff('langquest', 'aquifer-uw', '{"languages":["eng",1]}', 'Staff')->>'reason' <> 'bad_options' then raise exception 'a language that is not a code'; end if;
  v := public.import_request_staff('langquest', 'aquifer-uw', '{"languages":["swh","eng","eng"]}', 'Staff');
  if (v->>'ok')::boolean is not true or v#>'{run,options,languages}' <> '["eng","swh"]'::jsonb then raise exception 'asking for unfoldingWord''s: %', v; end if;
end $$;

-- 15. A fourth, the United Bible Societies' lexicons, the same way.
do $$ declare v jsonb; begin
  if public.org_importer_grant('langquest', 'aquifer-ubs', 'BibleAquifer', 'Staff') <> 'granted' then raise exception 'granting LangQuest the UBS lexicons'' importer'; end if;
  v := public.import_request_staff('langquest', 'aquifer-ubs', '{"languages":["zhs","eng"]}', 'Staff');
  if (v->>'ok')::boolean is not true or v#>'{run,options,languages}' <> '["eng","zhs"]'::jsonb then raise exception 'asking for the UBS lexicons: %', v; end if;
end $$;

-- 16. A fifth, the open Bibles of Bible Aquifer, the same way.
do $$ declare v jsonb; begin
  if public.org_importer_grant('langquest', 'aquifer-bibles', 'BibleAquifer', 'Staff') <> 'granted' then raise exception 'granting LangQuest the open Bibles'' importer'; end if;
  v := public.import_request_staff('langquest', 'aquifer-bibles', '{"languages":["hin","eng"]}', 'Staff');
  if (v->>'ok')::boolean is not true or v#>'{run,options,languages}' <> '["eng","hin"]'::jsonb then raise exception 'asking for the open Bibles: %', v; end if;
end $$;
-- 17. Bibles from the Digital Bible Library with the organization's own key
-- (20261207220000_dbl_key_imports.sql): the Worker keeps a key it checked,
-- which turns the importer on; only the Worker reads it back; the admin asks
-- for Bibles by DBL's ids, and removes the key.
reset role;
select pg_temp.as_caller(null);
do $$ declare v jsonb; begin
  begin perform public.dbl_key_put('pi-org', '4b000000-0000-0000-0000-00000000000a', 'short', 'x'); raise exception 'a key that is not one was kept';
  exception when raise_exception then if sqlerrm <> 'not a DBL key' then raise; end if; end;
  v := public.dbl_key_put('pi-org', '4b000000-0000-0000-0000-00000000000a', 'A1B2-C3D4-e5f6', 'Secret0123456789');
  if v->>'keyEnd' <> 'E5F6' then raise exception 'the key''s end: %', v; end if;
  if public.dbl_key_for('pi-org')->>'secret' <> 'Secret0123456789' then raise exception 'the Worker reads the key'; end if;
  if (select i.source from public.org_importers i where i.org_id = 'pi-org' and i.importer = 'dbl' and i.revoked_at is null) <> 'E5F6' then raise exception 'the importer shows the key''s end'; end if;
  perform public.dbl_key_put('pi-org', '4b000000-0000-0000-0000-00000000000a', 'NEWKEY12345678', 'Secret9876543210');
  if public.dbl_key_for('pi-org')->>'token' <> 'NEWKEY12345678' or (select count(*) from vault.secrets s where s.name = 'langquest_dbl_key.pi-org') <> 1 then
    raise exception 'a new key replaces the old one';
  end if;
end $$;
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare v jsonb; begin
  begin perform public.dbl_key_for('pi-org'); raise exception 'an admin read the key';
  exception when insufficient_privilege then null; end;
  begin perform public.dbl_key_put('pi-org', 'x', 'AAAAAAAAAA', 'BBBBBBBBBB'); raise exception 'an admin kept a key the Worker did not check';
  exception when insufficient_privilege then null; end;
  if public.import_request('pi-org', 'dbl', '{"languages":["eng"]}')->>'reason' <> 'bad_options' then raise exception 'a DBL run asks for Bibles, not languages'; end if;
  if public.import_request('pi-org', 'dbl', '{"entries":["not-a-dbl-id"]}')->>'reason' <> 'bad_options' then raise exception 'an id that is not DBL''s'; end if;
  if public.import_request('pi-org', 'dbl', '{"entries":["0123456789abcdef-"]}')->>'reason' <> 'bad_options' then raise exception 'a Bible joined to no recording'; end if;
  if public.import_request('pi-org', 'dbl', '{"entries":["0123456789abcdef-fedcba9876543210-abcdefabcdef0001"]}')->>'reason' <> 'bad_options' then raise exception 'a Bible with two recordings'; end if;
  -- A text Bible with the recording joined to it (amended 2026-12-07).
  v := public.import_request('pi-org', 'dbl', '{"entries":["0123456789ABCDEF","0123456789abcdef","fedcba9876543210-ABCDEFABCDEF0001"]}');
  if (v->>'ok')::boolean is not true or v#>'{run,options,entries}' <> '["0123456789abcdef","fedcba9876543210-abcdefabcdef0001"]'::jsonb or v#>>'{run,source}' <> '5678' then
    raise exception 'asking for DBL Bibles: %', v;
  end if;
end $$;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000b');
do $$ begin
  if public.dbl_key_remove('pi-org') <> 'not_allowed' then raise exception 'a coordinator removed the key'; end if;
end $$;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ begin
  if public.dbl_key_remove('pi-org') <> 'removed' then raise exception 'the admin removes the key'; end if;
  if public.dbl_key_remove('pi-org') <> 'none' then raise exception 'no key to remove'; end if;
  if public.import_request('pi-org', 'dbl', '{"entries":["0123456789abcdef"]}')->>'reason' <> 'no_importer' then raise exception 'asking with no key'; end if;
end $$;
reset role;
do $$ begin
  if public.dbl_key_for('pi-org') is not null or exists (select 1 from vault.secrets s where s.name = 'langquest_dbl_key.pi-org') then raise exception 'the key left Vault'; end if;
end $$;
-- eBible (2026-12-08): LangQuest's own importer, asked for 40 languages at a time like every other; the Worker asks for the next.
do $$ declare v jsonb; v_langs jsonb := (select jsonb_agg(chr(97 + i / 26 % 26) || chr(97 + i % 26) || 'x') from generate_series(0, 40) i);
begin
  if public.org_importer_grant('langquest', 'ebible', 'ebible.org', 'Staff') <> 'granted' then raise exception 'granting eBible to LangQuest'; end if;
  if public.import_request_staff('langquest', 'ebible', jsonb_build_object('languages', v_langs), 'Staff')->>'reason' <> 'bad_options' then raise exception 'eBible took 41 languages'; end if;
  v := public.import_request_staff('langquest', 'ebible', jsonb_build_object('languages', v_langs - 40), 'Staff');
  if (v->>'ok')::boolean is not true or jsonb_array_length(v#>'{run,options,languages}') <> 40 then raise exception 'asking for eBible''s languages: %', v; end if;
  insert into public.import_checks (org_id, importer, found) values ('langquest', 'ebible', (select jsonb_object_agg('l' || i, jsonb_build_object('added', 0, 'updated', 1)) from generate_series(1, 400) i));
end $$;
rollback;
\echo 'publisher import smoke ok'
