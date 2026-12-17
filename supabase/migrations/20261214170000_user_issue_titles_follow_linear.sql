-- An issue's card on the ops dashboard shows its title in Linear
-- (docs/decisions/2026-12-14-an-issue-card-says-when-its-problem-is-gone.md).
--
-- The issue manager and the team rename issues in Linear once they know the cause (scripts/user-issues.mjs
-- cardInLinear, linearAsked). ops.user_issues kept the title the watch wrote when it filed the issue: the watch
-- sends a title only with a change of state (scripts/user-issues-text.mjs statesToSend), and the page's read of
-- Linear's states (ops_user_issue_states, migration 20261124200000_user_issue_states_now.sql) sent none. On
-- 2026-12-14, 14 of the 22 open issues' cards showed a title Linear no longer had (LAN-315: "counts a reinstalled
-- phone" where Linear said "warns about phones that people put away").
--
-- ops_user_issue_states() now also keeps each issue's title from Linear when it is given and differs, and counts
-- that as a change, so the page reads the issues again. The rest is as 20261124200000_user_issue_states_now.sql made it.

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
    -- Its title in Linear, when given: at most 200 characters, as the watch keeps it.
    if nullif(btrim(coalesce(s->>'title', '')), '') is not null then
      update ops.user_issues set title = left(btrim(s->>'title'), 200)
      where issue = s->>'issue' and title is distinct from left(btrim(s->>'title'), 200);
      get diagnostics v_rows = row_count;
      v_changed := v_changed + v_rows;
    end if;
  end loop;
  return v_changed;
end $$;
revoke all on function public.ops_user_issue_states from public, anon, authenticated;
grant execute on function public.ops_user_issue_states to service_role;
