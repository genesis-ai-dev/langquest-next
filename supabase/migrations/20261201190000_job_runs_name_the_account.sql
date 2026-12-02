-- A server job run that acts for one account names it (LAN-354,
-- docs/decisions/2026-12-01-job-runs-name-the-account.md): the reset,
-- invite and code emails. Nine refused reset emails were Google Play's
-- pre-launch robot, signed in as the store review account, but a run held
-- no account, so the watch for user issues and its agents read them as one
-- person locked out. Now a run says whose it was, and diag.jobs leaves out
-- the runs of the accounts the watch already ignores (ops.watch_ignored),
-- as the watch leaves out their phones' records.
--
-- The profile id is pseudonymous, as diag.records.delivered_by is: never a
-- name or an email. It goes when the account is deleted (the trigger below)
-- and with the run after 90 days (diag.prune).

alter table diag.job_runs add column if not exists profile_id text;
create index if not exists diag_job_runs_profile_idx on diag.job_runs (profile_id) where profile_id is not null;

-- Restated from 20261016010000_diag_jobs.sql with p_profile. A new argument
-- changes the signature, so the old one goes first; callers name their
-- arguments, so every one deployed keeps working without p_profile.
drop function if exists public.diag_job_ingest(text, timestamptz, int, text, jsonb, text, text, text);
drop function if exists diag.job_ingest(text, timestamptz, int, text, jsonb, text, text, text);

create or replace function diag.job_ingest(
  p_job text, p_started_at timestamptz, p_ms int, p_outcome text,
  p_n jsonb default '{}', p_error_class text default null, p_org text default null, p_stream text default null,
  p_profile text default null
) returns bigint
language plpgsql security definer set search_path = diag, pg_catalog as $$
declare
  v_ms int := greatest(0, coalesce(p_ms, 0));
  v_at timestamptz;
  v_id bigint;
begin
  if not exists (select 1 from diag.job_schedule s where s.job = p_job) then
    raise exception 'invalid payload: job' using errcode = '22023';
  end if;
  if p_outcome is null or p_outcome not in ('ok', 'partial', 'error') then
    raise exception 'invalid payload: outcome' using errcode = '22023';
  end if;
  v_at := case when p_started_at between now() - interval '7 days' and now() + interval '5 minutes' then p_started_at
               else now() - make_interval(secs => v_ms / 1000.0) end;
  insert into diag.job_runs (job, started_at, ms, outcome, n, error_class, org_id, stream_id, profile_id)
  values (
    p_job, v_at, v_ms, p_outcome, diag.numbers(p_n),
    case when diag.is_code(p_error_class) then p_error_class end,
    case when diag.is_token(p_org) then p_org end,
    case when diag.is_token(p_org) and diag.is_token(p_stream) then p_stream end,
    case when p_profile ~ '^[0-9a-f-]{36}$' then p_profile end
  )
  returning id into v_id;
  perform diag.prune(200);
  return v_id;
end $$;

create or replace function public.diag_job_ingest(
  p_job text, p_started_at timestamptz, p_ms int, p_outcome text,
  p_n jsonb default '{}', p_error_class text default null, p_org text default null, p_stream text default null,
  p_profile text default null
) returns bigint
language sql security definer set search_path = '' as $$
  select diag.job_ingest(p_job, p_started_at, p_ms, p_outcome, p_n, p_error_class, p_org, p_stream, p_profile)
$$;

revoke all on function diag.job_ingest from public;
grant execute on function diag.job_ingest to service_role;
revoke all on function public.diag_job_ingest from public, anon, authenticated;
grant execute on function public.diag_job_ingest to service_role;

-- Restated from 20261016010000_diag_jobs.sql: the same columns, counted
-- without the runs of an account in ops.watch_ignored (the store review
-- account and its robot, Claude's test account). Their runs stay in
-- diag.job_runs and diag.job_history for whoever reads them.
create or replace function diag.jobs(p_since interval default interval '2 days')
returns table (
  job text, every interval, runs bigint, failures bigint, partials bigint, streak bigint,
  last_at timestamptz, last_outcome text, last_error_class text, last_ok_at timestamptz,
  p95_ms numeric, totals jsonb, orgs bigint, stale boolean
)
language sql stable security definer set search_path = diag, pg_catalog as $$
  with counted as (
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
      and coalesce(ok.at, '-infinity'::timestamptz) < now() - (2 * s.every + s.slack)
  from diag.job_schedule s
  left join lateral (
    select max(r.started_at) as at from counted r where r.job = s.job and r.outcome <> 'error'
  ) ok on true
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
  order by s.job
$$;
revoke all on function diag.jobs from public;
grant execute on function diag.jobs to diag_reader;

-- A deleted account's runs keep their numbers and lose its id, as its
-- phones' records go (_delete_account writes deleted_profile_ids first).
create or replace function diag._job_runs_forget_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update diag.job_runs set profile_id = null where profile_id = new.profile_id;
  return new;
end $$;
revoke all on function diag._job_runs_forget_profile() from public;

drop trigger if exists deleted_profile_forgets_job_runs on public.deleted_profile_ids;
create trigger deleted_profile_forgets_job_runs after insert on public.deleted_profile_ids
  for each row execute function diag._job_runs_forget_profile();
