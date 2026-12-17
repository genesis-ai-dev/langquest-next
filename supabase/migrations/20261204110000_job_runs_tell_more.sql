-- Job runs tell more (docs/diagnostics.md "The server", docs/server-jobs.md):
-- what an audit of diag.job_runs found the server's jobs left out or misread.
--
-- 1. diag.numbers keeps a run's failures first: it kept 40 keys in
--    alphabetical order, so the Worker's request tally lost its late routes'
--    5xx (`record_blob_5xx`, `webhook_5xx`). Now `_5xx` and `_429` keys go
--    first, and up to 100 keys are kept (at most about 6 KB a run).
-- 2. diag.jobs: `stale` is measured from the end of the last good run, not
--    its start (the import's nightly whole read takes up to five hours), and
--    does not fire while the job tick last found a run of the job going
--    within its time limit (its `job_starts` run's `running_<job>`; a run
--    past its limit is `overdue_<job>` and does not hold it off). A new column,
--    `partial_streak`, counts the runs since the last `ok`, so a job that only
--    ever half-works shows. Its other columns are as before.
-- 3. The database's own jobs (ops.purge_snapshots, diag.daily_fill,
--    diag.ops_cache_fill) record a failure: the run's insert used to roll back
--    with the error, leaving nothing. Now the error is caught, an `error` run
--    with its SQLSTATE written, and the function returns `{"error": …}`
--    instead of raising, so the row stays; pg_cron then counts the call as
--    succeeded, and the postgres log has the error as a WARNING. A run that
--    finds another still going (the advisory lock held) writes an `ok` run
--    with `skipped: 1`, where it wrote nothing.

-- ---- 1. the numbers a run keeps ----------------------------------------------------------

-- Restated from 20261016010000_diag_jobs.sql: failures first, then the rest
-- in order, at most 100. create or replace keeps its grants.
create or replace function diag.numbers(p jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(key, round(greatest(-1e12, least(1e12, value::text::numeric)))), '{}'::jsonb)
  from (
    select e.key, e.value from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e
    where e.key ~ '^[A-Za-z][A-Za-z0-9_]{0,39}$' and jsonb_typeof(e.value) = 'number'
    order by e.key ~ '_(5xx|429)$' desc, e.key
    limit 100
  ) x
$$;

-- ---- 2. reading the jobs ----------------------------------------------------------------

-- Restated from 20261201190000_job_runs_name_the_account.sql with
-- `partial_streak`. A new column changes what it returns, so the old one
-- goes first, and with it its grants, given again below: diag_reader's, and
-- claude_reader's (20261121194800_claude_readers.sql gave it every diag
-- function diag_reader may run). ops.user_issue_server reads its columns by
-- name. `counted` is not materialized, so each job's lookups use the
-- (job, started_at) index instead of a copy of every run.
drop function if exists diag.jobs(interval);
create function diag.jobs(p_since interval default interval '2 days')
returns table (
  job text, every interval, runs bigint, failures bigint, partials bigint, streak bigint,
  last_at timestamptz, last_outcome text, last_error_class text, last_ok_at timestamptz,
  p95_ms numeric, totals jsonb, orgs bigint, stale boolean, partial_streak bigint
)
language sql stable security definer set search_path = diag, pg_catalog as $$
  with counted as not materialized (
    select r.* from diag.job_runs r
    where r.profile_id is null
       or not exists (select 1 from ops.watch_ignored w where w.profile_id = r.profile_id)
  )
  select
    s.job, s.every, w.runs, w.failures, w.partials,
    (select count(*) from counted x where x.job = s.job and x.started_at > coalesce(ok.at, '-infinity'::timestamptz)),
    last.started_at, last.outcome, last.error_class, ok.at,
    w.p95, w.totals, w.orgs,
    s.every is not null and last.started_at is not null
      and coalesce(ok.ended, '-infinity'::timestamptz) < now() - (2 * s.every + s.slack)
      and not coalesce(tick.going, false),
    (select count(*) from counted x where x.job = s.job and x.started_at > coalesce(good.at, '-infinity'::timestamptz))
  from diag.job_schedule s
  -- The last run that was not an error: when it started (last_ok_at, as before) and when it ended.
  left join lateral (
    select r.started_at as at, r.started_at + r.ms * interval '1 millisecond' as ended
    from counted r where r.job = s.job and r.outcome <> 'error'
    order by r.started_at desc limit 1
  ) ok on true
  -- The last run that did all its work.
  left join lateral (
    select max(r.started_at) as at from counted r where r.job = s.job and r.outcome = 'ok'
  ) good on true
  left join lateral (
    select r.started_at, r.outcome, r.error_class from counted r where r.job = s.job order by r.started_at desc limit 1
  ) last on true
  left join lateral (
    select count(*) as runs,
           count(*) filter (where r.outcome = 'error') as failures,
           count(*) filter (where r.outcome = 'partial') as partials,
           round(percentile_cont(0.95) within group (order by r.ms)::numeric) as p95,
           diag.totals(array_agg(r.n)) as totals,
           count(distinct r.org_id) as orgs
    from counted r where r.job = s.job and r.started_at > now() - p_since
  ) w on true
  -- What the job tick last said of this job, within the time `stale` allows
  -- (apps/web/worker/jobsModel.ts startsRun): going within its time limit, or
  -- started, past its limit, or not started.
  left join lateral (
    select t.n ? ('running_' || s.job) as going
    from counted t
    where t.job = 'job_starts' and s.every is not null and t.started_at > now() - (2 * s.every + s.slack)
      and t.n ?| array['started_' || s.job, 'running_' || s.job, 'overdue_' || s.job, 'failed_' || s.job]
    order by t.started_at desc limit 1
  ) tick on true
  order by s.job
