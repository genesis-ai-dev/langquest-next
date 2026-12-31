-- The issues list is the one place that says how an issue is (docs/dashboard-truth.md "One issues list",
-- docs/decisions/2026-12-31-one-list-and-one-rule-for-the-dashboard.md, step 1). Before, three timed jobs and an
-- admin's open browser tab copied an issue's state, title and priority from ops.issues to the tables of the watch, the
-- research and the tutorials: half of the copies were more than 8 minutes late, the worst 7.6 days.
--
-- Caleb Koster, 2026-12-31: "Do all of your recommendations now please, not just the first 2".
--
-- - ops.issue_follow: a change of an issue brings the rows of the other tables about it with it, in the same
--   transaction. They cannot say anything else than ops.issues, and nothing copies them on a timer any more.
-- - ops.user_issue_as_listed: a row of the watch about an issue starts with what ops.issues says about it.
-- - What the fix team takes next is asked of ops.issues. An issue of the research is in no row of the watch, so its next
--   try never came (14 issues on 2026-12-31), and a closed one could be taken (4 issues).
-- - Once: the rows that disagree now. No row is deleted.

-- The issues somebody can work on: open (ops.issue_closed says what closed is), and not in the bin.
create or replace view ops.issues_open with (security_invoker = true) as
  select i.number, i.issue, i.title, i.state, i.state_type, i.priority, i.assignee, i.created_at, i.updated_at,
    -- A developer works on it: Claude leaves it alone.
    i.state in ('In Progress', 'In Review') as in_work
  from ops.issues i where not i.trashed and not ops.issue_closed(i.state, i.state_type);
-- Claude's read-only logins read ops.issues itself, by its columns.
revoke all on ops.issues_open from public, anon, authenticated, claude_reader, agent_reader;

-- The title as the dashboard shows it: without the watch's own prefix (scripts/watch-model.mjs ISSUE_PREFIX).
create or replace function ops.issue_shown_title(p_title text) returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(p_title, '^User issue: ', '')), 200)
$$;
revoke all on function ops.issue_shown_title from public, anon, authenticated;

-- When it was last opened again after it closed, or null. A merge from before that did not fix it.
create or replace function ops.issue_opened_again(p_issue int) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select max(e.at) from ops.issue_events e
    join ops.issue_state_names f on f.name = e.from_state join ops.issue_state_names t on t.name = e.to_state
  where e.issue = p_issue and ops.issue_closed(f.name, f.kind) and not ops.issue_closed(t.name, t.kind)
$$;
revoke all on function ops.issue_opened_again from public, anon, authenticated;

create or replace function ops.issue_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_closed boolean := new.trashed or ops.issue_closed(new.state, new.state_type);
  v_at timestamptz := coalesce(new.completed_at, new.canceled_at, new.updated_at);
  v_pull int;
  v_merged timestamptz;
begin
  if v_closed then
    -- The newest merge into main that fixes it: never one that only names it, or one from before it opened again.
    if new.state_type = 'completed' then
      select p.number, p.merged_at into v_pull, v_merged from ops.issue_pulls l join ops.pull_requests p on p.number = l.pull
        where l.issue = new.number and l.how in ('branch', 'title', 'fixes') and p.state = 'merged' and p.base = 'main'
          and p.merged_at > coalesce(ops.issue_opened_again(new.number), '-infinity')
        order by p.merged_at desc limit 1;
    end if;
    -- Its kinds are fixed, and people count again from the fix.
    update ops.user_issues u set verdict = 'fixed', closed_at = v_at, people = 0, issue_state = new.state,
      fixed_by = coalesce(v_pull, u.fixed_by), fixed_at = coalesce(v_merged, u.fixed_at, v_at)
      where u.issue = new.issue and u.verdict in ('filed', 'known');
    if found then
      -- What was sent from help mode about it is done.
      update diag.feedback f set done_at = now(), seen_at = coalesce(f.seen_at, now())
        where f.done_at is null and exists (select 1 from ops.user_issues u where u.issue = new.issue and u.key = 'feedback:' || f.id::text);
    end if;
    -- The same fault of a video seen again is a new problem (ops_tutorial_reviewed).
    update ops.tutorial_suggestions s set issue_closed_at = v_at where s.issue = new.issue and s.issue_closed_at is null;
  else
    update ops.user_issues u set verdict = 'filed', closed_at = null, fixed_by = null, fixed_at = null, issue_state = new.state
      where u.issue = new.issue and u.verdict = 'fixed' and u.closed_at is not null;
    -- A problem that ended stays ended when somebody opens its issue again, or the server would close that issue again.
    update ops.tutorial_suggestions s set issue_closed_at = null
      where s.issue = new.issue and s.issue_closed_at is not null and s.gone_at is null
        and s.decision is distinct from 'rejected' and s.fix_state is distinct from 'unneeded';
  end if;
  update ops.user_issues u set issue_state = new.state where u.issue = new.issue and u.issue_state is distinct from new.state;
  if tg_op = 'UPDATE' and new.title is distinct from old.title then
    update ops.user_issues u set title = ops.issue_shown_title(new.title)
      where u.issue = new.issue and u.title is distinct from ops.issue_shown_title(new.title);
  end if;
  return null;
