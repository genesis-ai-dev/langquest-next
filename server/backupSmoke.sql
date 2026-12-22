-- Backups (docs/backups.md, migration 20261218100000_backups.sql): staff turn
-- `backup` on by name and an unknown name still fails the check; who may
-- upload a backup (a live member, not suspended, of an organization it names
-- where backups are on); backup_append_events appends only as the author's
-- own push, refuses a suspended author and someone else's event;
-- backup_file_events names the accepted events a recording belongs to;
-- backup_add_part keeps each part once, in order, while the upload takes any;
-- and all of them are the service role's alone, as is the uploads table.
-- Repeatable against a populated database; every write rolls back.
\set ON_ERROR_STOP on
begin;
update public.server_config set min_client_version = 0;
insert into auth.users (id, email, aud, role, raw_app_meta_data) values
  ('5f000000-0000-0000-0000-00000000000a', 'bk-owner@example.org', 'authenticated', 'authenticated', '{}'),
  ('5f000000-0000-0000-0000-00000000000b', 'bk-translator@example.org', 'authenticated', 'authenticated', '{}'),
  ('5f000000-0000-0000-0000-00000000000c', 'bk-removed@example.org', 'authenticated', 'authenticated', '{}'),
  ('5f000000-0000-0000-0000-00000000000d', 'bk-suspended@example.org', 'authenticated', 'authenticated', '{}'),
  ('5f000000-0000-0000-0000-00000000000e', 'bk-outsider@example.org', 'authenticated', 'authenticated', '{}');

create function pg_temp.as_caller(p_profile text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', '', true),
         set_config('request.jwt.claims', case when p_profile is null then '' else json_build_object('sub', p_profile)::text end, true);
$$;
create function pg_temp.u(p text) returns text language sql immutable as $$ select '5f000000-0000-0000-0000-0000000000' || p $$;
create function pg_temp.ev(p_id text, p_stream text, p_actor text, p_type text, p_payload jsonb, p_org text default 'bk-org') returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'type', p_type, 'orgId', p_org, 'streamId', p_stream, 'actorId', p_actor, 'deviceId', 'dB',
    'hlc', lpad(((extract(epoch from clock_timestamp()) * 1000)::bigint - 1000)::text, 15, '0') || ':000000:dB', 'payload', p_payload);
$$;
create function pg_temp.note(p_id text, p_actor text) returns jsonb language sql as $$
  select pg_temp.ev(p_id, 'bk-L', p_actor, 'v1.NoteAdded', jsonb_build_object('noteId', p_id || '-n', 'unitId', 'u1', 'anchor', '{"kind":"passage"}'::jsonb, 'text', 'x'));
$$;
create function pg_temp.seed(p_events jsonb) returns void language plpgsql as $$
declare r record;
begin
  perform pg_temp.as_caller(null);
  for r in select * from public.append_events(p_events) loop
    if not r.accepted then raise exception 'setup event % refused: %', r.id, r.reason; end if;
  end loop;
end $$;
-- The job's call, as the service role: each event's answer.
create function pg_temp.backup(p_author text, p_events jsonb) returns table (id text, accepted boolean, server_seq bigint, reason text) language plpgsql as $$
begin
  perform pg_temp.as_caller(null);
  return query select * from public.backup_append_events(p_author, p_events, 0);
end $$;

