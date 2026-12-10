-- Job runs tell more (migration 20261204110000_job_runs_tell_more.sql,
-- docs/diagnostics.md "The server"): a run keeps its failures' numbers
-- first; diag.jobs measures `stale` from the end of the last good run, holds
-- it off while the job tick last found a run going within its time limit and
-- not past it, and counts `partial_streak`; the database's own jobs leave an
-- `error` run with the SQLSTATE when they fail; diag.jobs keeps its grants.
-- Run by `npm run db:test`. Repeatable; every write rolls back.
\set ON_ERROR_STOP on
begin;

-- Jobs of this smoke's own, so the database's real runs count for nothing here.
insert into diag.job_schedule (job, every, slack, runs_on) values
  ('jr_long', interval '15 minutes', interval '30 minutes', 'server/jobRunsSmoke.sql'),
  ('jr_going', interval '5 minutes', interval '10 minutes', 'server/jobRunsSmoke.sql'),
  ('jr_partial', interval '10 minutes', interval '0', 'server/jobRunsSmoke.sql');

-- 1. A run's numbers: failures first, then the rest in order, at most 100, well under 8 KB.
do $$
declare v jsonb; big jsonb;
begin
  v := diag.numbers((select jsonb_object_agg('k' || lpad(g::text, 3, '0'), g) from generate_series(1, 120) g)
    || '{"zz_route_5xx": 3, "zz_route_429": 2, "zz_route_2xx": 1}'::jsonb);
  if not (v ? 'zz_route_5xx' and v ? 'zz_route_429') then raise exception 'a 5xx or 429 count was dropped: %', v; end if;
  if v ? 'zz_route_2xx' or v ? 'k099' or not v ? 'k098' or not v ? 'k001' then raise exception 'the rest should follow in order: %', v; end if;
  if (select count(*) from jsonb_object_keys(v)) <> 100 then raise exception 'a run keeps 100 numbers: %', v; end if;
  big := diag.numbers((select jsonb_object_agg(rpad('k' || g, 40, 'x'), 1e12::numeric) from generate_series(1, 150) g));
  if pg_column_size(big) > 8192 then raise exception 'the most a run keeps is % bytes', pg_column_size(big); end if;
  -- As before: a string, a nested object or a bad key is dropped.
  if diag.numbers('{"ok": 1.4, "note": "free text", "bad key": 1, "nested": {"a": 1}}') <> '{"ok": 1}'::jsonb then
    raise exception 'numbers only';
  end if;
end $$;

-- 2. Stale from a run's end: a good run two hours long that ended 20 minutes
-- ago is fresh against a 15-minute schedule with 30 minutes of slack, though
-- it started two hours ago.
insert into diag.job_runs (job, started_at, ms, outcome, n) values
  ('jr_long', now() - interval '2 hours', 100 * 60 * 1000, 'ok', '{}');
do $$
declare r record;
begin
  select * into r from diag.jobs() j where j.job = 'jr_long';
  if r.stale then raise exception 'a long run that ended 20 minutes ago is not stale: %', to_jsonb(r); end if;
  if r.last_ok_at > now() - interval '119 minutes' then raise exception 'last_ok_at is still when it started: %', r.last_ok_at; end if;
end $$;

-- 3. While a run is going: the last good run ended an hour ago, against 20
-- minutes. A tick that found it running 30 minutes ago is too old to count;
-- one 3 minutes ago holds `stale` off; one since that found it past its
-- time limit (hung), or only started it, does not.
insert into diag.job_runs (job, started_at, ms, outcome, n) values
  ('jr_going', now() - interval '61 minutes', 1000, 'ok', '{}'),
  ('job_starts', now() - interval '30 minutes', 10, 'ok', '{"running": 1, "running_jr_going": 1}');
do $$
declare r record;
begin
  select * into r from diag.jobs() j where j.job = 'jr_going';
  if not r.stale then raise exception 'a tick older than the slack should not hold stale off: %', to_jsonb(r); end if;
  insert into diag.job_runs (job, started_at, ms, outcome, n) values
    ('job_starts', now() - interval '3 minutes', 10, 'ok', '{"running": 1, "running_jr_going": 1}');
  select * into r from diag.jobs() j where j.job = 'jr_going';
  if r.stale then raise exception 'a run the tick found going is not stale: %', to_jsonb(r); end if;
  -- Another job's tick says nothing of this one.
  insert into diag.job_runs (job, started_at, ms, outcome, n) values
    ('job_starts', now() - interval '2 minutes', 10, 'ok', '{"started": 1, "started_projection": 1}');
  select * into r from diag.jobs() j where j.job = 'jr_going';
  if r.stale then raise exception 'another job''s tick changed this one: %', to_jsonb(r); end if;
  insert into diag.job_runs (job, started_at, ms, outcome, n) values
    ('job_starts', now() - interval '1 minute', 10, 'ok', '{"running": 1, "overdue": 1, "overdue_jr_going": 1}');
  select * into r from diag.jobs() j where j.job = 'jr_going';
  if not r.stale then raise exception 'a run past its time limit should not hold stale off: %', to_jsonb(r); end if;
  insert into diag.job_runs (job, started_at, ms, outcome, n) values
    ('job_starts', now() - interval '30 seconds', 10, 'ok', '{"started": 1, "started_jr_going": 1}');
  select * into r from diag.jobs() j where j.job = 'jr_going';
  if not r.stale then raise exception 'a start is not a run known to be going: %', to_jsonb(r); end if;
