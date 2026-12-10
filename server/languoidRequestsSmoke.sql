-- Asking LangQuest to add a language the language list lacks
-- (docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md):
-- anyone signed in may ask, the language is in the list at once as pending,
-- everyone finds it marked pending, and staff confirm it, merge it into the
-- one the list has, or decline it. Repeatable against a populated database;
-- every test write rolls back.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
  ('4b000000-0000-0000-0000-00000000000a', 'lr-a@example.org', 'authenticated', 'authenticated', '{}'),
  ('4b000000-0000-0000-0000-00000000000b', 'lr-b@example.org', 'authenticated', 'authenticated', '{}');
insert into public.profiles (id, display_name) values ('4b000000-0000-0000-0000-00000000000a', 'Lr Asker');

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

-- 1. Asking: no one signed out; bad input refused; the language is in the list at once.
set local role anon;
select pg_temp.as_caller(null);
do $$ begin
  begin perform public.languoid_request_send('Rasuwa Tamang');
    raise exception 'someone signed out asked';
  exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare v jsonb; begin
  v := public.languoid_request_send('   ');
  if v->>'reason' <> 'bad_name' then raise exception 'no name: %', v; end if;
  v := public.languoid_request_send('Rasuwa Tamang', '{}', '', 'Nepal');
  if v->>'reason' <> 'bad_country' then raise exception 'a country by name: %', v; end if;
  v := public.languoid_request_send('Rasuwa Tamang', array['Tamang (Rasuwa)', ' ', 'rasuwa tamang', 'Tamang (Rasuwa)'], 'Rasuwa district', 'QZ');
  if v->>'ok' <> 'true' or v->>'existing' <> 'false' or v->'languoid'->>'code' <> 'x-rasuwa-tamang' or v->'languoid'->>'name' <> 'Rasuwa Tamang' then
    raise exception 'ask: %', v;
  end if;
  insert into smoke_ids values ('rasuwa', (v->'languoid'->>'id')::uuid);
end $$;

-- 2. Someone else finds it, marked pending, and asking for the same name answers that one.
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000b');
do $$ declare v jsonb; v_l uuid := (select id from smoke_ids where what = 'rasuwa'); begin
  if not exists (select 1 from public.search_languoids('rasuwa') s where s.id = v_l and s.pending and s.glottocode = 'x-rasuwa-tamang') then
    raise exception 'search finds it pending, with its code';
  end if;
  if not exists (select 1 from public.search_languoids('Tamang (Rasuwa)') s where s.id = v_l) then raise exception 'found by another name'; end if;
  if not exists (select 1 from public.search_languoids('x-rasuwa-tamang') s where s.id = v_l) then raise exception 'found by its code'; end if;
  if exists (select 1 from public.search_languoids('kuta9999') s where s.pending) then raise exception 'a Glottolog language is not pending'; end if;
  v := public.languoid_request_send('rasuwa tamang ');
  if v->>'existing' <> 'true' or (v->'languoid'->>'id')::uuid <> v_l then raise exception 'the same name again: %', v; end if;
  if (select state from public.languoid_states(array[v_l])) <> 'pending' then raise exception 'state pending'; end if;