-- An owner, a translator in bk-L, a translator since removed, a suspended
-- translator, and an outsider; a second organization the translator is not in.
select pg_temp.seed(jsonb_build_array(
  pg_temp.ev('bk-1', '_org', pg_temp.u('0a'), 'v1.OrgCreated', '{"name":"Backup Smoke"}'),
  pg_temp.ev('bk-2', '_org', pg_temp.u('0a'), 'v1.RoleDefined', '{"roleId":"admin","name":"Admin","privileges":["manage_structure","invite_members","manage_roles","override_checkpoints","translate","review","view_status"]}'),
  pg_temp.ev('bk-3', '_org', pg_temp.u('0a'), 'v1.RoleDefined', '{"roleId":"translator","name":"Translator","privileges":["translate","fill_reference","send_to_reviewers","review","view_status"]}'),
  pg_temp.ev('bk-4', '_org', pg_temp.u('0a'), 'v1.MemberAdded', jsonb_build_object('profileId', pg_temp.u('0a'), 'roleId', 'admin', 'scope', '{"level":"org"}'::jsonb)),
  pg_temp.ev('bk-5', '_org', pg_temp.u('0a'), 'v1.LanguageAdded', '{"languageId":"bk-L","name":"Backupish","code":"bku","sourceCode":"eng"}'),
  pg_temp.ev('bk-6', '_org', pg_temp.u('0a'), 'v1.MemberAdded', jsonb_build_object('profileId', pg_temp.u('0b'), 'roleId', 'translator', 'scope', '{"level":"language","languageId":"bk-L"}'::jsonb)),
  pg_temp.ev('bk-7', '_org', pg_temp.u('0a'), 'v1.MemberAdded', jsonb_build_object('profileId', pg_temp.u('0c'), 'roleId', 'translator', 'scope', '{"level":"language","languageId":"bk-L"}'::jsonb)),
  pg_temp.ev('bk-8', '_org', pg_temp.u('0a'), 'v1.MemberRemoved', jsonb_build_object('profileId', pg_temp.u('0c'), 'scope', '{"level":"language","languageId":"bk-L"}'::jsonb)),
  pg_temp.ev('bk-9', '_org', pg_temp.u('0a'), 'v1.MemberAdded', jsonb_build_object('profileId', pg_temp.u('0d'), 'roleId', 'translator', 'scope', '{"level":"language","languageId":"bk-L"}'::jsonb)),
  pg_temp.ev('bk-10', '_org', pg_temp.u('0e'), 'v1.OrgCreated', '{"name":"Elsewhere"}', 'bk-org2'),
  pg_temp.ev('bk-11', '_org', pg_temp.u('0e'), 'v1.RoleDefined', '{"roleId":"admin","name":"Admin","privileges":["manage_structure","invite_members","manage_roles","override_checkpoints","translate","review","view_status"]}', 'bk-org2'),
  pg_temp.ev('bk-12', '_org', pg_temp.u('0e'), 'v1.MemberAdded', jsonb_build_object('profileId', pg_temp.u('0e'), 'roleId', 'admin', 'scope', '{"level":"org"}'::jsonb), 'bk-org2')
));
update auth.users set banned_until = now() + interval '1 day' where id = pg_temp.u('0d')::uuid;

-- 1. The feature is staff's by name; a name the table does not know still fails.
do $$ begin
  perform pg_temp.as_caller(null);
  if public.backup_may_upload(pg_temp.u('0b'), array['bk-org']) then raise exception 'backups were on before staff turned them on'; end if;
  if public.org_feature_grant('bk-org', 'backup', 'Smoke') <> 'granted' then raise exception 'backup was not granted'; end if;
  begin
    perform public.org_feature_grant('bk-org', 'backups', 'Smoke');
    raise exception 'an unknown feature was granted';
  exception when check_violation then null; end;
  if not exists (select 1 from public.org_feature_list() where org_id = 'bk-org' and feature = 'backup' and revoked_at is null) then
    raise exception 'org_feature_list does not show backup';
  end if;
end $$;

-- 2. Who may upload: a live member, not suspended, of an organization the file names where backups are on.
do $$ begin
  if not public.backup_may_upload(pg_temp.u('0b'), array['bk-org']) then raise exception 'the translator may not upload'; end if;
  if not public.backup_may_upload(pg_temp.u('0b'), array['bk-org2', 'bk-org']) then raise exception 'one organization of several is enough'; end if;
  if public.backup_may_upload(pg_temp.u('0b'), array['bk-org2']) then raise exception 'an organization the translator is not in'; end if;
  if public.backup_may_upload(pg_temp.u('0c'), array['bk-org']) then raise exception 'a removed member uploaded'; end if;
  if public.backup_may_upload(pg_temp.u('0d'), array['bk-org']) then raise exception 'a suspended member uploaded'; end if;
  if public.backup_may_upload(pg_temp.u('0e'), array['bk-org2']) then raise exception 'backups are off in bk-org2'; end if;
  if public.backup_may_upload(pg_temp.u('0b'), array[]::text[]) or public.backup_may_upload(pg_temp.u('0b'), null) then raise exception 'a file that names no organization'; end if;
  perform public.org_feature_revoke('bk-org', 'backup', 'Smoke');
  if public.backup_may_upload(pg_temp.u('0b'), array['bk-org']) then raise exception 'backups turned off still upload'; end if;
  perform public.org_feature_grant('bk-org', 'backup', 'Smoke');
end $$;

