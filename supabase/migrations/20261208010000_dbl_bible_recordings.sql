-- A DBL Bible with its recording
-- (docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md,
-- amended 2026-12-07): a DBL run's part is a text Bible ("<DBL id>"), a text
-- Bible with the recording that goes with it ("<text id>-<audio id>": a part's name holds no "+", import_run_parts), or a
-- recording alone ("<audio id>"). The Worker copies each chapter's recording
-- into the organization's files (<org>/_org/<hash>.<ext>), since DBL's links
-- to them last minutes.
--
-- _import_request is restated whole from 20261207220000_dbl_key_imports.sql;
-- only the pattern of a DBL entry changed.
create or replace function public._import_request(p_org text, p_importer text, p_options jsonb, p_actor text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_imp public.org_importers; v_run public.import_runs; v_langs jsonb; v_entries jsonb;
begin
  select * into v_imp from public.org_importers i where i.org_id = p_org and i.importer = p_importer and i.revoked_at is null;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_importer'); end if;
  if p_importer = 'dbl' then
    v_entries := p_options->'entries';
    if jsonb_typeof(v_entries) is distinct from 'array' or jsonb_array_length(v_entries) not between 1 and 20
       or exists (select 1 from jsonb_array_elements(v_entries) e where jsonb_typeof(e) <> 'string' or e #>> '{}' !~ '^[0-9A-Fa-f]{16}(-[0-9A-Fa-f]{16})?$') then
      return jsonb_build_object('ok', false, 'reason', 'bad_options');
    end if;
    p_options := jsonb_build_object('entries', (select jsonb_agg(distinct lower(e #>> '{}')) from jsonb_array_elements(v_entries) e));
  else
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