end $$;
revoke all on function ops.issue_follow from public, anon, authenticated;
drop trigger if exists issue_follow on ops.issues;
create trigger issue_follow after insert or update of state, state_type, title, trashed on ops.issues
  for each row execute function ops.issue_follow();

create or replace function ops.user_issue_as_listed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  i ops.issues;
begin
  if new.issue is null or new.verdict = 'noise' then return new; end if;
  select * into i from ops.issues x where x.issue = new.issue;
  if not found then return new; end if;
  new.issue_state := i.state;
  -- Closed for the watch exactly when the issue is.
  if not (i.trashed or ops.issue_closed(i.state, i.state_type)) then
    if new.verdict = 'fixed' then new.verdict := 'filed'; new.fixed_by := null; new.fixed_at := null; end if;
    new.closed_at := null;
  else
    new.verdict := 'fixed';
    new.closed_at := coalesce(new.closed_at, i.completed_at, i.canceled_at, i.updated_at);
    new.fixed_at := coalesce(new.fixed_at, new.closed_at);
  end if;
  return new;
end $$;
revoke all on function ops.user_issue_as_listed from public, anon, authenticated;
drop trigger if exists user_issue_as_listed on ops.user_issues;
create trigger user_issue_as_listed before insert or update of issue, verdict, issue_state, closed_at on ops.user_issues
  for each row execute function ops.user_issue_as_listed();

-- What the fix team takes next, asked of the list. The rules of 20261226231500_research_serious_first.sql stay; an
-- issue's state and priority come from ops.issues.
CREATE OR REPLACE FUNCTION public.ops_user_issue_order(p_tries integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with facts as (
    select u.issue, min(u.first_looked_at) as first_at, max(u.people) as people, count(*) as kinds, sum(u.n) as times,
      (array_agg(u.verdict order by u.looked_at desc))[1] as last_verdict,
      bool_or(split_part(u.key, ':', 1) in ('feedback', 'email')) as sent,
      exists (select 1 from ops.issues_open i where i.issue = u.issue and not i.in_work) as open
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
            or exists (select 1 from ops.issues_open i where i.issue = o.issue and i.in_work))
      ) as held
    from plan, jsonb_array_elements(plan.plan->'groups') with ordinality g(value, ord), jsonb_array_elements(g.value->'issues') m
  ),
  ranked as (
    select w.issue, w.source, coalesce(f.sent, false) as sent, w.source = 'back' as back, coalesce(i.priority, 0) as priority,
      -- None counts as Medium.
      case coalesce(i.priority, 0) when 1 then 1 when 2 then 2 when 4 then 4 else 3 end as level,
      coalesce(f.people, 0) as people, coalesce(f.kinds, 0) as kinds,
      (select count(*) from ops.research_items r where r.like_issue = w.issue) as places,
      coalesce(f.times, 0) as times, f.first_at
    , g.place, g.lead, g.area, g.others, g.held
    from (select distinct on (issue) issue, source from waits order by issue) w
    left join facts f on f.issue = w.issue
    left join ops.issues i on i.issue = w.issue
    left join groups g on g.issue = w.issue
  )
  select coalesce(jsonb_agg(jsonb_build_object('issue', r.issue, 'from', r.source, 'sent', r.sent, 'back', r.back, 'priority', r.priority, 'people', r.people,
      'kinds', r.kinds, 'places', r.places, 'times', r.times, 'firstAt', r.first_at,
      'group', r.place, 'lead', r.lead, 'area', r.area, 'with', r.others, 'held', r.held)
    -- A person's report and a failure that came back stay first; then the plan's order of work, a group's lead
    -- first; then, for an issue the plan does not have yet, the order of before.
    order by r.sent desc, r.back desc, r.place nulls last, r.lead desc nulls last, r.level, r.people desc, r.kinds desc, r.places desc, r.times desc, r.first_at nulls last, r.issue), '[]'::jsonb)
  from ranked r
