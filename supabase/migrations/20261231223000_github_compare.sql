-- Each night the dashboard's records of pull requests and issues are compared with GitHub (docs/dashboard-truth.md "The
-- comparison with GitHub each night", docs/decisions/2026-12-31-one-list-and-one-rule-for-the-dashboard.md).
--
-- The Worker reads GitHub again, all that changed in 14 days and not only what is new, and compares each pull request
-- with its row here (server/pullsCompare.ts). A wrong row is corrected, and the difference stays here until the next
-- night, so that the dashboard shows it and the watch files an issue for its cause. Then this database compares the
-- issues with their pull requests.
--
-- SQL test: server/githubCompareSmoke.sql.

alter table ops.github_reads add column if not exists compared_at timestamptz;
alter table ops.github_reads add column if not exists compare_claimed_at timestamptz;

-- What the last comparison found. Numbers, states and times that are public on GitHub, and an issue's state.
create table if not exists ops.github_differences (
  what text not null check (what in ('pull-missing', 'pull-state', 'pull-draft', 'pull-issues', 'merged-not-moved', 'moved-not-merged', 'closed-with-fix')),
  -- One of the two, or both: the pull request, and the issue.
  pull int,
  issue int,
  -- What the dashboard said, and what GitHub says.
  ours text not null check (length(ours) <= 200),
  theirs text not null check (length(theirs) <= 200),
  found_at timestamptz not null,
  check (pull is not null or issue is not null)
);
alter table ops.github_differences enable row level security;
revoke all on ops.github_differences from public, anon, authenticated;

-- As in 20261231210000_pull_requests.sql, with `autoMerge`: GitHub says that the auto-merge of a pull request is off from
-- the moment that the merge queue takes it, so the read asks again about one whose merge had started.
create or replace function public.ops_pulls_known(p_head text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('sweptAt', (select r.swept_at from ops.github_reads r), 'pulls', coalesce((
    select jsonb_agg(jsonb_build_object('number', p.number, 'updatedAt', p.updated_at, 'head', p.head, 'conflictMain', p.conflict_main, 'autoMerge', p.auto_merge) order by p.number)
    from ops.pull_requests p where p.state = 'open' and (p_head is null or p.head = p_head)), '[]'::jsonb))
$$;
revoke all on function public.ops_pulls_known from public, anon, authenticated;
grant execute on function public.ops_pulls_known to service_role;

-- Whether the comparison of this night is to be made now; it claims it. From 09:30 UTC, once; again an hour after one
-- that did not end.
create or replace function public.ops_github_compare_due(p_now timestamptz default clock_timestamp()) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  -- The newest 09:30 UTC that is past.
  v_from timestamptz := (date_trunc('day', (p_now at time zone 'UTC') - interval '9 hours 30 minutes') + interval '9 hours 30 minutes') at time zone 'UTC';
begin
  update ops.github_reads r set compare_claimed_at = p_now
    where r.swept_at is not null and coalesce(r.compared_at, '-infinity'::timestamptz) < v_from and coalesce(r.compare_claimed_at, '-infinity'::timestamptz) < p_now - interval '1 hour';
  return found;
end $$;
revoke all on function public.ops_github_compare_due from public, anon, authenticated;
grant execute on function public.ops_github_compare_due to service_role;

-- The pull requests as they are here: the open ones, and those that changed since. [{ number, state, draft, base, mergedAt, readAt, links: [{ issue, how }] }]
create or replace function public.ops_github_compare_rows(p_since timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('number', p.number, 'state', p.state, 'draft', p.draft, 'base', p.base, 'mergedAt', p.merged_at, 'readAt', p.read_at,
      'links', coalesce((select jsonb_agg(jsonb_build_object('issue', l.issue, 'how', l.how) order by l.issue) from ops.issue_pulls l where l.pull = p.number), '[]'::jsonb)) order by p.number), '[]'::jsonb)
  from ops.pull_requests p where p.state = 'open' or p.updated_at >= p_since
$$;
revoke all on function public.ops_github_compare_rows from public, anon, authenticated;
grant execute on function public.ops_github_compare_rows to service_role;

