-- The ops dashboard's Uploads page (migration 20261211194500_ops_uploads.sql):
-- the count every 10 minutes adds each event once, by the day it arrived and
-- the day it was made, and the page's read counts people without naming them.
-- Run by `npm run db:test`. Repeatable; every write rolls back. Assertions are
-- about what this script adds, so they hold on a database that already has data.
\set ON_ERROR_STOP on
begin;
update public.server_config set min_client_version = 0;

insert into auth.users (id, email) values ('0e000000-0000-0000-0000-00000000000a', 'ou-admin@example.org');
insert into public.profiles (id, display_name) values ('0e000000-0000-0000-0000-00000000000a', 'Ou Admin Name');

-- Everything already in the log is counted first, so what follows is this script's alone.
select diag.ops_uploads_fill(100000000);

-- An organization with a language. Then in it: a recording from the app, made 10 days ago and sent
-- now; a recording the v2 import brought, made now; and a file.
select set_config('request.jwt.claim.sub', '', true);
do $$
declare r record; v_now text := lpad((extract(epoch from now()) * 1000)::bigint::text, 15, '0');
        v_old text := lpad((extract(epoch from now() - interval '10 days') * 1000)::bigint::text, 15, '0');
begin
  for r in select * from public.append_events(jsonb_build_array(
    '{"id":"ou-1","type":"v1.OrgCreated","orgId":"ou-org","streamId":"_org","actorId":"0e000000-0000-0000-0000-00000000000a","deviceId":"dU","hlc":"000000000000001:000000:dU","payload":{"name":"Uploads Org"}}'::jsonb,
    '{"id":"ou-2","type":"v1.RoleDefined","orgId":"ou-org","streamId":"_org","actorId":"0e000000-0000-0000-0000-00000000000a","deviceId":"dU","hlc":"000000000000002:000000:dU","payload":{"roleId":"org_admin","name":"Organization Admin","privileges":["manage_structure","invite_members","manage_roles","assign_work","translate","view_status"]}}'::jsonb,
    '{"id":"ou-3","type":"v1.MemberAdded","orgId":"ou-org","streamId":"_org","actorId":"0e000000-0000-0000-0000-00000000000a","deviceId":"dU","hlc":"000000000000003:000000:dU","payload":{"profileId":"0e000000-0000-0000-0000-00000000000a","roleId":"org_admin","scope":{"level":"org"}}}'::jsonb,
    '{"id":"ou-4","type":"v1.LanguageAdded","orgId":"ou-org","streamId":"_org","actorId":"0e000000-0000-0000-0000-00000000000a","deviceId":"dU","hlc":"000000000000004:000000:dU","payload":{"languageId":"ou-L","name":"Uploadish","code":"oul","sourceCode":"eng"}}'::jsonb,
    jsonb_build_object('id', 'ou-5', 'type', 'v1.RecordingAdded', 'orgId', 'ou-org', 'streamId', 'ou-L',
      'actorId', '0e000000-0000-0000-0000-00000000000a', 'deviceId', 'dU', 'hlc', v_old || ':000000:dU',
      'payload', '{"recordingId":"ou-r1","unitId":"u1","kind":"target","cards":[{"hash":"ou-c1","durationMs":100}]}'::jsonb),
    jsonb_build_object('id', 'v2:ou-p:recording:ou-r2#1:RecordingAdded', 'type', 'v1.RecordingAdded', 'orgId', 'ou-org', 'streamId', 'ou-L',
      'actorId', '0e000000-0000-0000-0000-00000000000a', 'deviceId', 'v2import', 'hlc', v_now || ':000000:v2import',
      'payload', '{"recordingId":"ou-r2","unitId":"u1","kind":"target","cards":[{"hash":"ou-c2","durationMs":100}]}'::jsonb)
  )) loop
    if not r.accepted then raise exception 'setup event % refused: %', r.id, r.reason; end if;
  end loop;
  perform public.record_blob('ou-org', 'ou-L', 'ou-c1', 4321);
end $$;