$function$;

CREATE OR REPLACE FUNCTION public.ops_user_issue_untried()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(x.issue order by x.first_at, x.issue), '[]'::jsonb)
  from (
    -- As diag.ops_user_issues() groups them, so the dashboard shows the same issues in the same order.
    select u.issue, min(u.first_looked_at) as first_at
    from ops.user_issues u
    where u.issue is not null and u.verdict <> 'noise' and u.looked_at > now() - interval '90 days'
      and not exists (select 1 from ops.user_issue_fixes f where f.issue = u.issue)
      and not exists (select 1 from ops.user_issue_tries t where t.issue = u.issue)
    group by u.issue
    having (array_agg(u.verdict order by u.looked_at desc))[1] = 'filed'
       and exists (select 1 from ops.issues_open i where i.issue = u.issue and not i.in_work)
    order by min(u.first_looked_at), u.issue
    limit 200
  ) x
$function$;

CREATE OR REPLACE FUNCTION public.ops_user_issue_plans_due(p_tries integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- p_tries is kept so callers need no change; an issue past it still comes back, once a day (ops_user_issue_tried).
  select coalesce(jsonb_agg(x.issue order by x.next_at, x.issue), '[]'::jsonb)
  from (
    select pl.issue, pl.next_at
    from ops.user_issue_plans pl
    where pl.next_at <= now()
      -- Each open issue, also one of the research, which is in no row of the watch.
      and exists (select 1 from ops.issues_open i where i.issue = pl.issue and not i.in_work)
    order by pl.next_at, pl.issue
    limit 200
  ) x
$function$;

CREATE OR REPLACE FUNCTION public.ops_research_waiting()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(x.issue order by x.rank, x.first_at), '[]'::jsonb)
  from (select r.issue, r.first_at,
          case when r.severity = 'critical' then 0 when r.severity = 'high' then 1 when r.severity = 'medium' then 2
            when r.severity is null then 3 else 4 end as rank
        from ops.research_items r
        where r.decision = 'recommend' and r.action in ('fix', 'ask') and r.issue is not null and r.handed_at is null
          -- An issue that closed, or that a developer works on, is not handed over.
          and exists (select 1 from ops.issues_open i where i.issue = r.issue and not i.in_work)
        order by rank, r.first_at limit 200) x
$function$;

