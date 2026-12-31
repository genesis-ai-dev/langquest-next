-- The team's pull requests in the database (migration *_pull_requests.sql, docs/dashboard-truth.md "Pull requests in the
-- database"): what the app Worker reads from GitHub is kept, an older read never writes over a newer one, a value that
-- a read did not ask for stays, each change is said once with the issues it fixes, and only one caller reads at a time.
-- Rolled back.
begin;
delete from ops.pull_requests;
update ops.github_reads set swept_at = null, claimed_at = null, told_at = null, main = null;

create function pg_temp.row(n int, more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('number', n, 'title', 'Change ' || n, 'url', 'https://github.com/x/y/pull/' || n, 'state', 'open', 'draft', true, 'base', 'main', 'branch', 'user-issue/lan-' || n, 'head', 'a' || n,
    'createdAt', '2026-12-30T00:00:00Z', 'updatedAt', '2026-12-31T10:00:00Z', 'mergedAt', null, 'closedAt', null, 'autoMerge', false, 'mergesAt', null, 'rewriteFrom', null,
    'links', jsonb_build_array(jsonb_build_object('issue', n, 'how', 'branch'), jsonb_build_object('issue', 900 + n, 'how', 'named'))) || more
$$;
create function pg_temp.keep(at timestamptz, pulls jsonb, more jsonb default '{}') returns text language sql as $$
  select coalesce(string_agg(concat_ws(' ', c->>'number', c->>'what', c->>'issues'), ', '), '') from jsonb_array_elements(public.ops_pulls_keep(jsonb_build_object('readAt', at, 'pulls', pulls) || more)) c
$$;

do $$
declare
  t timestamptz := '2026-12-31T10:00:00Z';
  said text;
  p record;
begin
  -- The first read of all fills the table and says no change.
  said := pg_temp.keep(t, jsonb_build_array(pg_temp.row(1), pg_temp.row(2, '{"conflict": true, "conflictMain": "m1"}')), '{"swept": true, "main": "m1"}');
  assert said = '', said;
  assert (select count(*) from ops.pull_requests) = 2 and (select swept_at from ops.github_reads) = t, 'kept';
  assert public.ops_pulls_known()->'pulls'->1->>'conflictMain' = 'm1' and jsonb_array_length(public.ops_pulls_known()->'pulls') = 2, public.ops_pulls_known()::text;
  assert jsonb_array_length(public.ops_pulls_known('a2')->'pulls') = 1, 'the pull request of a commit';

  -- Each change is said once, with the issues it fixes and not those it only names.
  said := pg_temp.keep(t + interval '1 min', jsonb_build_array(pg_temp.row(1, '{"draft": false, "autoMerge": true, "autoMergeAt": "2026-12-31T10:00:30Z", "checks": "running"}'), pg_temp.row(3)));
  assert said = '1 ready [1], 1 merge_started [1], 3 opened [3]', said;
  said := pg_temp.keep(t + interval '2 min', jsonb_build_array(pg_temp.row(1, '{"draft": false, "autoMerge": true, "checks": "failed", "checksAt": "2026-12-31T10:01:30Z"}')));
  assert said = '1 checks_failed [1]', said;
  -- A read that did not ask keeps the conflict, the checks and the time of the merge.
  said := pg_temp.keep(t + interval '3 min', jsonb_build_array(pg_temp.row(1, '{"draft": false, "autoMerge": true}'), pg_temp.row(2)));
  assert said = '', said;
  select * into p from ops.pull_requests where number = 1;
  assert p.checks = 'failed' and p.auto_merge_at = '2026-12-31T10:00:30Z', p::text;
  assert (select conflict from ops.pull_requests where number = 2), 'the conflict stays';
  -- An older read comes late: nothing changes.
  said := pg_temp.keep(t, jsonb_build_array(pg_temp.row(1, '{"state": "closed"}')));
  assert said = '' and (select state from ops.pull_requests where number = 1) = 'open', said;
  -- A new commit ends the old checks; the conflict goes when a read says so.
  said := pg_temp.keep(t + interval '4 min', jsonb_build_array(pg_temp.row(1, '{"draft": false, "autoMerge": true, "head": "b1"}'), pg_temp.row(2, '{"conflict": false, "conflictMain": "m2"}')));
  assert said = '2 no_conflict [2]' and (select checks is null from ops.pull_requests where number = 1), said;
  -- It merges; other issues.
  said := pg_temp.keep(t + interval '5 min', jsonb_build_array(pg_temp.row(1, '{"draft": false, "state": "merged", "mergedAt": "2026-12-31T10:05:00Z", "links": [{"issue": 1, "how": "branch"}, {"issue": 7, "how": "fixes"}, {"issue": 8, "how": "part"}]}')), '{"told": true}');
  assert said = '1 merged [1, 7]', said;
  select * into p from ops.pull_requests where number = 1;
  assert not p.auto_merge and p.auto_merge_at is null, 'a merged one waits for no merge';
  said := pg_temp.keep(t + interval '6 min', jsonb_build_array(pg_temp.row(1, '{"state": "open", "draft": false}'), pg_temp.row(2, '{"state": "closed", "closedAt": "2026-12-31T10:05:00Z"}')));
  assert said = '1 reopened [1], 2 closed [2]', said;
  assert (select swept_at from ops.github_reads) = t and (select main from ops.github_reads) = 'm1', 'only a whole read moves the time of the whole read';
end $$;

-- One caller reads at a time: each minute, or each five minutes while GitHub sends messages.
do $$
begin
  assert public.ops_pulls_due() = 300 and public.ops_pulls_due() is null, 'one claims it';
  update ops.github_reads set claimed_at = clock_timestamp() - interval '55 seconds';
  assert public.ops_pulls_due() is null, 'GitHub sends messages: each five minutes';
  update ops.github_reads set told_at = clock_timestamp() - interval '2 days';
  assert public.ops_pulls_due() = 60, 'it sends none: each minute';
end $$;

-- The dashboard: the open ones and those that ended lately, and nothing that is empty.
do $$
declare v jsonb;
begin
  update ops.pull_requests set closed_at = now() - interval '20 days' where number = 2;
  v := diag.ops_pull_requests()->'pulls';
  assert (select array_agg((x->>'number')::int order by (x->>'number')::int) from jsonb_array_elements(v) x) = '{1,3}', v::text;
  assert jsonb_array_length(diag.ops_pull_requests(30)->'pulls') = 3, 'more days';
  select x into v from jsonb_array_elements(v) x where x->>'number' = '3';
  assert v->'issues' = '[{"how": "branch", "issue": "LAN-3"}, {"how": "named", "issue": "LAN-903"}]' and (v->>'draft')::boolean and not v ? 'autoMerge' and not v ? 'mergedAt', v::text;
end $$;

set local role service_role;
select public.ops_pulls_known(), public.ops_pulls_keep('{"readAt": "2026-12-31T00:00:00Z"}');
reset role;
do $$
declare what text;
begin
  foreach what in array array['public.ops_pulls_due()', 'public.ops_pulls_known()', 'public.ops_pulls_keep(''{}'')', 'diag.ops_pull_requests()', 'count(*) from ops.pull_requests', 'count(*) from ops.issue_pulls', 'count(*) from ops.github_reads'] loop
    begin
      set local role authenticated;
      execute 'select ' || what;
      raise exception 'a signed-in person can run %', what;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
rollback;
