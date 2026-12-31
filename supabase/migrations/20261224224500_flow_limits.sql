-- The limits of the approved flow that the database counts to (docs/stage-map.md, "The flow runs the agents",
-- docs/decisions/2026-12-24-the-approved-flow-runs-the-agents.md). Caleb Koster (2026-12-24): the path and the limits
-- of the agents are in one file, scripts/flow.json, which the map on the ops dashboard draws. These two numbers were
-- written a second time in functions here.
--
-- - ops.flow_limits: `tries`, how often Claude tries one issue (the flow's stage `fix`), and `checks`, how often a merge
--   is checked for one item (its stage `gone`). The app's Worker, which holds the flow of main, writes them
--   (public.ops_flow_limits_set) each time the watch for user issues asks for its work. No row: 3, as before.
-- - ops._user_issue_plan_tries(), ops._note_tries() and ops._merge_check_tries() read them.
-- - public.ops_user_issue_families(): where each open issue came from (the first part of its kinds' keys), for the
--   flow's check "Who takes it?".

create table if not exists ops.flow_limits (
  name text primary key check (name in ('tries', 'checks')),
  value int not null check (value between 1 and 10),
  at timestamptz not null default now()
);
alter table ops.flow_limits enable row level security;
revoke all on ops.flow_limits from public, anon, authenticated;

create or replace function public.ops_flow_limits_set(p jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into ops.flow_limits as l (name, value)
  select e.key, e.value::int from jsonb_each_text(p) e
  on conflict (name) do update set value = excluded.value, at = now() where l.value is distinct from excluded.value;
$$;
revoke all on function public.ops_flow_limits_set from public, anon, authenticated;
grant execute on function public.ops_flow_limits_set to service_role;

create or replace function ops._user_issue_plan_tries() returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select l.value from ops.flow_limits l where l.name = 'tries'), 3)
$$;
revoke all on function ops._user_issue_plan_tries from public;

create or replace function ops._merge_check_tries() returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select l.value from ops.flow_limits l where l.name = 'checks'), 3)
$$;
revoke all on function ops._merge_check_tries from public;

create or replace function ops._note_tries(p_claude boolean) returns int
language sql stable set search_path = '' as $$
  select case when p_claude then ops._user_issue_plan_tries() else ops._user_issue_note_tries() end
$$;
revoke all on function ops._note_tries from public;

create or replace function public.ops_user_issue_families() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.issue, x.families), '{}'::jsonb)
  from (
    select u.issue, jsonb_agg(distinct split_part(u.key, ':', 1)) as families
    from ops.user_issues u
    where u.issue is not null and u.verdict <> 'noise' and u.closed_at is null and u.looked_at > now() - interval '90 days'
    group by u.issue
  ) x
$$;
revoke all on function public.ops_user_issue_families from public, anon, authenticated;
grant execute on function public.ops_user_issue_families to service_role;
