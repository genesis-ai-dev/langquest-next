-- Notes on verses (docs/decisions/2026-12-02-notes-on-verses-are-a-set-of-books.md):
-- two library formats, `helps@1` (a set of notes or questions in one
-- language, listing its books) and `helpBook@1` (one book's rows placed by
-- verse), and the importer that brings in Aquifer Open Study Notes
-- (`aquifer-notes`, docs/publisher-imports.md).
--
-- _library_store is 20261030110000_library_labels.sql's, plus the two
-- formats. A set lists its books in `deps`, so sharing, copying and moving
-- the set carries them; phones fetch only the book a passage needs.

create or replace function public._library_store(p_org text, p_body text)
returns text language plpgsql set search_path = '' as $$
declare v_doc jsonb; v_format text; v_deps text[] := '{}'; v_hash text; r record;
begin
  if p_body is null then raise exception 'a document is required' using errcode = '22023'; end if;
  if octet_length(p_body) > 4194304 then raise exception 'document too large (max 4 MB)' using errcode = '54000'; end if;
  begin
    v_doc := p_body::jsonb;
  exception when others then
    raise exception 'a document must be JSON' using errcode = '22023';
  end;
  if jsonb_typeof(v_doc) <> 'object' then raise exception 'a document must be a JSON object' using errcode = '22023'; end if;
  v_format := v_doc->>'format';
  if coalesce(v_format, '') not in ('template@1', 'template@2', 'flow@1', 'study@1', 'study@2', 'collection@1', 'material@1', 'source@1', 'sourceBook@1', 'timing@1', 'versification@1', 'names@1', 'labels@1', 'helps@1', 'helpBook@1') then
    raise exception 'unknown document format %', coalesce(v_format, '(none)') using errcode = '22023';
  end if;
  if v_format <> 'versification@1' or v_doc ? 'deps' then
    if jsonb_typeof(v_doc->'deps') is distinct from 'array' then raise exception 'deps must be a list of hashes' using errcode = '22023'; end if;
    if exists (select 1 from jsonb_array_elements(v_doc->'deps') d where not public._is_hash(d)) then
      raise exception 'deps must be a list of hashes' using errcode = '22023';
    end if;
    v_deps := array(select distinct jsonb_array_elements_text(v_doc->'deps'));
  end if;
  if exists (select 1 from unnest(v_deps) dep
             where not exists (select 1 from public.library_document_access a where a.org_id = p_org and a.hash = dep)) then
    raise exception 'a document it depends on is not readable by this organization' using errcode = '42501';
  end if;
  v_hash := encode(sha256(convert_to(p_body, 'UTF8')), 'hex');
  insert into public.library_documents (hash, format, body, bytes, deps)
  values (v_hash, v_format, p_body, octet_length(p_body), v_deps)
  on conflict (hash) do nothing;
  insert into public.library_document_access (org_id, hash) values (p_org, v_hash) on conflict do nothing;
  -- A version published offline may have reached the log before its document.
  for r in select v.item_id from public.library_versions v where v.org_id = p_org and v.doc_hash = v_hash loop
    perform public._library_fan_out(p_org, r.item_id, v_hash);
  end loop;
  return v_hash;
end $$;

-- 'aquifer-notes': Aquifer Open Study Notes, their book introductions and
-- their people, from Bible Aquifer's public repositories
-- (github.com/<source>/AquiferOpenStudyNotes and the rest).
alter table public.org_importers drop constraint if exists org_importers_importer_check;
alter table public.org_importers add constraint org_importers_importer_check check (importer in ('fia', 'aquifer-notes'));

-- 20261027010000_publisher_imports.sql's, with the languages asked of either importer.
create or replace function public.import_request(p_org text, p_importer text, p_options jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor text := public.caller_id(); v_imp public.org_importers; v_run public.import_runs; v_langs jsonb;
begin
  if not public._may_import(p_org, v_actor) then return jsonb_build_object('ok', false, 'reason', 'not_allowed'); end if;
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
  values (p_org, p_importer, v_imp.source, p_options, v_actor) returning * into v_run;
  return jsonb_build_object('ok', true, 'run', public._import_run_json(v_run));
exception when unique_violation then
  return jsonb_build_object('ok', false, 'reason', 'running');
end $$;
revoke all on function public.import_request from public, anon;
grant execute on function public.import_request to authenticated;
