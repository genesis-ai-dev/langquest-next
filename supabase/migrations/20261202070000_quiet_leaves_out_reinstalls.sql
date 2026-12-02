-- Quiet installs leave out reinstalls (LAN-315). The warning "Phones went quiet" counts an
-- install quiet when nothing came from it for 3 days while another install of the same
-- account still reports, and reads that as diagnostics off or delivery broken. Decision 162
-- (amended 2026-11-05) already says why most of them are not: a reinstall leaves its old
-- install quiet. On 2026-12-02 all 34 installs behind the warning were one team member's test
-- phones and emulators, each build installed afresh, and 33 of them had a newer install of the
-- same account on the same kind of device, first heard from after the old one went quiet.
--
-- Such an install is replaced, not silent: the same account on the same system and model
-- (the system alone where there is no model) started again and reports. It leaves the count.
-- A second device of the same account that was already there when this one went quiet, a
-- different model, or a browser does not replace it, so a phone that stops sending while the
-- person's other phone or browser goes on still counts. The marks (ops.quiet_accounts_ok) stay
-- as they were.
create or replace function diag.ops_quiet_accounts() returns jsonb
language sql stable security definer set search_path = '' as $$
  with quiet as (
    select i.profile_id, i.last_seen, coalesce(nullif(i.context->>'model', ''), nullif(i.context->>'os', ''), '?') as device
    from diag.installs i
    where i.last_seen < now() - interval '3 days' and i.last_seen > now() - interval '30 days' and i.profile_id is not null
      and coalesce(i.context->>'os', '') <> 'web'
      and exists (select 1 from diag.installs o where o.profile_id = i.profile_id and o.install_id <> i.install_id
                  and o.last_seen > now() - interval '3 days')
      -- Reinstalled: a newer install of the same account on the same kind of device.
      and not exists (select 1 from diag.installs n where n.profile_id = i.profile_id and n.install_id <> i.install_id
                      and n.first_seen >= i.last_seen
                      and coalesce(n.context->>'os', '') = coalesce(i.context->>'os', '')
                      and coalesce(n.context->>'model', '') = coalesce(i.context->>'model', ''))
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
