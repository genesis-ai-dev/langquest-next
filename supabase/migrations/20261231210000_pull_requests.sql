-- The team's pull requests in the database, beside the issues they are for (docs/dashboard-truth.md "Pull requests in the
-- database", docs/decisions/2026-12-31-one-list-and-one-rule-for-the-dashboard.md). Before, each page of the ops
-- dashboard asked GitHub on its own and guessed the issue from any LAN number in a pull request's text.
--
-- Caleb Koster, 2026-12-31, on five steps that make the dashboard say one thing: "Do all of your recommendations now
-- please, not just the first 2". This is the third: "GitHub tells the dashboard about each change at once."
--
-- - ops.pull_requests: one row for each pull request, as GitHub says it is. Only the service role writes it, through
--   the app Worker (apps/web/worker/pulls.ts, server/pulls.ts), never a page.
-- - ops.issue_pulls: which issues a pull request is for, and what says so. `named` is only a mention.
-- - ops.github_reads: when GitHub was last read whole, and when it last sent a message. One row.
-- - public.ops_pulls_due(): whether it is time to read GitHub whole again; it claims that read.
-- - public.ops_pulls_known(): what the database has of the open ones, for the Worker to compare.
-- - public.ops_pulls_keep(): keeps what the Worker read, and answers what changed.
-- - diag.ops_pull_requests(): the pull requests for the dashboard.
-- Everything here is public on GitHub: numbers, titles, branches and times. No name or login of a person is kept.

create table if not exists ops.pull_requests (
  number int primary key check (number > 0),
  title text not null,
  url text not null,
  state text not null check (state in ('open', 'merged', 'closed')),
  draft boolean not null default false,
  base text not null,
  branch text not null,
  -- The newest commit.
  head text not null,
  created_at timestamptz not null,
  -- GitHub's own time of its last change.
  updated_at timestamptz not null,
  merged_at timestamptz,
  closed_at timestamptz,
  -- It merges by itself when its checks pass, and since when.
  auto_merge boolean not null default false,
  auto_merge_at timestamptz,
  -- It conflicts with main as main was at the commit conflict_main; null while GitHub never said.
  conflict boolean,
  conflict_main text,
  -- The checks of its newest commit once its merge started, and since when.
  checks text check (checks in ('running', 'failed', 'passed')),
  checks_at timestamptz,
  -- The two promises that the fix team writes in its text: when it merges if no person stops it, and the daily check
  -- for which Claude writes it again now.
  merges_at timestamptz,
  rewrite_from timestamptz,
  -- When the read of GitHub that this row is from began.
  read_at timestamptz not null
);
alter table ops.pull_requests enable row level security;
revoke all on ops.pull_requests from public, anon, authenticated;
create index if not exists pull_requests_open on ops.pull_requests (number) where state = 'open';
create index if not exists pull_requests_updated on ops.pull_requests (updated_at);

create table if not exists ops.issue_pulls (
  issue int not null check (issue > 0),
  pull int not null references ops.pull_requests (number) on delete cascade,
  -- What says so: its branch, its title or "Fixes LAN-12" (it is the fix), "Part of LAN-12", or only a mention.
  how text not null check (how in ('branch', 'title', 'fixes', 'part', 'named')),
  primary key (issue, pull)
);
alter table ops.issue_pulls enable row level security;
revoke all on ops.issue_pulls from public, anon, authenticated;
create index if not exists issue_pulls_pull on ops.issue_pulls (pull);

create table if not exists ops.github_reads (
  one boolean primary key default true check (one),
  -- When the last whole read that ended well began, and when one was last claimed.
  swept_at timestamptz,
  claimed_at timestamptz,
  -- When GitHub last sent a message (its webhook), and main's newest commit.
  told_at timestamptz,
  main text
);
alter table ops.github_reads enable row level security;
revoke all on ops.github_reads from public, anon, authenticated;
insert into ops.github_reads (one) values (true) on conflict (one) do nothing;