$$;
revoke all on function diag.jobs(interval) from public;
grant execute on function diag.jobs(interval) to diag_reader, claude_reader;

-- ---- 3. the database's own jobs --------------------------------------------------------

-- Restated from 20261106120000_snapshot_window_and_copies.sql: the same
-- purge, inside a block that records its failure, and a run when skipped.
create or replace function ops.purge_snapshots(p_snapshots int default 20, p_rows int default 200000) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_started timestamptz := clock_timestamp();
  v record;
  v_gone int := 0;
  v_rows bigint := 0;
  v_staged int;
  v_result jsonb;
  v_state text;
  v_message text;
begin
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('ops.purge_snapshots')) then
    insert into diag.job_runs (job, started_at, ms, outcome, n) values ('snapshot_purge', v_started, 0, 'ok', '{"skipped": 1}');
    return '{"skipped":true}'::jsonb;
  end if;
  begin
    delete from public.snapshot_units_staged s where s.staged_at < now() - interval '1 day';
    get diagnostics v_staged = row_count;
    for v in
      with on_phones as (
        select distinct i.context->>'reducerVersion' as version from diag.installs i
        where i.last_seen > now() - interval '14 days' and coalesce(i.context->>'channel', '') <> 'development'
      ), placed as (
        select s.org_id, s.stream_id, s.reducer_version, s.server_seq, s.created_at, s.superseded_at, s.chunks,
          row_number() over newest_first as place,
          min(s.created_at) over (newest_first rows between unbounded preceding and 1 preceding) as oldest_newer,
          max(s.reducer_version) over (partition by s.org_id, s.stream_id) as top_version
        from public.snapshots s
        window newest_first as (partition by s.org_id, s.stream_id, s.reducer_version order by s.server_seq desc)
      )
      select p.org_id, p.stream_id, p.reducer_version, p.server_seq, p.chunks from placed p
      where (p.place > 1 and (p.oldest_newer < now() - interval '6 hours' or p.place > 30)
             and not exists (select 1 from public.snapshot_units u
                             where u.org_id = p.org_id and u.stream_id = p.stream_id and u.reducer_version = p.reducer_version
                               and u.server_seq = p.server_seq and u.kind = 'shared' and u.id = ''))
         or (p.place = 1 and p.reducer_version < p.top_version and p.superseded_at < now() - interval '14 days'
             and (p.superseded_at < now() - interval '45 days'
                  or not exists (select 1 from on_phones o where o.version = p.reducer_version::text)))
      order by p.created_at
      limit greatest(p_snapshots, 0)
    loop
      exit when v_gone > 0 and v_rows >= p_rows;
      v_rows := v_rows + coalesce(v.chunks, 0) + (
        select count(*) from public.snapshot_units u
        where u.org_id = v.org_id and u.stream_id = v.stream_id and u.reducer_version = v.reducer_version and u.server_seq = v.server_seq);
      delete from public.snapshots s
      where s.org_id = v.org_id and s.stream_id = v.stream_id and s.reducer_version = v.reducer_version and s.server_seq = v.server_seq;
      v_gone := v_gone + 1;
    end loop;
    v_result := jsonb_build_object('snapshots', v_gone, 'rows', v_rows, 'staged', v_staged);
    insert into diag.job_runs (job, started_at, ms, outcome, n)
    values ('snapshot_purge', v_started, (extract(epoch from clock_timestamp() - v_started) * 1000)::int, 'ok', v_result);
    return v_result;
  exception when query_canceled or others then
    -- What the block did is undone; the run says so, after it, so it stays.
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    raise warning 'ops.purge_snapshots failed: % %', v_state, v_message;
    insert into diag.job_runs (job, started_at, ms, outcome, n, error_class)
    values ('snapshot_purge', v_started, (extract(epoch from clock_timestamp() - v_started) * 1000)::int, 'error', '{}', v_state);
    return jsonb_build_object('error', v_state);
  end;
