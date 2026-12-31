-- What the server does not expose. The v2 import's functions are the service
-- role's alone (decision 94); the audio bucket's policies and trigger went
-- when recordings moved to R2 (decision 69), so no signed-in caller reaches
-- the bucket's objects and storage no longer appends events; nearby sync's
-- staff functions, certificate facts, joining offline and key tables are the
-- service role's alone (docs/nearby-sync-plan.md 5.12, 14.1). Read-only.
\set ON_ERROR_STOP on

-- 1. Every v2_import_* function is service role only, and there is at least
-- one (a rename that loses the prefix would otherwise pass this check).
do $$ declare v text; n int; begin
  select count(*) into n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'v2\_import\_%';
  if n < 15 then raise exception 'expected the v2 import functions, found %', n; end if;
  select string_agg(p.proname, ', ' order by p.proname) into v from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname like 'v2\_import\_%'
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
          or has_function_privilege('public', p.oid, 'execute'));
  if v is not null then raise exception 'v2 import functions anyone but the service role may run: %', v; end if;
  select string_agg(p.proname, ', ' order by p.proname) into v from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname like 'v2\_import\_%'
     and not has_function_privilege('service_role', p.oid, 'execute');
  if v is not null then raise exception 'the service role may not run: %', v; end if;
  -- Their tables are out of every API role's reach too.
  if has_schema_privilege('anon', 'v2_import', 'usage') or has_schema_privilege('authenticated', 'v2_import', 'usage') then
    raise exception 'the v2_import schema must not be open to API roles';
  end if;
end $$;
set role authenticated;
do $$ begin
  perform public.v2_import_plan();
  raise exception 'a signed-in person must not read the v2 import plan';
exception when insufficient_privilege then null;
end $$;
reset role;
set role anon;
do $$ begin
  perform public.v2_import_plan();
  raise exception 'a signed-out caller must not read the v2 import plan';
exception when insufficient_privilege then null;
end $$;
reset role;

-- 2. The audio bucket is legacy: no policy, no trigger, no function, so no
-- one signed in reads or writes its objects, and storage appends no events.
do $$ declare v text; begin
  select string_agg(policyname, ', ') into v from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and (policyname like 'blobs:%' or qual like '%blobs%' or with_check like '%blobs%');
  if v is not null then raise exception 'storage policies for the blobs bucket are back: %', v; end if;
  if exists (select 1 from pg_trigger where tgname = 'blobs_record_stored' and not tgisinternal) then raise exception 'the blobs_record_stored trigger is back'; end if;
  if exists (select 1 from pg_proc where proname in ('record_blob_stored', '_blob_readable') and pronamespace = 'public'::regnamespace) then
    raise exception 'the storage-trigger functions are back';
  end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', '51000000-0000-0000-0000-00000000000a', true);
do $$ begin
  if (select count(*) from storage.objects where bucket_id = 'blobs') <> 0 then raise exception 'a signed-in person reads the blobs bucket'; end if;
  begin
    insert into storage.objects (bucket_id, name) values ('blobs', 'org1/L1/abc.m4a');
    raise exception 'a signed-in person wrote to the blobs bucket';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 3. Nearby sync: the staff functions, the Worker's certificate facts, the
-- relay, revoking keys, blob_named_by, joining offline (passes, a newcomer's
-- account, redeeming by row) and their helpers are the service role's alone, its tables are out of every API
-- role's reach, and known_events is for someone signed in.
do $$ declare v text; n int; begin
  select count(*) into n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
    'org_feature_grant', 'org_feature_revoke', 'org_feature_list', 'nearby_certificate_facts',
    '_org_feature_on', '_discovery_generation', '_discovery_key_below', '_id_author',
    'relay_append_events', '_revoke_install_keys', '_revoked_seq', '_revocation_seq_kept', 'revoke_install_keys', 'install_keys_staff_revoke', 'install_key_list', 'install_key_limit_raise',
    '_install_key_person', '_event_files', 'blob_named_by',
    '_manage_privileges', '_org_joins_on', '_newcomer_profile_id', '_pass_body_error', 'pass_refusal', '_redeem_invite_row',
    'redeem_pass_for', 'nearby_join_state', 'nearby_join_finish']);
  if n <> 28 then raise exception 'expected the nearby service functions, found %', n; end if;
  select string_agg(p.proname, ', ' order by p.proname) into v from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
     'org_feature_grant', 'org_feature_revoke', 'org_feature_list', 'nearby_certificate_facts',
     '_org_feature_on', '_discovery_generation', '_discovery_key_below', '_id_author',
     'relay_append_events', '_revoke_install_keys', '_revoked_seq', '_revocation_seq_kept', 'revoke_install_keys', 'install_keys_staff_revoke', 'install_key_list', 'install_key_limit_raise',
     '_install_key_person', '_event_files', 'blob_named_by',
     '_manage_privileges', '_org_joins_on', '_newcomer_profile_id', '_pass_body_error', 'pass_refusal', '_redeem_invite_row',
     'redeem_pass_for', 'nearby_join_state', 'nearby_join_finish'])
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
          or has_function_privilege('public', p.oid, 'execute') or not has_function_privilege('service_role', p.oid, 'execute'));
  if v is not null then raise exception 'nearby functions not the service role''s alone: %', v; end if;
  select string_agg(t, ', ' order by t) into v from unnest(array[
    'org_features', 'install_keys', 'install_key_revocations', 'install_key_revocation_seqs', 'language_discovery_chains', 'language_discovery_keys', 'deleted_profile_ids']) t
   where has_table_privilege('anon', 'public.' || t, 'select') or has_table_privilege('authenticated', 'public.' || t, 'select')
      or has_table_privilege('anon', 'public.' || t, 'insert') or has_table_privilege('authenticated', 'public.' || t, 'insert')
      or not (select c.relrowsecurity from pg_class c where c.oid = ('public.' || t)::regclass);
  if v is not null then raise exception 'nearby tables open to API roles, or without row level security: %', v; end if;
  if has_function_privilege('anon', 'public.known_events(text, text, text[])', 'execute')
     or not has_function_privilege('authenticated', 'public.known_events(text, text, text[])', 'execute') then
    raise exception 'known_events is for someone signed in';
  end if;
