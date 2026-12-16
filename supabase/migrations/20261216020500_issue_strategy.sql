-- The strategist's plan of the issues (Caleb Koster, 2026-12-15: "can there be a strategist agent or team
-- responsible for figuring out highest priorities and what issues to tackle together rather than tackling
-- separately?"; 2026-12-16: keep the plan in a small table, like prayer-robin).
-- docs/decisions/2026-12-16-a-strategist-plans-the-fix-teams-issues.md, docs/agent-team.md "The strategist's plan".
--
-- The watch asks one short Claude call, with no tools (scripts/user-issues-plan.mjs), for a plan when an issue
-- that waits for the fix team is not in the newest plan, or the plan is a day old. A plan is a list of groups in
-- the order of work: the issues one fix would probably take away together, the one to work on first (the lead),
-- the part of the app its fix changes (area), and two plain lines (the likely cause, and why it is at this place).
-- The fix team takes the lead, proves which of the others the same fix takes away, and never works on two groups
-- of one area in one run. A group is a guess: Linear gets a parent issue only once the fix team proved the cause.
--
-- One table (ops.user_issue_strategies; ops.user_issue_plans are the fix team's own plans to prove a cause), one writer (ops_user_issue_strategy_add, through the Worker's door for the watch), one reader
-- (ops_user_issue_strategy), and the order (ops_user_issue_order) reads it. The plan holds only Linear ids and the
-- strategist's own plain lines, no person's words. Plans of more than 30 days go.

