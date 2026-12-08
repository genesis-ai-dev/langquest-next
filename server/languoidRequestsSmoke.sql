-- Asking LangQuest to add a language the language list lacks
-- (docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md):
-- who may ask, what is refused, what members read, and staff adding,
-- finding and declining. Repeatable against a populated database; every
-- test write rolls back.
\set ON_ERROR_STOP on
begin;
-- An admin, a translator (no manage_structure), a language lead and someone outside.
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
  ('4b000000-0000-0000-0000-00000000000a', 'lr-admin@example.org', 'authenticated', 'authenticated', '{}'),
  ('4b000000-0000-0000-0000-00000000000b', 'lr-tr@example.org', 'authenticated', 'authenticated', '{}'),
  ('4b000000-0000-0000-0000-00000000000c', 'lr-lead@example.org', 'authenticated', 'authenticated', '{}'),
  ('4b000000-0000-0000-0000-00000000000d', 'lr-out@example.org', 'authenticated', 'authenticated', '{}');
insert into public.profiles (id, display_name) values ('4b000000-0000-0000-0000-00000000000a', 'Lr Admin');

select set_config('request.jwt.claim.sub','',true);
do $$ declare r record; begin
  for r in select * from public.append_events('[
    {"id":"lr-o1","type":"v1.OrgCreated","orgId":"lr-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dL","hlc":"000000000000001:000000:dL","payload":{"name":"Rasuwa Bible Team"}},
    {"id":"lr-o2","type":"v1.RoleDefined","orgId":"lr-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dL","hlc":"000000000000002:000000:dL","payload":{"roleId":"admin","name":"Admin","privileges":["invite_members","manage_roles","manage_structure"]}},
    {"id":"lr-o3","type":"v1.RoleDefined","orgId":"lr-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dL","hlc":"000000000000003:000000:dL","payload":{"roleId":"tr","name":"Translator","privileges":["translate"]}},
    {"id":"lr-o4","type":"v1.MemberAdded","orgId":"lr-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dL","hlc":"000000000000004:000000:dL","payload":{"profileId":"4b000000-0000-0000-0000-00000000000a","roleId":"admin","scope":{"level":"org"}}},
    {"id":"lr-o5","type":"v1.MemberAdded","orgId":"lr-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dL","hlc":"000000000000005:000000:dL","payload":{"profileId":"4b000000-0000-0000-0000-00000000000b","roleId":"tr","scope":{"level":"org"}}},
    {"id":"lr-o6","type":"v1.LanguageAdded","orgId":"lr-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dL","hlc":"000000000000006:000000:dL","payload":{"languageId":"lr-lang","name":"Rasuwa Tamang","code":"rtm","sourceCode":"eng"}},
    {"id":"lr-o7","type":"v1.LanguageAdded","orgId":"lr-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dL","hlc":"000000000000007:000000:dL","payload":{"languageId":"lr-lang2","name":"Ghale","code":"gha","sourceCode":"eng"}},
    {"id":"lr-o8","type":"v1.MemberAdded","orgId":"lr-org","streamId":"_org","actorId":"4b000000-0000-0000-0000-00000000000a","deviceId":"dL","hlc":"000000000000008:000000:dL","payload":{"profileId":"4b000000-0000-0000-0000-00000000000c","roleId":"admin","scope":{"level":"language","languageId":"lr-lang2"}}}
  ]'::jsonb, (select min_client_version from public.server_config)) loop
    if not r.accepted then raise exception 'setup event % refused: %', r.id, r.reason; end if;
  end loop;
end $$;

-- A country to say where it is spoken, and a language already in the list under another name.
insert into public.region (id, name, level) values ('4b000000-0000-0000-0000-0000000000e1', 'Nepal (smoke)', 'nation');
insert into public.region_source (name, region_id, unique_identifier) values ('iso3166-1', '4b000000-0000-0000-0000-0000000000e1', 'QZ');
insert into public.languoid (id, name, level) values ('4b000000-0000-0000-0000-0000000000f1', 'Ghale Kutang (smoke)', 'language');
insert into public.languoid_source (name, languoid_id, unique_identifier) values ('glottolog', '4b000000-0000-0000-0000-0000000000f1', 'kuta9999');

create function pg_temp.as_caller(p_profile text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_profile is null then '' else json_build_object('sub', p_profile)::text end, true);
$$;
create temp table smoke_ids (what text primary key, id uuid);
grant all on smoke_ids to authenticated;