-- The reports people sent: their issue's priority from the list.
CREATE OR REPLACE FUNCTION diag.ops_user_reports()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with r as (
    select f.id, f.created_at, f.kind, f.body, f.context, f.screenshot is not null as screenshot, f.picture is not null as picture, f.voice_ms,
      exists (select 1 from ops.watch_ignored w where w.profile_id = f.profile_id) as test
    from diag.feedback f
    where f.created_at > now() - interval '90 days'
  ),
  -- Each Linear issue that a report is in, with what the watch knows about the issue from all its kinds.
  g as (
    select u.issue, max(u.issue_url) as issue_url, max(u.title) as title, max(u.issue_state) as state,
      max(u.closed_at) as closed_at, max(u.fixed_by) as fixed_by, max(u.fixed_at) as fixed_at,
      (array_agg(u.problem order by u.looked_at desc) filter (where u.problem is not null))[1] as problem,
      (array_agg(u.known order by u.looked_at desc) filter (where u.known is not null))[1] as known,
      (array_agg(u.solution order by u.looked_at desc) filter (where u.solution is not null))[1] as solution
    from ops.user_issues u
    where u.issue in (select k.issue from ops.user_issues k where k.key like 'feedback:%' and k.issue is not null)
    group by u.issue
  )
  select jsonb_build_object(
    'reports', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'at', r.created_at, 'kind', r.kind, 'says', left(r.body, 1000), 'screen', r.context->>'screen', 'os', r.context->>'os',
        'screenshot', r.screenshot, 'picture', r.picture, 'voiceMs', r.voice_ms,
        'verdict', u.verdict, 'note', u.note, 'lookedAt', u.looked_at,
        'issue', u.issue, 'issueUrl', g.issue_url, 'title', coalesce(g.title, u.title), 'state', g.state,
        'closedAt', g.closed_at, 'fixedBy', coalesce(g.fixed_by, u.fixed_by), 'fixedAt', coalesce(g.fixed_at, u.fixed_at),
        'problem', coalesce(g.problem, u.problem), 'known', coalesce(g.known, u.known), 'solution', coalesce(g.solution, u.solution),
        'priority', p.priority, 'mark', mk.mark, 'markedAt', mk.at)
        order by r.created_at desc)
      from (select * from r where not r.test order by r.created_at desc limit 200) r
      left join ops.user_issues u on u.key = 'feedback:' || r.id::text
      left join g on g.issue = u.issue
      left join ops.issues p on p.issue = u.issue
      left join lateral (select m.mark, m.at from ops.report_marks m where m.source = 'report' and m.item = r.id::text
                          order by m.at desc, m.id desc limit 1) mk on true), '[]'::jsonb),
    'test', (select count(*) from r where r.test)
  )
$function$;

-- Once: the rows that disagree now, as the triggers above write them. An issue whose rows agree changes nothing.
update ops.user_issues u set title = ops.issue_shown_title(i.title)
  from ops.issues i where i.issue = u.issue and u.verdict <> 'noise' and u.title is distinct from ops.issue_shown_title(i.title);
update ops.user_issues u set issue_state = i.state
  from ops.issues i where i.issue = u.issue and u.verdict <> 'noise' and (u.issue_state is distinct from i.state
    or (u.closed_at is not null) is distinct from (i.trashed or ops.issue_closed(i.state, i.state_type)));
update ops.tutorial_suggestions s set issue_closed_at = coalesce(i.completed_at, i.canceled_at, i.updated_at)
  from ops.issues i where i.issue = s.issue and s.issue_closed_at is null and (i.trashed or ops.issue_closed(i.state, i.state_type));

-- Nothing calls these since this change (the app Worker of before does until it is replaced, and then they only write
-- what the rows say already).
comment on function public.ops_user_issue_states is 'Not used since 2026-12-31: ops.issue_follow keeps the rows equal to ops.issues.';
comment on function public.ops_user_issue_priorities_done is 'Not used since 2026-12-31: an issue''s priority is read from ops.issues.';

