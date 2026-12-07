-- A quiet install that a newer install on the same device replaced is not a phone gone quiet
-- (decision 162, amended 2026-12-07; LAN-315). Clearing the app's data or installing it again gives
-- the phone a new install id; the old id never reports again. The warning counted each old id as a
-- phone gone quiet "while another device of the same person still reports", though the device that
-- reports is the same one: 44 of the 47 it counted were old installs of one account on its own phone,
-- emulator and iPhone, each replaced by a newer install on the same device. An install
-- now counts only when no install of the same account on the same device (its model, or its system
-- where no model is known) was first seen after it. The newest install of a device still counts when
-- it goes quiet, and a person's "not an issue" mark (20261114070000_quiet_accounts_ok.sql) still holds.
-- Everything else is as before.

create or replace function diag.ops_quiet_accounts() returns jsonb
language sql stable security definer set search_path = '' as $$
  with installs as (
    select i.install_id, i.profile_id, i.first_seen, i.last_seen, coalesce(i.context->>'os', '') as os,
           coalesce(nullif(i.context->>'model', ''), nullif(i.context->>'os', ''), '?') as device
    from diag.installs i
  ), quiet as (
    select i.profile_id, i.last_seen, i.device
    from installs i
    where i.last_seen < now() - interval '3 days' and i.last_seen > now() - interval '30 days' and i.profile_id is not null
      and i.os <> 'web'
      and exists (select 1 from diag.installs o where o.profile_id = i.profile_id and o.install_id <> i.install_id
                  and o.last_seen > now() - interval '3 days')
      -- Replaced: the same device has a newer install of the same account.
      and not exists (select 1 from installs n where n.profile_id = i.profile_id and n.install_id <> i.install_id
                      and n.os = i.os and n.device = i.device and n.first_seen > i.first_seen)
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