end $$;

-- 4. partial_streak: the runs since the last `ok`, whatever they were.
insert into diag.job_runs (job, started_at, ms, outcome, n, error_class) values
  ('jr_partial', now() - interval '50 minutes', 10, 'ok', '{}', null),
  ('jr_partial', now() - interval '40 minutes', 10, 'partial', '{}', 'http_5xx'),
  ('jr_partial', now() - interval '30 minutes', 10, 'error', '{}', 'TypeError'),
  ('jr_partial', now() - interval '20 minutes', 10, 'partial', '{}', 'http_5xx');
do $$
declare r record;
begin
  select * into r from diag.jobs() j where j.job = 'jr_partial';
  if r.partial_streak <> 3 or r.streak <> 0 or r.partials <> 2 or r.failures <> 1 or r.last_outcome <> 'partial' then
    raise exception 'partial_streak: %', to_jsonb(r);
  end if;
  insert into diag.job_runs (job, started_at, ms, outcome, n) values ('jr_partial', now() - interval '10 minutes', 10, 'ok', '{}');
  select * into r from diag.jobs() j where j.job = 'jr_partial';
  if r.partial_streak <> 0 then raise exception 'an ok run ends the partial streak: %', to_jsonb(r); end if;
end $$;

-- 5. The database's own jobs: a failure leaves an `error` run with its
-- SQLSTATE and returns instead of raising, so the run is not rolled back
-- with it; what the job had done is undone.
create or replace function diag.ops_clients() returns jsonb language plpgsql as $$
begin
  raise exception 'jobRunsSmoke: the count fails' using errcode = '22012';
end $$;
do $$
declare r jsonb; v record; cached timestamptz := (select counted_at from diag.ops_cache where part = 'clients');
begin
  r := diag.ops_cache_fill();
  if r <> '{"error": "22012"}'::jsonb then raise exception 'ops_cache_fill should answer its error: %', r; end if;
  select * into v from diag.job_runs where job = 'ops_counts' order by id desc limit 1;
  if v.outcome <> 'error' or v.error_class <> '22012' or v.n <> '{}'::jsonb then raise exception 'ops_counts run: %', to_jsonb(v); end if;
  if (select counted_at from diag.ops_cache where part = 'clients') is distinct from cached then raise exception 'a failed count changed the cache'; end if;
end $$;
create or replace function diag.ops_sizes() returns jsonb language plpgsql as $$
begin
  raise exception 'jobRunsSmoke: sizes fail' using errcode = '53100';
end $$;
do $$
declare r jsonb; v record;
begin
  r := diag.daily_fill();
  if r <> '{"error": "53100"}'::jsonb then raise exception 'daily_fill should answer its error: %', r; end if;
  select * into v from diag.job_runs where job = 'daily_totals' order by id desc limit 1;
  if v.outcome <> 'error' or v.error_class <> '53100' then raise exception 'daily_totals run: %', to_jsonb(v); end if;
end $$;
-- The purge still records an ok run (snapshotPurgeSmoke.sql holds what it removes).
do $$
declare r jsonb;
begin
  r := ops.purge_snapshots(0, 0);
  if r ? 'error' or r ? 'skipped' then raise exception 'purge: %', r; end if;
  if (select outcome from diag.job_runs where job = 'snapshot_purge' order by id desc limit 1) <> 'ok' then raise exception 'no snapshot_purge run'; end if;
end $$;

-- 6. diag.jobs, made again with its new column, keeps who may run it.
do $$
begin
  if not has_function_privilege('diag_reader', 'diag.jobs(interval)', 'execute') then raise exception 'diag_reader lost diag.jobs'; end if;
  if not has_function_privilege('claude_reader', 'diag.jobs(interval)', 'execute') then raise exception 'claude_reader lost diag.jobs'; end if;
  if has_function_privilege('anon', 'diag.jobs(interval)', 'execute') or has_function_privilege('authenticated', 'diag.jobs(interval)', 'execute')
     or has_function_privilege('agent_reader', 'diag.jobs(interval)', 'execute') then
    raise exception 'diag.jobs is diag_reader''s and claude_reader''s only';
  end if;
  if has_function_privilege('service_role', 'diag.ops_cache_fill()', 'execute') or has_function_privilege('service_role', 'diag.daily_fill(timestamptz)', 'execute')
     or has_function_privilege('service_role', 'ops.purge_snapshots(integer, integer)', 'execute') then
    raise exception 'the database''s own jobs are the database''s';
  end if;
end $$;
grant diag_reader to postgres;
set role diag_reader;
do $$
declare r record;
begin
  select * into r from diag.jobs() j where j.job = 'jr_partial';
  if r.partial_streak is null then raise exception 'diag_reader reads partial_streak'; end if;
end $$;
reset role;

rollback;