create table if not exists ops.user_issue_strategies (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  run text not null check (run ~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$'),
  plan jsonb not null check (jsonb_typeof(plan) = 'object' and pg_column_size(plan) < 200000)
);
alter table ops.user_issue_strategies enable row level security;
create index if not exists user_issue_strategies_at on ops.user_issue_strategies (at desc);

-- A plan line: empty, or one line of at most p_max characters with no address and no code mark.
create or replace function ops.strategy_line_ok(p jsonb, p_max int default 240) returns boolean
language sql immutable set search_path = '' as $$
  select p is null or jsonb_typeof(p) = 'null'
    or (jsonb_typeof(p) = 'string' and char_length(p #>> '{}') between 1 and p_max
        and (p #>> '{}') !~ '[\n`]' and (p #>> '{}') !~ '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+')
$$;
revoke all on function ops.strategy_line_ok from public, anon, authenticated;

-- A run's plan, checked: 1 to 300 groups, each of 1 to 40 Linear ids, each id in one group, a lead of its group,
-- and plain lines. Returns the plan as kept.
create or replace function public.ops_user_issue_strategy_add(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_plan jsonb := case when jsonb_typeof(p) = 'object' then p->'plan' end;
  v_groups jsonb := case when jsonb_typeof(p->'plan') = 'object' then p->'plan'->'groups' end;
  v_group jsonb;
  v_ids text[];
  v_seen text[] := '{}';
  v_clean jsonb := '[]'::jsonb;
  v_row ops.user_issue_strategies;
begin
  if coalesce(p->>'runUrl', '') !~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$' then
    raise exception 'not a run of this repository' using errcode = '22023';
  end if;
  if jsonb_typeof(v_groups) is distinct from 'array' or jsonb_array_length(v_groups) not between 1 and 300
     or not ops.strategy_line_ok(v_plan->'headline') or pg_column_size(v_plan) >= 200000 then
    raise exception 'plan: 1 to 300 groups and a plain headline' using errcode = '22023';
  end if;
  for v_group in select * from jsonb_array_elements(v_groups) loop
    if jsonb_typeof(v_group) is distinct from 'object'
       or jsonb_typeof(v_group->'issues') is distinct from 'array'
       or jsonb_array_length(v_group->'issues') not between 1 and 40
       or exists (select 1 from jsonb_array_elements(v_group->'issues') x where jsonb_typeof(x) <> 'string' or (x #>> '{}') !~ '^[A-Z]{1,10}-[0-9]{1,7}$')
       or not ops.strategy_line_ok(v_group->'area', 40)
       or not ops.strategy_line_ok(v_group->'cause')
       or not ops.strategy_line_ok(v_group->'why') then
      raise exception 'plan: a group has 1 to 40 issues and plain lines' using errcode = '22023';
    end if;
    v_ids := array(select x #>> '{}' from jsonb_array_elements(v_group->'issues') x);
    if v_ids && v_seen or (select count(distinct u) from unnest(v_ids) u) <> cardinality(v_ids)
       or not coalesce(v_group->>'lead' = any (v_ids), false) then
      raise exception 'plan: each issue in one group, and the lead in its group' using errcode = '22023';
    end if;
    v_seen := v_seen || v_ids;
    v_clean := v_clean || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'issues', to_jsonb(v_ids), 'lead', v_group->>'lead', 'area', v_group->'area', 'cause', v_group->'cause', 'why', v_group->'why')));
  end loop;
  insert into ops.user_issue_strategies (run, plan)
  values (p->>'runUrl', jsonb_strip_nulls(jsonb_build_object(
    'headline', v_plan->'headline', 'groups', v_clean,
    'count', case when (v_plan->>'count') ~ '^[0-9]{1,6}$' then (v_plan->>'count')::int end,
    'model', case when (v_plan->>'model') ~ '^[a-z0-9.-]{1,60}$' then v_plan->>'model' end)))
  returning * into v_row;
  delete from ops.user_issue_strategies where at < now() - interval '30 days';
  return v_row.plan || jsonb_build_object('at', v_row.at, 'run', v_row.run);
end $$;
revoke all on function public.ops_user_issue_strategy_add from public, anon, authenticated;
grant execute on function public.ops_user_issue_strategy_add to service_role;

-- The newest plan, with when and which run made it; null when there is none.
create or replace function public.ops_user_issue_strategy() returns jsonb
language sql stable security definer set search_path = '' as $$
  select p.plan || jsonb_build_object('at', p.at, 'run', p.run)
  from ops.user_issue_strategies p order by p.at desc, p.id desc limit 1
$$;
revoke all on function public.ops_user_issue_strategy from public, anon, authenticated;
grant execute on function public.ops_user_issue_strategy to service_role;

-- For the dashboard: the newest plan.
create or replace function diag.ops_user_issue_strategy() returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.ops_user_issue_strategy()
$$;
revoke all on function diag.ops_user_issue_strategy from public;
grant execute on function diag.ops_user_issue_strategy to diag_reader;

-- The order of before, with the plan: each issue's group, place, lead, area and the group's others.
create or replace function public.ops_user_issue_order(p_tries int default 10) returns jsonb
language sql stable security definer set search_path = '' as $$
  with facts as (
    select u.issue, min(u.first_looked_at) as first_at, max(u.people) as people, count(*) as kinds, sum(u.n) as times,
      (array_agg(u.verdict order by u.looked_at desc))[1] as last_verdict,
      bool_or(split_part(u.key, ':', 1) = 'feedback') as sent,
      max(u.closed_at) is null and max(u.fixed_at) is null and coalesce(max(u.issue_state), '') not in ('In Progress', 'In Review') as open
    from ops.user_issues u
    where u.issue is not null and u.verdict <> 'noise' and u.looked_at > now() - interval '90 days'
    group by u.issue
  ),
  -- The failure came back and the watch saved its logs after the fix team last had the issue: the fix
  -- team reads them while they are fresh (the Worker logs keep 24 hours).
  back as (
    select f.issue from facts f
    where f.open
      and exists (
        select 1 from ops.user_issue_logs l join ops.user_issues k on k.key = l.key
        where k.issue = f.issue and l.why = 'back' and l.at > now() - interval '1 day'
          and l.at > coalesce((select max(t.handed_at) from ops.user_issue_tries t where t.issue = f.issue), '-infinity'::timestamptz)
          and l.at > coalesce((select max(x.at) from ops.user_issue_fixes x where x.issue = f.issue), '-infinity'::timestamptz))
  ),
  due as (select value as issue from jsonb_array_elements_text(public.ops_user_issue_plans_due(p_tries))),
  research as (select value as issue from jsonb_array_elements_text(public.ops_research_waiting())),
  untried as (
    select f.issue from facts f
    where f.open and f.last_verdict = 'filed'
      and not exists (select 1 from ops.user_issue_fixes x where x.issue = f.issue)
      and not exists (select 1 from ops.user_issue_tries t where t.issue = f.issue)
  ),
  -- Claude asked a person for a choice before 2026-11-24 06:00 UTC, with no pull request, and no run
  -- handed the issue over since: the fix team tries it once more, with production reads and the
  -- card's new wording rules.
  again as (
    select f.issue from facts f
    join ops.user_issue_fixes x on x.issue = f.issue
    where f.open and x.reason = 'decision' and x.decision = 'none' and x.pr is null
      and x.at < timestamptz '2026-11-24 06:00:00+00'
      and not exists (select 1 from ops.user_issue_tries t where t.issue = f.issue and t.handed_at >= timestamptz '2026-11-24 06:00:00+00')
  ),
  waits as (
    select issue, 'back' as source from back
    union all select issue, 'plan' from due where issue not in (select issue from back)
    union all select issue, 'research' from research where issue not in (select issue from back) and issue not in (select issue from due)
    union all select issue, 'untried' from untried where issue not in (select issue from back) and issue not in (select issue from due) and issue not in (select issue from research)
    union all select issue, 'again' from again where issue not in (select issue from back) and issue not in (select issue from due) and issue not in (select issue from research)
  ),
  -- The strategist's newest plan, while it is younger than 36 hours: each issue's group, its place in the
  -- order of work, whether it is the group's lead, the part of the app its fix changes, and the others.
  plan as (
    select p.plan from ops.user_issue_strategies p
    where p.at > now() - interval '36 hours'
    order by p.at desc, p.id desc limit 1
  ),
  groups as (
    select m.value #>> '{}' as issue, (g.ord - 1)::int as place, (m.value #>> '{}') = g.value->>'lead' as lead,
      g.value->>'area' as area,
      (select coalesce(jsonb_agg(o.value), '[]'::jsonb) from jsonb_array_elements(g.value->'issues') o where o.value <> m.value) as others,
      -- Held: another issue of its group is in work now (a developer or a draft fix has it, or the fix team took it
      -- in the last 12 hours). The fix team waits for that fix, which may take this issue away too.
      exists (
        select 1 from jsonb_array_elements_text(g.value->'issues') o(issue)
        where o.issue <> (m.value #>> '{}')
          and (exists (select 1 from ops.user_issue_tries t where t.issue = o.issue and t.handed_at > now() - interval '12 hours')
            or exists (select 1 from ops.user_issues u where u.issue = o.issue and u.issue_state in ('In Progress', 'In Review')))
      ) as held
    from plan, jsonb_array_elements(plan.plan->'groups') with ordinality g(value, ord), jsonb_array_elements(g.value->'issues') m
  ),
  ranked as (
    select w.issue, w.source, coalesce(f.sent, false) as sent, w.source = 'back' as back, coalesce(p.priority, 0) as priority,
      -- None counts as Medium.
      case coalesce(p.priority, 0) when 1 then 1 when 2 then 2 when 4 then 4 else 3 end as level,
      coalesce(f.people, 0) as people, coalesce(f.kinds, 0) as kinds,
      (select count(*) from ops.research_items r where r.like_issue = w.issue) as places,
      coalesce(f.times, 0) as times, f.first_at
    , g.place, g.lead, g.area, g.others, g.held
    from (select distinct on (issue) issue, source from waits order by issue) w
    left join facts f on f.issue = w.issue
    left join ops.user_issue_priorities p on p.issue = w.issue
    left join groups g on g.issue = w.issue
  )
  select coalesce(jsonb_agg(jsonb_build_object('issue', r.issue, 'from', r.source, 'sent', r.sent, 'back', r.back, 'priority', r.priority, 'people', r.people,
      'kinds', r.kinds, 'places', r.places, 'times', r.times, 'firstAt', r.first_at,
      'group', r.place, 'lead', r.lead, 'area', r.area, 'with', r.others, 'held', r.held)
    -- A person's report and a failure that came back stay first; then the plan's order of work, a group's lead
    -- first; then, for an issue the plan does not have yet, the order of before.
    order by r.sent desc, r.back desc, r.place nulls last, r.lead desc nulls last, r.level, r.people desc, r.kinds desc, r.places desc, r.times desc, r.first_at nulls last, r.issue), '[]'::jsonb)
  from ranked r
$$;
revoke all on function public.ops_user_issue_order from public, anon, authenticated;
grant execute on function public.ops_user_issue_order to service_role;
