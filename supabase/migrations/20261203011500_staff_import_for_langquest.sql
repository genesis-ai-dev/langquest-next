-- LangQuest's own imports (decisions.md 174, amended 2026-12-03;
-- docs/publisher-imports.md). Bible Aquifer's open collections come in
-- through the `langquest` organization, which nobody administers in the app:
-- nobody there could ask for a run or publish one. So staff ask for its runs
-- from scripts/publisher-import.ts, and when a run staff asked for is ready
-- the app Worker's schedule publishes it, shared for every organization to
-- follow, as it publishes the verse timings asked for LangQuest's sources
-- (decision 62). Another organization's runs stay its admins' to ask for and
-- to publish.

-- ---- what asking for and taking up a run do, whoever asks --------------------------------

-- import_request (20261202234500_notes_on_verses.sql) without the check of who asks.
create or replace function public._import_request(p_org text, p_importer text, p_options jsonb, p_actor text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_imp public.org_importers; v_run public.import_runs; v_langs jsonb;
begin
  select * into v_imp from public.org_importers i where i.org_id = p_org and i.importer = p_importer and i.revoked_at is null;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_importer'); end if;
  if p_importer in ('fia', 'aquifer-notes') then
    v_langs := p_options->'languages';
    if jsonb_typeof(v_langs) is distinct from 'array' or jsonb_array_length(v_langs) not between 1 and 40
       or exists (select 1 from jsonb_array_elements(v_langs) l where jsonb_typeof(l) <> 'string' or l #>> '{}' !~ '^[a-z]{3}$') then
      return jsonb_build_object('ok', false, 'reason', 'bad_options');
    end if;
    p_options := jsonb_build_object('languages', (select jsonb_agg(distinct l #>> '{}') from jsonb_array_elements(v_langs) l));
  end if;
  select * into v_run from public.import_runs r
   where r.org_id = p_org and r.importer = p_importer and r.finished_at is null and r.failed_at is null and r.withdrawn_at is null;
  if found then return jsonb_build_object('ok', false, 'reason', 'running', 'run', public._import_run_json(v_run)); end if;
  insert into public.import_runs (org_id, importer, source, options, requested_by)
  values (p_org, p_importer, v_imp.source, p_options, p_actor) returning * into v_run;
  return jsonb_build_object('ok', true, 'run', public._import_run_json(v_run));
exception when unique_violation then
  return jsonb_build_object('ok', false, 'reason', 'running');
end $$;
revoke all on function public._import_request from public, anon, authenticated;

create or replace function public.import_request(p_org text, p_importer text, p_options jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor text := public.caller_id();
begin
  if not public._may_import(p_org, v_actor) then return jsonb_build_object('ok', false, 'reason', 'not_allowed'); end if;
  return public._import_request(p_org, p_importer, p_options, v_actor);
end $$;
revoke all on function public.import_request from public, anon;
grant execute on function public.import_request to authenticated;

-- import_run_accept (20261027010000_publisher_imports.sql) without the check of who takes it up.
create or replace function public._import_run_accept(p_org text, p_run uuid, p_actor text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_run public.import_runs;
begin
  select * into v_run from public.import_runs where id = p_run and org_id = p_org for update;
  if not found or v_run.finished_at is null or v_run.withdrawn_at is not null or v_run.failed_at is not null then
    return jsonb_build_object('reason', 'not_ready');
  end if;
  if not exists (select 1 from public.org_importers i where i.org_id = p_org and i.importer = v_run.importer and i.revoked_at is null) then
    return jsonb_build_object('reason', 'no_importer');
  end if;
  insert into public.library_document_access (org_id, hash)
  select p_org, a.hash from public.library_document_access a where a.org_id = public._import_key(p_run)
  on conflict do nothing;
  delete from public.library_document_access where org_id = public._import_key(p_run);
  update public.import_runs set accepted_at = coalesce(accepted_at, now()), accepted_by = coalesce(accepted_by, p_actor) where id = p_run;
  -- What this run took is now what the organization has: older lists of the
  -- same parts go, and nothing in them counts as new any more.
  delete from public.import_run_parts p using public.import_runs r
   where p.run_id = r.id and r.org_id = p_org and r.importer = v_run.importer and r.id <> p_run and r.accepted_at is not null
     and p.part in (select q.part from public.import_run_parts q where q.run_id = p_run);
  update public.import_checks c set found = c.found - coalesce((select array_agg(q.part) from public.import_run_parts q where q.run_id = p_run), '{}'::text[])
   where c.org_id = p_org and c.importer = v_run.importer;
  return jsonb_build_object('items', coalesce(v_run.manifest, '[]'::jsonb));
end $$;
revoke all on function public._import_run_accept from public, anon, authenticated;

create or replace function public.import_run_accept(p_org text, p_run uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor text := public.caller_id();
begin
  if not public._may_import(p_org, v_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
  return public._import_run_accept(p_org, p_run, v_actor);
end $$;
revoke all on function public.import_run_accept from public, anon;
grant execute on function public.import_run_accept to authenticated;

-- ---- staff (service role; scripts/publisher-import.ts) ---------------------------------------

-- Ask for a run of one of LangQuest's own importers, as import_request
-- answers: {ok, run}, or {ok: false, reason} ('not_langquest', 'say_who',
-- 'no_importer', 'bad_options', or 'running' with the open run). The run
-- says who asked ("staff: Caleb Koster"), and that is what has it published
-- when ready (import_publish_staff_runs).
create or replace function public.import_request_staff(p_org text, p_importer text, p_options jsonb, p_by text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_org is distinct from 'langquest' then return jsonb_build_object('ok', false, 'reason', 'not_langquest'); end if;
  if coalesce(btrim(p_by), '') = '' or length(btrim(p_by)) > 200 then return jsonb_build_object('ok', false, 'reason', 'say_who'); end if;
  return public._import_request(p_org, p_importer, p_options, 'staff: ' || btrim(p_by));
end $$;
revoke all on function public.import_request_staff from public, anon, authenticated;
grant execute on function public.import_request_staff to service_role;

-- ---- what the app Worker's schedule calls (service role) --------------------------------

-- Publish LangQuest's ready runs that staff asked for, oldest first, as an
-- admin's app publishes one (useImports.publish with sharing on): the run's
-- documents become the organization's, and for each item it made, the
-- item's name (v1.LibraryItemDefined) when it is new or changed, the new
-- version (v1.LibraryVersionPublished) when the item lacks it, and sharing
-- for every organization to follow (v1.LibrarySharingSet) when it is not
-- yet. The events are the server's ('service'), named by the run and the
-- item, so a second call appends nothing. Answers how many runs it published.
create or replace function public.import_publish_staff_runs()
returns int language plpgsql security definer set search_path = '' as $$
declare v_run public.import_runs; v_answer jsonb; m jsonb; v_item public.library_items; v_events jsonb; ev jsonb; v_err text; n int := 0;
begin
  for v_run in select * from public.import_runs r
                where r.org_id = 'langquest' and r.requested_by like 'staff: %'
                  and r.finished_at is not null and r.accepted_at is null and r.withdrawn_at is null and r.failed_at is null
                order by r.finished_at for update skip locked loop
    v_answer := public._import_run_accept(v_run.org_id, v_run.id, v_run.requested_by);
    continue when v_answer->'items' is null;
    for m in select * from jsonb_array_elements(v_answer->'items') loop
      select * into v_item from public.library_items i where i.org_id = v_run.org_id and i.item_id = m->>'itemId';
      v_events := '[]'::jsonb;
      if v_item.item_id is null or v_item.name is distinct from m->>'name' or v_item.description is distinct from coalesce(m->>'description', '') then
        v_events := v_events || jsonb_build_object('id', 'import:' || v_run.id || ':' || (m->>'itemId') || ':defined', 'type', 'v1.LibraryItemDefined',
          'payload', jsonb_build_object('itemId', m->>'itemId', 'kind', m->>'kind', 'name', m->>'name', 'description', coalesce(m->>'description', '')));
      end if;
      if not exists (select 1 from public.library_versions v where v.org_id = v_run.org_id and v.item_id = m->>'itemId' and v.doc_hash = m->>'docHash') then
        v_events := v_events || jsonb_build_object('id', 'import:' || v_run.id || ':' || (m->>'itemId') || ':published', 'type', 'v1.LibraryVersionPublished',
          'payload', jsonb_build_object('itemId', m->>'itemId', 'kind', m->>'kind', 'docHash', m->>'docHash'));
      end if;
      if not (coalesce(v_item.shared, false) and coalesce(v_item.subscribable, false)) then
        v_events := v_events || jsonb_build_object('id', 'import:' || v_run.id || ':' || (m->>'itemId') || ':sharing', 'type', 'v1.LibrarySharingSet',
          'payload', jsonb_build_object('itemId', m->>'itemId', 'kind', m->>'kind', 'shared', true, 'subscribable', true));
      end if;
      for ev in select * from jsonb_array_elements(v_events) loop
        v_err := public.validate_payload(ev->>'type', ev->'payload');
        if v_err is not null then raise exception 'run %, event %: %', v_run.id, ev->>'id', v_err using errcode = '22023'; end if;
        perform public._append_event_as(ev->>'id', v_run.org_id, '_org', ev->>'type', 'service', 'server', ev->'payload');
      end loop;
    end loop;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.import_publish_staff_runs from public, anon, authenticated;
grant execute on function public.import_publish_staff_runs to service_role;
