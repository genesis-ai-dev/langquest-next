-- A research item's Linear status, on its card and in what waits for a developer
-- (docs/decisions/2026-11-24-close-an-issue-from-its-card.md, amended 2026-12-10).
--
-- LAN-359: an admin closed a research item's issue as Live, and the Research page still listed it under
-- Waits on you, with the line "1 research item waits for a developer". The page decided from the item
-- alone (its action `ask`, or a fix with a pull request), and nothing kept the state of a research item's
-- issue in Linear: ops_user_issue_states() kept it only on ops.user_issues, which holds the watch's kinds.
--
-- 1. ops.research_items keeps its issue's status in Linear, and when the issue closed.
-- 2. ops_user_issue_states() keeps it there too, as it does for the watch's issues: from the page's read of
--    Linear and from a Close on a card.
-- 3. diag.ops_research() hands both to the dashboard; ops_research_waiting() hands no closed issue to the fix team.

alter table ops.research_items add column if not exists issue_state text
  check (issue_state is null or length(issue_state) between 1 and 60);
alter table ops.research_items add column if not exists closed_at timestamptz;

create or replace function public.ops_user_issue_states(p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  s jsonb;
  v_changed int := 0;
  v_rows int;
begin
  for s in select value from jsonb_array_elements(coalesce(p->'states', '[]'::jsonb)) loop
    if coalesce(s->>'issue', '') !~ '^[A-Z]{1,10}-[0-9]{1,7}$' or nullif(s->>'state', '') is null or length(s->>'state') > 60 then continue; end if;
    if (s->>'closed')::boolean then
      -- Closed: as the watch keeps it (20261121231500_user_issue_known.sql), with the pull request Linear links when there is one.
      update ops.user_issues set verdict = 'fixed', closed_at = coalesce((s->>'closedAt')::timestamptz, now()), issue_state = s->>'state',
        fixed_by = coalesce((s->>'fixedBy')::int, fixed_by), fixed_at = coalesce(fixed_at, (s->>'closedAt')::timestamptz, now()), people = 0
      where issue = s->>'issue' and verdict in ('filed', 'known');
      get diagnostics v_rows = row_count;
      if v_rows > 0 then
        update diag.feedback f set done_at = now(), seen_at = coalesce(f.seen_at, now())
        where f.done_at is null and exists (select 1 from ops.user_issues u where u.issue = s->>'issue' and u.key = 'feedback:' || f.id::text);
      end if;
    else
      update ops.user_issues set verdict = 'filed', closed_at = null, fixed_by = null, fixed_at = null, issue_state = s->>'state'
      where issue = s->>'issue' and verdict = 'fixed' and closed_at is not null;
      get diagnostics v_rows = row_count;
    end if;
    v_changed := v_changed + v_rows;
    update ops.user_issues set issue_state = s->>'state' where issue = s->>'issue' and issue_state is distinct from s->>'state';
    get diagnostics v_rows = row_count;
    v_changed := v_changed + v_rows;
    -- A research item's issue: its status, and when it closed (none while it is open).
    update ops.research_items set issue_state = s->>'state',
      closed_at = case when (s->>'closed')::boolean then coalesce(closed_at, (s->>'closedAt')::timestamptz, now()) end
    where issue = s->>'issue'
      and (issue_state is distinct from s->>'state' or (closed_at is not null) is distinct from (s->>'closed')::boolean);
    get diagnostics v_rows = row_count;
    v_changed := v_changed + v_rows;
  end loop;
  return v_changed;
end $$;
revoke all on function public.ops_user_issue_states from public, anon, authenticated;
grant execute on function public.ops_user_issue_states to service_role;

create or replace function public.ops_research_waiting() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.issue order by x.first_at), '[]'::jsonb)
  from (select issue, first_at from ops.research_items
        where decision = 'recommend' and action = 'fix' and issue is not null and handed_at is null and closed_at is null
        order by first_at limit 10) x
$$;
revoke all on function public.ops_research_waiting from public, anon, authenticated;
grant execute on function public.ops_research_waiting to service_role;

-- For the dashboard: as in 20261121030000_research_team_reports.sql, with each item's issue status and close.
create or replace function diag.ops_research() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('tag', r.tag, 'title', r.title, 'like', r.like_issue, 'found', r.found, 'why', r.why,
        'places', r.places, 'steps', r.steps, 'decision', r.decision, 'action', r.action, 'issue', r.issue, 'issueUrl', r.issue_url,
        'handedAt', r.handed_at, 'firstAt', r.first_at, 'at', r.at, 'runUrl', r.run_url,
        'beat', r.beat, 'kind', r.kind, 'severity', r.severity, 'links', r.links, 'package', r.package, 'from', r.from_version,
        'to', r.to_version, 'deadline', r.deadline, 'ask', r.ask, 'issueState', r.issue_state, 'closedAt', r.closed_at) order by r.first_at desc)
      from (select * from ops.research_items where at > now() - interval '90 days' order by first_at desc limit 150) r), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(x.report || jsonb_build_object('day', x.day, 'at', x.at, 'runUrl', x.run_url) order by x.day desc, x.at desc)
      from (select * from ops.research_reports where day > current_date - 14 order by day desc, at desc limit 30) x), '[]'::jsonb),
    'lastAt', greatest((select max(at) from ops.research_items), (select max(at) from ops.research_reports)))
$$;
revoke all on function diag.ops_research from public;
grant execute on function diag.ops_research to diag_reader;
