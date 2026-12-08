-- Bibles from the Digital Bible Library with an organization's own key
-- (`dbl`, docs/publisher-imports.md;
-- docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md).
-- An admin who may bring material in (Manage Reference at the organization's
-- level) gives the app the organization's DBL API key and secret key. The app
-- Worker checks them with DBL, then keeps them here in Vault, encrypted, and
-- turns the `dbl` importer on for the organization: no staff step, unlike
-- the other importers (decision 174). Nobody can read the key back: only the
-- Worker's service role, for one step of a run or one list of Bibles. A run
-- asks for Bibles by DBL's ids for them, not by language.

alter table public.org_importers drop constraint if exists org_importers_importer_check;
alter table public.org_importers add constraint org_importers_importer_check check (importer in ('fia', 'aquifer-notes', 'aquifer-uw', 'aquifer-ubs', 'aquifer-bibles', 'aquifer-dict', 'dbl'));

-- The Vault secret that holds an organization's key: {"token": …, "secret": …}.
create or replace function public._dbl_secret_name(p_org text)
returns text language sql immutable set search_path = '' as $$ select 'langquest_dbl_key.' || p_org $$;
revoke all on function public._dbl_secret_name from public, anon, authenticated;

-- Keep an organization's key once the Worker has checked it with DBL, and turn
-- its `dbl` importer on (again), showing the key's last four characters as
-- its source. p_by is who gave it (a profile id). Answers {keyEnd}.
create or replace function public.dbl_key_put(p_org text, p_by text, p_token text, p_secret text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_name text := public._dbl_secret_name(p_org);
  v_id uuid;
  v_value text;
  v_end text;
begin
  if p_org is null or not exists (select 1 from public.org_memberships m where m.org_id = p_org) then raise exception 'no such organization'; end if;
  if coalesce(btrim(p_by), '') = '' or length(p_by) > 200 then raise exception 'who gave the key is needed'; end if;
  if p_token !~ '^[A-Za-z0-9._~+/=-]{8,200}$' or p_secret !~ '^[A-Za-z0-9._~+/=-]{8,200}$' then raise exception 'not a DBL key'; end if;
  v_value := jsonb_build_object('token', p_token, 'secret', p_secret)::text;
  v_end := upper(right(regexp_replace(p_token, '[^A-Za-z0-9]', '', 'g'), 4));
  if length(v_end) < 1 then v_end := 'KEY'; end if;
  select id into v_id from vault.secrets where name = v_name;
  if v_id is null then
    perform vault.create_secret(v_value, v_name, 'The Digital Bible Library key of organization ' || p_org);
  else
    perform vault.update_secret(v_id, v_value);
  end if;
  insert into public.org_importers (org_id, importer, source, granted_by)
  values (p_org, 'dbl', v_end, btrim(p_by))
  on conflict (org_id, importer) do update
    set source = excluded.source, granted_at = now(), granted_by = excluded.granted_by, revoked_at = null, revoked_by = null;
  return jsonb_build_object('keyEnd', v_end);
end $$;
revoke all on function public.dbl_key_put from public, anon, authenticated;
grant execute on function public.dbl_key_put to service_role;

-- The key, for the Worker alone: null when the organization has none, or an admin removed it.
create or replace function public.dbl_key_for(p_org text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select s.decrypted_secret::jsonb from vault.decrypted_secrets s
   where s.name = public._dbl_secret_name(p_org)
     and exists (select 1 from public.org_importers i where i.org_id = p_org and i.importer = 'dbl' and i.revoked_at is null);
$$;
revoke all on function public.dbl_key_for from public, anon, authenticated;
grant execute on function public.dbl_key_for to service_role;

-- An admin removes the key: it leaves Vault, and the importer is turned off
-- (a run under way stops at its next step). What the organization published
-- stays. 'removed', 'none' or 'not_allowed'.
create or replace function public.dbl_key_remove(p_org text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_actor text := public.caller_id();
begin
  if not public._may_import(p_org, v_actor) then return 'not_allowed'; end if;
  delete from vault.secrets where name = public._dbl_secret_name(p_org);
  update public.org_importers set revoked_at = now(), revoked_by = v_actor
   where org_id = p_org and importer = 'dbl' and revoked_at is null;
  if not found then return 'none'; end if;
  return 'removed';
end $$;
revoke all on function public.dbl_key_remove from public, anon;
grant execute on function public.dbl_key_remove to authenticated;

-- _import_request (20261203030000_unfoldingword_notes.sql: every other importer asks
-- by language), and a DBL
-- run's Bibles: {"entries": ["<DBL id>", …]}, 1 to 20 of DBL's 16-character
-- hexadecimal ids.
create or replace function public._import_request(p_org text, p_importer text, p_options jsonb, p_actor text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_imp public.org_importers; v_run public.import_runs; v_langs jsonb; v_entries jsonb;
begin
  select * into v_imp from public.org_importers i where i.org_id = p_org and i.importer = p_importer and i.revoked_at is null;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_importer'); end if;
  if p_importer = 'dbl' then
    v_entries := p_options->'entries';
    if jsonb_typeof(v_entries) is distinct from 'array' or jsonb_array_length(v_entries) not between 1 and 20
       or exists (select 1 from jsonb_array_elements(v_entries) e where jsonb_typeof(e) <> 'string' or e #>> '{}' !~ '^[0-9A-Fa-f]{16}$') then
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
