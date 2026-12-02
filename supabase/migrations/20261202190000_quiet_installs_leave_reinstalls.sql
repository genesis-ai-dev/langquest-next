-- A reinstall is not a phone gone quiet (LAN-315; decision 162, amended 2026-12-02). Each
-- reinstall, a cleared app or a new store build put on a test phone by hand starts a new install,
-- and the old one stops reporting. diag.ops_quiet_accounts counted every old one: on 2026-12-02
-- all 34 installs behind the "Phones went quiet" warning were one account's reinstalls on the same
-- phones, and the warning stayed on for days. An install that a later install of the same account
-- on the same kind of device (system and model) replaced is left out: the new install first
-- reported at or after the old one's last report. A second phone of the same model that runs at
-- the same time still counts when it goes quiet. The rest of the function is unchanged.

create or replace function diag.ops_quiet_accounts() returns jsonb
language sql stable security definer set search_path = '' as $$
  with quiet as (
    select i.profile_id, i.last_seen, coalesce(nullif(i.context->>'model', ''), nullif(i.context->>'os', ''), '?') as device
    from diag.installs i
    where i.last_seen < now() - interval '3 days' and i.last_seen > now() - interval '30 days' and i.profile_id is not null
      and coalesce(i.context->>'os', '') <> 'web'
      and exists (select 1 from diag.installs o where o.profile_id = i.profile_id and o.install_id <> i.install_id
                  and o.last_seen > now() - interval '3 days')
      and not exists (select 1 from diag.installs r where r.profile_id = i.profile_id and r.install_id <> i.install_id
                      and coalesce(r.context->>'os', '') = coalesce(i.context->>'os', '')
                      and coalesce(r.context->>'model', '') = coalesce(i.context->>'model', '')
                      and r.first_seen >= i.last_seen)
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