-- 1. Asking: whoever may link the language may; others may not; bad input is refused.
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000b');
do $$ begin
  begin perform public.languoid_request_send('lr-org', 'lr-lang', 'Rasuwa Tamang');
    raise exception 'a translator asked';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000c');
do $$ begin
  begin perform public.languoid_request_send('lr-org', 'lr-lang', 'Rasuwa Tamang');
    raise exception 'a lead of another language asked';
  exception when insufficient_privilege then null; end;
  if (public.languoid_request_send('lr-org', 'lr-lang2', 'Ghale'))->>'ok' <> 'true' then raise exception 'the lead of this language'; end if;
end $$;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare v jsonb; begin
  v := public.languoid_request_send('lr-org', 'lr-lang', '   ');
  if v->>'reason' <> 'bad_name' then raise exception 'no name: %', v; end if;
  v := public.languoid_request_send('lr-org', 'lr-lang', 'Rasuwa Tamang', '{}', '', 'Nepal');
  if v->>'reason' <> 'bad_country' then raise exception 'a country by name: %', v; end if;
  v := public.languoid_request_send('lr-org', 'lr-lang', 'Rasuwa Tamang', array['Tamang (Rasuwa)', ' ', 'rasuwa tamang', 'Tamang (Rasuwa)'],
    'Rasuwa district', 'QZ');
  if v->>'ok' <> 'true' then raise exception 'the admin: %', v; end if;
  insert into smoke_ids values ('rasuwa', (v->>'id')::uuid);
  v := public.languoid_request_send('lr-org', 'lr-lang', 'Rasuwa Tamang');
  if v->>'reason' <> 'waiting' then raise exception 'a second while one waits: %', v; end if;
end $$;
reset role;
do $$ begin
  if (select other_names from public.languoid_requests where id = (select id from smoke_ids where what = 'rasuwa')) <> array['Tamang (Rasuwa)'] then
    raise exception 'other names: blanks, repeats and the name itself are dropped';
  end if;
end $$;

-- 2. Members read where each language's request stands, never who asked; outsiders read nothing.
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000b');
do $$ declare v jsonb; begin
  v := public.languoid_requests_of('lr-org');
  if jsonb_array_length(v) <> 2 then raise exception 'two requests: %', v; end if;
  if v::text like '%4b000000-0000-0000-0000-00000000000a%' then raise exception 'who asked shows: %', v; end if;
  if (select r->>'status' from jsonb_array_elements(v) r where r->>'languageId' = 'lr-lang') <> 'waiting' then raise exception 'waiting: %', v; end if;
end $$;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000d');
do $$ begin
  begin perform public.languoid_requests_of('lr-org');
    raise exception 'an outsider read them';
  exception when insufficient_privilege then null; end;
end $$;

-- 3. A client may never decide, nor write the list.
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ begin
  begin perform public.languoid_request_add((select id from smoke_ids where what = 'rasuwa'), 'me');
    raise exception 'a client added a language';
  exception when insufficient_privilege then null; end;
  begin perform public.languoid_request_decline((select id from smoke_ids where what = 'rasuwa'), 'me');
    raise exception 'a client declined';
  exception when insufficient_privilege then null; end;
  begin insert into public.languoid (name, level) values ('Mine', 'language');
    raise exception 'a client wrote the list';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 4. Staff add it: a languoid with its names, place, country and a code; members can link it; search finds it.
select pg_temp.as_caller(null);
do $$ declare v_id uuid; v_l uuid; v jsonb; begin
  v_id := (select id from smoke_ids where what = 'rasuwa');
  if public.languoid_request_add(v_id, '') <> 'say_who' then raise exception 'staff say who'; end if;
  if public.languoid_request_add(v_id, 'smoke') <> 'added' then raise exception 'add'; end if;
  if public.languoid_request_add(v_id, 'smoke') <> 'not_waiting' then raise exception 'add twice'; end if;
  select languoid_id into v_l from public.languoid_requests where id = v_id;
  if (select name || '/' || level || '/' || creator_id from public.languoid where id = v_l)
     <> 'Rasuwa Tamang/language/4b000000-0000-0000-0000-00000000000a' then raise exception 'the languoid'; end if;
  if public.languoid_code(v_l) <> 'x-rasuwa-tamang' then raise exception 'the code: %', public.languoid_code(v_l); end if;
  if not exists (select 1 from public.languoid_alias where subject_languoid_id = v_l and name = 'Tamang (Rasuwa)') then raise exception 'other names'; end if;
  if (select value from public.languoid_property where languoid_id = v_l and key = 'spoken_in') <> 'Rasuwa district' then raise exception 'the place'; end if;
  if not exists (select 1 from public.languoid_region where languoid_id = v_l and region_id = '4b000000-0000-0000-0000-0000000000e1') then raise exception 'the country'; end if;
  if (select glottocode from public.search_languoids('x-rasuwa-tamang') limit 1) <> 'x-rasuwa-tamang' then raise exception 'found by its code'; end if;
  if not exists (select 1 from public.search_languoids('Tamang (Rasuwa)') s where s.id = v_l and s.glottocode = 'x-rasuwa-tamang') then
    raise exception 'found by another name, with its code';
  end if;
  insert into smoke_ids values ('rasuwa-languoid', v_l);
