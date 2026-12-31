-- The dashboard's numbers come from the issues themselves
-- (docs/decisions/2026-12-31-the-dashboard-checks-its-own-numbers.md). It changes only functions that read.
--
-- diag.ops_research: each item says the state of its issue (ops.issues) and when it closed, so a closed item never
-- waits on a person; every open item is in the list, whatever its age, and 'unlisted' counts the closed ones past the
-- newest 150, so each number of the page is the number of them all.
create or replace function diag.ops_research() returns jsonb
language sql stable security definer set search_path = '' as $$
  with r as (
    select x.*, i.state as issue_state, coalesce(i.completed_at, i.canceled_at) as closed_at,
      case when x.decision <> 'recommend' then x.decision
           when i.state_type = 'completed' then 'fixed'
           when i.state_type in ('canceled', 'duplicate') then 'dropped'
           else 'open' end as stands,
      coalesce(i.state_type in ('completed', 'canceled', 'duplicate'), x.decision <> 'recommend') as over
    from ops.research_items x left join ops.issues i on i.issue = x.issue
  ),
  recent as (select * from r where r.at > now() - interval '90 days' or not r.over),
  listed as (select * from recent where not over or tag in (select n.tag from recent n order by n.first_at desc, n.tag limit 150))
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('tag', r.tag, 'title', r.title, 'like', r.like_issue, 'found', r.found, 'why', r.why,
        'places', r.places, 'steps', r.steps, 'decision', r.decision, 'action', r.action, 'issue', r.issue, 'issueUrl', r.issue_url,
        'handedAt', r.handed_at, 'firstAt', r.first_at, 'at', r.at, 'runUrl', r.run_url,
        'beat', r.beat, 'kind', r.kind, 'severity', r.severity, 'links', r.links, 'package', r.package, 'from', r.from_version,
        'to', r.to_version, 'deadline', r.deadline, 'ask', r.ask,
        'state', r.issue_state, 'stands', r.stands, 'closedAt', r.closed_at) order by r.first_at desc, r.tag)
      from listed r), '[]'::jsonb),
    'unlisted', (select jsonb_object_agg(k.k, (select count(*) from recent r where r.stands = k.k and r.tag not in (select l.tag from listed l)))
      from unnest(array['fixed', 'dropped', 'watch', 'reject']) k(k)),
    'open', (select count(*) from recent r where r.stands = 'open'),
    'recommended', (select count(*) from r where r.decision = 'recommend' and r.at > now() - interval '90 days'),
    'fixedMonth', (select count(*) from r where r.stands = 'fixed' and r.closed_at > now() - interval '30 days'),
    'reports', coalesce((select jsonb_agg(x.report || jsonb_build_object('day', x.day, 'at', x.at, 'runUrl', x.run_url) order by x.day desc, x.at desc)
      from (select * from ops.research_reports where day > current_date - 14 order by day desc, at desc limit 30) x), '[]'::jsonb),
    'lastAt', greatest((select max(at) from ops.research_items), (select max(at) from ops.research_reports)))
$$;
revoke all on function diag.ops_research() from public;
grant execute on function diag.ops_research() to diag_reader;

