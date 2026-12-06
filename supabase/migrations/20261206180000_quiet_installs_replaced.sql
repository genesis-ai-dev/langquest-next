-- Silent phones counts only phones that stopped reporting (LAN-315; decision 162, amended
-- 2026-12-06). A phone's install id lives in the app's own database, so clearing the app's
-- data (a reinstall, or a test run that resets the app) gives the same phone a new install
-- id. Each old id then looked like a phone gone quiet: in early December one account's test
-- phones and emulators held 45 of the 46 quiet installs, while the newest install on its
-- phones still reported. Two more kinds of install are left out here:
--   - an install that a newer install of the same account on the same system and model
--     replaced (a later first report). The same phone cannot send under its old id again.
--   - a build that is not the store's: a development build has no update channel, and an
--     Android emulator (`sdk_gphone…`) is never a phone in the field (docs/diagnostics.md,
--     "Who hit it").
-- The rest is 20261114070000_quiet_accounts_ok.sql's function as it was.
create or replace function diag.ops_quiet_accounts() returns jsonb
language sql stable security definer set search_path = '' as $$
  with quiet as (
    select i.profile_id, i.last_seen, coalesce(nullif(i.context->>'model', ''), nullif(i.context->>'os', ''), '?') as device
    from diag.installs i
    where i.last_seen < now() - interval '3 days' and i.last_seen > now() - interval '30 days' and i.profile_id is not null
      and coalesce(i.context->>'os', '') <> 'web'
      and i.context->>'channel' = 'production'
      and coalesce(i.context->>'model', '') not like 'sdk\_gphone%'
      and not exists (select 1 from diag.installs n where n.profile_id = i.profile_id and n.install_id <> i.install_id
                      and coalesce(n.context->>'os', '') = coalesce(i.context->>'os', '')
                      and coalesce(n.context->>'model', '') = coalesce(i.context->>'model', '')
                      and n.first_seen > i.first_seen)
      and exists (select 1 from diag.installs o where o.profile_id = i.profile_id and o.install_id <> i.install_id
                  and o.last_seen > now() - interval '3 days')
  ), devices as (
    select q.profile_id, q.device, count(*) as n from quiet q group by 1, 2
  ), accounts as (
    select q.profile_id, count(*) as quiet, max(q.last_seen) as last_seen,
           (select jsonb_object_agg(d.device, d.n) from devices d where d.profile_id = q.profile_id) as devices,
           (select count(*) from diag.installs o where o.profile_id = q.profile_id and o.last_seen > now() - interval '3 days') as reporting
    from quiet q group by q.profile_id
  ), marks as (
    select m.profile_id::text as profile_id, m.marked_by, m.marked_at from ops.quiet_accounts_ok m
  ), open as (
    select a.* from accounts a where not exists (select 1 from marks m where m.profile_id = a.profile_id)
  )
  select jsonb_build_object(
    'count', (select coalesce(sum(o.quiet), 0) from open o),
    'markedCount', (select coalesce(sum(a.quiet), 0) from accounts a join marks m using (profile_id)),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('profile', x.profile_id, 'quiet', x.quiet, 'reporting', x.reporting, 'devices', x.devices, 'lastSeen', x.last_seen)
        order by x.quiet desc, x.last_seen desc), '[]'::jsonb)
      from (select o.* from open o order by o.quiet desc, o.last_seen desc limit 100) x),
    'marked', (select coalesce(jsonb_agg(jsonb_build_object('profile', m.profile_id, 'quiet', coalesce(a.quiet, 0), 'by', m.marked_by, 'at', m.marked_at)
        order by m.marked_at desc), '[]'::jsonb)
      from marks m left join accounts a using (profile_id)))
$$;
revoke all on function diag.ops_quiet_accounts from public;
grant execute on function diag.ops_quiet_accounts to diag_reader;
