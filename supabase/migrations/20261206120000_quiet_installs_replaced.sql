-- Phones went quiet counts only phones that stopped reporting (LAN-315; decisions.md 162,
-- amended 2026-12-06). Each reinstall, or clearing the app's data, gives a phone a new install,
-- and the old install then goes quiet: that is not a phone that stopped reporting. On
-- 2026-12-05 the warning counted 46 installs, 45 of them one developer's test phone, which
-- reinstalled test builds about twice a day, and its emulator. Two installs are now left out:
--   - one that a newer install of the same account on the same device replaced: the newer one
--     was first seen after the old one began, and no more than a day before it was last seen;
--   - one of a build from any update channel but production: a developer's build
--     (docs/diagnostics.md, "Who hit it").
-- The rest is as in 20261114070000_quiet_accounts_ok.sql.

create or replace function diag.ops_quiet_accounts() returns jsonb
language sql stable security definer set search_path = '' as $$
  with installs as (
    select i.install_id, i.profile_id, i.context, i.first_seen, i.last_seen,
           coalesce(nullif(i.context->>'model', ''), nullif(i.context->>'os', ''), '?') as device
    from diag.installs i
  ), quiet as (
    select i.profile_id, i.last_seen, i.device
    from installs i
    where i.last_seen < now() - interval '3 days' and i.last_seen > now() - interval '30 days' and i.profile_id is not null
      and coalesce(i.context->>'os', '') <> 'web'
      and coalesce(i.context->>'channel', '') = 'production'
      and exists (select 1 from diag.installs o where o.profile_id = i.profile_id and o.install_id <> i.install_id
                  and o.last_seen > now() - interval '3 days')
      and not exists (select 1 from installs n where n.profile_id = i.profile_id and n.install_id <> i.install_id
                      and n.device = i.device and n.first_seen > i.first_seen
                      and n.first_seen > i.last_seen - interval '1 day')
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
