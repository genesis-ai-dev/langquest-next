-- SQL test of the migrations 20261231223000_github_compare.sql and 20261231233000_a_difference_that_ended.sql: the comparison of each night is made once, keeps what the
-- Worker found with what the issues and their pull requests say against each other, and nothing of the night before.
-- Run by npm run db:test, in a transaction rolled back.
begin;

delete from ops.pull_requests;
delete from ops.github_differences;
update ops.github_reads set swept_at = null, compared_at = null, compare_claimed_at = null;

-- Once a night, from 09:30 UTC; never before GitHub was read; again an hour after one that did not end.
do $$ begin
  assert not public.ops_github_compare_due('2026-12-31T09:31:00Z'), 'nothing was read yet';
  update ops.github_reads set swept_at = '2026-12-31T09:00:00Z', compared_at = '2026-12-30T09:30:20Z', compare_claimed_at = '2026-12-30T09:30:00Z';
  assert not public.ops_github_compare_due('2026-12-31T09:29:00Z'), 'not yet';
  assert public.ops_github_compare_due('2026-12-31T09:30:00Z'), 'now';
  assert not public.ops_github_compare_due('2026-12-31T09:31:00Z'), 'one has it';
  assert public.ops_github_compare_due('2026-12-31T10:31:00Z'), 'the first did not end';
  update ops.github_reads set compared_at = '2026-12-31T10:31:00Z';
  assert not public.ops_github_compare_due('2026-12-31T23:59:00Z') and not public.ops_github_compare_due('2027-01-01T09:29:00Z'), 'this night is done';
  assert public.ops_github_compare_due('2027-01-01T09:30:00Z'), 'the next night';
end $$;

insert into ops.issues (number, title, state, state_type, priority, created_at, updated_at) values
  (9201, 'User issue: Its fix merged', 'In Progress', 'started', 2, now() - interval '9 days', now()),
  (9202, 'User issue: Its fix merged, and it came back', 'Backlog', 'backlog', 2, now() - interval '9 days', now()),
  (9203, 'User issue: Another fix is written', 'In Progress', 'started', 2, now() - interval '9 days', now()),
  (9204, 'User issue: Nothing merged', 'Deploying', 'started', 2, now() - interval '9 days', now()),
  (9205, 'User issue: Closed, with an open fix', 'Canceled', 'canceled', 2, now() - interval '9 days', now()),
  (9206, 'User issue: All is right', 'Deploying', 'started', 2, now() - interval '9 days', now()),
  (9207, 'User issue: Only named', 'Backlog', 'backlog', 2, now() - interval '9 days', now());
delete from ops.issue_events where issue between 9201 and 9207;
-- It came back a day after its fix merged.
insert into ops.issue_events (id, issue, at, from_state, to_state) values (gen_random_uuid(), 9202, now() - interval '1 day', 'Live', 'Backlog');
insert into ops.pull_requests (number, title, url, state, base, branch, head, created_at, updated_at, merged_at, closed_at, read_at)
  select n, 't', 'https://github.com/x/y/pull/' || n, s, b, 'user-issue/lan-' || i, 'h', now() - interval '3 days', now() - interval '2 days',
    case when s = 'merged' then now() - interval '2 days' end, case when s <> 'open' then now() - interval '2 days' end, now()
  from (values (92001, 'merged', 'main', 9201), (92002, 'merged', 'main', 9202), (92003, 'merged', 'main', 9203), (92013, 'open', 'main', 9203), (92004, 'closed', 'main', 9204),
    (92005, 'open', 'main', 9205), (92006, 'merged', 'main', 9206), (92007, 'merged', 'main', 9207)) v (n, s, b, i);
insert into ops.issue_pulls (issue, pull, how) values (9201, 92001, 'branch'), (9202, 92002, 'title'), (9203, 92003, 'fixes'), (9203, 92013, 'branch'), (9204, 92004, 'branch'), (9205, 92005, 'branch'),
  (9206, 92006, 'branch'), (9207, 92007, 'named');

do $$
declare v jsonb;
begin
  -- What the Worker compares with: the open ones, and what changed since.
  v := public.ops_github_compare_rows(now() - interval '1 hour');
  assert (select array_agg((x->>'number')::int) from jsonb_array_elements(v) x) = '{92005,92013}', v::text;
  assert v->0->'links' = '[{"how": "branch", "issue": 9205}]' and v->0->>'state' = 'open' and v->0->>'mergedAt' is null, v::text;
  assert jsonb_array_length(public.ops_github_compare_rows(now() - interval '14 days')) = 8, 'all of 14 days';
  assert (select bool_and(x ? 'autoMerge') from jsonb_array_elements(public.ops_pulls_known()->'pulls') x), 'the reads of the day know whose merge started';

  insert into ops.github_differences (what, pull, ours, theirs, found_at) values ('pull-state', 1, 'open', 'closed', now() - interval '1 day');
  assert public.ops_github_compared(jsonb_build_object('at', now(), 'differences', '[{"what": "pull-state", "pull": 92006, "ours": "open", "theirs": "merged"}]'::jsonb)) = 4, (select jsonb_agg(to_jsonb(d)) from ops.github_differences d)::text;
  v := diag.ops_github_differences();
  assert (v->>'comparedAt')::timestamptz = now(), v::text;
  assert (select array_agg((x->>'what') || ' ' || coalesce(x->>'issue', '-') || ' ' || (x->>'pull') || ': ' || (x->>'ours') order by x->>'what') from jsonb_array_elements(v->'items') x)
    = array['closed-with-fix LAN-9205 92005: LAN-9205 Canceled', 'merged-not-moved LAN-9201 92001: In Progress', 'moved-not-merged LAN-9204 92004: Deploying', 'pull-state - 92006: open'], v::text;

  -- What is right again is gone at once; what the Worker corrected in the night stays until the next one.
  update ops.issues set state = 'Deploying' where number = 9201;
  assert (select array_agg((x->>'what') || ' ' || (x->>'pull') order by x->>'what') from jsonb_array_elements(diag.ops_github_differences()->'items') x)
    = array['closed-with-fix 92005', 'moved-not-merged 92004', 'pull-state 92006'], diag.ops_github_differences()::text;
  update ops.pull_requests set merged_at = now() - interval '1 hour', state = 'merged' where number = 92004;
  delete from ops.pull_requests where number = 92005;
  assert public.ops_github_compared(jsonb_build_object('at', now())) = 0, (select jsonb_agg(to_jsonb(d)) from ops.github_differences d)::text;
  assert diag.ops_github_differences()->'items' = '[]', 'nothing is left';
end $$;

set local role service_role;
select public.ops_github_compare_due(), public.ops_github_compare_rows(now()), public.ops_github_compared('{"at": "2026-12-31T00:00:00Z"}');
reset role;
do $$
declare what text;
begin
  foreach what in array array['public.ops_github_compare_due()', 'public.ops_github_compare_rows(now())', 'public.ops_github_compared(''{}'')', 'diag.ops_github_differences()', 'count(*) from ops.github_differences'] loop
    begin
      set local role authenticated;
      execute 'select ' || what;
      raise exception 'a signed-in person can run %', what;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
rollback;
