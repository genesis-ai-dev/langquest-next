-- The Frontier Claude plan's hourly readings, kept, for the plan's line on every page of the ops dashboard
-- (docs/decisions/2026-12-21-every-dashboard-page-shows-the-claude-plan-line.md).
--
-- claude-plan.yml reads the plan each hour and leaves one annotation "Claude plan" on its run (scripts/claude-plan.mjs):
-- the share used of the 5-hour window and of the week, when each starts again, or "No reading:" when Claude Code stopped
-- (the plan was full). GitHub keeps it with the run only. Caleb Koster, 2026-12-21: "show me a plot over time of how long
-- it takes to use up each 5 hour segment. Think like a sawtooth waveform with clipping", "accessible on every page of the
-- dashboard, like the refresh button".
--
-- 1. ops.claude_plan_readings keeps one row for each run: numbers and times only.
--    .github/workflows/claude-sessions.yml copies them each hour with the sessions, through the Worker's door.
-- 2. ops_claude_plan_put() keeps a batch; the same run again changes only its numbers.
-- 3. diag.ops_claude_plan(since) gives the dashboard the readings since a time, the oldest first.

create table if not exists ops.claude_plan_readings (
  run bigint primary key check (run > 0),
  -- When the plan was read: the reading's own time, or the end of the job that could not read it.
  read_at timestamptz not null,
  -- Share used, 0 to 1 (a little over 1 when the plan lets a run finish past its limit).
  five_used real check (five_used is null or five_used between 0 and 2),
  five_resets timestamptz,
  week_used real check (week_used is null or week_used between 0 and 2),
  week_resets timestamptz,
  -- Claude Code's word for the plan: allowed, allowed_warning, rejected.
  status text check (status is null or status ~ '^[a-z_]{1,30}$'),
  -- No reading: Claude Code stopped, as it does while a window of the plan is full.
  no_reading boolean not null default false,
  at timestamptz not null default now()
);
create index if not exists claude_plan_readings_read_at on ops.claude_plan_readings (read_at desc);
alter table ops.claude_plan_readings enable row level security;
revoke all on ops.claude_plan_readings from public, anon, authenticated;

-- 2. A batch from the workflow: { readings: [{ run, readAt, fiveUsed, fiveResets, weekUsed, weekResets, status, none }] }.
create or replace function public.ops_claude_plan_put(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  v_count int := 0;
begin
  if jsonb_typeof(p->'readings') <> 'array' or jsonb_array_length(p->'readings') > 1000 then
    raise exception 'readings: at most 1000' using errcode = '22023';
  end if;
  for r in select value from jsonb_array_elements(p->'readings') loop
    insert into ops.claude_plan_readings as c (run, read_at, five_used, five_resets, week_used, week_resets, status, no_reading)
    values ((r->>'run')::bigint, (r->>'readAt')::timestamptz, (r->>'fiveUsed')::real, nullif(r->>'fiveResets', '')::timestamptz,
        (r->>'weekUsed')::real, nullif(r->>'weekResets', '')::timestamptz, nullif(r->>'status', ''), coalesce((r->>'none')::boolean, false))
    on conflict (run) do update set read_at = excluded.read_at, five_used = excluded.five_used, five_resets = excluded.five_resets,
        week_used = excluded.week_used, week_resets = excluded.week_resets, status = excluded.status, no_reading = excluded.no_reading, at = now()
      where (c.read_at, c.five_used, c.five_resets, c.week_used, c.week_resets, c.status, c.no_reading)
        is distinct from (excluded.read_at, excluded.five_used, excluded.five_resets, excluded.week_used, excluded.week_resets, excluded.status, excluded.no_reading);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function public.ops_claude_plan_put from public, anon, authenticated;
grant execute on function public.ops_claude_plan_put to service_role;

-- 3. The readings since a time (at most 35 days back), the oldest first.
create or replace function diag.ops_claude_plan(p_since timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'run', r.run, 'at', r.read_at, 'five', r.five_used, 'fiveResets', r.five_resets,
      'week', r.week_used, 'weekResets', r.week_resets, 'status', r.status, 'none', r.no_reading) order by r.read_at), '[]'::jsonb)
  from ops.claude_plan_readings r
  where r.read_at >= greatest(p_since, now() - interval '35 days')
$$;
revoke all on function diag.ops_claude_plan from public;
grant execute on function diag.ops_claude_plan to diag_reader;