end $$;
-- The same name again takes the next code.
do $$ begin
  if public._langquest_languoid_code('Rasuwa Tamang') <> 'x-rasuwa-tamang-2' then raise exception 'a second code: %', public._langquest_languoid_code('Rasuwa Tamang'); end if;
  if public._langquest_languoid_code('ትግርኛ') !~ '^x-[0-9a-f]{8}$' then raise exception 'a name in other letters: %', public._langquest_languoid_code('ትግርኛ'); end if;
end $$;
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000b');
do $$ declare r jsonb; begin
  select x into r from jsonb_array_elements(public.languoid_requests_of('lr-org')) x where x->>'languageId' = 'lr-lang';
  if r->>'status' <> 'added' or r->'languoid'->>'code' <> 'x-rasuwa-tamang' or r->'languoid'->>'name' <> 'Rasuwa Tamang'
     or (r->'languoid'->>'id')::uuid <> (select id from smoke_ids where what = 'rasuwa-languoid') then
    raise exception 'members read the languoid to link: %', r;
  end if;
end $$;
reset role;

-- 5. Found under another name; declined; taken back; the dashboard's list names no one.
select pg_temp.as_caller(null);
do $$ declare v_g uuid; begin
  select id into v_g from public.languoid_requests where org_id = 'lr-org' and language_id = 'lr-lang2';
  if public.languoid_request_found(v_g, gen_random_uuid(), 'smoke') <> 'no_languoid' then raise exception 'found: a languoid that is not there'; end if;
  if public.languoid_request_found(v_g, '4b000000-0000-0000-0000-0000000000f1', 'smoke') <> 'found' then raise exception 'found'; end if;
  if public.languoid_code('4b000000-0000-0000-0000-0000000000f1') <> 'kuta9999' then raise exception 'a glottocode is its code'; end if;
  if public.languoid_request_decline(v_g, 'smoke') <> 'not_waiting' then raise exception 'decline after found'; end if;
  if public.languoid_request_decline(gen_random_uuid(), 'smoke') <> 'not_found' then raise exception 'decline nothing'; end if;
end $$;
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare v jsonb; begin
  if public.languoid_request_withdraw('lr-org', 'lr-lang') <> 'none' then raise exception 'withdraw an answered one'; end if;
  v := public.languoid_request_send('lr-org', 'lr-lang', 'Rasuwa Tamang');
  if v->>'ok' <> 'true' then raise exception 'ask again: %', v; end if;
  if public.languoid_request_withdraw('lr-org', 'lr-lang') <> 'withdrawn' then raise exception 'withdraw'; end if;
  -- Twenty a day.
  for i in 1..17 loop
    v := public.languoid_request_send('lr-org', 'lr-many-' || i, 'Language ' || i);
    if v->>'ok' <> 'true' then raise exception 'ask %: %', i, v; end if;
  end loop;
  v := public.languoid_request_send('lr-org', 'lr-many-18', 'Language 18');
  if v->>'reason' <> 'too_many' then raise exception 'the 21st in a day: %', v; end if;
end $$;
reset role;
grant diag_reader to postgres;
set local role diag_reader;
do $$ declare v jsonb; begin
  v := diag.languoid_requests();
  if not exists (select 1 from jsonb_array_elements(v) x where x->>'orgId' = 'lr-org' and x->>'status' = 'added' and x->>'languoidCode' = 'x-rasuwa-tamang') then
    raise exception 'the dashboard lists the added one: %', v;
  end if;
  if v::text like '%4b000000-0000-0000-0000-00000000000a%' then raise exception 'the dashboard names who asked'; end if;
end $$;
reset role;
do $$ begin
  insert into ops.actions (profile_id, action, target, result) values (gen_random_uuid(), 'language_request_add', 'x', 'ok');
  insert into ops.actions (profile_id, action, target, result) values (gen_random_uuid(), 'language_request_decline', 'x', 'ok');
end $$;

rollback;
\echo languoid requests smoke ok
