-- A failure that comes back counts as one of the three tries
-- (docs/decisions/2026-12-17-prove-once-before-the-merge.md, amended 2026-12-21).
--
-- Caleb Koster, 2026-12-21, on the Claude plan's full week: "Count a failure that comes back as one of the 3 tries"
-- (yes to the proposal). LAN-517's batch job failed every 12 hours; each time the watch saw the failure again and
-- `back` handed the issue to the fix team first, past the stop at three tries (its plan's next_at was infinity), while
-- the issue's own fix waited for a developer. Nine runs, about 132 million tokens, no new fact.
--
-- 1. ops.user_issue_tries.backs: how many times in a row the watch handed the issue because its failure came back.
--    ops_user_issue_tried counts it: +1 when the failure's logs came back since the issue's last hand-over, else 0 (a
--    plan's try, the research's, an issue never tried). A run with an admin's instruction on the issue counts none
--    and sets it to 0, as it counts no try of a plan.
-- 2. ops_user_issue_order's `back` takes an issue only while backs < ops._user_issue_plan_tries() (3) and its plan has
--    not stopped (next_at infinity). An admin's instruction or a merge check that finds the failure still there
--    (ops_merge_checks_done) are the new facts that start the issue again, as before.

alter table ops.user_issue_tries add column if not exists backs int not null default 0 check (backs between 0 and 1000);

create or replace function public.ops_user_issue_tried(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_kept int := 0;
begin
  if coalesce(p->>'runUrl', '') !~ '^https://github\.com/genesis-ai-dev/langquest-next/actions/runs/[0-9]{1,20}(/attempts/[0-9]{1,5})?$' then
    raise exception 'not a run of this repository' using errcode = '22023';
  end if;
  delete from ops.user_issue_tries where handed_at < now() - interval '365 days';
  insert into ops.user_issue_tries as t (issue, handed_at, run_url, backs)
  select h.issue, now(), p->>'runUrl', case when h.back and not h.told then 1 else 0 end
  from (
    select distinct value as issue,
      -- The failure came back since the issue was last handed over (ops_user_issue_order's `back`).
      exists (
        select 1 from ops.user_issue_logs l join ops.user_issues k on k.key = l.key
        where k.issue = value and l.why = 'back' and l.at > now() - interval '1 day'
          and l.at > coalesce((select max(o.handed_at) from ops.user_issue_tries o where o.issue = value), '-infinity'::timestamptz)
      ) as back,
      -- An admin's instruction taken in this run: the person asked for this try.
      exists (select 1 from ops.user_issue_notes n where n.issue = value and n.run_url = p->>'runUrl') as told
    from jsonb_array_elements_text(coalesce(p->'tried', '[]'::jsonb))
    where value ~ '^[A-Z]{1,10}-[0-9]{1,7}$'
  ) h
  on conflict (issue) do update set handed_at = excluded.handed_at, run_url = excluded.run_url,
    backs = case when excluded.backs = 1 then least(t.backs + 1, 1000) else 0 end;
  get diagnostics v_kept = row_count;
  -- 2 hours between tries; the try at the limit stops the timer.
  update ops.user_issue_plans pl
  set tries = least(pl.tries + 1, 1000),
      next_at = case when pl.tries + 1 >= ops._user_issue_plan_tries() then 'infinity'::timestamptz
                     else greatest(pl.next_at, now() + interval '2 hours') end
  where pl.issue in (select value from jsonb_array_elements_text(coalesce(p->'tried', '[]'::jsonb)))
    and not exists (select 1 from ops.user_issue_notes n where n.issue = pl.issue and n.run_url = p->>'runUrl');
  return v_kept;
end $$;
revoke all on function public.ops_user_issue_tried from public, anon, authenticated;
grant execute on function public.ops_user_issue_tried to service_role;

create or replace function public.ops_user_issue_order(p_tries int default 10) returns jsonb
language sql stable security definer set search_path = '' as $$
  with facts as (
    select u.issue, min(u.first_looked_at) as first_at, max(u.people) as people, count(*) as kinds, sum(u.n) as times,
      (array_agg(u.verdict order by u.looked_at desc))[1] as last_verdict,
      bool_or(split_part(u.key, ':', 1) in ('feedback', 'email')) as sent,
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
      -- A failure that comes back is one of the three tries (2026-12-21): after three in a row, or once the plan
      -- stopped, only a new fact (an admin's instruction, a merge that did not fix it) hands the issue over again.
      and coalesce((select t.backs from ops.user_issue_tries t where t.issue = f.issue), 0) < ops._user_issue_plan_tries()
      and not exists (select 1 from ops.user_issue_plans pl where pl.issue = f.issue and pl.next_at = 'infinity'::timestamptz)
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
