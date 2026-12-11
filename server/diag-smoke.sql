-- Field diagnostics (migration *_field_diagnostics.sql). Run by `npm run db:test`
-- after smoke.sql. Uses its own ids, so it also runs inside BEGIN ... ROLLBACK
-- against a local database that holds other data.

\set ON_ERROR_STOP on

update public.server_config set min_client_version = 0;

-- An org with one language, a lead and a translator in that language.
-- Set up as the server would (an import): people here have joined by invite or request (decisions.md 75).
select set_config('request.jwt.claim.sub', '', false);
do $$ declare r record; begin
  for r in select * from public.append_events('[
  {"id":"dg1","type":"v1.OrgCreated","orgId":"dg_org","streamId":"_org","actorId":"dg_lead","deviceId":"dg_dA","hlc":"000000000000101:000000:dg_dA","payload":{"name":"Diagnostics Test Org"}},
  {"id":"dg1a","type":"v1.RoleDefined","orgId":"dg_org","streamId":"_org","actorId":"dg_lead","deviceId":"dg_dA","hlc":"000000000000101:000001:dg_dA","payload":{"roleId":"org_admin","name":"Organization Admin","privileges":["manage_structure","invite_members","manage_roles","manage_templates","manage_reference","manage_flows","manage_teams","assign_work","translate","fill_reference","send_to_reviewers","review","view_status"]}},
  {"id":"dg1b","type":"v1.RoleDefined","orgId":"dg_org","streamId":"_org","actorId":"dg_lead","deviceId":"dg_dA","hlc":"000000000000101:000002:dg_dA","payload":{"roleId":"translator","name":"Translator","privileges":["translate","fill_reference","send_to_reviewers","view_status"]}},
  {"id":"dg2","type":"v1.MemberAdded","orgId":"dg_org","streamId":"_org","actorId":"dg_lead","deviceId":"dg_dA","hlc":"000000000000102:000000:dg_dA","payload":{"profileId":"dg_lead","roleId":"org_admin","scope":{"level":"org"}}},
  {"id":"dg3","type":"v1.LanguageAdded","orgId":"dg_org","streamId":"_org","actorId":"dg_lead","deviceId":"dg_dA","hlc":"000000000000103:000000:dg_dA","payload":{"languageId":"dg_lang","name":"Dinka Test","code":"din","sourceCode":"eng"}},
  {"id":"dg4","type":"v1.MemberAdded","orgId":"dg_org","streamId":"_org","actorId":"dg_lead","deviceId":"dg_dA","hlc":"000000000000104:000000:dg_dA","payload":{"profileId":"dg_t1","roleId":"translator","scope":{"level":"language","languageId":"dg_lang"}}}
]'::jsonb) loop
    if not r.accepted then raise exception 'seed event % refused: %', r.id, r.reason; end if;
  end loop;
end $$;

-- 1. A translator's phone delivers what it kept.
select set_config('request.jwt.claim.sub', 'dg_t1', false);
do $$
declare
  v_now numeric := extract(epoch from now()) * 1000;
  v_n int;
begin
  v_n := public.diag_ingest(
    jsonb_build_object('installId', 'dg_dT', 'os', 'android', 'model', 'SM-A105F', 'updateId', 'u-123', 'email', 'x@y.z'),
    jsonb_build_array(
      jsonb_build_object('id', 'dgr1', 'kind', 'sync', 'at', v_now - 60000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 5000.4, 'pullNetMs', 4000, 'secret', 1), 't', jsonb_build_object('outcome', 'ok', 'note', 'free text')),
      jsonb_build_object('id', 'dgr2', 'kind', 'transfer', 'at', v_now - 50000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('count', 3, 'bytes', 300000, 'ms', 30000, 'verifyMs', 20000), 't', jsonb_build_object('dir', 'down')),
      jsonb_build_object('id', 'dgr3', 'kind', 'error', 'at', v_now - 40000,
        'stack', E'TypeError: cannot read "In the beginning"\n    at save (/Users/someone/app/recording.ts:10:5)',
        't', jsonb_build_object('name', 'TypeError', 'where', 'screen passage', 'errorId', 'E-DGTST1', 'fatal', 'no')),
      jsonb_build_object('id', 'dgr4', 'kind', 'load', 'at', v_now - 30000, 'orgId', 'someone_elses_org', 'streamId', 'p', 'n', jsonb_build_object('ms', 10)),
      jsonb_build_object('id', 'dgr5', 'kind', 'transcript', 'at', v_now, 't', jsonb_build_object('text', 'no')),
      jsonb_build_object('id', 'dgr6', 'kind', 'sync', 'at', 'yesterday')
    )
  );
  if v_n <> 4 then raise exception 'expected 4 records kept, got %', v_n; end if;
  -- A resend after a dropped link adds nothing.
  if public.diag_ingest('{"installId":"dg_dT"}', '[{"id":"dgr1","kind":"sync","at":1}]') <> 0 then
    raise exception 'resend should be idempotent';
  end if;
end $$;

do $$
declare r record;
begin
  select * into r from diag.records where id = 'dgr1';
  if r.n <> '{"ms": 5000, "pullNetMs": 4000}'::jsonb then raise exception 'numbers not cleaned: %', r.n; end if;
  if r.t <> '{"outcome": "ok"}'::jsonb then raise exception 'tags not cleaned: %', r.t; end if;
  if r.delivered_by <> 'dg_t1' or r.install_id <> 'dg_dT' or r.update_id <> 'u-123' then raise exception 'provenance wrong'; end if;
  select * into r from diag.records where id = 'dgr3';
  if r.stack <> 'at save (recording.ts:10:5)' then raise exception 'stack kept more than frames: %', r.stack; end if;
  select * into r from diag.records where id = 'dgr4';
  if r.org_id is not null or r.stream_id is not null then raise exception 'filed under an org the caller is not in'; end if;
  if (select context from diag.installs where install_id = 'dg_dT') ? 'email' then raise exception 'context kept an unknown key'; end if;
end $$;

