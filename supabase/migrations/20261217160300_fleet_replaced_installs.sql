-- The fleet's counts of what installs run leave out the ones a newer install replaced (LAN-422),
-- with the rule diag.ops_quiet_accounts took for LAN-315 (migration *_quiet_installs_replaced.sql).
-- A phone gets a new install id when its app data goes: a reinstall, a cleared app, a new
-- development build. The old id keeps its last context, with its build and reducer, for the week
-- the counts read. So after a reducer change, a phone reinstalled with the new build kept the line
-- "installs ... still run an older reducer: they need a store update" (fleetAlerts,
-- apps/admin/src/sources/ops.ts) up for a week, and the phones below the next version floor
-- (version-floor-soon, from `builds`) counted it too. On 2026-12-11, 8 of the 15 installs heard
-- this week on reducer 27 had a newer install of the same account on the same kind of device.
--
-- `builds`, `versions` and `web` say how many installs run a build, a reducer or a commit, so they
-- read `current_installs`: the installs no newer one replaced. `updates` (a crash on an update the replaced
-- install ran is still a crash), `firstDownloads` and `toMap` read records, and stay as they were.
-- The rest of the function is migration 20261118234300_first_download_wait.sql's, word for word.

create or replace function diag.ops_fleet() returns jsonb
language sql stable security definer set search_path = '' as $$
with seen as (select install_id, profile_id, first_seen, context, last_seen from diag.installs where last_seen > now() - interval '14 days'),
-- Replaced: the same account has a newer install on the same kind of device (the same system and
-- model, or the same system where it gives no model) that started at most a day before this one
-- was last heard (diag.ops_quiet_accounts' rule).
current_installs as (
  select s.install_id, s.context, s.last_seen from seen s
  where not exists (select 1 from diag.installs n where n.profile_id = s.profile_id and n.install_id <> s.install_id
                    and coalesce(n.context->>'os', '') = coalesce(s.context->>'os', '')
                    and coalesce(nullif(n.context->>'model', ''), nullif(n.context->>'os', ''), '?')
                      = coalesce(nullif(s.context->>'model', ''), nullif(s.context->>'os', ''), '?')
                    and n.first_seen > s.first_seen and n.first_seen >= s.last_seen - interval '1 day')
)
select jsonb_build_object(
  'builds', (select coalesce(jsonb_agg(jsonb_build_object('platform', x.os, 'version', x.v, 'reducers', x.rv, 'day', x.d, 'week', x.w, 'fortnight', x.f) order by x.os, x.v desc), '[]'::jsonb)
    from (select coalesce(context->>'os', '?') as os, coalesce(context->>'appVersion', '?') as v, string_agg(distinct context->>'reducerVersion', ', ') as rv,
                 count(*) filter (where last_seen > now() - interval '1 day') as d, count(*) filter (where last_seen > now() - interval '7 days') as w, count(*) as f
          from current_installs where coalesce(context->>'channel', '') <> 'development' and coalesce(context->>'os', '') <> 'web' group by 1, 2) x),
  'updates', (select coalesce(jsonb_agg(jsonb_build_object('update', x.up, 'runtime', x.rt, 'channel', x.ch, 'installs', x.i,
      'crashed', x.cr, 'firstSeen', x.fs, 'lastSeen', x.ls) order by x.fs desc), '[]'::jsonb)
    from (select u.update_key as up, max(s.context->>'runtimeVersion') as rt, max(s.context->>'channel') as ch,
                 count(*) as i, count(*) filter (where u.crashed_at > now() - interval '14 days') as cr,
                 min(u.first_at) as fs, max(u.last_at) as ls
          from diag.install_updates u left join seen s using (install_id)
          where u.last_at > now() - interval '14 days'
          group by 1 order by min(u.first_at) desc limit 12) x),
  'versions', (select coalesce(jsonb_agg(jsonb_build_object('reducer', x.rv, 'protocol', x.pv, 'installs', x.c) order by x.c desc), '[]'::jsonb)
    from (select context->>'reducerVersion' as rv, context->>'protocolVersion' as pv, count(*) as c
          from current_installs where last_seen > now() - interval '7 days' group by 1, 2) x),
  'web', (select coalesce(jsonb_agg(jsonb_build_object('commit', x.cm, 'installs', x.c) order by x.c desc), '[]'::jsonb)
    from (select context->>'runtimeVersion' as cm, count(*) as c from current_installs
          where context->>'channel' = 'web' and last_seen > now() - interval '7 days' group by 1 limit 10) x),
  -- An open's time is its download time: without the wait (diag.open_wait_ms). slow counts the
  -- ones over 15 minutes, the line's limit (FIRST_DOWNLOAD_SLOW_MS, apps/admin/src/sources/ops.ts).
  'toMap', (select coalesce(jsonb_agg(jsonb_build_object('day', x.d, 'kind', x.k, 'count', x.c, 'p50Ms', x.p50, 'p95Ms', x.p95,
      'slow', x.slow, 'waited', x.waited, 'waitMaxMs', x.wmax) order by x.d, x.k), '[]'::jsonb)
    from (select to_char(date_trunc('day', received_at), 'YYYY-MM-DD') as d, k, count(*) as c,
                 round(percentile_cont(0.5) within group (order by v)) as p50, round(percentile_cont(0.95) within group (order by v)) as p95,
                 count(*) filter (where v > 900000) as slow,
                 case when k = 'open' then count(*) filter (where wait > 0) end as waited, round(max(wait) filter (where wait > 0)) as wmax
          from (select o.received_at, 'open' as k, o.ms - o.wait as v, o.wait
                from (select received_at, (n->>'ms')::numeric as ms, diag.open_wait_ms(install_id, org_id, stream_id, at, (n->>'ms')::numeric) as wait
                      from diag.records where kind = 'open' and n ? 'ms' and diag.first_download(org_id, stream_id, t) and received_at > now() - interval '14 days') o
                union all
                select received_at, 'fill', (n->>'msToMap')::numeric, null
                from diag.records where kind = 'fill' and received_at > now() - interval '14 days' and t->>'event' = 'start') q
          where v is not null group by 1, 2) x),
  'firstDownloads', (select coalesce(jsonb_agg(jsonb_build_object('day', x.d, 'what', x.w, 'reason', x.re, 'count', x.c, 'installs', x.i) order by x.d desc, x.c desc, x.w, x.re), '[]'::jsonb)
    from (select to_char(date_trunc('day', q.received_at), 'YYYY-MM-DD') as d, q.w, q.re, count(*) as c, count(distinct q.install_id) as i
          from (select r.received_at, r.install_id, r.t->>'event' as w, coalesce(r.t->>'reason', '?') as re
                from diag.records r left join seen s using (install_id)
                where r.kind = 'fill' and r.received_at > now() - interval '14 days'
                  and coalesce(s.context->>'channel', '') <> 'development' and r.t->>'event' in ('fallback', 'restart')
                union all
                -- The organization's and a person's streams never have a snapshot, so only a language's says anything.
                select r.received_at, r.install_id, 'no_snapshot', coalesce(s.context->>'reducerVersion', '?')
                from diag.records r left join seen s using (install_id)
                where r.kind = 'snapshot' and r.received_at > now() - interval '14 days'
                  and coalesce(s.context->>'channel', '') <> 'development'
                  and r.t->>'outcome' = 'none' and r.stream_id <> '_org' and r.org_id <> '_person') q
          group by 1, 2, 3 order by 1 desc, 4 desc limit 40) x),
  'stuck', diag.ops_stuck()
);
$$;
revoke all on function diag.ops_fleet() from public, anon, authenticated, service_role;