-- Whether GitHub is to be read whole now, and how many seconds lie between two such reads: 60 while GitHub sends no
-- messages, 300 while it does, for a message that got lost. Null: not now. The one that gets a number does the read.
create or replace function public.ops_pulls_due() returns int
language sql volatile security definer set search_path = '' as $$
  with every as (select case when r.told_at > clock_timestamp() - interval '1 day' then 300 else 60 end as s from ops.github_reads r),
  claimed as (
    -- Ten seconds less, since a cron is some seconds early or late.
    update ops.github_reads r set claimed_at = clock_timestamp() from every e
    where r.claimed_at is null or r.claimed_at < clock_timestamp() - make_interval(secs => e.s - 10)
    returning e.s)
  select (select c.s from claimed c)
$$;
revoke all on function public.ops_pulls_due from public, anon, authenticated;
grant execute on function public.ops_pulls_due to service_role;

-- { sweptAt, pulls: [{ number, updatedAt, head, conflictMain }] }: the open ones as they are here. p_head: only the
-- ones whose newest commit it is, for a message of GitHub about a commit's checks.
create or replace function public.ops_pulls_known(p_head text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('sweptAt', (select r.swept_at from ops.github_reads r), 'pulls', coalesce((
    select jsonb_agg(jsonb_build_object('number', p.number, 'updatedAt', p.updated_at, 'head', p.head, 'conflictMain', p.conflict_main) order by p.number)
    from ops.pull_requests p where p.state = 'open' and (p_head is null or p.head = p_head)), '[]'::jsonb))
$$;
revoke all on function public.ops_pulls_known from public, anon, authenticated;
grant execute on function public.ops_pulls_known to service_role;

-- p: { readAt, main?, swept?, told?, pulls: [server/pulls.ts PullRow] }. An older read never writes over a newer one.
-- What a read did not ask for (the conflict, the checks) keeps its value; a new commit or a stopped merge ends the
-- old checks. Answers [{ number, what, issues }], one for each change, with the issues that it is the fix of.
create or replace function public.ops_pulls_keep(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_read timestamptz := (p->>'readAt')::timestamptz;
  v_changes jsonb := '[]'::jsonb;
  v_first boolean := (select r.swept_at is null from ops.github_reads r);
  x jsonb;
  was ops.pull_requests;
  now_ ops.pull_requests;
  v_what text[];
begin
  for x in select v.value from jsonb_array_elements(coalesce(p->'pulls', '[]'::jsonb)) v order by (v.value->>'number')::int loop
    -- One writer for a pull request at a time, also for one that is not here yet: a message and the timer can meet.
    perform pg_advisory_xact_lock(hashtext('ops.pull_requests'), (x->>'number')::int);
    select * into was from ops.pull_requests r where r.number = (x->>'number')::int;
    if was.read_at > v_read then continue; end if;
    insert into ops.pull_requests as r (number, title, url, state, draft, base, branch, head, created_at, updated_at, merged_at, closed_at, auto_merge, auto_merge_at,
        conflict, conflict_main, checks, checks_at, merges_at, rewrite_from, read_at)
      values ((x->>'number')::int, x->>'title', x->>'url', x->>'state', (x->>'draft')::boolean, x->>'base', x->>'branch', x->>'head', (x->>'createdAt')::timestamptz, (x->>'updatedAt')::timestamptz,
        (x->>'mergedAt')::timestamptz, (x->>'closedAt')::timestamptz, (x->>'autoMerge')::boolean, (x->>'autoMergeAt')::timestamptz,
        (x->>'conflict')::boolean, x->>'conflictMain', x->>'checks', (x->>'checksAt')::timestamptz, (x->>'mergesAt')::timestamptz, (x->>'rewriteFrom')::timestamptz, v_read)
      on conflict (number) do update set title = excluded.title, url = excluded.url, state = excluded.state, draft = excluded.draft, base = excluded.base, branch = excluded.branch, head = excluded.head,
        created_at = excluded.created_at, updated_at = excluded.updated_at, merged_at = excluded.merged_at, closed_at = excluded.closed_at, auto_merge = excluded.auto_merge,
        auto_merge_at = case when not excluded.auto_merge then null when x ? 'autoMergeAt' then excluded.auto_merge_at else r.auto_merge_at end,
        conflict = case when x ? 'conflict' then excluded.conflict else r.conflict end,
        conflict_main = case when x ? 'conflict' then excluded.conflict_main else r.conflict_main end,
        checks = case when not excluded.auto_merge then null when x ? 'checks' then excluded.checks when excluded.head = r.head then r.checks end,
        checks_at = case when not excluded.auto_merge then null when x ? 'checks' then excluded.checks_at when excluded.head = r.head then r.checks_at end,
        merges_at = excluded.merges_at, rewrite_from = excluded.rewrite_from, read_at = excluded.read_at
      returning r.* into now_;

    -- The links, only when one changed.
    if (select jsonb_object_agg(l.issue, l.how) from ops.issue_pulls l where l.pull = now_.number)
       is distinct from (select jsonb_object_agg(k->>'issue', k->>'how') from jsonb_array_elements(x->'links') k) then
      delete from ops.issue_pulls l where l.pull = now_.number;
      insert into ops.issue_pulls (issue, pull, how) select (k->>'issue')::int, now_.number, k->>'how' from jsonb_array_elements(x->'links') k;
    end if;

    v_what := array_remove(array[
      case when was.number is null and now_.state = 'open' then 'opened' when was.state in ('closed', 'merged') and now_.state = 'open' then 'reopened' end,
      case when was.state is distinct from now_.state and now_.state in ('merged', 'closed') then now_.state end,
      case when was.draft and not now_.draft and now_.state = 'open' then 'ready' end,
      case when now_.state = 'open' and now_.conflict and was.conflict is distinct from true then 'conflict' when now_.state = 'open' and was.conflict and not now_.conflict then 'no_conflict' end,
      case when now_.auto_merge and was.auto_merge is distinct from true then 'merge_started' end,
      case when now_.checks in ('failed', 'passed') and was.checks is distinct from now_.checks then 'checks_' || now_.checks end], null);
    -- The first read of all fills the table: nothing in it is a change.
    if not v_first and cardinality(v_what) > 0 then
      v_changes := v_changes || (select jsonb_agg(jsonb_build_object('number', now_.number, 'what', w, 'issues',
        coalesce((select jsonb_agg(l.issue order by l.issue) from ops.issue_pulls l where l.pull = now_.number and l.how in ('branch', 'title', 'fixes')), '[]'::jsonb))) from unnest(v_what) w);
    end if;
  end loop;
  update ops.github_reads r set
    swept_at = case when (p->>'swept')::boolean then greatest(r.swept_at, v_read) else r.swept_at end,
    main = coalesce(p->>'main', r.main),
    told_at = case when (p->>'told')::boolean then clock_timestamp() else r.told_at end;
  return v_changes;
end $$;
revoke all on function public.ops_pulls_keep from public, anon, authenticated;
grant execute on function public.ops_pulls_keep to service_role;

-- { sweptAt, toldAt, pulls }: the open pull requests, and those that ended in the last p_days days, the newest change first.
create or replace function diag.ops_pull_requests(p_days int default 14) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('sweptAt', r.swept_at, 'toldAt', r.told_at, 'pulls', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('number', p.number, 'title', p.title, 'url', p.url, 'state', p.state, 'draft', nullif(p.draft, false), 'base', p.base, 'branch', p.branch,
        'createdAt', p.created_at, 'updatedAt', p.updated_at, 'mergedAt', p.merged_at, 'closedAt', p.closed_at, 'autoMerge', nullif(p.auto_merge, false), 'autoMergeAt', p.auto_merge_at,
        'conflict', p.conflict, 'checks', p.checks, 'checksAt', p.checks_at, 'mergesAt', p.merges_at, 'rewriteFrom', p.rewrite_from,
        'issues', coalesce((select jsonb_agg(jsonb_build_object('issue', 'LAN-' || l.issue, 'how', l.how) order by l.issue) from ops.issue_pulls l where l.pull = p.number), '[]'::jsonb)))
      order by p.updated_at desc, p.number desc)
    from ops.pull_requests p where p.state = 'open' or coalesce(p.merged_at, p.closed_at) > now() - make_interval(days => least(greatest(p_days, 1), 90))), '[]'::jsonb))
  from ops.github_reads r
$$;
revoke all on function diag.ops_pull_requests from public;
grant execute on function diag.ops_pull_requests to diag_reader, claude_reader;

insert into diag.job_schedule (job, every, slack, runs_on) values
  ('github_pulls', interval '5 minutes', interval '10 minutes', 'Cloudflare Worker for the app, its cron of each minute (apps/web/worker/pulls.ts)')
on conflict (job) do update set every = excluded.every, slack = excluded.slack, runs_on = excluded.runs_on;