-- 2. The door refuses the anonymous and the oversized.
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  perform public.diag_ingest('{"installId":"dg_dT"}', '[]');
  raise exception 'anonymous ingest should fail';
exception when insufficient_privilege then null;
end $$;
select set_config('request.jwt.claim.sub', 'dg_t1', false);
do $$ begin
  perform public.diag_ingest('{"installId":"dg_dT"}', (select jsonb_agg(jsonb_build_object('id', 'x' || g, 'kind', 'load', 'at', 1)) from generate_series(1, 201) g));
  raise exception 'a 201-record batch should fail';
exception when invalid_parameter_value then null;
end $$;

-- 2b. Made-up install ids do not lift the daily cap: it is per person too.
do $$ begin
  insert into diag.installs (install_id, profile_id, day_count) values ('dg_cap1', 'dg_t1', 5000), ('dg_cap2', 'dg_t1', 5000), ('dg_cap3', 'dg_t1', 5000), ('dg_cap4', 'dg_t1', 5000);
  if public.diag_ingest('{"installId":"dg_cap5"}', '[{"id":"dgcap","kind":"load","at":1}]') <> 0 then
    raise exception 'a person past 20000 records today should be refused';
  end if;
  delete from diag.installs where install_id like 'dg_cap%';
end $$;

-- 3. The report functions answer "a translator in this language".
do $$
declare v jsonb;
begin
  if not exists (select 1 from diag.find('Dinka Test') where kind = 'language' and org_id = 'dg_org' and language_id = 'dg_lang') then
    raise exception 'find by language name failed';
  end if;
  if not exists (select 1 from diag.find('Diagnostics Test') where kind = 'org' and org_id = 'dg_org') then
    raise exception 'find by org name failed';
  end if;
  v := diag.language_health('dg_org', 'dg_lang', 6);
  if v->'events' is null or v->'snapshots' <> '[]'::jsonb then raise exception 'language_health: %', v; end if;
  if not exists (select 1 from diag.members('dg_org', 'dg_lang') where profile_id = 'dg_t1' and 'dg_dT' = any (installs)) then
    raise exception 'members should link the translator to their install';
  end if;
  v := diag.summary('dg_org', 'dg_lang');
  if (v->'dg_dT'->'sync'->>'count')::int <> 1 or (v->'dg_dT'->'transfer'->'down'->>'verifyMs')::int <> 20000 then
    raise exception 'summary: %', v;
  end if;
  if jsonb_array_length(v->'dg_dT'->'errors') <> 1 then raise exception 'summary should carry the install''s errors'; end if;
  v := diag.error('E-DGTST1');
  if jsonb_array_length(v) <> 1 or jsonb_array_length(v->0->'before') <> 2 then raise exception 'error lookup: %', v; end if;
  if (select count(*) from diag.timeline('dg_dT')) <> 4 then raise exception 'timeline'; end if;
end $$;

-- 4. Who may read: not the API roles; diag_reader, but not the log itself.
set role authenticated;
do $$ begin
  perform * from diag.records;
  raise exception 'authenticated should not read diag';
exception when insufficient_privilege then null;
end $$;
reset role;
-- On Supabase `postgres` is not a superuser; it may take the role only as a member.
grant diag_reader to postgres;
set role diag_reader;
do $$ begin
  perform diag.summary('dg_org', 'dg_lang');
  perform * from diag.rpc_stats();
  perform * from diag.records;
  begin
    perform * from public.events limit 1;
    raise exception 'diag_reader should not read the event log';
  exception when insufficient_privilege then null;
  end;
  begin
    perform diag.prune();
    raise exception 'diag_reader should not delete';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 5. Retention: 90 days after arrival a record is gone.
do $$ begin
  update diag.records set received_at = now() - interval '91 days' where id = 'dgr1';
  perform diag.prune();
  if exists (select 1 from diag.records where id = 'dgr1') then raise exception 'prune kept an expired record'; end if;
  if not exists (select 1 from diag.records where id = 'dgr2') then raise exception 'prune removed a current record'; end if;
end $$;

-- 6. Server jobs (20261016010000_diag_jobs.sql): runs go in through
-- public.diag_job_ingest as the service role only, content-free.
select set_config('request.jwt.claim.sub', '', false);
set role service_role;
do $$
declare v_id bigint;
begin
  v_id := public.diag_job_ingest('push_delivery', now() - interval '2 seconds', 1500, 'partial',
    '{"claimed": 3, "sent": 2.6, "note": "free text", "bad key!": 1, "nested": {"a": 1}}'::jsonb,
    'canceling statement due to statement timeout', 'dg_org', null);
  perform set_config('dg.job_a', v_id::text, false);
  v_id := public.diag_job_ingest('projection', now() - interval '3 hours', 9000, 'ok', '{"projected": 1}', null, null, null);
  perform set_config('dg.job_c', v_id::text, false);
  v_id := public.diag_job_ingest('projection', now() - interval '1 minute', 4000, 'error',
    '{"projected": 0, "failed": 1}', 'DbError:57014', 'dg_org', 'dg_lang');
  perform set_config('dg.job_b', v_id::text, false);
  begin
    perform public.diag_job_ingest('make_coffee', now(), 1, 'ok');
    raise exception 'an unknown job should be refused';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.diag_job_ingest('projection', now(), 1, 'fine');
    raise exception 'an unknown outcome should be refused';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;

do $$
declare r record;
begin
  select * into r from diag.job_runs where id = current_setting('dg.job_a')::bigint;
  if r.n <> '{"claimed": 3, "sent": 3}'::jsonb then raise exception 'job numbers not cleaned: %', r.n; end if;
  if r.error_class is not null then raise exception 'a message was kept as an error class: %', r.error_class; end if;
  if r.org_id <> 'dg_org' or r.outcome <> 'partial' or r.ms <> 1500 then raise exception 'job run: %', to_jsonb(r); end if;
  select * into r from diag.job_runs where id = current_setting('dg.job_b')::bigint;
  if r.error_class <> 'DbError:57014' or r.stream_id <> 'dg_lang' then raise exception 'job run error: %', to_jsonb(r); end if;
end $$;