-- What an issue and its pull requests say against each other, once the pull requests are right. Six hours, or a day for a
-- closed issue: a merge moves its issue some minutes later, and a person or an agent has time to close what is left.
create or replace function ops.issue_pull_differences() returns table (what text, pull int, issue int, ours text, theirs text)
language sql stable security definer set search_path = '' as $$
  with fix as (
    select l.issue, p.number, p.state, p.merged_at from ops.issue_pulls l join ops.pull_requests p on p.number = l.pull
    where l.how in ('branch', 'title', 'fixes') and p.base = 'main'
  ), i as (
    select x.number, x.state, ops.issue_closed(x.state, x.state_type) as closed,
      coalesce((select max(e.at) from ops.issue_events e where e.issue = x.number and e.to_state is not null), x.created_at) as since
    from ops.issues x where not x.trashed
  )
  -- Its fix merged after the last change of its state, and nothing else is written for it.
  select 'merged-not-moved', m.number, i.number, i.state, 'merged ' || to_char(m.merged_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC'
  from i cross join lateral (select f.number, f.merged_at from fix f where f.issue = i.number and f.state = 'merged' order by f.merged_at desc limit 1) m
  where not i.closed and i.state not in ('Verifying', 'Deploying') and m.merged_at > i.since and m.merged_at < now() - interval '6 hours'
    and not exists (select 1 from fix f where f.issue = i.number and f.state = 'open')
  union all
  -- The list says that its fix is on its way to people, and the only fixes there are did not merge.
  select 'moved-not-merged', max(f.number), i.number, i.state, string_agg(f.number || ' ' || f.state, ', ' order by f.number)
  from i join fix f on f.issue = i.number
  where i.state in ('Verifying', 'Deploying') and i.since < now() - interval '6 hours'
  group by i.number, i.state having not bool_or(f.state = 'merged')
  union all
  -- A pull request is open for issues that are all closed.
  select 'closed-with-fix', f.number, min(i.number), string_agg('LAN-' || i.number || ' ' || i.state, ', ' order by i.number), 'open'
  from fix f join i on i.number = f.issue where f.state = 'open'
  group by f.number having bool_and(i.closed) and max(i.since) < now() - interval '1 day'
$$;
revoke all on function ops.issue_pull_differences from public;

-- p: { at, differences: [{ what, pull, ours, theirs }] }, what the Worker found, after it corrected the rows. Keeps it in
-- place of the last night's, with what the issues say. Answers how many differences there are.
create or replace function public.ops_github_compared(p jsonb) returns int
language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from ops.github_differences d where d.found_at is not null;
  insert into ops.github_differences (what, pull, ours, theirs, found_at)
    select d->>'what', (d->>'pull')::int, left(d->>'ours', 200), left(d->>'theirs', 200), (p->>'at')::timestamptz from jsonb_array_elements(coalesce(p->'differences', '[]'::jsonb)) d;
  insert into ops.github_differences (what, pull, issue, ours, theirs, found_at)
    select d.what, d.pull, d.issue, left(d.ours, 200), left(d.theirs, 200), (p->>'at')::timestamptz from ops.issue_pull_differences() d;
  update ops.github_reads r set compared_at = (p->>'at')::timestamptz where r.one;
  return (select count(*) from ops.github_differences);
end $$;
revoke all on function public.ops_github_compared from public, anon, authenticated;
grant execute on function public.ops_github_compared to service_role;

-- { comparedAt, items: [{ what, pull, issue, ours, theirs }] }, for the dashboard.
create or replace function diag.ops_github_differences() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('comparedAt', r.compared_at, 'items', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('what', d.what, 'pull', d.pull, 'issue', 'LAN-' || d.issue, 'ours', d.ours, 'theirs', d.theirs)) order by d.what, d.pull, d.issue) from ops.github_differences d), '[]'::jsonb))
  from ops.github_reads r
$$;
revoke all on function diag.ops_github_differences from public;
grant execute on function diag.ops_github_differences to diag_reader;

insert into diag.job_schedule (job, every, slack, runs_on) values
  ('github_compare', interval '1 day', interval '4 hours', 'Cloudflare Worker for the app, its cron of each minute, from 09:30 UTC (apps/web/worker/pulls.ts)')
on conflict (job) do update set every = excluded.every, slack = excluded.slack, runs_on = excluded.runs_on;