-- Everything the one rule needs to say where an issue is and who acts next (server/issueWay.ts, docs/dashboard-truth.md
-- "One rule"), read at one moment. An open issue: what the agents' records and the pull requests say of it. A closed
-- one: that it is closed. Times in seconds. Numbers and codes only: no text of an issue, and nothing of a person.
create or replace function diag.ops_issue_facts() returns jsonb
language sql stable security definer set search_path = '' as $$
  with ordered as (
    select o->>'issue' as issue, o->>'from' as source from jsonb_array_elements(public.ops_user_issue_order()) o
  ),
  pulls as (
    -- An issue's fixes: the pull requests whose branch, title or "Fixes" say so, and the one in the team's record.
    select x.issue, jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'n', p.number, 'state', p.state, 'draft', case when p.draft then true end,
        'team', case when p.branch ~* '^user-issue/lan-[0-9]{1,7}$' then true end,
        'auto', case when p.auto_merge then true end, 'conflict', case when p.conflict then true end, 'checks', p.checks,
        'mergesAt', extract(epoch from p.merges_at)::bigint, 'again', extract(epoch from p.rewrite_from)::bigint,
        'ended', extract(epoch from coalesce(p.merged_at, p.closed_at))::bigint)) order by p.number) as list
    from (select l.issue, l.pull from ops.issue_pulls l where l.how in ('branch', 'title', 'fixes')
          union
          select substring(f.issue from 5)::int, f.pr from ops.user_issue_fixes f where f.pr is not null and f.issue ~ '^LAN-[0-9]{1,7}$') x
    join ops.pull_requests p on p.number = x.pull and p.base = 'main'
    group by x.issue
  )
  select coalesce(jsonb_agg(case when ops.issue_closed(i.state, i.state_type)
      then jsonb_build_object('n', i.number, 'state', i.state, 'type', i.state_type, 'made', extract(epoch from i.created_at)::bigint)
      else jsonb_strip_nulls(jsonb_build_object(
        'n', i.number, 'state', i.state, 'type', i.state_type, 'made', extract(epoch from i.created_at)::bigint,
        'title', substring(i.title from '^(Tutorial feedback|Nightly|Research|User issue)'),
        'kinds', (select jsonb_agg(distinct split_part(u.key, ':', 1)) from ops.user_issues u where u.issue = i.issue),
        -- A message to Claude with no answer yet, while a run can take it or its last run can still answer
        -- (as diag.ops_user_issue_notes says 'waiting' and 'working').
        -- 'claude': only Claude's own look at the tutorial films wrote one.
        'asked', (select case when bool_and(a.claude) then 'claude' when count(*) > 0 then 'person' end from ops.user_issue_notes a
          where a.issue = i.issue and a.answered_at is null and not (a.tries >= ops._note_tries(a.claude) and a.taken_at < now() - interval '3 hours')),
        'taken', case when exists (select 1 from ops.user_issue_notes a where a.issue = i.issue and a.answered_at is null and a.taken_at > now() - interval '3 hours') then true end,
        'tried', (select extract(epoch from t.handed_at)::bigint from ops.user_issue_tries t where t.issue = i.issue),
        -- A choice that Claude's research asks of a person, and that no person wrote about yet.
        'ask', case when exists (select 1 from ops.research_items r where r.issue = i.issue and r.decision = 'recommend' and r.action = 'ask' and r.ask is not null)
          and not exists (select 1 from ops.user_issue_notes a where a.issue = i.issue and not a.claude) then true end,
        'next', (select case when p.next_at = 'infinity'::timestamptz then to_jsonb('never'::text) else to_jsonb(extract(epoch from p.next_at)::bigint) end from ops.user_issue_plans p where p.issue = i.issue),
        'fix', (select jsonb_build_object('decision', f.decision, 'reason', f.reason, 'pr', f.pr, 'at', extract(epoch from f.at)::bigint) from ops.user_issue_fixes f where f.issue = i.issue),
        'film', (select jsonb_build_object('decision', t.decision, 'fix', t.fix_state, 'waits', case when t.waits_at is not null then true end,
            -- The app must change, not the video: Claude's team or a person has it as each other issue.
            'app', case when t.app_asked_at is not null or (t.kind = 'code' and t.decision = 'accepted' and t.fix_state is null) then true end)
          from ops.tutorial_suggestions t where t.issue = i.issue order by t.made_at desc limit 1),
        'reopened', extract(epoch from ops.issue_opened_again(i.number))::bigint,
        'queue', o.source,
        'pulls', l.list)) end order by i.number), '[]'::jsonb)
  from ops.issues i
  left join ordered o on o.issue = i.issue
  left join pulls l on l.issue = i.number
  where not i.trashed
$$;
revoke all on function diag.ops_issue_facts() from public;
grant execute on function diag.ops_issue_facts() to diag_reader;