-- A run for one account names it (20261201190000_job_runs_name_the_account.sql):
-- diag.jobs leaves out an ignored account's runs, a malformed id is dropped,
-- and a deleted account's runs lose its id.
insert into ops.watch_ignored (profile_id, note)
values ('00000000-0000-4000-8000-00000000d1a6', 'diag smoke: an ignored account') on conflict do nothing;
set role service_role;
do $$
declare v_id bigint;
begin
  perform public.diag_job_ingest('verification_email', now() - interval '3 minutes', 10, 'ok', '{"sent": 1}');
  perform public.diag_job_ingest('verification_email', now() - interval '2 minutes', 10, 'error', '{"failed": 1}', 'E_RECIPIENT_SUPPRESSED',
    p_profile => '00000000-0000-4000-8000-00000000d1a6');
  perform public.diag_job_ingest('verification_email', now() - interval '1 minute', 10, 'error', '{"failed": 1}', 'E_RECIPIENT_SUPPRESSED',
    p_profile => '00000000-0000-4000-8000-00000000d1a6');
  v_id := public.diag_job_ingest('verification_email', now() - interval '30 seconds', 10, 'error', '{"failed": 1}', 'E_RECIPIENT_SUPPRESSED',
    p_profile => '00000000-0000-4000-8000-00000000d1a7');
  perform set_config('dg.job_person', v_id::text, false);
  v_id := public.diag_job_ingest('verification_email', now() - interval '20 seconds', 10, 'ok', '{"sent": 1}', p_profile => 'someone@example.com');
  perform set_config('dg.job_bad_profile', v_id::text, false);
end $$;
reset role;
do $$
declare r record;
begin
  -- The person's error after the last ok counts; the ignored account's two do not.
  select * into r from diag.jobs(interval '1 hour') j where j.job = 'verification_email';
  if r.streak <> 0 or r.failures <> 1 or r.runs <> 3 then raise exception 'ignored account counted in diag.jobs: %', to_jsonb(r); end if;
  select * into r from diag.job_runs where id = current_setting('dg.job_bad_profile')::bigint;
  if r.profile_id is not null then raise exception 'a malformed profile id was kept: %', r.profile_id; end if;
  insert into public.deleted_profile_ids (profile_id) values ('00000000-0000-4000-8000-00000000d1a7') on conflict do nothing;
  select * into r from diag.job_runs where id = current_setting('dg.job_person')::bigint;
  if r.profile_id is not null then raise exception 'a deleted account kept its id on a job run'; end if;
end $$;
delete from ops.watch_ignored where profile_id = '00000000-0000-4000-8000-00000000d1a6';

-- Refused email runs from before runs named their account take the ignored
-- account whose short-lived install was open then
-- (20261208160000_name_robot_email_runs.sql, LAN-354): the robot's refused
-- emails leave the failing streak. A run in the windows of two ignored
-- accounts, one after p_before, one near only a long-lived install (a browser
-- open for days), a good run and a scheduled job's run keep no account.
insert into ops.watch_ignored (profile_id, note) values
  ('00000000-0000-4000-8000-00000000d1a8', 'diag smoke: the robot''s account'),
  ('00000000-0000-4000-8000-00000000d1a9', 'diag smoke: another ignored account')
on conflict do nothing;
insert into diag.installs (install_id, profile_id, first_seen, last_seen) values
  ('dg_robot_x', '00000000-0000-4000-8000-00000000d1a8', now() - interval '50 minutes', now() - interval '40 minutes'),
  ('dg_robot_y', '00000000-0000-4000-8000-00000000d1a8', now() - interval '25 minutes', now() - interval '22 minutes'),
  ('dg_other_z', '00000000-0000-4000-8000-00000000d1a9', now() - interval '58 minutes', now() - interval '55 minutes'),
  ('dg_other_web', '00000000-0000-4000-8000-00000000d1a9', now() - interval '3 days', now() - interval '1 minute');
set role service_role;
do $$
declare v_id bigint;
begin
  v_id := public.diag_job_ingest('password_reset_email', now() - interval '120 minutes', 10, 'ok', '{"sent": 1}');
  perform set_config('dg.name_ok', v_id::text, false);
  v_id := public.diag_job_ingest('password_reset_email', now() - interval '100 minutes', 10, 'error', '{"failed": 1}', 'E_RECIPIENT_SUPPRESSED');
  perform set_config('dg.name_long', v_id::text, false);
  v_id := public.diag_job_ingest('password_reset_email', now() - interval '50 minutes', 10, 'error', '{"failed": 1}', 'E_RECIPIENT_SUPPRESSED');
  perform set_config('dg.name_two', v_id::text, false);
  v_id := public.diag_job_ingest('password_reset_email', now() - interval '40 minutes', 10, 'error', '{"failed": 1}', 'E_RECIPIENT_SUPPRESSED');
  perform set_config('dg.name_robot1', v_id::text, false);
  v_id := public.diag_job_ingest('password_reset_email', now() - interval '33 minutes', 10, 'error', '{"failed": 1}', 'E_RECIPIENT_SUPPRESSED');
  perform set_config('dg.name_robot2', v_id::text, false);
  v_id := public.diag_job_ingest('webhook_dispatch', now() - interval '40 minutes', 10, 'error', '{"failed": 1}', 'DbError:57014');
  perform set_config('dg.name_scheduled', v_id::text, false);
  v_id := public.diag_job_ingest('password_reset_email', now() - interval '15 minutes', 10, 'error', '{"failed": 1}', 'E_RECIPIENT_SUPPRESSED');
  perform set_config('dg.name_late', v_id::text, false);
end $$;
reset role;
do $$
declare
  v_named bigint;
  r record;
  v_robot text := '00000000-0000-4000-8000-00000000d1a8';
