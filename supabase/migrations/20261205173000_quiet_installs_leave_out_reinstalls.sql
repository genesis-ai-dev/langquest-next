-- Quiet installs leave out reinstalls and developers' builds (LAN-315; decisions.md 162,
-- amended 2026-12-05). A phone gets a new install id each time the app is installed again
-- or its data is cleared (the event log's deviceId, packages/sync/src/device.ts). One
-- developer's account cleared and installed the app on the same two phones some forty times
-- in a month, with development builds on an emulator, and Phones went quiet counted each
-- old install as a silent phone while both phones still reported.
--
-- A quiet install now counts only when:
-- - it ran the production channel (development builds carry no channel, previews another
--   one: docs/diagnostics.md, "Who hit it"), and
-- - no install of the same account on the same kind of device (system and model) was first
--   seen after it was last heard from. Such an install replaced it on that phone. Two phones
--   of one kind side by side overlap in time, so the one that stops still counts.
-- The rest is as in 20261114070000_quiet_accounts_ok.sql.

create or replace function diag.ops_quiet_accounts() returns jsonb
language sql stable security definer set search_path = '' as $$
  with kinds as (
    select i.install_id, i.profile_id, i.last_seen, i.first_seen, i.context,
           coalesce(i.context->>'os', '') as os,
           coalesce(nullif(i.context->>'model', ''), nullif(i.context->>'os', ''), '?') as device
    from diag.installs i
    where i.profile_id is not null
  ), quiet as (
    select k.profile_id, k.last_seen, k.device
    from kinds k
    where k.last_seen < now() - interval '3 days' and k.last_seen > now() - interval '30 days'
      and k.os <> 'web'
      and k.context->>'channel' = 'production'
      and exists (select 1 from diag.installs o where o.profile_id = k.profile_id and o.install_id <> k.install_id
                  and o.last_seen > now() - interval '3 days')
      and not exists (select 1 from kinds n where n.profile_id = k.profile_id and n.install_id <> k.install_id
                      and n.os = k.os and n.device = k.device and n.first_seen >= k.last_seen)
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