end $$;
-- Signed out, the list's search marks it pending too, and the rest of a request stays hidden.
set local role anon;
select pg_temp.as_caller(null);
do $$ declare v text; begin
  if not exists (select 1 from public.search_languoids('rasuwa') s where s.pending) then raise exception 'signed out: pending'; end if;
  begin select requested_by::text into v from public.languoid_requests limit 1;
    raise exception 'signed out read who asked';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ declare v_l uuid := (select id from smoke_ids where what = 'rasuwa'); begin
  if (select count(*) from public.languoid_requests where languoid_id = v_l) <> 1 then raise exception 'one request'; end if;
  if (select other_names from public.languoid_requests where languoid_id = v_l) <> array['Tamang (Rasuwa)'] then
    raise exception 'other names: blanks, repeats and the name itself are dropped';
  end if;
  if (select name || '/' || level || '/' || creator_id from public.languoid where id = v_l)
     <> 'Rasuwa Tamang/language/4b000000-0000-0000-0000-00000000000a' then raise exception 'the languoid'; end if;
  if not exists (select 1 from public.languoid_alias where subject_languoid_id = v_l and name = 'Tamang (Rasuwa)') then raise exception 'other names'; end if;
  if (select value from public.languoid_property where languoid_id = v_l and key = 'spoken_in') <> 'Rasuwa district' then raise exception 'the place'; end if;
  if not exists (select 1 from public.languoid_region where languoid_id = v_l and region_id = '4b000000-0000-0000-0000-0000000000e1') then raise exception 'the country'; end if;
  if public._langquest_languoid_code('Rasuwa Tamang') <> 'x-rasuwa-tamang-2' then raise exception 'a second code: %', public._langquest_languoid_code('Rasuwa Tamang'); end if;
  if public._langquest_languoid_code('ትግርኛ') !~ '^x-[0-9a-f]{8}$' then raise exception 'a name in other letters: %', public._langquest_languoid_code('ትግርኛ'); end if;
end $$;

-- 3. A client may never decide, read the requests, nor write the list.
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000a');
do $$ declare v_r uuid; begin
  begin perform public.languoid_request_add(gen_random_uuid(), 'me');
    raise exception 'a client confirmed a language';
  exception when insufficient_privilege then null; end;
  begin perform public.languoid_request_decline(gen_random_uuid(), 'me');
    raise exception 'a client declined';
  exception when insufficient_privilege then null; end;
  begin select id into v_r from public.languoid_requests limit 1;
    raise exception 'a client read the requests';
  exception when insufficient_privilege then null; end;
  begin insert into public.languoid (name, level) values ('Mine', 'language');
    raise exception 'a client wrote the list';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 4. Staff confirm it: it stays, no longer pending.
select pg_temp.as_caller(null);
do $$ declare v_l uuid := (select id from smoke_ids where what = 'rasuwa'); v_r uuid; begin
  select id into v_r from public.languoid_requests where languoid_id = v_l;
  if public.languoid_request_add(v_r, '') <> 'say_who' then raise exception 'staff say who'; end if;
  if public.languoid_request_add(v_r, 'smoke', null, 'family') <> 'bad_level' then raise exception 'a family'; end if;
  if public.languoid_request_add(v_r, 'smoke') <> 'added' then raise exception 'add'; end if;
  if public.languoid_request_add(v_r, 'smoke') <> 'not_waiting' then raise exception 'add twice'; end if;
  if public.languoid_pending(v_l) then raise exception 'still pending'; end if;
  if (select state from public.languoid_states(array[v_l])) <> 'listed' then raise exception 'state listed'; end if;
  if exists (select 1 from public.search_languoids('rasuwa') s where s.id = v_l and s.pending) then raise exception 'search: no longer pending'; end if;
end $$;

-- 5. Merged into the one the list has: phones read where to link; its name becomes another name of that one.
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000b');
do $$ declare v jsonb; begin
  v := public.languoid_request_send('Ghale Kutang', '{}', 'Gorkha', 'QZ');
  insert into smoke_ids values ('kutang', (v->'languoid'->>'id')::uuid);
  v := public.languoid_request_send('Nubri Talk');
  insert into smoke_ids values ('nubri', (v->'languoid'->>'id')::uuid);