begin
  select * into r from diag.jobs(interval '3 hours') j where j.job = 'password_reset_email';
  if r.streak <> 5 then raise exception 'before naming, every refused run should count: %', to_jsonb(r); end if;
  v_named := diag.name_ignored_job_runs(now() - interval '20 minutes');
  if v_named <> 2 then raise exception 'expected the robot''s two runs named, got %', v_named; end if;
  if (select profile_id from diag.job_runs where id = current_setting('dg.name_robot1')::bigint) is distinct from v_robot
     or (select profile_id from diag.job_runs where id = current_setting('dg.name_robot2')::bigint) is distinct from v_robot then
    raise exception 'a run in the robot''s install window was not given its account';
  end if;
  if exists (
    select 1 from diag.job_runs
    where id in (current_setting('dg.name_ok')::bigint, current_setting('dg.name_long')::bigint,
                 current_setting('dg.name_two')::bigint, current_setting('dg.name_scheduled')::bigint,
                 current_setting('dg.name_late')::bigint)
      and profile_id is not null
  ) then
    raise exception 'a good run, a scheduled job, a long-lived install, two accounts or a later run was named';
  end if;
  -- The robot's two refused runs leave the streak; the other three still count.
  select * into r from diag.jobs(interval '3 hours') j where j.job = 'password_reset_email';
  if r.streak <> 3 then raise exception 'the robot''s runs still count in diag.jobs: %', to_jsonb(r); end if;
  -- Named once: a second call names nothing.
  if diag.name_ignored_job_runs(now() - interval '20 minutes') <> 0 then raise exception 'naming again changed runs'; end if;
end $$;
delete from diag.installs where install_id in ('dg_robot_x', 'dg_robot_y', 'dg_other_z', 'dg_other_web');
delete from ops.watch_ignored where profile_id in ('00000000-0000-4000-8000-00000000d1a8', '00000000-0000-4000-8000-00000000d1a9');

-- The API roles cannot write a run.
set role authenticated;
do $$ begin
  perform public.diag_job_ingest('projection', now(), 1, 'ok');
  raise exception 'authenticated should not write a job run';
exception when insufficient_privilege then null;
end $$;
reset role;
set role anon;
do $$ begin
  perform public.diag_job_ingest('projection', now(), 1, 'ok');
  raise exception 'anon should not write a job run';
exception when insufficient_privilege then null;
end $$;
reset role;

-- The projection pass marks when it projected; push delivery counts attempts.
insert into public.projection_marks (org_id, stream_id, seq, org_seq, listed, version)
values ('dg_org', 'dg_lang', 1, 1, false, 'dg') on conflict (org_id, stream_id) do update set seq = 1;
insert into public.notifications (id, profile_id, org_id, language_id, kind, title)
values ('dg_note1', 'dg_t1', 'dg_org', 'dg_lang', 'review', 'Your recording was reviewed: x');
set role service_role;
do $$ begin
  if public.record_notification_pushes('[{"id": "dg_note1", "error": "http_5xx"}, {"id": "dg_note1", "error": "not a code"}]') <> 1 then
    raise exception 'a failed push should be recorded once, and an unknown code ignored';
  end if;
end $$;
reset role;

-- diag_reader reads runs and reports, and cannot write a run.
set role diag_reader;
do $$
declare v jsonb; r record;
begin
  v := diag.language_health('dg_org', 'dg_lang', 6);
  if v->>'projectedAt' is null or (v->>'projectedSeq')::int <> 1 then raise exception 'language_health projection: %', v; end if;
  v := diag.inbox_health('dg_org');
  if (v->>'pending')::int <> 1 or v->'attempts' <> '{"1": 1}'::jsonb or v->'lastErrors' <> '{"http_5xx": 1}'::jsonb
     or (v->>'members')::int < 2 or v::text ~ 'dg_t1|reviewed' then
    raise exception 'inbox_health: %', v;
  end if;
  perform * from diag.v2_import_status();
  perform * from diag.job_history('projection');
  perform * from diag.job_runs;
  select * into r from diag.jobs() j where j.job = 'push_delivery';
  if r.runs < 1 or r.stale or (r.totals->>'claimed')::int < 3 then raise exception 'jobs push_delivery: %', to_jsonb(r); end if;
  select * into r from diag.jobs() j where j.job = 'projection';
  if r.last_outcome <> 'error' or r.last_error_class <> 'DbError:57014' or r.streak < 1 then
    raise exception 'jobs projection: %', to_jsonb(r);
  end if;
  -- Its last good run is three hours old against a five-minute schedule; a
  -- real pass in this database in the last hour would make it fresh.
  if not r.stale and r.last_ok_at < now() - interval '1 hour' then raise exception 'projection should be stale: %', to_jsonb(r); end if;
  begin
    perform diag.job_ingest('projection', now(), 1, 'ok');
    raise exception 'diag_reader should not write a job run';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.diag_job_ingest('projection', now(), 1, 'ok');
    raise exception 'diag_reader should not write a job run';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$ begin
  update public.notifications set push_lease_until = now() where id = 'dg_note1';
end $$;
set role service_role;
do $$ begin
  perform public.record_notification_pushes('[{"id": "dg_note1", "error": null}]');
end $$;
reset role;
do $$
declare r record;
begin
  select * into r from public.notifications where id = 'dg_note1';
  if r.pushed_at is null or r.push_lease_until is not null or r.push_attempts <> 2 or r.push_last_error is not null then
    raise exception 'a push that went out: %', to_jsonb(r);
  end if;
  -- Job runs go after 90 days, as records do.
  update diag.job_runs set received_at = now() - interval '91 days' where id = current_setting('dg.job_a')::bigint;
  perform diag.prune();
  if exists (select 1 from diag.job_runs where id = current_setting('dg.job_a')::bigint) then raise exception 'prune kept an expired job run'; end if;
  if not exists (select 1 from diag.job_runs where id = current_setting('dg.job_b')::bigint) then raise exception 'prune removed a current job run'; end if;
  delete from diag.job_runs where id in (current_setting('dg.job_b')::bigint, current_setting('dg.job_c')::bigint);
  delete from public.notifications where id = 'dg_note1';
  delete from public.projection_marks where org_id = 'dg_org';
end $$;

