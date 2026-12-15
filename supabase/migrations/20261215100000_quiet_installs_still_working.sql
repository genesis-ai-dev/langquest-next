-- Silent phones counts a phone only while its work still arrives (LAN-315). The warning meant a
-- phone whose diagnostics stopped while the phone kept working: diagnostics off, or their delivery
-- broken (docs/ops-dashboard-plan.md, Silent phones). It counted every install heard 3 to 30 days
-- ago while another device of the same person still reports, so a phone a person stopped using
-- counted too. On 2026-12-14 it counted 5: none of them sent any work after its diagnostics
-- stopped, and of the 321 phones quiet 3 to 30 days on every account, none did either. Each was a
-- phone put away, an old test phone or an emulator, never a phone with diagnostics off.
--
-- A phone's install id is the deviceId of every event it sends (apps/mobile/src/diagnostics,
-- phoneContext). public.events has no index on device_id or received_at, and building one would
-- lock the log (decision 161). So the count every 10 minutes (diag.ops_uploads_fill, which already
-- reads each stream's new events by sequence number) also keeps each device's last work in a small
-- table, and the warning reads that table. A phone counts as silent only when its work arrived more
-- than a day after its diagnostics last did: with diagnostics on, they follow the work within 10
-- minutes (FLUSH_EVERY_MS). Rows of devices with no work for 60 days leave.

-- Each device's last event, as the server received it.
create table if not exists diag.device_work (
  device_id text primary key,
  last_at timestamptz not null
);
alter table diag.device_work enable row level security;
revoke all on diag.device_work from public, anon, authenticated, service_role;

-- As in 20261211194500_ops_uploads.sql, with one more insert (`w`, each device's last event) and
-- its cleanup.
create or replace function diag.ops_uploads_fill(p_budget integer default 300000) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_started timestamptz := clock_timestamp();
  v_budget bigint := greatest(coalesce(p_budget, 300000), 1000);
  v_done bigint := 0;
  v_streams integer := 0;
  v_recordings bigint := 0;
  v_files bigint := 0;
  v_to bigint;
  v_r bigint;
  v_f bigint;
  v_state text;
  v_message text;
  s record;
begin
  -- One count at a time: a run that finds another still counting leaves it.
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('diag.ops_uploads_fill')) then
    insert into diag.job_runs (job, started_at, ms, outcome, n) values ('ops_uploads', v_started, 0, 'ok', '{"skipped": 1}');
    return '{"skipped":1}'::jsonb;
  end if;
  begin
  for s in
    select c.org_id, c.stream_id, c.next_seq - 1 as top, coalesce(u.seq, 0) as seq
    from public.stream_cursors c left join diag.upload_cursors u on u.org_id = c.org_id and u.stream_id = c.stream_id
    where c.org_id <> '_person' and c.next_seq - 1 > coalesce(u.seq, 0)
    order by c.next_seq - 1 - coalesce(u.seq, 0), c.org_id, c.stream_id
  loop
    exit when v_done >= v_budget;
    v_to := least(s.top, s.seq + (v_budget - v_done));

    with ev as (
      select e.type, e.actor_id, e.received_at, e.id like 'v2:%' as v2, e.payload,
             least(e.received_at,
                   case when e.hlc ~ '^[0-9]{13,15}:' then pg_catalog.to_timestamp(split_part(e.hlc, ':', 1)::bigint / 1000.0)
                        else e.received_at end) as made
      from public.events e
      where e.org_id = s.org_id and e.stream_id = s.stream_id and e.server_seq > s.seq and e.server_seq <= v_to
        and e.type in ('v1.RecordingAdded', 'v1.BlobStored')
    ),
    rec as (
      select actor_id, not v2 as app, received_at, made,
             (received_at at time zone 'utc')::date as aday,
             (made at time zone 'utc')::date as mday,
             extract(hour from made at time zone 'utc')::smallint as mhour,
             case when received_at - made < interval '1 day' then 0
                  when received_at - made < interval '3 days' then 1
                  when received_at - made < interval '7 days' then 3
                  when received_at - made < interval '14 days' then 7 else 14 end::smallint as lag
      from ev where type = 'v1.RecordingAdded'
    ),
    a as (
      insert into diag.upload_arrivals (org_id, stream_id, app, day, lag, n)
      select s.org_id, s.stream_id, app, aday, lag, count(*) from rec group by app, aday, lag
      on conflict (org_id, stream_id, app, day, lag) do update set n = diag.upload_arrivals.n + excluded.n
      returning 1
    ),
    m as (
      insert into diag.upload_recorded (org_id, stream_id, app, day, hour, n)
      select s.org_id, s.stream_id, app, mday, mhour, count(*) from rec group by app, mday, mhour
      on conflict (org_id, stream_id, app, day, hour) do update set n = diag.upload_recorded.n + excluded.n
      returning 1
    ),
    p as (
      insert into diag.upload_people (org_id, stream_id, day, actor_id, app)
      select distinct s.org_id, s.stream_id, aday, actor_id, app from rec
      where actor_id is not null and aday > (now() at time zone 'utc')::date - 60
      on conflict do nothing
      returning 1
    ),
    l as (
      insert into diag.upload_languages (org_id, stream_id, last_arrived_at, last_made_at)
      select s.org_id, s.stream_id, max(received_at), max(made) from rec having count(*) > 0
      on conflict (org_id, stream_id) do update set
        last_arrived_at = greatest(diag.upload_languages.last_arrived_at, excluded.last_arrived_at),
        last_made_at = greatest(diag.upload_languages.last_made_at, excluded.last_made_at)
      returning 1
    ),
    f as (
      insert into diag.upload_files (org_id, stream_id, day, n, bytes)
      select s.org_id, s.stream_id, (received_at at time zone 'utc')::date, count(*),
             coalesce(sum(case when payload->>'size' ~ '^[0-9]{1,15}$' then (payload->>'size')::bigint end), 0)
      from ev where type = 'v1.BlobStored' group by 3
      on conflict (org_id, stream_id, day) do update set
        n = diag.upload_files.n + excluded.n, bytes = diag.upload_files.bytes + excluded.bytes
      returning 1
    ),
    -- Each device's last event of any type, for Silent phones (diag.ops_quiet_accounts).
    w as (
      insert into diag.device_work (device_id, last_at)
      select e.device_id, max(e.received_at) from public.events e
      where e.org_id = s.org_id and e.stream_id = s.stream_id and e.server_seq > s.seq and e.server_seq <= v_to
        and e.id not like 'v2:%'
      group by e.device_id
      on conflict (device_id) do update set last_at = greatest(diag.device_work.last_at, excluded.last_at)
      returning 1
    )
    -- Each insert above runs once whether or not this reads it (a data-modifying WITH).
    select (select count(*) from rec), (select count(*) from ev where type = 'v1.BlobStored') into v_r, v_f;

    insert into diag.upload_cursors (org_id, stream_id, seq, counted_at) values (s.org_id, s.stream_id, v_to, now())
    on conflict (org_id, stream_id) do update set seq = excluded.seq, counted_at = excluded.counted_at;

    v_done := v_done + (v_to - s.seq);
    v_streams := v_streams + 1;
    v_recordings := v_recordings + v_r;
    v_files := v_files + v_f;
  end loop;

  delete from diag.upload_people where day <= (now() at time zone 'utc')::date - 60;
  delete from diag.device_work where last_at < now() - interval '60 days';

  insert into diag.job_runs (job, started_at, ms, outcome, n)
  values ('ops_uploads', v_started, (extract(epoch from clock_timestamp() - v_started) * 1000)::int, 'ok',
          jsonb_build_object('events', v_done, 'streams', v_streams, 'recordings', v_recordings, 'files', v_files));
  return jsonb_build_object('events', v_done, 'streams', v_streams, 'recordings', v_recordings, 'files', v_files);
  exception when query_canceled or others then
    -- What the block did is undone; the run says so, after it, so it stays (20261204110000_job_runs_tell_more.sql).
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    raise warning 'diag.ops_uploads_fill failed: % %', v_state, v_message;
    insert into diag.job_runs (job, started_at, ms, outcome, n, error_class)
    values ('ops_uploads', v_started, (extract(epoch from clock_timestamp() - v_started) * 1000)::int, 'error', '{}', v_state);
    return jsonb_build_object('error', v_state);
  end;
end $$;
revoke all on function diag.ops_uploads_fill(integer) from public, anon, authenticated, service_role;

-- As in 20261208060000_quiet_installs_replaced.sql, with one more condition: the phone's own work
-- arrived more than a day after its diagnostics last did. A phone put away, reinstalled or replaced
-- sends no more work, so it no longer counts.
create or replace function diag.ops_quiet_accounts() returns jsonb
language sql stable security definer set search_path = '' as $$
  with quiet as (
    select i.profile_id, i.last_seen, coalesce(nullif(i.context->>'model', ''), nullif(i.context->>'os', ''), '?') as device
    from diag.installs i
    where i.last_seen < now() - interval '3 days' and i.last_seen > now() - interval '30 days' and i.profile_id is not null
      and coalesce(i.context->>'os', '') <> 'web'
      and exists (select 1 from diag.device_work w where w.device_id = i.install_id and w.last_at > i.last_seen + interval '1 day')
      and exists (select 1 from diag.installs o where o.profile_id = i.profile_id and o.install_id <> i.install_id
                  and o.last_seen > now() - interval '3 days')
      and not exists (select 1 from diag.installs n where n.profile_id = i.profile_id and n.install_id <> i.install_id
                  and coalesce(n.context->>'os', '') = coalesce(i.context->>'os', '')
                  and coalesce(nullif(n.context->>'model', ''), nullif(n.context->>'os', ''), '?')
                    = coalesce(nullif(i.context->>'model', ''), nullif(i.context->>'os', ''), '?')
                  and n.first_seen > i.first_seen and n.first_seen >= i.last_seen - interval '1 day')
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
