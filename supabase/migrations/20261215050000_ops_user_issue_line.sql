-- The timeline of the User issues page (docs/decisions/2026-12-15-user-issues-timeline.md): each issue as one bar
-- that shows how its state changed, from its first step to its close.
--
-- diag.ops_user_issue_steps() gives each issue's last 25 steps, for its card. A bar needs all of them: an issue
-- that Claude's agent team tried twice a day for three weeks has 70. diag.ops_user_issue_line() gives every kept
-- step (an issue keeps its last 200) of each issue with a step in the last 90 days, the oldest first, with only
-- the facts that decide a state: the kind, the fix's decision and verdict, Linear's state and the pull request.
-- No words of Claude's or of a person's. The page reads it only when an admin opens the timeline.

create or replace function diag.ops_user_issue_line() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(i.issue, x.steps), '{}'::jsonb)
  from (select distinct s.issue from ops.user_issue_steps s where s.at > now() - interval '90 days') i
  cross join lateral (
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('at', l.at, 'k', l.kind, 'dec', l.detail->>'decision', 'ver', l.detail->>'verdict',
      'st', l.detail->>'state', 'pr', l.pr)) order by l.at, l.id) as steps
    from ops.user_issue_steps l where l.issue = i.issue
  ) x
$$;
revoke all on function diag.ops_user_issue_line from public;
grant execute on function diag.ops_user_issue_line to diag_reader;