end $$;
reset role;
-- A team links a language to the pending one.
insert into public.languages (org_id, language_id, added_name, languoid_id)
values ('lr-org', 'lr-lang', 'Kutang', (select id from smoke_ids where what = 'kutang'));
select pg_temp.as_caller(null);
do $$ declare v_k uuid := (select id from smoke_ids where what = 'kutang'); v_r uuid; s record; begin
  select id into v_r from public.languoid_requests where languoid_id = v_k;
  if public._languoid_links(v_k) <> 1 then raise exception 'one team links to it'; end if;
  if public.languoid_request_found(v_r, gen_random_uuid(), 'smoke') <> 'no_languoid' then raise exception 'found: a languoid that is not there'; end if;
  if public.languoid_request_found(v_r, v_k, 'smoke') <> 'no_languoid' then raise exception 'found: itself'; end if;
  if public.languoid_request_found(v_r, '4b000000-0000-0000-0000-0000000000f1', 'smoke') <> 'found' then raise exception 'found'; end if;
  if public.languoid_request_decline(v_r, 'smoke') <> 'not_waiting' then raise exception 'decline after found'; end if;
  select * into s from public.languoid_states(array[v_k]);
  if s.state <> 'merged' or s.merged_id <> '4b000000-0000-0000-0000-0000000000f1' or s.merged_code <> 'kuta9999' then raise exception 'state merged: %', s; end if;
  if exists (select 1 from public.search_languoids('Ghale Kutang') x where x.id = v_k) then raise exception 'the merged one is not found'; end if;
  if not exists (select 1 from public.search_languoids('Ghale Kutang') x where x.id = '4b000000-0000-0000-0000-0000000000f1') then
    raise exception 'its name finds the one it was merged into';
  end if;
end $$;

-- 6. Declined: gone from search; phones unlink.
do $$ declare v_n uuid := (select id from smoke_ids where what = 'nubri'); v_r uuid; begin
  select id into v_r from public.languoid_requests where languoid_id = v_n;
  if public.languoid_request_decline(gen_random_uuid(), 'smoke') <> 'not_found' then raise exception 'decline nothing'; end if;
  if public.languoid_request_decline(v_r, 'smoke') <> 'declined' then raise exception 'decline'; end if;
  if (select state from public.languoid_states(array[v_n])) <> 'gone' then raise exception 'state gone'; end if;
  if exists (select 1 from public.search_languoids('Nubri Talk') x where x.id = v_n) then raise exception 'the declined one is found'; end if;
end $$;

-- 7. Ten a day for each person (two asked already).
set local role authenticated;
select pg_temp.as_caller('4b000000-0000-0000-0000-00000000000b');
do $$ declare v jsonb; begin
  for i in 1..8 loop
    v := public.languoid_request_send('Smoke language ' || i);
    if v->>'ok' <> 'true' then raise exception 'ask %: %', i, v; end if;
  end loop;
  v := public.languoid_request_send('Smoke language 9');
  if v->>'reason' <> 'too_many' then raise exception 'the 11th in a day: %', v; end if;
end $$;
reset role;

-- 8. The dashboard's list names no one; the script's list does.
grant diag_reader to postgres;
set local role diag_reader;
do $$ declare v jsonb; begin
  v := diag.languoid_requests();
  if not exists (select 1 from jsonb_array_elements(v) x where x->>'name' = 'Ghale Kutang' and x->>'status' = 'found'
                 and x->>'foundCode' = 'kuta9999' and (x->>'links')::int = 1 and x->>'country' = 'QZ') then
    raise exception 'the dashboard lists the merged one: %', v;
  end if;
  if v::text like '%4b000000-0000-0000-0000-00000000000%' or v::text like '%Lr Asker%' then raise exception 'the dashboard names who asked'; end if;
end $$;
reset role;
do $$ begin
  if (select requested_by from public.languoid_request_list() where name = 'Rasuwa Tamang') <> 'Lr Asker' then raise exception 'the script names who asked'; end if;
  insert into ops.actions (profile_id, action, target, result) values (gen_random_uuid(), 'language_request_add', 'x', 'ok');
  insert into ops.actions (profile_id, action, target, result) values (gen_random_uuid(), 'language_request_decline', 'x', 'ok');
end $$;

rollback;
\echo languoid requests smoke ok