-- 7. The second pass (20261016000000_diag_gaps.sql): the new kinds go in
-- through the same allowlist, and the reports read them, the organization
-- stream, and a member's phone that never opened the language.
select set_config('request.jwt.claim.sub', 'dg_t1', false);
do $$
declare
  v_now numeric := extract(epoch from now()) * 1000;
  v jsonb;
begin
  perform public.diag_ingest(
    jsonb_build_object('installId', 'dg_dT2', 'os', 'ios'),
    jsonb_build_array(
      jsonb_build_object('id', 'dgs1', 'kind', 'sync', 'at', v_now - 9000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 900, 'rejNotMember', 2), 't', jsonb_build_object('outcome', 'error', 'code', '57014', 'phase', 'pull')),
      jsonb_build_object('id', 'dgs2', 'kind', 'sync', 'at', v_now - 8000, 'orgId', 'dg_org', 'streamId', '_org',
        'n', jsonb_build_object('ms', 300), 't', jsonb_build_object('outcome', 'unrenewed')),
      jsonb_build_object('id', 'dgs3', 'kind', 'transfer', 'at', v_now - 7000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('count', 2, 'failTooLarge', 2, 'maxMs', 50), 't', jsonb_build_object('dir', 'up', 'src', 'guide')),
      jsonb_build_object('id', 'dgs4', 'kind', 'audio', 'at', v_now - 6000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('takes', 3, 'micRefused', 1, 'typed', 5)),
      jsonb_build_object('id', 'dgs5', 'kind', 'audio', 'at', v_now - 5500, 'n', jsonb_build_object('takes', 1)),
      jsonb_build_object('id', 'dgs6', 'kind', 'expected', 'at', v_now - 5000,
        'n', jsonb_build_object('count', 12), 't', jsonb_build_object('where', 'held invite', 'name', 'Error', 'code', 'someone@example.org')),
      jsonb_build_object('id', 'dgs7', 'kind', 'auth', 'at', v_now - 4000,
        'n', jsonb_build_object('pending', 4), 't', jsonb_build_object('op', 'ended', 'outcome', 'refused', 'code', 'session_not_found')),
      jsonb_build_object('id', 'dgs8', 'kind', 'auth', 'at', v_now - 3500, 't', jsonb_build_object('op', 'sign_in', 'outcome', 'wrong guess')),
      jsonb_build_object('id', 'dgs9', 'kind', 'load', 'at', v_now - 3000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 40, 'readMs', 10, 'foldMs', 30), 't', jsonb_build_object('reason', 'open', 'checkpoint', 'old_reducer')),
      jsonb_build_object('id', 'dgs10', 'kind', 'device', 'at', v_now - 2000,
        'n', jsonb_build_object('lostFiles', 1, 'diagDropped', 7, 'oldestUnsentMin', 90))
    ));
  -- Codes are tokens: an address is not one. Outcomes come from a fixed set.
  if (select t from diag.records where id = 'dgs6') ? 'code' then raise exception 'an address passed as a code'; end if;
  if (select t from diag.records where id = 'dgs8') ? 'outcome' then raise exception 'an unknown auth outcome was kept'; end if;
  if (select n from diag.records where id = 'dgs4') ? 'typed' then raise exception 'an unknown audio field was kept'; end if;
end $$;
select set_config('request.jwt.claim.sub', '', false);
do $$
declare v jsonb;
begin
  v := diag.summary('dg_org', 'dg_lang', interval '1 day', 'dg_dT2');
  v := v->'dg_dT2';
  if v is null then raise exception 'summary should hold the new install'; end if;
  if (v->'sync'->'errorCodes'->>'pull:57014')::int <> 1 or (v->'sync'->'rejectedBy'->>'notMember')::int <> 2 then raise exception 'sync codes: %', v->'sync'; end if;
  if (v->'orgSync'->'outcomes'->>'unrenewed')::int <> 1 then raise exception 'org stream: %', v->'orgSync'; end if;
  if (v->'otherTransfer'->'guide:up'->>'failTooLarge')::int <> 2 then raise exception 'other transfers: %', v->'otherTransfer'; end if;
  -- The language's audio and the audio no language claimed.
  if (v->'audio'->>'takes')::int <> 4 or (v->'audio'->>'micRefused')::int <> 1 then raise exception 'audio: %', v->'audio'; end if;
  if (v->'load'->>'staleCheckpoints')::int <> 1 or (v->'load'->>'readMs')::int <> 10 then raise exception 'load: %', v->'load'; end if;
  -- Sync timings come from syncs that reached the server (2026-12-04): the one here failed, so it has none.
  if (v->'sync'->>'okCount')::int <> 0 or v->'sync'->>'p95Ms' is not null or (v->'sync'->>'phoneBound')::int <> 0 then raise exception 'sync timings: %', v->'sync'; end if;
  if (v->>'diagDropped')::int <> 7 or (v->'device'->>'lostFiles')::int <> 1 then raise exception 'device: %', v; end if;
  if jsonb_array_length(v->'auth') <> 2 or (v->'expected'->0->>'count')::int <> 12 then raise exception 'auth and expected: %', v; end if;
end $$;
-- A member's phone that only synced the organization is still in the language's report.
select set_config('request.jwt.claim.sub', 'dg_t1', false);
select public.diag_ingest(jsonb_build_object('installId', 'dg_dT3'), jsonb_build_array(
  jsonb_build_object('id', 'dgs11', 'kind', 'sync', 'at', extract(epoch from now()) * 1000 - 1000, 'orgId', 'dg_org', 'streamId', '_org',
    'n', jsonb_build_object('ms', 100), 't', jsonb_build_object('outcome', 'ok'))));