end $$;

-- 4. Checking an event at the door is for functions that run as their owner:
-- validate_payload, event_privilege, role_may_emit_event, _org_event_types,
-- _entity_key, _event_files and their family functions are not for API roles
-- (20261210143000_validation_not_for_api_roles.sql, 20261210143100_event_lists_by_family.sql).
do $$ declare v text; n int; begin
  select count(*) into n from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.proname in ('validate_payload', 'event_privilege', 'role_may_emit_event', '_org_event_types', '_entity_key', '_event_files')
         or starts_with(p.proname, '_validate_payload_') or starts_with(p.proname, '_event_privilege_')
         or starts_with(p.proname, '_org_event_types_') or starts_with(p.proname, '_entity_key_') or starts_with(p.proname, '_event_files_'));
  if n < 12 then raise exception 'expected the validation functions and their families, found %', n; end if;
  select string_agg(p.proname, ', ' order by p.proname) into v from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.proname in ('validate_payload', 'event_privilege', 'role_may_emit_event', '_org_event_types', '_entity_key', '_event_files')
         or starts_with(p.proname, '_validate_payload_') or starts_with(p.proname, '_event_privilege_')
         or starts_with(p.proname, '_org_event_types_') or starts_with(p.proname, '_entity_key_') or starts_with(p.proname, '_event_files_'))
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
         or has_function_privilege('public', p.oid, 'execute'));
  if v is not null then raise exception 'validation functions open to API roles: %', v; end if;
end $$;

-- 5. The ops dashboard's and the agent team's functions (ops_* in public) are
-- the service role's alone: the Worker calls them, never a person's session.
-- Found by prefix, not by name, so a new one that forgets its
-- `revoke ... from public, anon, authenticated` fails here (LAN-506). A new
-- function in public gets execute for anon and authenticated from Supabase's
-- default privileges, so a revoke from public alone is not enough.
create function pg_temp.ops_open() returns text language sql as $$
  select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', ', ' order by p.proname)
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname like 'ops\_%'
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
          or has_function_privilege('public', p.oid, 'execute'))
$$;
-- The check itself: a new ops_ function made without the revoke is caught.
begin;
create function public.ops_surface_smoke_open() returns int language sql as 'select 1';
do $$ begin
  if coalesce(pg_temp.ops_open(), '') not like '%ops_surface_smoke_open()%' then
    raise exception 'the ops check misses a new function open to API roles';
  end if;
end $$;
rollback;
do $$ declare v text; n int; begin
  select count(*) into n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'ops\_%';
  if n < 80 then raise exception 'expected the ops functions, found %', n; end if;
  v := pg_temp.ops_open();
  if v is not null then raise exception 'ops functions anyone but the service role may run: %', v; end if;
  select string_agg(p.proname, ', ' order by p.proname) into v from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname like 'ops\_%'
     and not has_function_privilege('service_role', p.oid, 'execute');
  if v is not null then raise exception 'the service role may not run: %', v; end if;
end $$;
-- And as a caller: each ops_ function, called by a signed-in person and by a
-- signed-out caller, is refused before it runs.
create function pg_temp.ops_called_by_api_role() returns text language plpgsql as $$
declare f record; ran text;
begin
  for f in select p.proname, (select string_agg('null::' || format_type(t, null), ', ' order by i)
                                from unnest(p.proargtypes) with ordinality a(t, i)) args
             from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'ops\_%' loop
    begin
      execute format('select public.%I(%s)', f.proname, coalesce(f.args, ''));
      ran := concat_ws(', ', ran, f.proname);
    exception
      when insufficient_privilege then null;
      when others then ran := concat_ws(', ', ran, f.proname || ' (' || sqlerrm || ')');
    end;
  end loop;
  return ran;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', '51000000-0000-0000-0000-00000000000a', false);
do $$ declare v text := pg_temp.ops_called_by_api_role(); begin
  if v is not null then raise exception 'a signed-in person ran ops functions: %', v; end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);
set role anon;
do $$ declare v text := pg_temp.ops_called_by_api_role(); begin
  if v is not null then raise exception 'a signed-out caller ran ops functions: %', v; end if;
end $$;
reset role;