-- As in 20261121231500_user_issue_known.sql, but the list holds 400 issues, not 100: past 100 the page's own counts
-- (its tabs and its picture) said fewer closed issues than 'closed' does.
create or replace function diag.ops_user_issues() returns jsonb
language sql stable security definer set search_path = '' as $$
  with g as (
    select coalesce(u.issue, u.key) as id, u.issue, max(u.issue_url) as issue_url, max(u.title) as title,
           (array_agg(u.verdict order by u.looked_at desc))[1] as verdict, max(u.issue_state) as state,
           max(u.closed_at) as closed_at, max(u.fixed_by) as fixed_by, max(u.fixed_at) as fixed_at,
           jsonb_agg(u.key order by u.key) as keys, max(u.people) as people,
           min(u.first_looked_at) as first_at, max(u.looked_at) as looked_at,
           (array_agg(u.context order by u.looked_at desc) filter (where u.context is not null))[1] as context,
           (array_agg(u.problem order by u.looked_at desc) filter (where u.problem is not null))[1] as problem,
           (array_agg(u.known order by u.looked_at desc) filter (where u.known is not null))[1] as known,
           (array_agg(u.solution order by u.looked_at desc) filter (where u.solution is not null))[1] as solution
    from ops.user_issues u
    where u.verdict <> 'noise' and u.looked_at > now() - interval '90 days'
    group by coalesce(u.issue, u.key), u.issue
  )
  select jsonb_build_object(
    'issues', coalesce((select jsonb_agg(jsonb_build_object('issue', x.issue, 'issueUrl', x.issue_url, 'title', x.title, 'verdict', x.verdict,
        'state', x.state, 'closedAt', x.closed_at, 'fixedBy', x.fixed_by, 'fixedAt', x.fixed_at, 'keys', x.keys, 'people', x.people,
        'firstAt', x.first_at, 'lookedAt', x.looked_at, 'context', x.context, 'problem', x.problem, 'known', x.known, 'solution', x.solution)
        order by x.open desc, x.first_at desc)
      from (select g.*, (g.issue is not null and g.closed_at is null) as open from g
            order by (g.issue is not null and g.closed_at is null) desc, g.first_at desc limit 400) x), '[]'::jsonb),
    'open', (select count(*) from g where g.issue is not null and g.closed_at is null),
    'closed', (select count(*) from g where g.closed_at is not null),
    'fixed', (select count(*) from g where g.issue is null),
    'noiseWeek', (select count(*) from ops.user_issues u where u.verdict = 'noise' and u.looked_at > now() - interval '7 days'),
    -- What the watch decided about each kind a dashboard line can name (ops lines, server jobs, the
    -- Worker's 5xx), and every kind judged noise this fortnight: each line's Linear issue and state.
    'lines', coalesce((select jsonb_agg(jsonb_build_object('key', x.key, 'verdict', x.verdict, 'issue', x.issue, 'issueUrl', x.issue_url,
        'title', x.title, 'state', x.issue_state, 'closedAt', x.closed_at, 'fixedBy', x.fixed_by, 'fixedAt', x.fixed_at, 'lookedAt', x.looked_at)
        order by x.looked_at desc)
      from (select * from ops.user_issues u
            where (split_part(u.key, ':', 1) in ('ops', 'job', 'worker') and u.looked_at > now() - interval '90 days')
               or (u.verdict = 'noise' and u.looked_at > now() - interval '14 days')
            order by u.looked_at desc limit 1000) x), '[]'::jsonb),
    -- What the newest watch left waiting past the 20 a run (2026-11-21).
    'waiting', coalesce((select case when r.n->>'waiting' ~ '^[0-9]{1,9}$' then (r.n->>'waiting')::int end
      from diag.job_runs r where r.job = 'user_issue_watch' and r.outcome = 'ok' order by r.started_at desc limit 1), 0),
    'last', (select jsonb_build_object('at', r.started_at, 'outcome', r.outcome, 'n', r.n)
      from diag.job_runs r where r.job = 'user_issue_look' order by r.started_at desc limit 1)
  )
$$;
revoke all on function diag.ops_user_issues() from public;
grant execute on function diag.ops_user_issues() to diag_reader;

-- A count in a run's numbers, 0 when it is absent or not a plain number.
create or replace function diag._count(p_n jsonb, p_key text) returns int
language sql immutable set search_path = '' as $$
  select case when p_n->>p_key ~ '^[0-9]{1,9}$' then (p_n->>p_key)::int else 0 end
$$;
revoke all on function diag._count(jsonb, text) from public;

-- As in 20261211100000_push_only_new.sql, with 'sends': when phone notifications last went, last arrived on a phone and
-- last failed, and how many failed since the last that arrived. A run is ok when it had nothing to send, so the job's
-- own state never said that every notification failed.
create or replace function diag.ops_push() returns jsonb
language sql stable security definer set search_path = '' as $$
  with waiting as (
    select n.created_at, n.push_attempts < public._push_tries() and coalesce(n.created_at >= p.since, false) as reachable
    from public.notifications n left join public._push_people() p on p.profile_id = n.profile_id
    where n.active and n.pushed_at is null
  ),
  runs as (
    select r.started_at as at, diag._count(r.n, 'sent') as sent, diag._count(r.n, 'failed') + diag._count(r.n, 'receiptErrors') as failed,
      greatest(diag._count(r.n, 'receipts') - diag._count(r.n, 'receiptErrors'), 0) as arrived
    from diag.job_runs r where r.job = 'push_delivery'
  ),
  arrived as (select max(at) as at from runs where arrived > 0)
  select jsonb_build_object(
    'pending', (select count(*) from waiting where reachable),
    'oldestPendingAt', (select to_jsonb(min(created_at)) from waiting where reachable),
    'inboxOnly', (select count(*) from waiting where not reachable),
    'errors24h', coalesce((select jsonb_agg(jsonb_build_object('code', x.code, 'n', x.n) order by x.code)
      from (select case when diag.is_code(n.push_last_error) then n.push_last_error else 'other' end as code, count(*) as n
            from public.notifications n
            where n.push_last_error is not null and coalesce(n.push_lease_until, n.created_at) > now() - interval '1 day'
            group by 1) x), '[]'::jsonb),
    'tokens', (select count(*) from public.push_tokens),
    'membersWithoutToken', (select count(distinct m.profile_id) from public.org_memberships m
        where not m.removed and not exists (select 1 from public.push_tokens t where t.profile_id = m.profile_id)),
    'sends', (select jsonb_build_object('lastSentAt', max(r.at) filter (where r.sent > 0), 'lastArrivedAt', (select at from arrived),
        'lastFailedAt', max(r.at) filter (where r.failed > 0),
        'failedSince', coalesce(sum(r.failed) filter (where r.at > coalesce((select at from arrived), '-infinity'::timestamptz)), 0))
      from runs r)
  )
$$;
revoke all on function diag.ops_push() from public;
grant execute on function diag.ops_push() to diag_reader;

-- What the dashboard would say wrong: facts that must agree, read in the tables and not through the page's functions.
-- Each fault names its rule and at most 10 issues. The dashboard reads it with everything else, and the watch for
-- user issues reads the dashboard every 15 minutes, so a fault becomes an issue for the fix team.
create or replace function diag.ops_number_faults() returns jsonb
language sql stable security definer set search_path = '' as $$
  with u as (
    select k.issue, max(k.issue_state) as state, max(k.closed_at) is not null as closed
    from ops.user_issues k
    where k.issue is not null and k.verdict <> 'noise' and k.looked_at > now() - interval '90 days'
    group by k.issue
  ),
  page as materialized (select e->>'tag' as tag, e->>'issue' as issue, e->>'stands' as stands, e->>'closedAt' as closed_at
    from jsonb_array_elements(diag.ops_research()->'items') e),
  faults as (
    -- The User issues page has another state for an issue than the Issues page, an hour after the issue changed.
    select 'user-issue-state' as rule, i.issue
    from u join ops.issues i on i.issue = u.issue
    where u.closed <> (i.state_type in ('completed', 'canceled', 'duplicate')) and i.updated_at < now() - interval '1 hour'
    union all
    -- An open recommended item of the research team that the Research page does not list, or lists as closed.
    select 'research-open-missing', x.issue
    from ops.research_items x join ops.issues i on i.issue = x.issue
    where x.decision = 'recommend' and i.state_type not in ('completed', 'canceled', 'duplicate')
      and not exists (select 1 from page p where p.tag = x.tag and p.closed_at is null)
    union all
    -- A closed one that the page lists as open.
    select 'research-closed-open', p.issue
    from page p join ops.issues i on i.issue = p.issue
    where p.stands = 'open' and i.state_type in ('completed', 'canceled', 'duplicate')
  )
  select coalesce(jsonb_agg(jsonb_build_object('rule', f.rule, 'n', f.n, 'issues', f.issues) order by f.rule), '[]'::jsonb)
  from (select rule, count(*) as n, to_jsonb((array_agg(issue order by issue))[1:10]) as issues from faults group by rule) f
$$;
revoke all on function diag.ops_number_faults() from public;
grant execute on function diag.ops_number_faults() to diag_reader;