select set_config('request.jwt.claim.sub', '', false);
set role diag_reader;
do $$
declare v jsonb;
begin
  v := diag.summary('dg_org', 'dg_lang', interval '1 day');
  if v->'dg_dT3' is null or jsonb_typeof(v->'dg_dT3'->'orgSync') <> 'object' or jsonb_typeof(v->'dg_dT3'->'sync') <> 'null' then
    raise exception 'a member''s phone that never opened the language: %', v->'dg_dT3';
  end if;
  v := diag.org_summary('dg_org', interval '1 day');
  if v->'installs'->'dg_dT2' is null or v->'installs'->'dg_dT2'->>'roles' is null then raise exception 'org_summary: %', v; end if;
  if not exists (select 1 from jsonb_array_elements(v->'silent') x where x->>'profileId' = 'dg_lead') then
    raise exception 'org_summary should name members never heard from: %', v->'silent';
  end if;
  if jsonb_typeof(v->'quiet') is distinct from 'array' then raise exception 'org_summary should list members quiet in the window: %', v; end if;
  -- Our own accounts, by id only, for the report to mark ("Who hit it").
  perform * from diag.our_accounts();
  v := diag.person('dg_t1', interval '1 day');
  if jsonb_typeof(v->'dg_dT2'->'auth') is distinct from 'array' or jsonb_typeof(v->'dg_dT2'->'orgs') is distinct from 'array' then raise exception 'person: %', v; end if;
end $$;
reset role;
delete from diag.records where install_id in ('dg_dT2', 'dg_dT3');
delete from diag.installs where install_id in ('dg_dT2', 'dg_dT3');

-- 8. Share nearby (20261112020000_diag_nearby.sql): rooms, sessions, Find's
-- codes and why the screen could not run go in through the allowlist, which
-- keeps the module's codes and nothing that names a teammate, and the reports
-- read them for the language and for the organization.
select set_config('request.jwt.claim.sub', 'dg_t1', false);
do $$
declare
  v_now numeric := extract(epoch from now()) * 1000;
begin
  perform public.diag_ingest(
    jsonb_build_object('installId', 'dg_dN', 'os', 'android'),
    jsonb_build_array(
      jsonb_build_object('id', 'dgn1', 'kind', 'nearby', 'at', v_now - 9000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 300000, 'heard', 0, 'echoed', 0, 'maxUnmatched', 2, 'strangers', 3, 'sessions', 0, 'tag', 77),
        't', jsonb_build_object('event', 'room', 'stop', 'idle', 'adv', 'no', 'direct', 'yes', 'hotspot', 'yes', 'peer', 'sam', 'salt', 'AAEC')),
      jsonb_build_object('id', 'dgn2', 'kind', 'nearby', 'at', v_now - 8000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 600000, 'heard', 2, 'echoed', 2, 'pipeFails', 1, 'sessions', 2, 'done', 1, 'maxUnmatched', 1),
        't', jsonb_build_object('event', 'room', 'stop', 'asked', 'code', 'PIPE_TIMEOUT')),
      jsonb_build_object('id', 'dgn3', 'kind', 'nearby', 'at', v_now - 7000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 40000, 'fallbacks', 2, 'events', 30, 'files', 4, 'fileFails', 1,
          'docsKept', 2, 'docsRefused', 1, 'docsMissing', 0, 'docsCapped', 0, 'libHeld', 5, 'libTheirs', 3, 'libGot', 3, 'libServed', 1),
        't', jsonb_build_object('event', 'session', 'role', 'i', 'end', 'done', 'link', 'hotspot')),
      jsonb_build_object('id', 'dgn4', 'kind', 'nearby', 'at', v_now - 6000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 5000),
        't', jsonb_build_object('event', 'session', 'role', 'r', 'end', 'heard', 'bye', 'busy', 'code', 'LINK_DROPPED', 'link', 'memory')),
      jsonb_build_object('id', 'dgn5', 'kind', 'nearby', 'at', v_now - 5000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        't', jsonb_build_object('event', 'find', 'code', 'BLUETOOTH_OFF')),
      jsonb_build_object('id', 'dgn6', 'kind', 'nearby', 'at', v_now - 4000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        't', jsonb_build_object('event', 'find', 'code', 'Sam''s phone')),
      jsonb_build_object('id', 'dgn7', 'kind', 'nearby', 'at', v_now - 3000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        't', jsonb_build_object('event', 'blocked', 'why', 'permission-blocked')),
      -- Sharing while LangQuest is open (20261124090000_diag_nearby_quiet.sql): a run that sums its
      -- finished sessions, a refusal with its reason, and a delivery to the server.
      jsonb_build_object('id', 'dgn8', 'kind', 'nearby', 'at', v_now - 2500, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('openMin', 40, 'scanMin', 3, 'pauseMin', 9, 'syncMin', 1, 'heard', 1, 'sessions', 2, 'done', 2, 'events', 5, 'viaDirect', 1, 'maxMeetMs', 45000,
          'docsKept', 1, 'docsCapped', 1, 'libGot', 2, 'libServed', 4,
          -- What the run cost the battery (20261130120000_diag_nearby_battery.sql).
          'batteryStart', 81, 'batteryEnd', 79, 'batteryUsed', 2, 'batterySec', 2400),
        't', jsonb_build_object('event', 'room', 'mode', 'open', 'stop', 'rest', 'plugged', 'no')),
      jsonb_build_object('id', 'dgn9', 'kind', 'nearby', 'at', v_now - 2000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 900),
        't', jsonb_build_object('event', 'session', 'mode', 'open', 'role', 'r', 'end', 'said', 'bye', 'identity', 'refusal', 'window')),
      jsonb_build_object('id', 'dgn10', 'kind', 'nearby', 'at', v_now - 1500, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 800, 'sent', 10, 'events', 9, 'refused', 1, 'farAhead', 1, 'done', 2),
        't', jsonb_build_object('event', 'deliver'))
    ));
  -- Only what the allowlist names: no tag, peer or salt, no code it does not list, no link it does not know.
  if (select n from diag.records where id = 'dgn1') ? 'tag' or (select t from diag.records where id = 'dgn1') ?| array['peer', 'salt'] then
    raise exception 'a nearby record kept what names a teammate: %', (select to_jsonb(r) from diag.records r where id = 'dgn1');
  end if;
  if (select t from diag.records where id = 'dgn6') ? 'code' then raise exception 'a code the module does not list was kept'; end if;
  if (select t from diag.records where id = 'dgn4') ? 'link' then raise exception 'the fleet''s memory link was kept as a link'; end if;
  if (select t->>'code' from diag.records where id = 'dgn4') <> 'LINK_DROPPED' then raise exception 'a listed code was dropped'; end if;
  if (select t->>'refusal' from diag.records where id = 'dgn9') is distinct from 'window' or (select n->>'pauseMin' from diag.records where id = 'dgn8') is distinct from '9' then
    raise exception 'the quiet mode''s fields were dropped: %', (select jsonb_agg(to_jsonb(r)) from diag.records r where id in ('dgn8', 'dgn9'));
  end if;
  -- The battery at a run's start and end, what it used and for how long, and whether it was on power (2026-11-30): kept.
  if (select n->>'batteryUsed' from diag.records where id = 'dgn8') is distinct from '2' or (select n->>'batterySec' from diag.records where id = 'dgn8') is distinct from '2400'
     or (select t->>'plugged' from diag.records where id = 'dgn8') is distinct from 'no' then
    raise exception 'the battery fields were dropped: %', (select to_jsonb(r) from diag.records r where id = 'dgn8');
  end if;
  -- Library documents and files between teammates (20261124213000_diag_nearby_library.sql): counts, kept.
  if (select n from diag.records where id = 'dgn3') <> '{"ms": 40000, "files": 4, "events": 30, "fallbacks": 2, "fileFails": 1, "docsKept": 2, "docsRefused": 1, "docsMissing": 0, "docsCapped": 0, "libHeld": 5, "libTheirs": 3, "libGot": 3, "libServed": 1}'::jsonb
     or (select n->>'libServed' from diag.records where id = 'dgn8') is distinct from '4' then
    raise exception 'the library fields were dropped: %', (select jsonb_agg(to_jsonb(r)) from diag.records r where id in ('dgn3', 'dgn8'));
  end if;