-- 1. The count adds each event once: a second run adds nothing.
do $$
declare v jsonb;
begin
  v := diag.ops_uploads_fill();
  if (v->>'recordings')::int <> 2 or (v->>'files')::int <> 1 then raise exception 'ops_uploads_fill first run: %', v; end if;
  v := diag.ops_uploads_fill();
  if (v->>'recordings')::int <> 0 or (v->>'events')::int <> 0 then raise exception 'ops_uploads_fill counted again: %', v; end if;
  if not exists (select 1 from diag.job_runs where job = 'ops_uploads' and outcome = 'ok') then raise exception 'ops_uploads left no run'; end if;
  -- Arrived today: the app's 10 days after it was made, v2's the same day.
  if (select coalesce(sum(n), 0) from diag.upload_arrivals where org_id = 'ou-org' and app and lag = 7) <> 1
     or (select coalesce(sum(n), 0) from diag.upload_arrivals where org_id = 'ou-org' and not app and lag = 0) <> 1 then
    raise exception 'upload_arrivals: %', (select jsonb_agg(a) from diag.upload_arrivals a where a.org_id = 'ou-org');
  end if;
  if (select coalesce(sum(n), 0) from diag.upload_recorded where org_id = 'ou-org' and day = (now() at time zone 'utc')::date - 10) <> 1 then
    raise exception 'upload_recorded: %', (select jsonb_agg(a) from diag.upload_recorded a where a.org_id = 'ou-org');
  end if;
  if (select bytes from diag.upload_files where org_id = 'ou-org') <> 4321 then raise exception 'upload_files'; end if;
  -- Each device's last work, for Silent phones (LAN-315): the app's phone, not the v2 import.
  if not exists (select 1 from diag.device_work where device_id = 'dU' and last_at > now() - interval '1 hour') then
    raise exception 'device_work: %', (select jsonb_agg(w) from diag.device_work w where w.device_id = 'dU');
  end if;
  if exists (select 1 from diag.device_work where device_id = 'v2import') then raise exception 'device_work kept the v2 import'; end if;
end $$;

-- 2. The page's read, as diag_reader, who cannot read the tables.
grant diag_reader to postgres;
set role diag_reader;
do $$
declare v jsonb; l jsonb;
begin
  v := diag.ops_uploads();
  if jsonb_array_length(v->'days') <> 56 or v->>'countedAt' is null or (v->>'behind')::bigint <> 0 then
    raise exception 'ops_uploads shape: %', v - 'langs';
  end if;
  select x into l from jsonb_array_elements(v->'langs') x where x->>'orgId' = 'ou-org';
  if l is null or l->>'name' <> 'Uploadish' or l->>'org' <> 'Uploads Org' or (l->>'w0')::int <> 2 or (l->>'people')::int <> 1
     or not (l->>'app')::boolean or not (l->>'v2')::boolean
     or jsonb_array_length(l->'weeks') <> 8 or (l->'weeks'->>7)::int <> 2
     or jsonb_array_length(l->'recorded') <> 42 or (l->'recorded'->>31)::int <> 1 or (l->'recorded'->>41)::int <> 1
     or jsonb_array_length(l->'hours') <> 24 or l->>'lastArrivedAt' is null
     -- Both arrived today (migration 20261215233000_ops_uploads_arrived_days.sql).
     or jsonb_array_length(l->'arrivedDays') <> 56 or (l->'arrivedDays'->>55)::int <> 2 or (l->'arrivedDays'->>54)::int <> 0
     -- The app's one recording apart from v2's (migration 20261216053000_ops_uploads_by_source.sql).
     or jsonb_array_length(l->'appDays') <> 56 or (l->'appDays'->>55)::int <> 1 or (l->'appDays'->>54)::int <> 0 then
    raise exception 'ops_uploads language: %', l;
  end if;
  -- The app's recording, made 10 days ago, by the day it was recorded.
  if (v->'days'->45->>'recordedApp')::int < 1 or (v->'days'->45->>'recorded')::int < (v->'days'->45->>'recordedApp')::int then
    raise exception 'ops_uploads recordedApp: %', v->'days'->45;
  end if;
  if (v->'week'->>'arrived')::int < 2 or (v->'week'->>'app')::int < 1 or (v->'week'->>'files')::int < 1
     or (v->'week'->>'people')::int < 1 or (v->'week'->>'peopleApp')::int < 1 then
    raise exception 'ops_uploads week: %', v->'week';
  end if;
  if (v->'lag'->>'7')::int < 1 or (v->'lag'->>'0')::int < 1 then raise exception 'ops_uploads lag: %', v->'lag'; end if;
  if v::text ilike '%0e000000-0000-0000-0000-00000000000a%' or v::text ilike '%Ou Admin Name%' or v::text ilike '%@example.org%' then
    raise exception 'ops_uploads names someone';
  end if;
  begin
    perform 1 from diag.upload_people;
    raise exception 'diag_reader read diag.upload_people';
  exception when insufficient_privilege then null;
  end;
  begin
    perform diag.ops_uploads_fill();
    raise exception 'diag_reader ran the count';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 3. Nobody else may read it.
do $$
begin
  if has_function_privilege('anon', 'diag.ops_uploads()', 'execute') or has_function_privilege('authenticated', 'diag.ops_uploads()', 'execute') then
    raise exception 'ops_uploads is open to app users';
  end if;
end $$;

rollback;
