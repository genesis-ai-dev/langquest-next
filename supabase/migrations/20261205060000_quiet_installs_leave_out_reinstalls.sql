-- Phones went quiet (LAN-315): the warning counted reinstalls and developers' builds as silent
-- phones. On 2026-12-05 all 41 quiet installs behind it were one account's: 36 old installs on two
-- phones whose newer install of the app on the same phone still reported, 3 on a development build
-- (no update channel), and 2 others. A reinstall (or a cleared app) starts a new install id
-- (packages/sync/src/device.ts), so the old one goes quiet while the phone itself still reports;
-- and a build off the production channel is a developer (docs/diagnostics.md, "Who hit it").
-- Neither is diagnostics off or delivery broken, which is what the warning is for.
--
-- A quiet install now also needs:
-- - the production channel; and
-- - no newer install of the same account on the same kind of phone (the same system and model, or
--   the same system and version where the phone gives no model, as iOS does) that started after it
--   stopped, give or take a day, and still reports. Two phones of one model in use at the same time
--   still count: the other started before this one stopped.
-- The rest of the function is as in 20261114070000_quiet_accounts_ok.sql.
create or replace function diag.ops_quiet_accounts() returns jsonb
language sql stable security definer set search_path = '' as $$
  with quiet as (
    select i.profile_id, i.last_seen, coalesce(nullif(i.context->>'model', ''), nullif(i.context->>'os', ''), '?') as device
    from diag.installs i
    where i.last_seen < now() - interval '3 days' and i.last_seen > now() - interval '30 days' and i.profile_id is not null
      and coalesce(i.context->>'os', '') <> 'web'
      and i.context->>'channel' = 'production'
      and exists (select 1 from diag.installs o where o.profile_id = i.profile_id and o.install_id <> i.install_id
                  and o.last_seen > now() - interval '3 days')
      and not exists (select 1 from diag.installs r where r.profile_id = i.profile_id and r.install_id <> i.install_id
                  and r.last_seen > now() - interval '3 days' and r.first_seen > i.last_seen - interval '1 day'
                  and r.context->>'os' = i.context->>'os'
                  and coalesce(nullif(r.context->>'model', ''), r.context->>'osVersion', '')
                    = coalesce(nullif(i.context->>'model', ''), i.context->>'osVersion', ''))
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