end $$;
select set_config('request.jwt.claim.sub', '', false);
set role diag_reader;
do $$
declare v jsonb;
begin
  v := diag.summary('dg_org', 'dg_lang', interval '1 day', 'dg_dN')->'dg_dN'->'nearby';
  if v is null then raise exception 'summary should hold the install''s nearby records'; end if;
  if jsonb_array_length(v->'rooms') <> 3 or v->'rooms'->0->>'mode' <> 'open' or v->'rooms'->1->>'stop' <> 'asked' or v->'rooms'->2->>'adv' <> 'no' then raise exception 'nearby rooms: %', v->'rooms'; end if;
  if (v->'roomTotals'->>'strangers')::int <> 3 or (v->'roomTotals'->>'maxUnmatched')::int <> 2 or (v->'roomTotals'->>'heard')::int <> 2 then
    raise exception 'nearby room totals: %', v->'roomTotals';
  end if;
  -- Rooms on Share nearby and while open are totalled apart.
  if (v->'openTotals'->>'count')::int <> 1 or (v->'openTotals'->>'met')::int <> 1 or (v->'openTotals'->>'pauseMin')::int <> 9 or (v->'openTotals'->>'events')::int <> 5
     or (v->'openTotals'->>'batteryUsed')::int <> 2 or (v->'openTotals'->>'batterySec')::int <> 2400 then
    raise exception 'nearby open totals: %', v->'openTotals';
  end if;
  if (v->'sessionTotals'->>'count')::int <> 3 or (v->'sessionTotals'->>'events')::int <> 30 then raise exception 'nearby session totals: %', v->'sessionTotals'; end if;
  -- Library documents and files are totalled as the rest, on Share nearby and while open apart.
  if (v->'sessionTotals'->>'docsKept')::int <> 2 or (v->'sessionTotals'->>'libGot')::int <> 3 or (v->'openTotals'->>'libServed')::int <> 4 or (v->'openTotals'->>'docsCapped')::int <> 1 then
    raise exception 'nearby library totals: %', v;
  end if;
  if v->'ends' <> '{"done": 1, "heard:busy": 1, "said:identity": 1}'::jsonb or v->'links' <> '{"hotspot": 1}'::jsonb then raise exception 'nearby ends and links: %', v; end if;
  if v->'refusals' <> '{"open:window": 1}'::jsonb then raise exception 'nearby refusals: %', v->'refusals'; end if;
  if (v->'deliver'->>'count')::int <> 1 or (v->'deliver'->>'refused')::int <> 1 then raise exception 'nearby deliver: %', v->'deliver'; end if;
  if v->'codes' <> '{"room:PIPE_TIMEOUT": 1, "session:LINK_DROPPED": 1, "find:BLUETOOTH_OFF": 1}'::jsonb then raise exception 'nearby codes: %', v->'codes'; end if;
  if v->'blocked' <> '{"permission-blocked": 1}'::jsonb then raise exception 'nearby blocked: %', v->'blocked'; end if;
  -- The organization report, with no language, shows them too.
  v := diag.org_summary('dg_org', interval '1 day');
  if (v->'installs'->'dg_dN'->'nearby'->'sessionTotals'->>'count')::int <> 3 then raise exception 'org_summary nearby: %', v->'installs'->'dg_dN'; end if;
  -- The team view: the language's phones together, by the way each room ran.
  v := diag.nearby_summary('dg_org', interval '1 day')->'dg_lang';
  if (v->>'installs')::int <> 1 or (v->'rooms'->'open'->>'met')::int <> 1 or (v->'rooms'->'screen'->>'count')::int <> 2
     or v->'rooms'->'open'->'stops' <> '{"rest": 1}'::jsonb or (v->'sessions'->>'open:said:identity:window')::int <> 1 or (v->'deliver'->>'events')::int <> 9
     or (v->'rooms'->'open'->>'libGot')::int <> 2 then
    raise exception 'nearby_summary: %', v;
  end if;
  -- The ops dashboard's Nearby sync part (20261124110000_ops_nearby.sql): every organization together, this one's row by name.
  v := diag.ops_nearby();
  if (select count(*) from jsonb_array_elements(v->'orgs') o where o->>'orgId' = 'dg_org' and (o->>'runs')::int = 1 and (o->>'rooms')::int = 2 and (o->>'met')::int = 2 and (o->>'installs')::int = 1) <> 1
     or (v->'refusals'->>'window')::int < 1 or (v->'deliver'->>'refused')::int < 1 or (v->'open'->>'pauseMin')::int < 9
     -- What runs on battery used of it, summed (20261130120000_diag_nearby_battery.sql).
     or (v->'open'->>'batteryUsed')::int < 2 or (v->'open'->>'batterySec')::int < 2400 or (v->'open'->>'onBattery')::int < 1 or v->'screen' ? 'batteryUsed' is not true then
    raise exception 'ops_nearby: %', v;
  end if;
  if v::text ~ '(dg_dN|dg_t1)' then raise exception 'ops_nearby named an install or a person: %', v; end if;