-- 3. Unsigned events go in only as their author's push.
do $$ declare r record; begin
  -- The guard first: a caller who is anyone is refused.
  perform pg_temp.as_caller(pg_temp.u('0b'));
  begin
    perform * from public.backup_append_events(pg_temp.u('0b'), jsonb_build_array(pg_temp.note('bk-g1', pg_temp.u('0b'))), 0);
    raise exception 'backup_append_events ran for a caller';
  exception when insufficient_privilege then null; end;
  perform pg_temp.as_caller(null);

  select * into r from pg_temp.backup(pg_temp.u('0b'), jsonb_build_array(pg_temp.note('bk-n1', pg_temp.u('0b'))));
  if r.accepted is not true or r.reason is not null or r.server_seq is null then raise exception 'the author''s own note was not taken: %', r; end if;
  if (select actor_id from public.events where id = 'bk-n1') <> pg_temp.u('0b') then raise exception 'appended as someone else'; end if;
  -- Twice: already here, as a push answers.
  select * into r from pg_temp.backup(pg_temp.u('0b'), jsonb_build_array(pg_temp.note('bk-n1', pg_temp.u('0b'))));
  if r.accepted is not true then raise exception 'the same note again: %', r; end if;
  -- Someone else's event under the author's name: refused as a push refuses it.
  select * into r from pg_temp.backup(pg_temp.u('0b'), jsonb_build_array(pg_temp.note('bk-n2', pg_temp.u('0a'))));
  if r.accepted or r.reason <> 'actorId does not match caller' then raise exception 'someone else''s event: %', r; end if;
  -- A suspended author, a removed member, someone with no account.
  select * into r from pg_temp.backup(pg_temp.u('0d'), jsonb_build_array(pg_temp.note('bk-n3', pg_temp.u('0d'))));
  if r.accepted or r.reason not like '%its author is suspended' then raise exception 'a suspended author: %', r; end if;
  select * into r from pg_temp.backup(pg_temp.u('0c'), jsonb_build_array(pg_temp.note('bk-n4', pg_temp.u('0c'))));
  if r.accepted then raise exception 'a removed member''s note was taken'; end if;
  select * into r from pg_temp.backup('not-a-uuid', jsonb_build_array(pg_temp.note('bk-n5', 'not-a-uuid')));
  if r.accepted or r.reason <> 'not a member' then raise exception 'no account: %', r; end if;
  select * into r from pg_temp.backup(pg_temp.u('99'), jsonb_build_array(pg_temp.note('bk-n6', pg_temp.u('99'))));
  if r.accepted or r.reason <> 'not a member' then raise exception 'an account that does not exist: %', r; end if;
  if exists (select 1 from public.events where id in ('bk-n2', 'bk-n3', 'bk-n4', 'bk-n5', 'bk-n6')) then raise exception 'a refused event is in the log'; end if;
  -- The caller's claims are back as they were.
  if coalesce(current_setting('request.jwt.claims', true), '') <> '' then raise exception 'the claims were left as the author'; end if;
  begin
    perform * from pg_temp.backup(pg_temp.u('0b'), '{}'::jsonb);
    raise exception 'not a list was taken';
  exception when invalid_parameter_value then null; end;
end $$;

-- 4. Which accepted events name a recording whose change reached the server before the backup was made.
do $$ declare v text; h text := repeat('c', 64); begin
  perform pg_temp.seed(jsonb_build_array(
    pg_temp.ev('bk-r1', 'bk-L', pg_temp.u('0b'), 'v1.RecordingAdded', jsonb_build_object('recordingId', 'bk-rec', 'unitId', 'u1', 'kind', 'target',
      'cards', jsonb_build_array(jsonb_build_object('hash', h, 'durationMs', 1000, 'format', 'm4a'), jsonb_build_object('hash', repeat('d', 64), 'durationMs', 1000, 'format', 'm4a'))))));
  select string_agg(hash || '=' || event_id, ',') into v from public.backup_file_events('bk-org', 'bk-L', array[h, repeat('e', 64)]);
  if v is distinct from h || '=bk-r1' then raise exception 'the event that names a recording: %', v; end if;
  if exists (select 1 from public.backup_file_events('bk-org', 'bk-M', array[h])) or exists (select 1 from public.backup_file_events('bk-org2', 'bk-L', array[h])) then
    raise exception 'another language''s or organization''s event named it';
  end if;
  -- The database's rule for who may carry it is asked with that event, as for any other.
  if not public.blob_named_by('bk-org/bk-L/' || h || '.m4a', pg_temp.u('0b'), 'bk-r1') then raise exception 'its author may not carry it'; end if;
  if public.blob_named_by('bk-org/bk-L/' || h || '.m4a', pg_temp.u('0e'), 'bk-r1') then raise exception 'an outsider may carry it'; end if;
  -- Every type whose event can name a file is one it reads.
  select string_agg(distinct t.type, ', ') into v
    from pg_proc p cross join lateral (select m[1] as type from regexp_matches(p.prosrc, '''(v[0-9]+\.[A-Za-z]+)''', 'g') m) t
   where p.pronamespace = 'public'::regnamespace and p.proname like '\_event\_files\_%'
     and t.type not in (select m[1] from pg_proc b cross join lateral regexp_matches(b.prosrc, '''(v[0-9]+\.[A-Za-z]+)''', 'g') m
                         where b.pronamespace = 'public'::regnamespace and b.proname = 'backup_file_events');
  if v is not null then raise exception 'backup_file_events does not read %', v; end if;
