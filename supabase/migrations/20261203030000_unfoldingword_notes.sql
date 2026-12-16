-- unfoldingWord's Translation Notes and Translation Words, from Bible
-- Aquifer's copies of them (`aquifer-uw`, docs/publisher-imports.md;
-- docs/decisions/2026-12-03-unfoldingword-notes-come-from-aquifer.md):
-- github.com/<source>/UWTranslationNotes and UWTranslationWords.
alter table public.org_importers drop constraint if exists org_importers_importer_check;
alter table public.org_importers add constraint org_importers_importer_check check (importer in ('fia', 'aquifer-notes', 'aquifer-uw'));

-- 20261203011500_staff_import_for_langquest.sql's, with every importer asked for by language.
create or replace function public._import_request(p_org text, p_importer text, p_options jsonb, p_actor text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_imp public.org_importers; v_run public.import_runs; v_langs jsonb;
begin
  select * into v_imp from public.org_importers i where i.org_id = p_org and i.importer = p_importer and i.revoked_at is null;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_importer'); end if;
  v_langs := p_options->'languages';
  if jsonb_typeof(v_langs) is distinct from 'array' or jsonb_array_length(v_langs) not between 1 and 40
     or exists (select 1 from jsonb_array_elements(v_langs) l where jsonb_typeof(l) <> 'string' or l #>> '{}' !~ '^[a-z]{3}$') then
    return jsonb_build_object('ok', false, 'reason', 'bad_options');
  end if;
  p_options := jsonb_build_object('languages', (select jsonb_agg(distinct l #>> '{}') from jsonb_array_elements(v_langs) l));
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
