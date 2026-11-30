-- Joining offline is set apart again (2026-11-30,
-- docs/decisions/2026-11-30-joining-offline-is-set-apart-again.md). From
-- 2026-11-29 (20261129100000_one_nearby_feature.sql) `nearby` alone let an
-- organization's people in offline, and granting it granted `nearby_join`
-- with it. Carl chose to set joining apart again, with `nearby` still
-- covering all sharing between phones (the switch, sharing while LangQuest is
-- open, saving from a teammate's phone):
--
-- - Joining offline needs both `nearby` and `nearby_join`, as it did before
--   (20261112050000_nearby_join.sql), so pass_refusal and the certificate
--   facts issue and redeem a pass only where both are on.
-- - Staff grant and revoke `nearby_join` by name again. Granting `nearby`
--   leaves joining off until it is granted too; granting `nearby_join`
--   without `nearby` is kept and waits for it.
-- - Revoking `nearby` still revokes `nearby_join` (and any `nearby_open`)
--   with it, so no row looks on where nothing can run.
-- - `nearby_open` stays refused by name ('one_feature'): sharing while
--   LangQuest is open is part of `nearby`.
--
-- No row changes: every organization that has `nearby_join` on now, the
-- ones 2026-11-29 turned on included, keeps it (Carl's choice). Builds read
-- what they did: the phone's Let someone in has always asked for both names.

-- ---- joining needs both ---------------------------------------------------------------

create or replace function public._org_joins_on(p_org text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public._org_feature_on(p_org, 'nearby') and public._org_feature_on(p_org, 'nearby_join');
$$;

-- ---- what staff grant and revoke -------------------------------------------------------

-- Restated from 20261129100000_one_nearby_feature.sql. 'granted', 'no_org',
-- 'one_feature' or 'say_who'. Only the feature named is granted; `nearby_open`
-- by name is refused. Granting again turns a revoked feature back on. A name
-- the table does not know still fails its check.
create or replace function public.org_feature_grant(p_org text, p_feature text, p_by text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(btrim(p_by), '') = '' then return 'say_who'; end if;
  if public.org_name(p_org) is null then return 'no_org'; end if;
  if p_feature = 'nearby_open' then return 'one_feature'; end if;
  insert into public.org_features (org_id, feature, granted_by) values (p_org, p_feature, btrim(p_by))
  on conflict (org_id, feature) do update set granted_at = now(), granted_by = excluded.granted_by, revoked_at = null, revoked_by = null;
  return 'granted';
end $$;

-- Restated from 20261129100000_one_nearby_feature.sql. 'revoked', 'not_granted',
-- 'one_feature' or 'say_who'. Revoking `nearby` revokes whichever of
-- `nearby_join` and `nearby_open` is still on with it; revoking `nearby_join`
-- leaves `nearby` on. `nearby_open` by name is refused. Phones drop their
-- certificates and keys the next time they reach the server.
create or replace function public.org_feature_revoke(p_org text, p_feature text, p_by text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_found boolean;
begin
  if coalesce(btrim(p_by), '') = '' then return 'say_who'; end if;
  if p_feature = 'nearby_open' then return 'one_feature'; end if;
  update public.org_features set revoked_at = now(), revoked_by = btrim(p_by)
  where org_id = p_org and feature = p_feature and revoked_at is null;
  v_found := found;
  if p_feature = 'nearby' then
    update public.org_features set revoked_at = now(), revoked_by = btrim(p_by)
    where org_id = p_org and feature in ('nearby_join', 'nearby_open') and revoked_at is null;
  end if;
  return case when v_found then 'revoked' else 'not_granted' end;
end $$;

-- ---- grants ---------------------------------------------------------------------------

-- As before: the service role's alone (create or replace keeps them; said again here).
revoke all on function public._org_joins_on(text) from public, anon, authenticated;
revoke all on function public.org_feature_grant(text, text, text) from public, anon, authenticated;
revoke all on function public.org_feature_revoke(text, text, text) from public, anon, authenticated;
grant execute on function public._org_joins_on(text) to service_role;
grant execute on function public.org_feature_grant(text, text, text) to service_role;
grant execute on function public.org_feature_revoke(text, text, text) to service_role;
