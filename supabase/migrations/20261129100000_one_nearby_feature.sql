-- One feature for nearby sync (docs/nearby-sync-plan.md 5.10,
-- docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md). `nearby` alone
-- turns on sharing between phones, letting someone in offline and sharing
-- while LangQuest is open, and revoking it turns all three off. `nearby_join`
-- was granted apart from it (2026-11-06) only so joining could stay off if its
-- real-phone test failed, and `nearby_open` was a third switch for the quiet
-- mode (20261124040500_nearby_open_feature.sql); staff no longer grant or
-- revoke either by name, and the answer says so ('one_feature').
--
-- Builds before this one still read the old names: get_user_state's
-- `orgFeatures` and the certificate facts' `features` list every live row of
-- org_features as it is, and those functions do not change. So the server
-- keeps `nearby_join` live wherever `nearby` is on, granted and revoked with
-- it, so Let someone in keeps working on an older build; and it keeps no
-- `nearby_open` live, so an older build never starts sharing while open by
-- itself. This build reads only `nearby`. Rows stay as history, so `list`
-- still shows the old ones, and the check on a feature's name is unchanged.
-- These functions are the service role's alone, called by staff
-- (`npm run org-feature`) and the Worker, never by a store build.

-- ---- joining follows nearby ------------------------------------------------------------

-- Restated from 20261112050000_nearby_join.sql, which asked for `nearby_join`
-- too. pass_refusal and the certificate facts read it, so a pass is issued and
-- redeemed wherever `nearby` is on, whatever an old `nearby_join` row says.
create or replace function public._org_joins_on(p_org text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public._org_feature_on(p_org, 'nearby');
$$;

-- ---- what staff grant and revoke -------------------------------------------------------

-- Restated from 20261124040500_nearby_open_feature.sql. 'granted', 'no_org',
-- 'one_feature' or 'say_who'. Granting `nearby` grants `nearby_join` with it,
-- by the same person, for builds before this one; `nearby_join` or
-- `nearby_open` by name is refused ('one_feature'), since `nearby` covers both.
-- Granting again turns a revoked feature back on. A name the table does not
-- know still fails its check.
create or replace function public.org_feature_grant(p_org text, p_feature text, p_by text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(btrim(p_by), '') = '' then return 'say_who'; end if;
  if public.org_name(p_org) is null then return 'no_org'; end if;
  if p_feature in ('nearby_join', 'nearby_open') then return 'one_feature'; end if;
  insert into public.org_features (org_id, feature, granted_by) values (p_org, p_feature, btrim(p_by))
  on conflict (org_id, feature) do update set granted_at = now(), granted_by = excluded.granted_by, revoked_at = null, revoked_by = null;
  if p_feature = 'nearby' then
    insert into public.org_features (org_id, feature, granted_by) values (p_org, 'nearby_join', btrim(p_by))
    on conflict (org_id, feature) do update set granted_at = now(), granted_by = excluded.granted_by, revoked_at = null, revoked_by = null;
  end if;
  return 'granted';
end $$;

-- Restated from 20261112010000_nearby_identity.sql. 'revoked', 'not_granted',
-- 'one_feature' or 'say_who'. Revoking `nearby` revokes whichever of
-- `nearby_join` and `nearby_open` is still on, so joining stops on every build;
-- either by name is refused ('one_feature'). Phones drop their certificates
-- and keys the next time they reach the server.
create or replace function public.org_feature_revoke(p_org text, p_feature text, p_by text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_found boolean;
begin
  if coalesce(btrim(p_by), '') = '' then return 'say_who'; end if;
  if p_feature in ('nearby_join', 'nearby_open') then return 'one_feature'; end if;
  update public.org_features set revoked_at = now(), revoked_by = btrim(p_by)
  where org_id = p_org and feature = p_feature and revoked_at is null;
  v_found := found;
  if p_feature = 'nearby' then
    update public.org_features set revoked_at = now(), revoked_by = btrim(p_by)
    where org_id = p_org and feature in ('nearby_join', 'nearby_open') and revoked_at is null;
  end if;
  return case when v_found then 'revoked' else 'not_granted' end;
end $$;

-- ---- once: the rows as one feature leaves them -----------------------------------------

-- Every organization with `nearby` on gets `nearby_join` too, so an older build
-- there can let someone in; every `nearby_open` still on is revoked. Both under
-- the same words, so `list` says why.
insert into public.org_features (org_id, feature, granted_by)
select f.org_id, 'nearby_join', 'one nearby feature, 2026-11-29'
from public.org_features f
where f.feature = 'nearby' and f.revoked_at is null
  and not public._org_feature_on(f.org_id, 'nearby_join')
on conflict (org_id, feature) do update set granted_at = now(), granted_by = excluded.granted_by, revoked_at = null, revoked_by = null;

update public.org_features set revoked_at = now(), revoked_by = 'one nearby feature, 2026-11-29'
where feature = 'nearby_open' and revoked_at is null;

-- ---- grants ---------------------------------------------------------------------------

-- As before: the service role's alone (create or replace keeps them; said again here).
revoke all on function public._org_joins_on(text) from public, anon, authenticated;
revoke all on function public.org_feature_grant(text, text, text) from public, anon, authenticated;
revoke all on function public.org_feature_revoke(text, text, text) from public, anon, authenticated;
grant execute on function public._org_joins_on(text) to service_role;
grant execute on function public.org_feature_grant(text, text, text) to service_role;
grant execute on function public.org_feature_revoke(text, text, text) to service_role;