end $$;

-- 5. The uploads table and the functions are the service role's alone.
do $$ begin
  if has_table_privilege('anon', 'public.backup_uploads', 'select') or has_table_privilege('authenticated', 'public.backup_uploads', 'select')
     or has_table_privilege('authenticated', 'public.backup_uploads', 'insert') or has_table_privilege('authenticated', 'public.backup_uploads', 'update')
     or not (select c.relrowsecurity from pg_class c where c.oid = 'public.backup_uploads'::regclass) then
    raise exception 'backup_uploads is open to API roles, or has no row level security';
  end if;
  if has_function_privilege('authenticated', 'public.backup_append_events(text, jsonb, int)', 'execute')
     or has_function_privilege('anon', 'public.backup_append_events(text, jsonb, int)', 'execute')
     or has_function_privilege('public', 'public.backup_append_events(text, jsonb, int)', 'execute')
     or has_function_privilege('authenticated', 'public.backup_may_upload(text, text[])', 'execute')
     or has_function_privilege('anon', 'public.backup_may_upload(text, text[])', 'execute')
     or has_function_privilege('authenticated', 'public.backup_add_part(uuid, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.backup_add_part(uuid, jsonb)', 'execute')
     or not has_function_privilege('service_role', 'public.backup_add_part(uuid, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.backup_file_events(text, text, text[])', 'execute')
     or has_function_privilege('anon', 'public.backup_file_events(text, text, text[])', 'execute')
     or not has_function_privilege('service_role', 'public.backup_file_events(text, text, text[])', 'execute')
     or not has_function_privilege('service_role', 'public.backup_append_events(text, jsonb, int)', 'execute')
     or not has_function_privilege('service_role', 'public.backup_may_upload(text, text[])', 'execute') then
    raise exception 'the backup functions are not the service role''s alone';
  end if;
  -- One row per uploader, file and part: a second upload of the same part resumes the first.
  insert into public.backup_uploads (backup_id, part, uploaded_by, org_ids, size_bytes) values (repeat('a', 32), 1, pg_temp.u('0b'), array['bk-org'], 10);
  begin
    insert into public.backup_uploads (backup_id, part, uploaded_by, org_ids, size_bytes) values (repeat('a', 32), 1, pg_temp.u('0b'), array['bk-org'], 10);
    raise exception 'the same part twice';
  exception when unique_violation then null; end;
  begin
    insert into public.backup_uploads (backup_id, part, uploaded_by, org_ids, size_bytes) values ('not hex', 1, pg_temp.u('0b'), array['bk-org'], 10);
    raise exception 'an id that is no backup''s';
  exception when check_violation then null; end;
  if (select expires_at - created_at from public.backup_uploads where backup_id = repeat('a', 32)) <> interval '7 days' then raise exception 'an upload is kept 7 days'; end if;
  perform public.backup_add_part(id, '{"partNumber":2,"etag":"two","bytes":5242880}') from public.backup_uploads where backup_id = repeat('a', 32);
  perform public.backup_add_part(id, '{"partNumber":1,"etag":"first"}') from public.backup_uploads where backup_id = repeat('a', 32);
  perform public.backup_add_part(id, '{"partNumber":1,"etag":"one","bytes":5242880}') from public.backup_uploads where backup_id = repeat('a', 32);
  if (select parts from public.backup_uploads where backup_id = repeat('a', 32))
     <> '[{"partNumber":1,"etag":"one","bytes":5242880},{"partNumber":2,"etag":"two","bytes":5242880}]'::jsonb then raise exception 'an upload''s parts'; end if;
  update public.backup_uploads set status = 'queued' where backup_id = repeat('a', 32);
  if exists (select 1 from public.backup_uploads u cross join lateral public.backup_add_part(u.id, '{"partNumber":3,"etag":"late"}') where u.backup_id = repeat('a', 32)) then
    raise exception 'a part was taken after the upload was whole';
  end if;
  if not exists (select 1 from diag.job_schedule where job = 'backup_open' and every is null) then raise exception 'the job backup_open is not known'; end if;
end $$;

rollback;