end $$;
revoke all on function ops.purge_snapshots(int, int) from public, anon, authenticated, service_role;

-- Restated from 20261117060000_diag_daily.sql: the same count, inside a
-- block that records its failure, and a run when skipped.
create or replace function diag.daily_fill(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_started timestamptz := clock_timestamp();
  v_hour timestamptz := pg_catalog.date_trunc('hour', p_now, 'UTC');
  v_day timestamptz := pg_catalog.date_trunc('day', p_now, 'UTC');
  v_hours int := 2;
  v_days int := 0;
  v_rows int := 0;
  v_b timestamptz;
  v_sizes jsonb;
  v_result jsonb;
  v_state text;
  v_message text;
begin
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('diag.daily_fill')) then
    insert into diag.job_runs (job, started_at, ms, outcome, n) values ('daily_totals', v_started, 0, 'ok', '{"skipped": 1}');
    return '{"skipped":true}'::jsonb;
  end if;
  begin
    v_rows := v_rows + diag.daily_refill('hour', v_hour - interval '1 hour', v_hour + interval '1 hour');

    -- Today and yesterday, at most once in 50 minutes: yesterday's late arrivals land in it.
    if not exists (select 1 from diag.daily_filled f where f.step = 'day' and f.at = v_day and f.filled_at > p_now - interval '50 minutes') then
      v_rows := v_rows + diag.daily_refill('day', v_day - interval '1 day', v_day + interval '1 day');
      v_days := 2;
    end if;

    -- Days with raw records (the last 89) and hours of the last 14 days that were never counted, newest first.
    for v_b in
      select b from pg_catalog.generate_series(v_day - interval '89 days', v_day - interval '2 days', interval '1 day') b
      where not exists (select 1 from diag.daily_filled f where f.step = 'day' and f.at = b)
      order by b desc limit diag.daily_backfill_days()
    loop
      v_rows := v_rows + diag.daily_refill('day', v_b, v_b + interval '1 day');
      v_days := v_days + 1;
    end loop;
    for v_b in
      select b from pg_catalog.generate_series(v_hour - interval '14 days', v_hour - interval '2 hours', interval '1 hour') b
      where not exists (select 1 from diag.daily_filled f where f.step = 'hour' and f.at = b)
      order by b desc limit diag.daily_backfill_hours()
    loop
      v_rows := v_rows + diag.daily_refill('hour', v_b, v_b + interval '1 hour');
      v_hours := v_hours + 1;
    end loop;

    -- The database's size now, for today: the fold canary's nightly sizes give the days before.
    v_sizes := diag.ops_sizes();
    insert into diag.daily (day, part, metric, key, value)
    select (v_day at time zone 'UTC')::date, 'capacity', m.metric, '', m.v
    from (values ('db_bytes', (v_sizes->>'dbBytes')::numeric), ('events_bytes', (v_sizes->>'eventsBytes')::numeric),
                 ('snapshots_bytes', (v_sizes->>'snapshotsBytes')::numeric)) m(metric, v)
    where m.v is not null
    on conflict (part, metric, day, key) do update set value = greatest(diag.daily.value, excluded.value);
    perform diag.monthly_refill(v_day);

    delete from diag.hourly h where h.hour < v_hour - interval '14 days';
    delete from diag.daily_filled f where f.step = 'hour' and f.at < v_hour - interval '14 days';

    v_result := jsonb_build_object('hours', v_hours, 'days', v_days, 'rows', v_rows);
    insert into diag.job_runs (job, started_at, ms, outcome, n)
    values ('daily_totals', v_started, (extract(epoch from clock_timestamp() - v_started) * 1000)::int, 'ok', v_result);
    return v_result;
  exception when query_canceled or others then
    -- What the block did is undone; the run says so, after it, so it stays.
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    raise warning 'diag.daily_fill failed: % %', v_state, v_message;
    insert into diag.job_runs (job, started_at, ms, outcome, n, error_class)
    values ('daily_totals', v_started, (extract(epoch from clock_timestamp() - v_started) * 1000)::int, 'error', '{}', v_state);
    return jsonb_build_object('error', v_state);
  end;
