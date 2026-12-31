-- A difference between an issue and its pull request leaves the ops dashboard when it ends, not with the comparison of
-- the next night. On the first day LAN-537 closed 35 minutes after the comparison, and its line had 12 hours to go.
-- What the Worker found in its own rows stays until that comparison: it is about that night, and corrected in it.
-- Only this function changes; no data changes.
create or replace function diag.ops_github_differences() returns jsonb
language sql stable security definer set search_path = '' as $$
  with now as materialized (select n.what, n.pull, n.issue from ops.issue_pull_differences() n)
  select jsonb_build_object('comparedAt', r.compared_at, 'items', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('what', d.what, 'pull', d.pull, 'issue', 'LAN-' || d.issue, 'ours', d.ours, 'theirs', d.theirs)) order by d.what, d.pull, d.issue)
    from ops.github_differences d
    where d.issue is null or exists (select 1 from now n where n.what = d.what and n.pull = d.pull and n.issue = d.issue)), '[]'::jsonb))
  from ops.github_reads r
$$;
revoke all on function diag.ops_github_differences from public;
grant execute on function diag.ops_github_differences to diag_reader;