end $$;
reset role;
delete from diag.records where install_id = 'dg_dN';
delete from diag.installs where install_id = 'dg_dN';

-- A join on Let someone in (20261124233000_diag_nearby_join.sql): both phones' session records
-- say `mode` `join`, the grant, the steps after the copy or why they did not run, and what of the copy moved; a word for
-- why a teammate gave no more is kept only from its list.
select set_config('request.jwt.claim.sub', 'dg_t1', false);
do $$
declare
  v_now numeric := extract(epoch from now()) * 1000;
begin
  perform public.diag_ingest(
    jsonb_build_object('installId', 'dg_dJ', 'os', 'android'),
    jsonb_build_array(
      jsonb_build_object('id', 'dgj1', 'kind', 'nearby', 'at', v_now - 1000, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 60000, 'granted', 1, 'exchanged', 0, 'copyWhole', 0, 'copyFilled', 7, 'copyDocsKept', 3, 'copyDocsMissing', 2, 'copyDocsRefused', 1),
        't', jsonb_build_object('event', 'session', 'mode', 'join', 'role', 'i', 'end', 'dropped', 'copyNo', 'not-filled')),
      jsonb_build_object('id', 'dgj2', 'kind', 'nearby', 'at', v_now - 900, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 90000, 'granted', 1, 'exchanged', 1, 'copyParts', 40, 'copyNos', 1),
        't', jsonb_build_object('event', 'session', 'mode', 'join', 'role', 'r', 'end', 'done', 'copyNo', 'Sam''s copy')),
      jsonb_build_object('id', 'dgj3', 'kind', 'nearby', 'at', v_now - 800, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 30000, 'granted', 1, 'exchanged', 0, 'exchangeNoPieces', 1, 'copyWhole', 1),
        't', jsonb_build_object('event', 'session', 'mode', 'join', 'role', 'i', 'end', 'done')),
      -- The review of the fixes, 2026-11-24: a teammate that moved, a copy cut during its documents, documents a build cannot read.
      jsonb_build_object('id', 'dgj4', 'kind', 'nearby', 'at', v_now - 700, 'orgId', 'dg_org', 'streamId', 'dg_lang',
        'n', jsonb_build_object('ms', 20000, 'copyWhole', 1, 'copyFilled', 4, 'copyDocsCut', 1, 'copyDocsUnreadable', 2, 'docsUnreadable', 1),
        't', jsonb_build_object('event', 'session', 'mode', 'open', 'role', 'i', 'end', 'dropped', 'copyNo', 'moved'))
    ));
  if (select t from diag.records where id = 'dgj1') <> '{"end": "dropped", "mode": "join", "role": "i", "event": "session", "copyNo": "not-filled"}'::jsonb
     or (select n from diag.records where id = 'dgj1') <> '{"ms": 60000, "granted": 1, "exchanged": 0, "copyWhole": 0, "copyFilled": 7, "copyDocsKept": 3, "copyDocsMissing": 2, "copyDocsRefused": 1}'::jsonb
     or (select n->>'copyParts' from diag.records where id = 'dgj2') is distinct from '40' or (select t from diag.records where id = 'dgj2') ? 'copyNo'
     or (select n->>'exchangeNoPieces' from diag.records where id = 'dgj3') is distinct from '1'
     or (select t->>'copyNo' from diag.records where id = 'dgj4') is distinct from 'moved'
     or (select n from diag.records where id = 'dgj4') <> '{"ms": 20000, "copyWhole": 1, "copyFilled": 4, "copyDocsCut": 1, "copyDocsUnreadable": 2, "docsUnreadable": 1}'::jsonb then
    raise exception 'a join''s fields were dropped, or a word off the list kept: %', (select jsonb_agg(to_jsonb(r)) from diag.records r where id in ('dgj1', 'dgj2', 'dgj3', 'dgj4'));
  end if;
end $$;
select set_config('request.jwt.claim.sub', '', false);
delete from diag.records where install_id = 'dg_dJ';
delete from diag.installs where install_id = 'dg_dJ';

-- A person from v2 on Welcome back: where each of their projects stands (LAN-250).
insert into v2_import.orgs (org_id, name) values ('dg_v2org', 'To be named');
insert into v2_import.arrivals (profile_id, projects)
  values ('dg_v2p', '[{"id":"dg_v2a","name":"Never placed"},{"id":"dg_v2b","name":"Left behind"},{"id":"dg_v2c","name":"Placed"}]');
insert into v2_import.placements (project_id, org_id) values ('dg_v2b', null), ('dg_v2c', 'dg_v2org');
set role diag_reader;
do $$
declare v jsonb;
begin
  select jsonb_object_agg(x.project_id, x.state) into v from diag.v2_person('dg_v2p') x;
  if v is distinct from '{"dg_v2a": "not_on_board", "dg_v2b": "not_coming_over", "dg_v2c": "unconfirmed"}'::jsonb then
    raise exception 'v2_person: %', v;
  end if;
  if exists (select 1 from diag.v2_person('dg_nobody')) then raise exception 'v2_person of someone not from v2'; end if;
end $$;
reset role;
delete from v2_import.placements where project_id in ('dg_v2b', 'dg_v2c');
delete from v2_import.arrivals where profile_id = 'dg_v2p';
delete from v2_import.orgs where org_id = 'dg_v2org';

select set_config('request.jwt.claim.sub', '', false);
\echo 'diag-smoke ok'