end $$;
revoke all on function diag.daily_fill(timestamptz) from public, anon, authenticated, service_role;

-- Restated from 20261117200000_ops_phone_counts.sql: the same count, inside
-- a block that records its failure, and a run when skipped.
create or replace function diag.ops_cache_fill() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_started timestamptz := clock_timestamp();
  v_from timestamptz;
  v_t timestamptz;
  v_v jsonb;
  v_n jsonb;
  v_ms integer;
  v_part text;
  v_state text;
  v_message text;
begin
  -- One count at a time: a run that finds another still counting leaves it.
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('diag.ops_cache_fill')) then
    insert into diag.job_runs (job, started_at, ms, outcome, n) values ('ops_counts', v_started, 0, 'ok', '{"skipped": 1}');
    return '{"skipped":true}'::jsonb;
  end if;
  begin
    -- The records since the last count, and 15 minutes before it for records
    -- that commit late; the first time, all 90 days.
    v_from := coalesce((select c.counted_at from diag.ops_cache c where c.part = 'fleet') - interval '15 minutes',
                       now() - interval '90 days');
    v_n := diag.install_facts_add(v_from);

    foreach v_part in array array['clients', 'fleet'] loop
      v_t := clock_timestamp();
      v_v := case v_part when 'clients' then diag.ops_clients() else diag.ops_fleet() - 'stuck' end;
      v_ms := (extract(epoch from clock_timestamp() - v_t) * 1000)::int;
      v_n := v_n || jsonb_build_object(v_part || 'Ms', v_ms);
      insert into diag.ops_cache (part, counted_at, ms, v) values (v_part, now(), v_ms, v_v)
      on conflict (part) do update set counted_at = excluded.counted_at, ms = excluded.ms, v = excluded.v;
    end loop;

    insert into diag.job_runs (job, started_at, ms, outcome, n)
    values ('ops_counts', v_started, (extract(epoch from clock_timestamp() - v_started) * 1000)::int, 'ok', v_n);
    return v_n;
  exception when query_canceled or others then
    -- What the block did is undone; the run says so, after it, so it stays.
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    raise warning 'diag.ops_cache_fill failed: % %', v_state, v_message;
    insert into diag.job_runs (job, started_at, ms, outcome, n, error_class)
    values ('ops_counts', v_started, (extract(epoch from clock_timestamp() - v_started) * 1000)::int, 'error', '{}', v_state);
    return jsonb_build_object('error', v_state);
  end;
end $$;
revoke all on function diag.ops_cache_fill() from public, anon, authenticated, service_role;
